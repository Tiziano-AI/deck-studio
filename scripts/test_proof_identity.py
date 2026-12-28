"""Isolated actual-renderer/exporter and release-admission regressions.

The visual review is an explicitly synthetic contract fixture, not a human
visual-quality verdict. No existing release or hosted service is mutated.
"""
from __future__ import annotations

import hashlib
import json
import os
import shutil
import subprocess
import sys
import tempfile
import unittest
from unittest.mock import patch
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "skills/deck-studio/scripts"))
sys.path.insert(0, str(ROOT / "scripts"))
import package_deck_release as packager
from proof_identity import verify_pdf
from native_pptx_test_fixture import add_native_pptx
from test_release_admission import DRAFT, synthetic_review, write_json

# The same suite can exercise an explicitly selected installed producer while
# source admission remains the consumer. Default is the source package.
SKILL_ROOT = Path(os.environ.get("DECKS_TEST_SKILL_ROOT", ROOT / "skills/deck-studio"))
SCRIPTS = SKILL_ROOT / "scripts"


def run(*args: object) -> subprocess.CompletedProcess:
    environment = {**os.environ, "PLAYWRIGHT_BROWSERS_PATH": str(Path(tempfile.gettempdir()) / "decks-no-shared-browser-cache")}
    return subprocess.run([str(a) for a in args], cwd=tempfile.gettempdir(), env=environment, text=True, capture_output=True, timeout=90)


class ProofIdentityTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.workspace = tempfile.TemporaryDirectory(prefix="decks-proof-identity-test-")
        cls.addClassCleanup(cls.workspace.cleanup)
        cls.base = Path(cls.workspace.name) / "baseline"
        cls.base.mkdir()
        runtime = SKILL_ROOT / "runtime"
        shutil.copy2(runtime / "deck-stage.css", cls.base / "theme-a.css")
        shutil.copy2(cls.base / "theme-a.css", cls.base / "stage.css")
        shutil.copy2(runtime / "deck-stage.js", cls.base / "stage.js")
        (cls.base / "deck.html").write_text('''<!doctype html><html><head><meta charset="utf-8">
<title>Identity regression fixture</title><link rel="stylesheet" href="stage.css">
<style>.slide{background:linear-gradient(135deg,#123456,#542376);color:white;padding:140px;font:48px system-ui}h1{font-size:100px}</style>
</head><body data-web-slides-studio><div class="deck-viewport"><main class="deck-stage">
<section class="slide active"><h1>Exact bytes</h1><p>Training topic: visual acceptance and content fidelity.</p></section>
</main></div><script src="stage.js"></script></body></html>  \n''')
        for command in [
            ["node", SCRIPTS / "render_qa.mjs", cls.base / "deck.html", "--out", cls.base / "proof"],
            ["node", SCRIPTS / "export_pdf.mjs", cls.base / "deck.html", cls.base / "deck.pdf", "--proof", cls.base / "proof/pdf-report.json"],
        ]:
            result = run(*command)
            print(result.stdout, end="", flush=True)
            if result.returncode:
                raise AssertionError(result.stdout + result.stderr)
        # HTML and PDF are real; the native fixture and the reviewer's words
        # test binding, not that LibreOffice ran or anyone inspected quality.
        add_native_pptx(cls.base, {"slide_count": 1})
        (cls.base / "deck-manifest.json").unlink()
        (cls.base / "proof/pptx-visual-review.json").unlink()
        write_json(cls.base / "proof/visual-review.json", DRAFT)
        result = run(sys.executable, SCRIPTS / "review_deck.py", cls.base, "--bind", "--expect-slides", 1)
        if result.returncode:
            raise AssertionError(result.stdout + result.stderr)

    def setUp(self):
        self.case = Path(self.workspace.name) / self._testMethodName
        self.source = self.case / "source"
        shutil.copytree(self.base, self.source, symlinks=True)
        self.library = self.case / "library"
        self.release = self.library / "decks/fixture/test"

    def package(self):
        return packager.package_release(self.source, "fixture", "test", "test", 1,
                                        release_id="test", library_root=self.library)["manifest"]

    def test_git_free_source_fails_before_creating_a_partial_release(self):
        with patch.object(packager, "REPO_ROOT", self.case):
            with self.assertRaisesRegex(ValueError, "Git source checkout with a committed HEAD"):
                self.package()
        self.assertFalse(self.release.exists())

    def test_actual_producers_unchanged_release_admitted_byte_exact(self):
        pdf_report = json.loads((self.source / "proof/pdf-report.json").read_text())
        self.assertEqual(pdf_report["pdf"], "deck.pdf")
        self.assertEqual(pdf_report["artifact"]["path"], "deck.pdf")
        verify_pdf(self.source, pdf_report, self.source / "deck.pdf", 1)
        manifest = self.package()
        release = self.release
        self.assertEqual(manifest["schema_version"], 3)
        self.assertEqual(manifest["visibility"], "unassigned")
        cover_bytes = (self.source / "proof/screenshots/desktop-slide-01.png").read_bytes()
        self.assertEqual((release / "cover.png").read_bytes(), cover_bytes)
        cover_row = next(row for row in manifest["artifacts"] if row["path"] == "cover.png")
        self.assertEqual(cover_row["sha256"], hashlib.sha256(cover_bytes).hexdigest())
        self.assertEqual(cover_row["bytes"], len(cover_bytes))
        for name in ["deck.html", "deck.pdf", "stage.css", "stage.js", "proof/report.json", "proof/visual-review.json", "proof/pdf-report.json"]:
            self.assertEqual((self.source / name).read_bytes(), (release / name).read_bytes(), name)
        report = json.loads((release / "proof/report.json").read_text())
        self.assertEqual({row["path"] for row in report["source"]["files"]}, {"deck.html", "stage.css", "stage.js"})

    def test_actual_custom_pdf_filename_is_bound_but_not_a_canonical_release(self):
        custom = self.source / "scambio-libri.pdf"
        proof = self.source / "proof/pdf-report.json"
        result = run("node", SCRIPTS / "export_pdf.mjs", self.source / "deck.html", custom, "--proof", proof)
        self.assertEqual(result.returncode, 0, result.stdout + result.stderr)
        report = json.loads(proof.read_text())
        self.assertEqual(report["pdf"], custom.name)
        self.assertEqual(report["artifact"]["path"], custom.name)
        self.assertEqual(report["artifact"]["sha256"], hashlib.sha256(custom.read_bytes()).hexdigest())
        self.assertEqual(report["artifact"]["bytes"], custom.stat().st_size)
        verify_pdf(self.source, report, custom, 1)
        (self.source / "deck.pdf").unlink()
        with self.assertRaisesRegex(ValueError, "release packaging requires deck.pdf"):
            self.package()
        self.assertFalse(self.release.exists())
        # The installed-consumer workaround renamed bytes; a truthful named
        # proof now rejects that workaround instead of silently laundering it.
        custom.rename(self.source / "deck.pdf")
        with self.assertRaisesRegex(ValueError, "filename identity"):
            verify_pdf(self.source, report, self.source / "deck.pdf", 1)

    def test_pdf_report_and_artifact_names_must_both_match(self):
        report = json.loads((self.source / "proof/pdf-report.json").read_text())
        for field in ("pdf", "artifact"):
            changed = json.loads(json.dumps(report))
            if field == "pdf":
                changed["pdf"] = "incorrect.pdf"
            else:
                changed["artifact"]["path"] = "incorrect.pdf"
            with self.assertRaisesRegex(ValueError, "filename identity"):
                verify_pdf(self.source, changed, self.source / "deck.pdf", 1)

    def test_extra_local_review_evidence_is_preserved_and_manifest_bound(self):
        image = self.source / "proof/laptop/slide-01.png"
        image.parent.mkdir()
        shutil.copy2(self.source / "proof/screenshots/desktop-slide-01.png", image)
        navigation = self.source / "proof/navigation.json"
        navigation.write_text('{"keyboard": "pass", "fixture": true}\n')
        synthetic_review(self.source, evidence=["proof/laptop/slide-01.png", "proof/navigation.json"])
        report_before = (self.source / "proof/report.json").read_bytes()
        manifest = self.package()
        release = self.release
        rows = {row["path"]: row for row in manifest["artifacts"]}
        for name in ("proof/laptop/slide-01.png", "proof/navigation.json", "proof/visual-review.json"):
            source_bytes = (self.source / name).read_bytes()
            self.assertEqual(source_bytes, (release / name).read_bytes())
            self.assertEqual(rows[name]["sha256"], hashlib.sha256(source_bytes).hexdigest())
            self.assertEqual(rows[name]["bytes"], len(source_bytes))
        self.assertEqual(report_before, (release / "proof/report.json").read_bytes())

    def test_supported_supplemental_text_and_uppercase_png_are_preserved(self):
        names = ["proof/navigation.LOG", "proof/navigation.CSV", "proof/navigation.JsonL", "proof/navigation.tsv", "proof/navigation.HTML"]
        for name in names:
            (self.source / name).write_text('Reviewed navigation: pass\n')
        image = "proof/laptop.PNG"
        shutil.copy2(self.source / "proof/screenshots/desktop-slide-01.png", self.source / image)
        names.append(image)
        synthetic_review(self.source, evidence=names)
        self.package()
        release = self.release
        for name in names:
            self.assertEqual((self.source / name).read_bytes(), (release / name).read_bytes())

    def test_opaque_disguised_or_private_evidence_fails_before_packaging(self):
        for name, data in (("proof/navigation.bin", b"opaque"), ("proof/navigation.LOG", b"\x00opaque"),
                           ("proof/navigation.PNG", b"not a PNG"), ("proof/navigation.csv", b"/Users/private/text")):
            with self.subTest(name=name):
                (self.source / name).write_bytes(data)
                synthetic_review(self.source, evidence=[name])
                with self.assertRaisesRegex(ValueError, "local proof"):
                    self.package()
                self.assertFalse(self.release.exists())

    def test_release_admission_rejects_rehashed_private_log_and_opaque_evidence(self):
        manifest = self.package()
        release = self.release
        original_artifacts = manifest["artifacts"]
        for name, content, expected in (("proof/navigation.LOG", b"Observed /Users/private/navigation\n", "contains /Users/"), ("proof/navigation.bin", b"opaque", "unsupported local proof evidence type")):
            with self.subTest(name=name):
                path = release / name
                path.write_bytes(content)
                synthetic_review(release, evidence=[name])
                manifest["artifacts"] = [row for row in original_artifacts if row["path"] != "proof/visual-review.json"]
                manifest["artifacts"].extend([packager.artifact_row(release, "proof/visual-review.json"), packager.artifact_row(release, name)])
                (release / "deck-manifest.json").write_text(json.dumps(manifest))
                result = run(sys.executable, ROOT / "skills/deck-studio/scripts/release_admission.py", release)
                self.assertNotEqual(result.returncode, 0)
                self.assertIn(expected, result.stdout + result.stderr)
                path.unlink()

    def test_same_slide_count_html_change_rejected(self):
        path = self.source / "deck.html"
        path.write_text(path.read_text().replace("Exact bytes", "Changed after review"))
        with self.assertRaisesRegex(ValueError, "stale proof identity: deck.html"):
            self.package()

    def rebind_source_for_structural_test(self):
        """Synthetic rehash reaches structural checks; not renewed acceptance."""
        for name in ("proof/report.json", "proof/pdf-report.json"):
            path = self.source / name
            report = json.loads(path.read_text())
            report["source"]["files"] = [packager.artifact_row(self.source, row["path"]) for row in report["source"]["files"]]
            path.write_text(json.dumps(report))
        synthetic_review(self.source)

    def test_packager_runs_canonical_structural_validator_before_claiming_pass(self):
        path = self.source / "deck.html"
        path.write_text(path.read_text().replace('class="deck-viewport"', 'class="not-a-viewport"'))
        self.rebind_source_for_structural_test()
        with self.assertRaisesRegex(ValueError, "expected exactly one .deck-viewport"):
            self.package()
        self.assertFalse(self.release.exists())

    def test_packager_checks_linked_runtime_code_before_claiming_pass(self):
        (self.source / "stage.js").write_text("/* Runtime was removed. */")
        self.rebind_source_for_structural_test()
        with self.assertRaisesRegex(ValueError, "missing WebSlidesStudio runtime API"):
            self.package()
        self.assertFalse(self.release.exists())

    def test_pdf_change_rejected(self):
        with (self.source / "deck.pdf").open("ab") as stream:
            stream.write(b"changed PDF")
        with self.assertRaisesRegex(ValueError, "stale PDF export identity"):
            self.package()

    def test_local_asset_change_rejected(self):
        with (self.source / "stage.css").open("a") as stream:
            stream.write("\n.slide{color:red}")
        with self.assertRaisesRegex(ValueError, "stale proof identity: stage.css"):
            self.package()

    def test_symlink_retarget_after_actual_render_rejected(self):
        (self.source / "theme-b.css").write_text((self.source / "theme-a.css").read_text() + "\n.slide{color:red}")
        (self.source / "stage.css").unlink()
        (self.source / "stage.css").symlink_to("theme-b.css")
        with self.assertRaisesRegex(ValueError, "stale proof identity: stage.css"):
            self.package()

    def test_actual_renderer_accepts_source_directory_alias(self):
        alias = self.case / "source-alias"
        alias.symlink_to(self.source, target_is_directory=True)
        proof = self.case / "alias-proof"
        result = run("node", SCRIPTS / "render_qa.mjs", alias / "deck.html", "--out", proof)
        self.assertEqual(result.returncode, 0, result.stdout + result.stderr)
        report = json.loads((proof / "report.json").read_text())
        self.assertEqual({row["path"] for row in report["source"]["files"]}, {"deck.html", "stage.css", "stage.js"})

    def test_render_report_change_invalidates_review(self):
        with (self.source / "proof/report.json").open("a") as stream:
            stream.write("\n")
        with self.assertRaisesRegex(ValueError, "stale or unbound visual review"):
            self.package()

    def test_screenshot_change_rejected(self):
        path = self.source / "proof/screenshots/desktop-slide-01.png"
        path.write_bytes(b"changed screenshot")
        with self.assertRaisesRegex(ValueError, "stale proof identity: screenshots"):
            self.package()

    def test_unbound_old_proof_rejected(self):
        path = self.source / "proof/visual-review.json"
        review = json.loads(path.read_text()); review["schema_version"] = 1
        path.write_text(json.dumps(review))
        with self.assertRaisesRegex(ValueError, "visual review is unbound"):
            self.package()

    def test_old_schema_cannot_enter_publication(self):
        self.package()
        release = self.release
        path = release / "deck-manifest.json"
        row = json.loads(path.read_text()); row["schema_version"] = 2
        path.write_text(json.dumps(row))
        result = run(sys.executable, ROOT / "skills/deck-studio/scripts/release_admission.py", release)
        self.assertNotEqual(result.returncode, 0)
        self.assertIn("historical v1/v2 validation is not admission", result.stdout)

    def test_manifest_rehash_cannot_launder_stale_html(self):
        manifest = self.package()
        release = self.release
        path = release / "deck.html"
        path.write_text(path.read_text().replace("Exact bytes", "Unreviewed bytes"))
        for row in manifest["artifacts"]:
            if row["path"] == "deck.html":
                row.update(sha256=hashlib.sha256(path.read_bytes()).hexdigest(), bytes=path.stat().st_size)
        (release / "deck-manifest.json").write_text(json.dumps(manifest))
        result = run(sys.executable, ROOT / "skills/deck-studio/scripts/release_admission.py", release)
        self.assertNotEqual(result.returncode, 0)
        self.assertIn("stale proof identity: deck.html", result.stdout)

    def test_manifest_rehash_cannot_launder_stale_pdf(self):
        manifest = self.package()
        release = self.release
        path = release / "deck.pdf"
        path.write_bytes(path.read_bytes() + b"changed PDF")
        for row in manifest["artifacts"]:
            if row["path"] == "deck.pdf":
                row.update(sha256=hashlib.sha256(path.read_bytes()).hexdigest(), bytes=path.stat().st_size)
        (release / "deck-manifest.json").write_text(json.dumps(manifest))
        result = run(sys.executable, ROOT / "skills/deck-studio/scripts/release_admission.py", release)
        self.assertNotEqual(result.returncode, 0)
        self.assertIn("stale PDF export identity", result.stdout)


if __name__ == "__main__":
    unittest.main(verbosity=2)
