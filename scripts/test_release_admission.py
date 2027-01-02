"""Offline synthetic admission contracts, never visual-quality acceptance."""
from __future__ import annotations

import base64
import hashlib
import io
import json
import os
import shutil
import subprocess
import sys
import tempfile
import unittest
import zipfile
from contextlib import contextmanager
from pathlib import Path
from unittest.mock import patch

ROOT = Path(__file__).resolve().parents[1]
SCRIPTS = ROOT / "skills/deck-studio/scripts"
sys.path.insert(0, str(ROOT / "scripts"))
sys.path.insert(0, str(SCRIPTS))
import release_admission as admission
import review_deck
import pptx_inspection


def write_json(path, value):
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(value, indent=2) + "\n", encoding="utf-8")


def row(root, name):
    path = root / name
    return {"path": name, "sha256": hashlib.sha256(path.read_bytes()).hexdigest(), "bytes": path.stat().st_size}


WORDS = {"reviewer": "Synthetic test fixture", "verdict": "accepted",
         "inspected": ["html", "pdf", "pptx"],
         "look": "Synthetic mechanics only; no visual acceptance is claimed.",
         "hardest_slide": "Slide 1: a synthetic fixture, not a visual test.",
         "tradeoff": "Exercises identity, not rendering.", "unchecked": "Appearance."}


def synthetic_review(root, *, linked=(), **fields):
    review = {**WORDS, **fields, "schema_version": 3}
    review["sha256"] = {name: admission.digest(root / name) for name in (*admission.REPORTS, *review.get("evidence", []), *linked)}
    write_json(root / admission.REVIEW, review)


def fixture(path, *, count=1, target=None, external=False):
    """Minimum package for the offline ZIP, proof and gateway contracts."""
    p, a, r, rel = (pptx_inspection.NS[key] for key in ("p", "a", "r", "rel"))
    ids, links = [], []
    parts = {
        "[Content_Types].xml": '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"/>',
        "_rels/.rels": f'<Relationships xmlns="{rel}"><Relationship Id="root" Type="{r}/officeDocument" Target="ppt/presentation.xml"/></Relationships>',
    }
    for i in range(1, count + 1):
        ids.append(f'<p:sldId id="{255+i}" r:id="rId{i}"/>')
        part = f"slides/slide{i}.xml"
        links.append(f'<Relationship Id="rId{i}" Type="{r}/slide" Target="{target or part}"/>')
        parts["ppt/" + part] = (f'<p:sld xmlns:p="{p}" xmlns:a="{a}"><p:cSld><p:spTree><p:sp>'
                                '<p:nvSpPr><p:cNvPr id="2" name="Synthetic text"/></p:nvSpPr><p:txBody>'
                                '<a:p><a:r><a:rPr><a:latin typeface="Arial"/></a:rPr>'
                                f'<a:t>Synthetic native fixture {i}</a:t></a:r></a:p></p:txBody>'
                                '</p:sp></p:spTree></p:cSld></p:sld>')
    parts["ppt/presentation.xml"] = (f'<p:presentation xmlns:p="{p}" xmlns:r="{r}"><p:sldIdLst>{"".join(ids)}</p:sldIdLst>'
                                      '<p:sldSz cx="12192000" cy="6858000"/></p:presentation>')
    parts["ppt/_rels/presentation.xml.rels"] = f'<Relationships xmlns="{rel}">{"".join(links)}</Relationships>'
    if external:
        parts["ppt/slides/_rels/slide1.xml.rels"] = f'<Relationships xmlns="{rel}"><Relationship Id="image" Type="{r}/image" Target="https://example.invalid/image.png" TargetMode="External"/></Relationships>'
    path.write_bytes(office_zip(parts))


def office_zip(parts):
    output = io.BytesIO()
    with zipfile.ZipFile(output, "w") as archive:
        for name, data in sorted(parts.items()):
            archive.writestr(zipfile.ZipInfo(name), data, compress_type=zipfile.ZIP_DEFLATED)
    return output.getvalue()


def synthetic_workbook(overrides: dict | None = None) -> bytes:
    """A small chart-data workbook for nested package and privacy contracts."""
    spreadsheet = "http://schemas.openxmlformats.org/spreadsheetml/2006/main"
    relationship = "http://schemas.openxmlformats.org/officeDocument/2006/relationships"
    parts = {
        "[Content_Types].xml": '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="xml" ContentType="application/xml"/><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/></Types>',
        "_rels/.rels": f'<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="{relationship}/officeDocument" Target="xl/workbook.xml"/></Relationships>',
        "xl/workbook.xml": f'<workbook xmlns="{spreadsheet}" xmlns:r="{relationship}"><sheets><sheet name="Chart data" sheetId="1" r:id="rId1"/></sheets></workbook>',
        "xl/_rels/workbook.xml.rels": f'<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="{relationship}/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="{relationship}/sharedStrings" Target="sharedStrings.xml"/></Relationships>',
        "xl/worksheets/sheet1.xml": f'<worksheet xmlns="{spreadsheet}"><sheetData><row r="1"><c r="A1" t="s"><v>0</v></c></row></sheetData></worksheet>',
        "xl/sharedStrings.xml": f'<sst xmlns="{spreadsheet}" count="1" uniqueCount="1"><si><t>Safe chart label</t></si></sst>',
        "docProps/core.xml": '<coreProperties xmlns="http://schemas.openxmlformats.org/package/2006/metadata/core-properties"><title>Synthetic chart workbook</title></coreProperties>',
    }
    parts.update(overrides or {})
    return office_zip(parts)


def native_evidence(root, count):
    """The PowerPoint, its pictures and its report. Synthetic, not a render."""
    PNG = base64.b64decode("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScLbtAAAAABJRU5ErkJggg==")
    fixture(root / "deck.pptx", count=count)
    (root / "proof/pptx").mkdir(parents=True, exist_ok=True)
    slides = []
    for i in range(1, count + 1):
        name = f"proof/pptx/slide-{i:02d}.png"
        (root / name).write_bytes(PNG)
        slides.append({"slide": i, "screenshot": row(root, name), "width": 1, "height": 1})
    artifact = row(root, "deck.pptx")
    report = {"schema_version": 1, "kind": "native-pptx", "synthetic": True, "ok": True, "errors": [],
              "source": {"files": [artifact], "external_resources": []}, "artifact": artifact,
              "slideCount": count, "native": pptx_inspection.inspect_pptx(root / "deck.pptx", count),
              "renderer": {"name": "LibreOffice", "version": "synthetic fixture, not executed", "dpi": 1}, "slides": slides}
    write_json(root / admission.NATIVE_PPTX["report"], report)


def add_native_pptx(root, manifest, *, historical=False):
    """Complete a release with its PowerPoint: reviewed apart from HTML and PDF in a historical one, together today."""
    count = manifest["slide_count"]
    native_evidence(root, count)
    contract = admission.HISTORICAL_PPTX if historical else admission.NATIVE_PPTX
    if historical:
        write_json(root / contract["review"], {"schema_version": 1, "kind": "native-pptx-review", "synthetic": True,
                  "report": row(root, contract["report"]), "verdict": "accepted", "reviewer": "Synthetic fixture",
                  "reviewedSlides": list(range(1, count + 1)), "notes": WORDS["look"]})
    else:
        synthetic_review(root)
    manifest["pptx"] = dict(contract)
    manifest["artifacts"] = [row(root, path.relative_to(root).as_posix()) for path in sorted(root.rglob("*"))
                             if path.is_file() and path.name != "deck-manifest.json"]
    write_json(root / "deck-manifest.json", manifest)
    return manifest


def make_release(root: Path, *, native: bool = True, historical: bool = False) -> dict:
    """Complete but synthetic bundle for testing mechanics, not acceptance."""
    root.mkdir(parents=True, exist_ok=True)
    (root / "deck.html").write_text('''<!doctype html><html><head><meta charset="utf-8"><title>Synthetic admission</title>
<style>.deck-stage{width:1920px;height:1080px}</style></head>
<body data-web-slides-studio><div class="deck-viewport"><main class="deck-stage">
<section class="slide active"><h1>Synthetic contract fixture</h1></section></main></div>
<script>window.WebSlidesStudio = {};</script></body></html>''', encoding="utf-8")
    (root / "deck.pdf").write_bytes(b"%PDF-1.7\n% synthetic identity fixture, not renderer output\n%%EOF\n")
    proof = root / "proof"
    (proof / "screenshots").mkdir(parents=True)
    (proof / "screenshots/desktop-slide-01.png").write_bytes(b"\x89PNG\r\n\x1a\nsynthetic image identity")
    (proof / "contact-sheet.html").write_text("<html><body>Synthetic screenshot fixture</body></html>\n")
    source = {"files": [row(root, "deck.html")], "external_resources": []}
    report = {"schema_version": 3, "ok": True, "errors": [], "deck": "deck.html", "source": source,
              "proof_files": [row(proof, name) for name in ("screenshots/desktop-slide-01.png", "contact-sheet.html")],
              "viewports": [{"name": "desktop", "slideCount": 1, "slides": [
                  {"index": 1, "ok": True, "screenshot": "screenshots/desktop-slide-01.png"}]}]}
    pdf = {"schema_version": 2, "ok": True, "errors": [], "pdf": "deck.pdf", "source": source,
           "slideCount": 1, "pageCount": 1, "artifact": row(root, "deck.pdf")}
    report["delivery_profile"] = pdf["delivery_profile"] = admission.library_delivery_profile()
    write_json(proof / "report.json", report)
    write_json(proof / "pdf-report.json", pdf)
    if historical or not native:
        review = {"schema_version": 2, "render_report_sha256": admission.digest(proof / "report.json"),
                  "artifact": "deck.html", "status": "pass", "inspected_by": "agent", "slides_inspected": "all",
                  "inspected_viewports": ["desktop"], "evidence": ["proof/screenshots/desktop-slide-01.png"], "failures": []}
        review.update({key: "pass" for key in admission.PASS_FIELDS})
        review.update({key: "Synthetic mechanics fixture; no visual acceptance claimed." for key in admission.REQUIRED_TEXT_FIELDS})
        write_json(proof / "visual-review.json", review)
    manifest = {"schema_version": 3, "deck_id": "fixture", "release_id": "r1", "slide_count": 1,
                "title": "Synthetic admission", "audience": "test", "desired_action": "test", "visibility": "unassigned",
                "source": {"generator": "deck-studio", "decks_commit": "0" * 40},
                "proof": {key: "pass" for key in ("validate_deck", "rendered_qa", "path_leak_scan", "visual_acceptance", "content_fidelity", "pdf_export")}}
    manifest["source"]["brief_sha256"] = hashlib.sha256(b"Synthetic admission\ntest\ntest\n").hexdigest()
    manifest["artifacts"] = [row(root, path.relative_to(root).as_posix()) for path in sorted(root.rglob("*")) if path.is_file()]
    write_json(root / "deck-manifest.json", manifest)
    return add_native_pptx(root, manifest, historical=historical) if native else manifest


class ReviewCommandTests(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory(prefix="decks-review-")
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name) / "deck"
        make_release(self.root)
        (self.root / "deck-manifest.json").unlink()
        self.review = self.root / admission.REVIEW
        self.review.unlink()
        self.extra = self.root / "proof/navigation.log"
        self.extra.write_text("Synthetic keyboard check")

    def command(self, *args, ok=True):
        result = subprocess.run([sys.executable, "-B", SCRIPTS / "review_deck.py", self.root, *args],
                                cwd="/", capture_output=True, text=True)
        self.assertEqual(result.returncode, 0 if ok else 1, result.stdout + result.stderr)
        self.assertEqual(result.stderr, "")
        receipt = json.loads(result.stdout)
        self.assertIs(receipt["ok"], ok)
        return receipt

    def start(self):
        return self.command("--start", "--evidence", "proof/navigation.log")

    def fill_in(self, **words):
        """What the reviewer does by hand: the words, and nothing else in the record."""
        write_json(self.review, {**json.loads(self.review.read_bytes()), **WORDS, **words})

    def link_appendix(self):
        """A page the deck links to, which neither capture loaded."""
        appendix = self.root / "appendix.html"
        appendix.write_text("<p>Reviewed appendix</p>")
        html = self.root / "deck.html"
        html.write_text(html.read_text().replace("</section>", '<a href="appendix.html">More</a></section>'))
        for name in ("proof/report.json", "proof/pdf-report.json"):
            path = self.root / name
            report = json.loads(path.read_bytes())
            report["source"]["files"] = [row(self.root, "deck.html")]
            write_json(path, report)
        return appendix

    def test_a_started_record_names_every_file_and_waits_for_the_reviewers_words(self):
        appendix = self.link_appendix()
        self.assertEqual(self.command("--start", "--evidence", "proof/navigation.log", "--expect-slides", "1")["status"], "started")
        names = (*admission.REPORTS, "proof/navigation.log", "appendix.html")
        record = json.loads(self.review.read_bytes())
        self.assertEqual(record, {**dict.fromkeys(WORDS, ""), "inspected": [], "schema_version": 3, "evidence": ["proof/navigation.log"],
                                  "sha256": {name: admission.digest(self.root / name) for name in names}})
        self.assertIn("must accept", self.command(ok=False)["error"])
        self.fill_in(tradeoff="")
        self.assertIn("'tradeoff' must be", self.command(ok=False)["error"])
        self.fill_in()
        filled = self.review.read_bytes()
        self.assertEqual(self.command("--expect-slides", "1")["status"], "verified")
        self.assertEqual(self.review.read_bytes(), filled, "looking whether it holds writes nothing")
        for name in names:
            path = self.root / name
            original = path.read_bytes()
            path.write_bytes(original + b"\n")
            with self.subTest(name=name):
                self.assertIn(f"stale visual review: {name} changed", self.command(ok=False)["error"])
            path.write_bytes(original)
        appendix.unlink()
        self.assertIn("appendix.html", self.command(ok=False)["error"])

    def test_the_files_count_not_their_dates(self):
        appendix = self.link_appendix()
        older = self.root.parent / "older.html"
        older.write_text("<p>An appendix nobody reviewed</p>")
        os.utime(older, (1, 1))
        self.start()
        self.fill_in()
        for name in (*admission.REPORTS, "proof/navigation.log", "appendix.html"):
            os.utime(self.root / name, (4_000_000_000, 4_000_000_000))
        self.command()
        older.replace(appendix)
        self.assertIn("stale visual review: appendix.html changed", self.command(ok=False)["error"])

    def test_no_verdict_is_ever_written_over(self):
        self.start()
        self.fill_in(verdict="rejected")
        rejected = self.review.read_bytes()
        self.assertIn("its verdict is 'rejected'", self.command(ok=False)["error"])
        self.assertIn("is there already", self.command("--start", ok=False)["error"])
        self.review.unlink()
        def reject(*args, **kwargs):
            result = admission.reviewed_inputs(*args, **kwargs)
            self.review.write_bytes(rejected)
            return result
        with patch.object(review_deck, "reviewed_inputs", side_effect=reject), self.assertRaises(FileExistsError):
            review_deck.review_deck(self.root, start=True)
        self.assertEqual(self.review.read_bytes(), rejected)
        self.review.unlink()
        # Nor one that is saved the moment the record appears: it is complete by then, and nothing writes to it again.
        name_it = os.link
        def reject_at_once(source, target):
            self.assertFalse(self.review.exists())
            name_it(source, target)
            write_json(self.review, {**json.loads(self.review.read_bytes()), **WORDS, "verdict": "rejected"})
        with patch.object(review_deck.os, "link", side_effect=reject_at_once) as link:
            review_deck.review_deck(self.root, start=True)
        link.assert_called_once()
        self.assertEqual(json.loads(self.review.read_bytes())["verdict"], "rejected")
        self.assertIn("its verdict is 'rejected'", self.command(ok=False)["error"])
        self.assertEqual(list(self.review.parent.glob(".review-*")), [])
        self.review.unlink()
        with patch.object(review_deck.os, "link", side_effect=OSError(45, "Operation not supported")), self.assertRaisesRegex(OSError, "copy the deck folder"):
            review_deck.review_deck(self.root, start=True)
        self.assertEqual([self.review.exists(), list(self.review.parent.glob(".review-*"))], [False, []])
        self.review.symlink_to("elsewhere.json")
        self.assertIn("is there already", self.command("--start", ok=False)["error"])
        self.assertFalse((self.root / "proof/elsewhere.json").exists())

    def test_a_record_written_without_starting_it_is_refused(self):
        write_json(self.review, WORDS)
        self.assertIn("names no files", self.command(ok=False)["error"])

    def test_refuses_to_start_in_a_release(self):
        write_json(self.root / "deck-manifest.json", {})
        self.assertIn("not in a release", self.command("--start", ok=False)["error"])
        self.assertFalse(self.review.exists())

    def test_failed_or_incomplete_captures_start_no_review(self):
        for name, changes in (("proof/report.json", {"ok": False}), ("proof/pdf-report.json", {"pageCount": 2}),
                              ("proof/pptx-report.json", {"slides": []})):
            path = self.root / name
            before = path.read_bytes()
            write_json(path, {**json.loads(before), **changes})
            with self.subTest(name=name):
                self.command("--start", ok=False)
            path.write_bytes(before)
        self.command("--start", "--expect-slides", "2", ok=False)
        for evidence in ("proof/missing.log", "deck.html", "proof/report.json"):
            with self.subTest(evidence=evidence):
                self.command("--start", "--evidence", evidence, ok=False)
        self.extra.write_text("DECKS_MANAGEMENT_TOKEN")
        self.command("--start", "--evidence", "proof/navigation.log", ok=False)
        self.assertFalse(self.review.exists())
        self.command("--evidence", "proof/navigation.log", ok=False)


class ReleaseAdmissionTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory(prefix="decks-admission-")
        self.addCleanup(self.tmp.cleanup)
        self.root = Path(self.tmp.name) / "release"
        self.manifest = make_release(self.root)

    def rewrite_manifest(self):
        write_json(self.root / "deck-manifest.json", self.manifest)

    def rehash(self, name):
        self.manifest["artifacts"] = [item for item in self.manifest["artifacts"] if item["path"] != name]
        self.manifest["artifacts"].append(row(self.root, name))
        self.rewrite_manifest()

    def modify_json(self, name, change):
        path = self.root / name
        value = json.loads(path.read_text())
        change(value)
        write_json(path, value)
        self.rehash(name)
        if name in admission.REPORTS:
            review = json.loads((self.root / admission.REVIEW).read_text())
            if review["schema_version"] == 3:
                review["sha256"][name] = admission.digest(path)
            elif name == "proof/report.json":
                review["render_report_sha256"] = admission.digest(path)
            write_json(self.root / admission.REVIEW, review)
            self.rehash(admission.REVIEW)

    @contextmanager
    def rebound(self, name, change):
        paths = {self.root / name, self.root / "proof/visual-review.json", self.root / "deck-manifest.json"}
        originals = {path: path.read_bytes() for path in paths}
        try:
            self.modify_json(name, change)
            yield
        finally:
            for path, data in originals.items():
                path.write_bytes(data)
            self.manifest = json.loads(originals[self.root / "deck-manifest.json"])

    def native_parts(self, original: bytes, replacements: dict):
        with zipfile.ZipFile(io.BytesIO(original)) as source, zipfile.ZipFile(self.root / "deck.pptx", "w") as target:
            for info in source.infolist():
                if info.filename not in replacements:
                    target.writestr(info, source.read(info.filename))
            for name, data in replacements.items():
                target.writestr(name, data)
        self.rehash("deck.pptx")
        report = json.loads((self.root / "proof/pptx-report.json").read_text())
        report["source"]["files"] = [row(self.root, "deck.pptx")]
        report["artifact"] = row(self.root, "deck.pptx")
        report["native"] = pptx_inspection.inspect_pptx(self.root / "deck.pptx", self.manifest["slide_count"])
        self.modify_json("proof/pptx-report.json", lambda value: value.update(report))

    def test_complete_bundle_admitted_without_browser_or_git(self):
        result = admission.admit_release(self.root, deck_id="fixture", release_id="r1")
        self.assertEqual(result["manifest_sha256"], admission.digest(self.root / "deck-manifest.json"))
        self.assertEqual(result["delivery_profile"], admission.library_delivery_profile())

    def test_manifest_replaced_during_validation_does_not_get_a_receipt(self):
        validate = admission.validate_document
        def replace_manifest(path, slides):
            write_json(self.root / "deck-manifest.json", {**self.manifest, "release_id": "changed"})
            return validate(path, slides)
        with patch.object(admission, "validate_document", side_effect=replace_manifest):
            with self.assertRaisesRegex(admission.AdmissionError, "manifest changed during admission"):
                admission.admit_release(self.root)

    def test_html_pdf_only_is_historical_consistency_not_new_publication(self):
        historical = Path(self.tmp.name) / "historical"
        historical_manifest = make_release(historical, native=False)
        before = {path.relative_to(historical): path.read_bytes() for path in historical.rglob("*") if path.is_file()}
        admission.validate_manifest(historical, historical_manifest, allow_historical=True)
        with self.assertRaises(admission.AdmissionError) as raised:
            admission.admit_release(historical)
        self.assertEqual(raised.exception.code, "missing_deliverable")
        self.assertEqual(before, {path.relative_to(historical): path.read_bytes() for path in historical.rglob("*") if path.is_file()})

    def test_native_companion_is_structurally_inspected_and_fully_byte_bound(self):
        report = json.loads((self.root / "proof/pptx-report.json").read_text())
        self.assertEqual(report["native"]["totals"]["textShapes"], 1)
        self.assertEqual(admission.native_pptx_artifacts(self.root, report, 1), {
            "deck.pptx", "proof/pptx/slide-01.png"})

    def test_native_partial_or_undeclared_companion_is_rejected(self):
        for name in (*admission.NATIVE_PPTX.values(), "proof/pptx/slide-01.png"):
            path = self.root / name
            saved = path.read_bytes()
            path.unlink()
            self.manifest["artifacts"] = [item for item in self.manifest["artifacts"] if item["path"] != name]
            self.rewrite_manifest()
            with self.subTest(name=name), self.assertRaises(admission.AdmissionError):
                admission.admit_release(self.root)
            path.write_bytes(saved)
            self.rehash(name)
        for contract in (None, {}, {**admission.NATIVE_PPTX, "artifact": "other.pptx"}, {**admission.NATIVE_PPTX, "extra": True}):
            if contract is None:
                self.manifest.pop("pptx", None)
            else:
                self.manifest["pptx"] = contract
            self.rewrite_manifest()
            with self.subTest(contract=contract), self.assertRaises(admission.AdmissionError):
                admission.admit_release(self.root)

    def test_native_artifact_and_screenshot_changes_fail_after_manifest_rehash(self):
        for name in ("deck.pptx", "proof/pptx/slide-01.png"):
            path = self.root / name
            saved = path.read_bytes()
            path.write_bytes(saved + b"changed")
            self.rehash(name)
            with self.subTest(name=name), self.assertRaises(admission.AdmissionError):
                admission.admit_release(self.root)
            path.write_bytes(saved)
            self.rehash(name)

    def test_native_report_checks_survive_rebound_review_and_manifest(self):
        cases = {
            "failed render": lambda report: report.update(ok=False),
            "render errors": lambda report: report.update(errors=["Synthetic failure"]),
            "slide count": lambda report: report.update(slideCount=2),
            "changed inspection": lambda report: report["native"]["totals"].update(textShapes=2),
            "missing renderer": lambda report: report.pop("renderer"),
            "wrong renderer": lambda report: report["renderer"].update(name="not LibreOffice"),
            "boolean DPI": lambda report: report["renderer"].update(dpi=True),
            "incomplete slides": lambda report: report.update(slides=[]),
            "unordered slide": lambda report: report["slides"][0].update(slide=2),
            "changed dimensions": lambda report: report["slides"][0].update(width=2),
            "source not only PPTX": lambda report: report["source"]["files"].append(row(self.root, "deck.html")),
            "wrong artifact": lambda report: report.update(artifact=row(self.root, "deck.pdf")),
            "private report": lambda report: report.update(notes="/Users/private/author"),
        }
        for name, change in cases.items():
            with self.subTest(name=name), self.rebound("proof/pptx-report.json", change):
                with self.assertRaises(admission.AdmissionError):
                    admission.admit_release(self.root)

    def test_review_requires_acceptance_and_all_the_reviewers_words(self):
        for field in WORDS:
            for value in (" ", None, 1, []):
                with self.subTest(field=field, value=value), self.rebound(admission.REVIEW, lambda r: r.update({field: value})):
                    with self.assertRaises(admission.AdmissionError):
                        admission.admit_release(self.root)

    def test_review_requires_explicit_inspection_of_every_format(self):
        for formats in (["html", "pdf"], ["pdf", "pptx"], ["html", "pptx"], ["html", "pdf", "pdf"],
                        ["html", "pdf", "pptx", "other"], ["html", {}, "pptx"]):
            with self.subTest(formats=formats), self.rebound(admission.REVIEW, lambda r: r.update(inspected=formats)):
                with self.assertRaisesRegex(admission.AdmissionError, "inspected"):
                    admission.admit_release(self.root)

    def test_rehashing_the_manifest_cannot_rebind_any_reviewed_report(self):
        for name in admission.REPORTS:
            path = self.root / name
            original = path.read_bytes()
            path.write_bytes(original + b"\n")
            self.rehash(name)
            with self.subTest(name=name), self.assertRaisesRegex(admission.AdmissionError, "stale visual review"):
                admission.admit_release(self.root)
            path.write_bytes(original)
            self.rehash(name)
            self.assertTrue(admission.admit_release(self.root)["ok"])

    def test_native_publication_policy_scans_parsed_xml_text_attributes_and_comments(self):
        original = (self.root / "deck.pptx").read_bytes()
        transforms = {
            "escaped text": lambda text: text.replace("Synthetic native fixture 1", "&#47;Users&#47;private"),
            "escaped attribute": lambda text: text.replace('name="Synthetic text"', 'name="file:&#47;&#47;private"'),
            "XML comment": lambda text: text.replace("</p:sld>", "<!-- /Users/private --></p:sld>"),
            "path in two pieces": lambda text: text.replace("Synthetic native fixture 1", "See /Us</a:t></a:r><a:r><a:t>ers/private"),
            "secret variable name": lambda text: text.replace("Synthetic native fixture 1", "OPENAI_API_KEY"),
            "UTF16 XML": lambda text: text.replace("Synthetic native fixture 1", "/Users/private").encode("utf-16"),
        }
        for name, transform in transforms.items():
            with zipfile.ZipFile(io.BytesIO(original)) as source, zipfile.ZipFile(self.root / "deck.pptx", "w") as target:
                for info in source.infolist():
                    data = source.read(info.filename)
                    if info.filename == "ppt/slides/slide1.xml":
                        data = transform(data.decode("utf-8"))
                    target.writestr(info, data)
            self.rehash("deck.pptx")
            report = json.loads((self.root / "proof/pptx-report.json").read_text())
            report["source"]["files"] = [row(self.root, "deck.pptx")]
            report["artifact"] = row(self.root, "deck.pptx")
            self.modify_json("proof/pptx-report.json", lambda value: value.update(report))
            with self.subTest(name=name), self.assertRaises(admission.AdmissionError) as raised:
                admission.admit_release(self.root)
            self.assertEqual(raised.exception.code, "unsafe_content")

    def test_embedded_chart_workbook_text_and_metadata_cannot_bypass_publication_policy(self):
        original = (self.root / "deck.pptx").read_bytes()
        name = "ppt/embeddings/Microsoft_Excel_Worksheet1.xlsx"
        self.native_parts(original, {name: synthetic_workbook()})
        self.assertTrue(admission.admit_release(self.root)["ok"])
        cases = {
            "hidden workbook string": {"xl/sharedStrings.xml": '<sst><si><t>&#47;Users&#47;private/source.csv</t></si></sst>'},
            "workbook metadata": {"docProps/core.xml": '<core><source>file://private/source.csv</source></core>'},
            "workbook attribute": {"xl/workbook.xml": '<workbook source="OPENAI_API_KEY"/>'},
            "workbook comment": {"docProps/core.xml": '<core><!-- /Users/private/source.csv --></core>'},
            "UTF16 workbook string": {"xl/sharedStrings.xml": '<sst><si><t>/Users/private/source.csv</t></si></sst>'.encode("utf-16")},
        }
        for label, parts in cases.items():
            self.native_parts(original, {name: synthetic_workbook(parts)})
            with self.subTest(label=label), self.assertRaises(admission.AdmissionError) as raised:
                admission.admit_release(self.root)
            self.assertEqual(raised.exception.code, "unsafe_content")

    def test_embedded_workbook_expansion_and_unsafe_archives_fail_closed(self):
        original = (self.root / "deck.pptx").read_bytes()
        name = "ppt/embeddings/chart.xlsx"
        for label, parts in {
            "unsafe nested member": {"../private.xml": "<root/>"},
            "nested workbook": {"xl/embeddings/inner.xlsx": synthetic_workbook()},
            "opaque workbook payload": {"xl/embeddings/source.bin": b"private payload"},
            "XML entity declaration": {"xl/sharedStrings.xml": '<!DOCTYPE sst [<!ENTITY source "safe">]><sst>&source;</sst>'},
        }.items():
            self.native_parts(original, {name: synthetic_workbook(parts)})
            with self.subTest(label=label), self.assertRaises(admission.AdmissionError):
                admission.admit_release(self.root)
        self.native_parts(original, {"ppt/embeddings/source.bin": b"opaque unsupported payload"})
        with self.assertRaisesRegex(admission.AdmissionError, "opaque embedded payloads"):
            admission.admit_release(self.root)
        workbook = synthetic_workbook({"xl/sharedStrings.xml": "<sst>" + "x" * 20000 + "</sst>"})
        self.native_parts(original, {name: workbook})
        with patch.object(pptx_inspection, "MAX_PART", 4096), self.assertRaisesRegex(admission.AdmissionError, "oversized"):
            admission.admit_release(self.root)
        with zipfile.ZipFile(self.root / "deck.pptx") as outer, zipfile.ZipFile(io.BytesIO(workbook)) as inner:
            entries = len(outer.infolist()) + len(inner.infolist())
            expanded = sum(info.file_size for info in (*outer.infolist(), *inner.infolist()))
        for key, limit in (("MAX_ENTRIES", entries - 1), ("MAX_EXPANDED", expanded - 1)):
            with self.subTest(limit=key), patch.object(pptx_inspection, key, limit), self.assertRaisesRegex(admission.AdmissionError, "cumulative"):
                admission.admit_release(self.root)

    def test_authored_native_link_requires_the_native_companion(self):
        self.root = Path(self.tmp.name) / "linked-without-native"
        self.manifest = make_release(self.root, native=False)
        path = self.root / "deck.html"
        path.write_text(path.read_text().replace("</section>", '<a href="deck.pptx">PowerPoint</a></section>'))
        self.rehash("deck.html")
        for report in ("proof/report.json", "proof/pdf-report.json"):
            self.modify_json(report, lambda value: value["source"].update(files=[row(self.root, "deck.html")]))
        with self.assertRaisesRegex(ValueError, "deck.html needs deck.pptx"):
            admission.validate_manifest(self.root, self.manifest, allow_historical=True)
        with self.assertRaisesRegex(admission.AdmissionError, "new publication requires HTML, PDF and native editable PPTX"):
            admission.admit_release(self.root)
        add_native_pptx(self.root, self.manifest)
        self.assertTrue(admission.admit_release(self.root)["ok"])

    def test_arbitrary_pptx_asset_and_false_empty_declaration_are_rejected(self):
        self.root = Path(self.tmp.name) / "arbitrary-native"
        self.manifest = make_release(self.root, native=False)
        (self.root / "other.pptx").write_bytes(b"not an admitted companion")
        self.rehash("other.pptx")
        with self.assertRaisesRegex(admission.AdmissionError, "declared native deck.pptx"):
            admission.admit_release(self.root)
        (self.root / "other.pptx").unlink()
        self.manifest["artifacts"] = [item for item in self.manifest["artifacts"] if item["path"] != "other.pptx"]
        self.manifest["pptx"] = dict(admission.NATIVE_PPTX)
        self.rewrite_manifest()
        with self.assertRaisesRegex(admission.AdmissionError, "declared but incomplete"):
            admission.admit_release(self.root)

    def test_native_standalone_import_closure_and_missing_inspector_fail_closed(self):
        package = Path(self.tmp.name) / "native-isolated"
        package.mkdir()
        names = ("release_admission.py", "proof_identity.py", "validate_deck.py", "delivery_profile.mjs")
        for name in names:
            shutil.copy2(SCRIPTS / name, package / name)
        args = [sys.executable, "-B", "-E", "-s", str(package / "release_admission.py"), str(self.root)]
        result = subprocess.run(args, cwd="/", env={"PATH": os.environ["PATH"]}, capture_output=True, text=True)
        self.assertEqual(result.returncode, 1)
        self.assertEqual(json.loads(result.stdout)["code"], "validator_unavailable")
        self.assertEqual(result.stderr, "")
        shutil.copy2(SCRIPTS / "pptx_inspection.py", package / "pptx_inspection.py")
        result = subprocess.run(args, cwd="/", env={"PATH": os.environ["PATH"]}, capture_output=True, text=True)
        self.assertEqual(result.returncode, 0, result.stdout + result.stderr)
        self.assertTrue(json.loads(result.stdout)["ok"])
        self.assertEqual(result.stderr, "")

    def test_required_release_metadata_missing_empty_or_wrong_type_fails(self):
        for field in ("title", "audience", "desired_action", "visibility"):
            original = self.manifest[field]
            for value in (None, "", " \t\n", 1, [], {}):
                if value is None:
                    self.manifest.pop(field, None)
                else:
                    self.manifest[field] = value
                self.rewrite_manifest()
                with self.subTest(field=field, value=value), self.assertRaisesRegex(admission.AdmissionError, f"manifest {field} must be a non-empty string"):
                    admission.admit_release(self.root)
            self.manifest[field] = original

    def test_v3_source_lineage_fields_required_and_byte_bound(self):
        original = dict(self.manifest["source"])
        for source in (None, "", [], {},
                       {key: value for key, value in original.items() if key != "generator"},
                       {key: value for key, value in original.items() if key != "decks_commit"},
                       {key: value for key, value in original.items() if key != "brief_sha256"},
                       {**original, "generator": "another-producer"},
                       {**original, "decks_commit": "not-a-commit"},
                       {**original, "decks_commit": True},
                       {**original, "brief_sha256": "0" * 64},
                       {**original, "brief_sha256": True}):
            if source is None:
                self.manifest.pop("source", None)
            else:
                self.manifest["source"] = source
            self.rewrite_manifest()
            with self.subTest(source=source), self.assertRaisesRegex(admission.AdmissionError, "manifest source"):
                admission.admit_release(self.root)
        self.manifest["source"] = original
        for field in ("title", "audience", "desired_action"):
            previous = self.manifest[field]
            self.manifest[field] = "changed"
            self.rewrite_manifest()
            with self.subTest(field=field), self.assertRaisesRegex(admission.AdmissionError, "source.brief_sha256"):
                admission.admit_release(self.root)
            self.manifest[field] = previous

    def test_v3_visibility_cannot_claim_policy_access(self):
        self.manifest["visibility"] = "public"
        self.rewrite_manifest()
        with self.assertRaisesRegex(admission.AdmissionError, "audience access belongs to policy"):
            admission.admit_release(self.root)

    def test_metadata_preserves_additional_lineage_and_does_not_require_timestamp(self):
        self.manifest["source"].update(decks_commit="1" * 64, additional_lineage="retained")
        self.rewrite_manifest()
        self.assertTrue(admission.admit_release(self.root)["ok"])

    def test_missing_canonical_dependency_fails_json_closed(self):
        package = Path(self.tmp.name) / "incomplete-package"
        package.mkdir()
        shutil.copy2(SCRIPTS / "release_admission.py", package / "release_admission.py")
        result = subprocess.run([sys.executable, str(package / "release_admission.py"), str(self.root)],
                                cwd="/", env={"PATH": os.environ["PATH"]}, capture_output=True, text=True)
        self.assertNotEqual(result.returncode, 0)
        self.assertEqual(json.loads(result.stdout)["code"], "validator_unavailable")
        self.assertEqual(result.stderr, "")

    def test_views_sharing_a_screenshot_stay_selectable_and_an_old_profile_only_readable(self):
        self.root = Path(self.tmp.name) / "old-native"
        self.manifest = make_release(self.root, historical=True)
        self.modify_json("proof/report.json", lambda report: report["viewports"].append(
            {**report["viewports"][0], "name": "phone"}))
        self.modify_json("proof/visual-review.json", lambda review: review["inspected_viewports"].append("phone"))
        self.assertTrue(admission.admit_release(self.root)["ok"])
        for name in ("proof/report.json", "proof/pdf-report.json"):
            self.modify_json(name, lambda value: value.pop("delivery_profile"))
        admission.validate_manifest(self.root, self.manifest, allow_historical=True)
        with self.assertRaises(admission.AdmissionError) as raised:
            admission.admit_release(self.root)
        self.assertEqual(raised.exception.code, "delivery_profile_mismatch")
        for change in (lambda r: r.update(reviewedSlides=[]), lambda r: r.update(verdict="rejected"),
                       lambda r: r["report"].update(sha256="0" * 64)):
            with self.rebound("proof/pptx-visual-review.json", change):
                with self.assertRaises(ValueError):
                    admission.validate_manifest(self.root, self.manifest, allow_historical=True)

    def test_both_profiles_are_required_and_exact(self):
        for name in ("proof/report.json", "proof/pdf-report.json"):
            for change in (lambda value: value.pop("delivery_profile"), lambda value: value["delivery_profile"].update(sha256="0" * 64)):
                with self.subTest(name=name), self.rebound(name, change):
                    with self.assertRaises(admission.AdmissionError) as raised:
                        admission.admit_release(self.root)
                    self.assertEqual(raised.exception.code, "delivery_profile_mismatch")
                self.assertTrue(admission.admit_release(self.root)["ok"])

    def test_same_pixels_are_valid_but_a_reused_screenshot_path_is_not(self):
        report = self.root / "proof/report.json"
        duplicate = "screenshots/desktop-slide-02.png"
        shutil.copyfile(self.root / "proof/screenshots/desktop-slide-01.png", self.root / "proof" / duplicate)
        def two_slides(value):
            viewport = value["viewports"][0]
            viewport["slideCount"] = 2
            viewport["slides"].append({"index": 2, "ok": True, "screenshot": duplicate})
            value["proof_files"].append(row(self.root / "proof", duplicate))
        self.modify_json("proof/report.json", two_slides)
        admission.verify_render(self.root, json.loads(report.read_text()), 2)
        self.modify_json("proof/report.json", lambda value: value["viewports"][0]["slides"][0].update(screenshot=duplicate))
        with self.assertRaisesRegex(admission.AdmissionError, "distinct screenshot"):
            admission.verify_render(self.root, json.loads(report.read_text()), 2)

    def test_duplicate_artifact_and_noncanonical_paths_fail(self):
        original = list(self.manifest["artifacts"])
        for name in ("deck.html", "./deck.html", "folder/../deck.html", "/deck.html", "folder\\deck.html", ""):
            self.manifest["artifacts"] = original + [{**original[0], "path": name}]
            self.rewrite_manifest()
            with self.subTest(name=name), self.assertRaises(admission.AdmissionError):
                admission.admit_release(self.root)

    def test_size_bool_does_not_count_as_integer(self):
        self.manifest["artifacts"][0]["bytes"] = True
        self.rewrite_manifest()
        with self.assertRaises(admission.AdmissionError):
            admission.admit_release(self.root)

    def test_symlink_file_directory_and_root_fail(self):
        for target in (self.root / "deck.html", self.root / "proof"):
            saved = target.with_name(target.name + "-saved")
            target.rename(saved)
            target.symlink_to(saved.name, target_is_directory=saved.is_dir())
            with self.assertRaises(admission.AdmissionError):
                admission.admit_release(self.root)
            target.unlink()
            saved.rename(target)
        alias = self.root.with_name("alias")
        alias.symlink_to(self.root, target_is_directory=True)
        with self.assertRaises(admission.AdmissionError):
            admission.admit_release(alias)

    def test_missing_proof_flags_required_artifacts_and_identity_fail(self):
        for field in self.manifest["proof"]:
            with patch.dict(self.manifest["proof"], {field: "fail"}):
                self.rewrite_manifest()
                with self.subTest(field=field), self.assertRaises(admission.AdmissionError):
                    admission.admit_release(self.root)
        self.rewrite_manifest()
        with self.assertRaisesRegex(admission.AdmissionError, "identity mismatch"):
            admission.admit_release(self.root, deck_id="another")

    def test_required_artifacts_missing_and_false_structural_pass_fail(self):
        original = list(self.manifest["artifacts"])
        for name in ("deck.html", "deck.pdf", "proof/report.json", "proof/visual-review.json", "proof/pdf-report.json"):
            self.manifest["artifacts"] = [item for item in original if item["path"] != name]
            self.rewrite_manifest()
            with self.subTest(name=name), self.assertRaises(admission.AdmissionError):
                admission.admit_release(self.root)
        self.manifest["artifacts"] = original
        self.rewrite_manifest()
        path = self.root / "deck.html"
        path.write_text(path.read_text().replace('class="deck-viewport"', 'class="not-stage"'))
        self.rehash("deck.html")
        for report in ("proof/report.json", "proof/pdf-report.json"):
            self.modify_json(report, lambda value: value["source"].update(files=[row(self.root, "deck.html")]))
        with self.assertRaisesRegex(admission.AdmissionError, "expected exactly one .deck-viewport"):
            admission.admit_release(self.root)

    def test_missing_escaped_or_unsupported_local_review_citations_fail(self):
        (self.root / "proof/escaped.png").symlink_to("../deck.html")
        for name in ("proof/missing.png", "proof/../deck.html", "proof/escaped.png"):
            self.modify_json(admission.REVIEW, lambda value: value.update(evidence=[name]))
            with self.subTest(name=name), self.assertRaisesRegex(admission.AdmissionError, "local visual-review evidence"):
                admission.reviewed_inputs(self.root, 1)

    def test_asset_closure_and_root_relative_urls_fail(self):
        path = self.root / "deck.html"
        path.write_text(path.read_text().replace("</section>", '<img src="/root.png"></section>'))
        self.rehash("deck.html")
        for report in ("proof/report.json", "proof/pdf-report.json"):
            self.modify_json(report, lambda value: value["source"].update(files=[row(self.root, "deck.html")]))
        with self.assertRaisesRegex(admission.AdmissionError, "root-relative"):
            admission.admit_release(self.root)

    def test_invalid_pdf_counts_and_profile_race_are_controlled(self):
        self.modify_json("proof/pdf-report.json", lambda value: value.update(pageCount=True))
        with self.assertRaisesRegex(admission.AdmissionError, "page/slide count mismatch"):
            admission.admit_release(self.root)
        self.modify_json("proof/pdf-report.json", lambda value: value.update(pageCount=1))
        profile = admission.library_delivery_profile()
        with patch.object(admission, "library_delivery_profile", side_effect=[profile, profile, {**profile, "sha256": "0" * 64}]):
            with self.assertRaisesRegex(admission.AdmissionError, "changed during admission"):
                admission.admit_release(self.root)

    def test_rehashed_stale_source_pdf_screenshot_fail(self):
        for name in ("deck.html", "deck.pdf", "proof/screenshots/desktop-slide-01.png"):
            path = self.root / name
            original = path.read_bytes()
            path.write_bytes(original + b"changed")
            self.rehash(name)
            with self.subTest(name=name), self.assertRaises(admission.AdmissionError):
                admission.admit_release(self.root)
            path.write_bytes(original)
            self.rehash(name)

    def test_semantic_failed_report_cannot_be_laundered_by_rehash(self):
        for name, change in (
            ("proof/report.json", lambda r: r.update(errors=["csp_violation"])),
            ("proof/report.json", lambda r: r["viewports"][0].update(slides=[])),
            ("proof/report.json", lambda r: r["viewports"][0]["slides"][0].update(ok=False)),
            ("proof/report.json", lambda r: r["viewports"][0]["slides"][0].update(screenshot={})),
            ("proof/pdf-report.json", lambda r: r.update(errors=["request_failed"])),
            ("proof/pdf-report.json", lambda r: r.update(pageCount=2)),
            ("proof/visual-review.json", lambda r: r.update(verdict="rejected")),
            ("proof/visual-review.json", lambda r: r["sha256"].pop("proof/pdf-report.json")),
        ):
            with self.subTest(name=name, change=change), self.rebound(name, change):
                with self.assertRaises(admission.AdmissionError):
                    admission.admit_release(self.root)

    def test_local_evidence_and_unmanifested_residue_fail(self):
        extra = self.root / "proof/navigation.log"
        extra.write_text("Browser inspection passed\n")
        with self.assertRaisesRegex(admission.AdmissionError, "unmanifested"):
            admission.admit_release(self.root)
        self.rehash("proof/navigation.log")
        extra.write_text("Observed /Users/private/path\n")
        self.rehash("proof/navigation.log")
        with self.assertRaisesRegex(admission.AdmissionError, "contains /Users/"):
            admission.admit_release(self.root)

    def test_historical_is_consistency_only(self):
        self.root = Path(self.tmp.name) / "historical-v1"
        self.manifest = make_release(self.root, native=False)
        self.manifest["schema_version"] = 1
        self.manifest.pop("source")
        self.manifest["visibility"] = "historical"
        self.rewrite_manifest()
        admission.validate_manifest(self.root, self.manifest, allow_historical=True)
        self.assertIs(admission.validate_manifest_metadata(self.manifest, allow_historical=True), self.manifest)
        with self.assertRaisesRegex(admission.AdmissionError, "historical v1/v2 validation is not admission"):
            admission.admit_release(self.root)

    def test_v2_historical_report_uses_original_slide_count_spelling(self):
        root = Path(self.tmp.name) / "historical-v2"
        manifest = make_release(root, native=False)
        manifest["schema_version"] = 2
        manifest.pop("source")
        self.manifest, self.root = manifest, root
        self.modify_json("proof/report.json", lambda value: value.update(viewports=[{"slide_count": 1}]))
        self.modify_json("proof/visual-review.json", lambda value: value.update(schema_version=1))
        admission.validate_manifest(root, manifest, allow_historical=True)
        self.modify_json("proof/report.json", lambda value: value.update(viewports=[{"slide_count": 2}]))
        with self.assertRaisesRegex(admission.AdmissionError, "slide counts"):
            admission.validate_manifest(root, manifest, allow_historical=True)

    def test_json_errors_and_bad_cli_arguments_are_structured(self):
        cli = [sys.executable, str(SCRIPTS / "release_admission.py")]
        for arguments in ([], [str(self.root), "--target", "other"]):
            result = subprocess.run(cli + arguments, capture_output=True, text=True)
            self.assertNotEqual(result.returncode, 0)
            self.assertEqual(json.loads(result.stdout)["code"], "invalid_arguments")
            self.assertEqual(result.stderr, "")
        for content in ('{"schema_version":3,"schema_version":3}', '{"schema_version":NaN}', '[]', '{'):
            (self.root / "deck-manifest.json").write_text(content)
            result = subprocess.run(cli + [str(self.root)], capture_output=True, text=True)
            self.assertNotEqual(result.returncode, 0)
            self.assertFalse(json.loads(result.stdout)["ok"])
            self.assertNotIn("Traceback", result.stderr)


if __name__ == "__main__":
    if len(sys.argv) >= 3 and sys.argv[1] == "--gateway-fixture":
        directory = Path(sys.argv[2])
        add_native_pptx(directory, json.loads((directory / "deck-manifest.json").read_text()), historical=sys.argv[3:] == ["--historical"])
    else:
        unittest.main()
