#!/usr/bin/env python3
"""Verify proof/visual-review.json, or bind a fresh review after inspection.

The reviewer supplies reviewer, verdict ("accepted"), inspected (html, pdf, pptx), look, hardest_slide,
tradeoff and unchecked. Optional evidence lists supplemental proof/ files.
Binding identifies the outputs, not the quality of anyone's judgment.
"""
from __future__ import annotations

import argparse
import json
import sys
import tempfile
from pathlib import Path

sys.dont_write_bytecode = True
from proof_identity import digest
from release_admission import REVIEW, reviewed_inputs
from validate_deck import input_file, validate_document


def review_deck(root: Path, *, bind: bool, expect_slides: int | None) -> dict:
    root = root.resolve()
    path = input_file(root, REVIEW)
    if bind and ((root / "deck-manifest.json").exists() or path.resolve() != path or path.stat().st_nlink != 1):
        raise ValueError("bind only a real, unlinked draft in the source deck, not a release")
    original = digest(path)
    written = path.stat().st_mtime_ns
    slides = validate_document(input_file(root, "deck.html"), expect_slides)["slide_count"]
    review = reviewed_inputs(root, slides, draft=bind).review
    if bind:
        for name in review["sha256"]:
            if (root / name).stat().st_mtime_ns > written:
                raise ValueError(f"{name} is newer than the review; inspect the outputs and write a fresh review")
        with tempfile.TemporaryDirectory(dir=path.parent) as scratch:
            ready = Path(scratch) / path.name
            ready.write_text(json.dumps(review, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
            if digest(path) != original or any(digest(root / name) != sha for name, sha in review["sha256"].items()):
                raise ValueError("review or evidence changed during binding; inspect again")
            ready.replace(path)
    return {"ok": True, "status": "bound" if bind else "verified", "review": str(path), "slides": slides}


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("deck_dir", type=Path)
    parser.add_argument("--bind", action="store_true", help="add identities in place to an unbound draft, never refresh a bound review")
    parser.add_argument("--expect-slides", type=int)
    args = parser.parse_args()
    try:
        result = review_deck(args.deck_dir, bind=args.bind, expect_slides=args.expect_slides)
    except (OSError, ValueError, RecursionError) as error:
        print(json.dumps({"ok": False, "error": str(error)}))
        return 1
    print(json.dumps(result))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
