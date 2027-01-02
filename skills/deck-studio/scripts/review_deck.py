#!/usr/bin/env python3
"""Start proof/visual-review.json before you look, and verify it when you have filled it in.

--start writes the SHA-256 of everything the review will stand for and leaves the reviewer's fields empty: reviewer,
verdict ("accepted"), inspected (html, pdf, pptx), look, hardest_slide, tradeoff and unchecked. The record appears
complete and never in place of another, and from then on only the reviewer writes to it: no verdict is overwritten. A
file that changes, by whatever route and whatever its date, no longer matches. This identifies the outputs, not the quality of anyone's judgment.
"""
from __future__ import annotations

import argparse
import json
import os
import sys
import tempfile
from pathlib import Path

sys.dont_write_bytecode = True
from release_admission import REVIEW, reviewed_inputs
from validate_deck import input_file, validate_document


def review_deck(root: Path, *, start: bool = False, evidence: list[str] | None = None, expect_slides: int | None = None) -> dict:
    root = root.resolve()
    path = root / REVIEW
    if evidence and not start:
        raise ValueError("name evidence when you start the review")
    if start and (root / "deck-manifest.json").exists():
        raise ValueError("start a review in the source deck, not in a release")
    if start and os.path.lexists(path):
        raise ValueError(f"{REVIEW} is there already; to look again, delete it and start a new one")
    slides = validate_document(input_file(root, "deck.html"), expect_slides)["slide_count"]
    review = reviewed_inputs(root, slides, start=(evidence or []) if start else None).review
    if start:
        # Somebody may save a verdict the moment the record appears. So it is written elsewhere and then given its name.
        with tempfile.TemporaryDirectory(prefix=".review-", dir=path.parent) as folder:
            record = Path(folder, path.name)
            record.write_text(json.dumps(review, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
            try:
                os.link(record, path)
            except FileExistsError:
                raise
            except OSError as error:
                raise OSError(f"this disk can't create the record in one step ({error.strerror}): copy the deck folder to another one") from error
    return {"ok": True, "status": "started" if start else "verified", "review": str(path), "slides": slides}


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("deck_dir", type=Path)
    parser.add_argument("--start", action="store_true", help="write a new record of the files you are about to look at")
    parser.add_argument("--evidence", action="append", metavar="proof/FILE", help="with --start, one more file the review rests on")
    parser.add_argument("--expect-slides", type=int)
    args = parser.parse_args()
    try:
        result = review_deck(args.deck_dir, start=args.start, evidence=args.evidence, expect_slides=args.expect_slides)
    except (OSError, ValueError, RecursionError) as error:
        print(json.dumps({"ok": False, "error": str(error)}))
        return 1
    print(json.dumps(result))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
