#!/usr/bin/env python3
"""Package proven deck folders as immutable releases in an explicit library.

Staging and admission precede one atomic rename. Batch progress goes to stderr;
stdout is one JSON receipt including any complete releases before a failure.
Packaging never grants audience access.
"""
from __future__ import annotations

import argparse
import hashlib
import json
import re
import shutil
import subprocess
import sys
from collections.abc import Callable
from html.parser import HTMLParser
from pathlib import Path


REPO_ROOT = Path(__file__).resolve().parents[1]
sys.dont_write_bytecode = True  # Keep the package's scripts identical to their source.
sys.path.insert(0, str(REPO_ROOT / "skills/deck-studio/scripts"))
from proof_identity import digest, load_json
from release_admission import NATIVE_PPTX, ensure_clean_text, reviewed_inputs
from release_store import automatic_release_id, promote_release, safe_component, staging_directory


class TitleParser(HTMLParser):
    def __init__(self) -> None:
        super().__init__()
        self.in_title = False
        self.title_parts: list[str] = []

    def handle_starttag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        if tag.lower() == "title":
            self.in_title = True

    def handle_endtag(self, tag: str) -> None:
        if tag.lower() == "title":
            self.in_title = False

    def handle_data(self, data: str) -> None:
        if self.in_title:
            self.title_parts.append(data)

    @property
    def title(self) -> str:
        return " ".join(" ".join(self.title_parts).split())


def current_commit() -> str:
    try:
        result = subprocess.run(["git", "rev-parse", "HEAD"], cwd=REPO_ROOT,
                                check=True, text=True, capture_output=True)
    except (OSError, subprocess.CalledProcessError):
        raise ValueError("release packaging requires a Git source checkout with a committed HEAD; local authoring does not")
    return result.stdout.strip()


def extract_title(html: str, fallback: str) -> str:
    parser = TitleParser()
    parser.feed(html)
    return parser.title or fallback


def check_pdf(source_dir: Path) -> None:
    pdfs = sorted(source_dir.glob("*.pdf"))
    if len(pdfs) != 1:
        raise ValueError(f"{source_dir} must contain exactly one PDF export, found {len(pdfs)}")
    if pdfs[0].name != "deck.pdf":
        raise ValueError(f"{source_dir}: release packaging requires deck.pdf; export again with output deck.pdf and regenerate proof/pdf-report.json")


def copy_file(source: Path, target: Path) -> None:
    target.parent.mkdir(parents=True, exist_ok=True)
    shutil.copy2(source, target)


def artifact_row(release_dir: Path, relative: str) -> dict[str, object]:
    path = release_dir / relative
    return {"path": relative, "sha256": digest(path), "bytes": path.stat().st_size}


def package_release(source_dir: Path, deck_id: str, audience: str, desired_action: str, expected_slides: int,
                    title: str | None = None, release_id: str | None = None, *, library_root: Path,
                    planned: Callable[[dict], None] | None = None) -> dict:
    commit = current_commit()
    source_dir = source_dir.resolve()
    check_pdf(source_dir)
    inputs, cover, _ = reviewed_inputs(source_dir, expected_slides)
    if "cover.png" in inputs or "deck-manifest.json" in inputs:
        raise ValueError("cover.png and deck-manifest.json are reserved release outputs")
    # A cover is a dedicated public copy, never an arbitrary proof citation.
    with staging_directory(library_root) as stage:
        for name in sorted(inputs):
            copy_file(source_dir / name, stage / name)
        if re.fullmatch(r"proof/screenshots/desktop-slide-0*1\.png", cover):
            copy_file(stage / cover, stage / "cover.png")
            inputs.add("cover.png")
        title = title or extract_title((stage / "deck.html").read_text(encoding="utf-8"), deck_id.replace("-", " ").title())
        brief = f"{title}\n{audience}\n{desired_action}\n"
        manifest = {
            "schema_version": 3, "deck_id": deck_id, "visibility": "unassigned",
            "title": title, "audience": audience, "desired_action": desired_action,
            "source": {"decks_commit": commit, "generator": "deck-studio",
                       "brief_sha256": hashlib.sha256(brief.encode("utf-8")).hexdigest()},
            "slide_count": expected_slides, "pptx": NATIVE_PPTX,
            "artifacts": [artifact_row(stage, name) for name in sorted(inputs)],
            "proof": {"validate_deck": "pass", "rendered_qa": "pass", "visual_acceptance": "pass",
                      "content_fidelity": "pass", "pdf_export": "pass", "path_leak_scan": "pass"},
        }
        manifest["release_id"] = automatic_release_id(manifest) if release_id is None else release_id
        (stage / "deck-manifest.json").write_text(json.dumps(manifest, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
        if planned:
            planned(manifest)
        return promote_release(stage, library_root, deck_id=deck_id, release_id=manifest["release_id"])


def parse_row(row: object) -> dict:
    if not isinstance(row, dict):
        raise ValueError("each package spec must be an object")
    required = {"source_dir", "deck_id", "audience", "desired_action", "expected_slides"}
    if unexpected := row.keys() - required - {"title", "release_id"}:
        raise ValueError(f"unknown spec fields: {sorted(unexpected)}")
    for field in ("source_dir", "audience", "desired_action", "title"):
        if field == "title" and field not in row:
            continue
        value = row.get(field)
        if not isinstance(value, str) or not value.strip() or "\0" in value:
            raise ValueError(f"{field} must be a non-empty string without NUL")
        value.encode("utf-8")
        if field != "source_dir":
            ensure_clean_text(value, field)
    safe_component(row.get("deck_id"))
    if "release_id" in row:
        safe_component(row["release_id"])
    if type(row.get("expected_slides")) is not int or row["expected_slides"] < 1:
        raise ValueError("expected_slides must be a positive integer")
    return {**row, "source_dir": Path(row["source_dir"]).expanduser()}


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--spec", type=Path, required=True, help="JSON list of deck package specs")
    parser.add_argument("--library-root", type=Path, required=True, help="Destination artifact library")
    args = parser.parse_args()
    completed, specs = [], []
    index = None
    identity = {}

    def progress(status, **extra):
        try:
            print(json.dumps({"spec_index": index, **identity, "status": status, **extra}), file=sys.stderr, flush=True)
        except (OSError, ValueError):
            # Never start unannounced. Once stored, a lost progress channel
            # cannot turn a completed release into a failure in the receipt.
            if status == "planned":
                raise

    def planned(manifest):
        identity.update(deck_id=manifest["deck_id"], release_id=manifest["release_id"])
        progress("planned")

    try:
        rows = load_json(args.spec)
        if not isinstance(rows, list):
            raise ValueError("spec file must contain a list of objects")
        for index, row in enumerate(rows):
            specs.append(parse_row(row))
        for index, spec in enumerate(specs):
            identity.clear()
            result = package_release(**spec, library_root=args.library_root, planned=planned)
            completed.append(result)
            progress(result["status"])
    except Exception as error:
        # Even an unexpected producer failure must leave the completed prefix.
        failure = {"code": getattr(error, "code", "invalid_release"), "error": str(error)}
        print(json.dumps({"ok": False, "completed": completed, "failed_spec_index": index, **identity, **failure}), flush=True)
        if identity:
            progress("failed", **failure)
        return 1
    print(json.dumps({"ok": True, "completed": completed}))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
