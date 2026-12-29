"""Structural and local-resource regressions for the Deck Studio validator."""
from __future__ import annotations

import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "skills/deck-studio/scripts"))
from validate_deck import local_assets, validate_document

CSS = ".deck-stage {width:1920px;height:1080px}"
JS = "window . WebSlidesStudio = {};"


def deck(visible="Quarterly results", linked=False):
    head = '<link rel="stylesheet" href="stage.css">' if linked else f"<style>{CSS}</style>"
    script = '<script src="stage.js"></script>' if linked else f"<script>{JS}</script>"
    return (
        f"<!doctype html><html><head>{head}</head>"
        '<body data-web-slides-studio><div class="extra deck-viewport">'
        f'<main class = "theme deck-stage"><section class="slide active"><p>{visible}</p></section>'
        f"</main></div>{script}</body></html>"
    )


def validate(html, files=None):
    with tempfile.TemporaryDirectory() as folder:
        path = Path(folder) / "deck.html"
        path.write_text(html)
        for name, content in (files or {}).items():
            target = path.parent / name
            target.parent.mkdir(parents=True, exist_ok=True)
            target.write_text(content)
        return validate_document(path, 1)


class DeckStructureTests(unittest.TestCase):
    def test_inline_and_linked_equivalent_with_class_tokens_and_compact_css(self):
        for linked in (False, True):
            with self.subTest(linked=linked):
                report = validate(deck(linked=linked), {"stage.css": CSS, "stage.js": JS} if linked else {})
                self.assertEqual(report["slide_count"], 1)
                self.assertEqual(report["warnings"], [])

    def test_local_css_import(self):
        validate(deck(linked=True), {"stage.css": '@import "nested/runtime.css";', "nested/runtime.css": CSS, "stage.js": JS})

    def test_inline_css_import_has_the_same_resource_contract(self):
        for statement in ('@import "stage.css";', '@import url(stage.css);', '@import url("stage.css");'):
            validate(deck().replace(CSS, statement), {"stage.css": CSS})

    def test_local_module_import_and_export_resources(self):
        for source in ('import "./runtime.js";', 'import { runtime } from "./runtime.js";', 'export { runtime } from "./runtime.js";'):
            report = validate(deck(linked=True).replace('<script src=', '<script type="module" src='), {"stage.css": CSS, "stage.js": source, "runtime.js": JS})
            self.assertIn("from disk", report["warnings"][0])

    def test_only_module_files_warn_not_self_contained_inline_code(self):
        source = deck().replace("<script>", '<script type="module">')
        self.assertEqual(validate(source)["warnings"], [])
        self.assertIn("from disk", validate(source.replace(JS, 'import "./stage.js";'), {"stage.js": JS})["warnings"][0])

    def test_missing_module_dependency_rejected(self):
        with self.assertRaisesRegex(ValueError, "missing local"):
            validate(deck(linked=True), {"stage.css": CSS, "stage.js": 'import "./missing.js";' + JS})

    def test_deliberate_audience_language_is_not_banned(self):
        words = "style option; option b; preview.md; template.json; generated from; file path; proof gate; proof limit; visual acceptance; rendered QA; local artifact; external send requires; content fidelity; metadata leak"
        validate(deck(words))

    def test_comments_text_attributes_and_near_class_names_are_not_structure(self):
        fake = '<!-- <div class="deck-viewport"><div class="deck-stage"><section class="slide"> -->'
        for source in (
            deck().replace('class="extra deck-viewport"', 'class="deck-viewport-other"'),
            deck().replace('class = "theme deck-stage"', 'class="deck-stage-other"'),
            deck().replace('class="slide active"', 'class="slide-title"'),
            deck().replace('<section class="slide active">', '<section title="class=slide">'),
        ):
            with self.subTest(source=source), self.assertRaisesRegex(ValueError, "expected exactly|no .slide"):
                validate(source.replace("</body>", fake + "</body>"))

    def test_slide_outside_stage_and_nested_slide_rejected(self):
        for source in (
            deck().replace('<main class = "theme deck-stage">', '<main class = "theme deck-stage"></main>'),
            deck().replace("<p>", '<div class="slide"><p>').replace("</p>", "</p></div>"),
        ):
            with self.assertRaisesRegex(ValueError, "inside|nested"):
                validate(source)

    def test_inert_template_does_not_supply_structure(self):
        source = '<html><body data-web-slides-studio><template>' + deck() + '</template></body></html>'
        with self.assertRaisesRegex(ValueError, "no .slide"):
            validate(source)

    def test_linked_css_and_js_are_actually_checked(self):
        for files, expected in (
            ({"stage.css": ".other {width:1920px;height:1080px}", "stage.js": JS}, "fixed-stage"),
            ({"stage.css": CSS, "stage.js": "const irrelevant = 1"}, "runtime API"),
            ({"stage.css": CSS + ".slide{display:none}", "stage.js": JS}, "display:none"),
            ({"stage.css": CSS}, "missing local"),
        ):
            with self.subTest(expected=expected), self.assertRaisesRegex(ValueError, expected):
                validate(deck(linked=True), files)

    def test_remote_missing_and_escaped_linked_resources_rejected(self):
        for url in ("missing.css", "../outside.css", "https://example.com/style.css", "/stage.css"):
            with self.assertRaisesRegex(ValueError, "missing local|local resource"):
                validate(deck(linked=True).replace("stage.css", url), {"stage.js": JS})

    def test_private_paths_and_secret_tokens_rejected_in_html_and_local_code(self):
        for token in ("/Users/private/file", "file:///private/file", "OPENAI_API_KEY", "DECKS_MANAGEMENT_TOKEN"):
            with self.assertRaisesRegex(ValueError, "private|secret-like"):
                validate(deck(token))
            with self.assertRaisesRegex(ValueError, "private|secret-like"):
                validate(deck(linked=True), {"stage.css": CSS, "stage.js": JS + f"/*{token}*/"})

    def test_stage_size_in_comment_or_unrelated_css_does_not_count(self):
        for css in (f"/* {CSS} */", ".other{width:1920px;height:1080px}", ".deck-stage .child{width:1920px;height:1080px}"):
            with self.assertRaisesRegex(ValueError, "fixed-stage"):
                validate(deck(linked=True), {"stage.css": css, "stage.js": JS})


class PythonCompatibilityTests(unittest.TestCase):
    def test_every_linked_file_must_exist_and_scripts_are_not_read_as_css(self):
        script = """const near = new URL("images/", document.currentScript.src), made = URL.createObjectURL(blob);
            box.innerHTML = `<img src="${name}">`; box.style.background = `url(${near}a.png) url(images/bed.webp)`;"""
        page = deck().replace("</main>", '</main><a href="deck.pdf">PDF</a> <a href="talk.pptx">Slides</a>')
        page = page.replace(CSS, CSS + "@font-face{font-family:Unused;src:url(fonts/face.woff2)}").replace("</body>", '<script src="bed.js"></script></body>')
        with tempfile.TemporaryDirectory() as folder:
            root = Path(folder).resolve()
            files = {"deck.html": page, "bed.js": script, "images/bed.webp": "", "fonts/face.woff2": ""}
            for name, content in files.items():
                (root / name).parent.mkdir(exist_ok=True)
                (root / name).write_text(content)
            self.assertEqual(local_assets(root, exported=False), set(files))
            with self.assertRaisesRegex(ValueError, "deck.html needs talk.pptx"):
                local_assets(root)
            (root / "fonts/face.woff2").unlink()
            command = [sys.executable, "-EsB", str(ROOT / "skills/deck-studio/scripts/validate_deck.py"), str(root / "deck.html")]
            result = subprocess.run(command, capture_output=True, text=True)
            self.assertEqual(result.returncode, 1)
            self.assertIn("deck.html needs fonts/face.woff2", result.stdout)

    def test_packager_imports_and_runs_help_with_system_python_when_available(self):
        python = Path("/usr/bin/python3")
        if not python.exists():
            self.skipTest("system Python unavailable")
        result = subprocess.run([str(python), str(ROOT / "scripts/package_deck_release.py"), "--help"], capture_output=True, text=True)
        self.assertEqual(result.returncode, 0, result.stdout + result.stderr)


if __name__ == "__main__":
    unittest.main()
