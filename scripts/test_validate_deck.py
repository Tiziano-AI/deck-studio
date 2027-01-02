"""Structural and local-resource regressions for the Deck Studio validator."""
from __future__ import annotations

import json
import os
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

    def test_a_module_may_import_the_runtime_and_the_renderer_follows_it(self):
        page = deck(linked=True).replace('<script src=', '<script type="module" src=')
        report = validate(page, {"stage.css": CSS, "stage.js": 'import "./runtime.js";'})
        self.assertIn("from disk", report["warnings"][0])

    def test_only_module_files_warn_not_self_contained_inline_code(self):
        source = deck().replace("<script>", '<script type="module">')
        self.assertEqual(validate(source)["warnings"], [])
        for code in ('import "./stage.js";', 'const a = 1; import "./stage.js";'):
            self.assertIn("from disk", validate(source.replace(JS, code), {"stage.js": JS})["warnings"][0])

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
        for token in ("/Users/private/file", "../../Users/private/file", "/home/private/file", r"C:\Users\private", r"c:\users\private", "D:/users/private", "FILE:///private/file",
                      "file:/etc/hosts", "openai_api_key", "DECKS_MANAGEMENT_TOKEN"):
            with self.assertRaisesRegex(ValueError, "private path or a secret"):
                validate(deck(token))
            with self.assertRaisesRegex(ValueError, "private path or a secret"):
                validate(deck(linked=True), {"stage.css": CSS, "stage.js": JS + f"/*{token}*/"})

        for words in ("&#47;Users&#47;somebody", "<b>/Use</b>rs/somebody"):
            with self.subTest(words=words), self.assertRaisesRegex(ValueError, "private path or a secret"):
                validate(deck(words))

    def test_sound_decks_that_look_unusual_pass(self):
        validate(deck("See https://github.com/users/octocat, https://example.com/Users/list, https://example.com/home/about/us, "
                      "GET /users/42, /home/ and profile://settings. const url = `${host}/Users/${id}`"))
        for css in (".deck-stage{&:focus{outline:none} width:1920px;height:1080px}",
                    '.a::before{content:"/*"}' + CSS, '.a::before{content:"{"}' + CSS, CSS.replace("}", ";.card{color:red;&:hover{color:blue}}}", 1)):
            with self.subTest(css=css):
                validate(deck(linked=True), {"stage.css": css, "stage.js": JS})
        for rule in (".slide{display:none}", ".slide:not(.active){display:none}", ".slide{.note{color:red} display:none}"):
            with self.subTest(rule=rule), self.assertRaisesRegex(ValueError, "display:none"):
                validate(deck(linked=True), {"stage.css": CSS.replace("}", f";{rule}}}", 1), "stage.js": JS})
        validate(deck(linked=True), {"stage.css": CSS + ".slide{.note{display:none}}", "stage.js": JS})

    def test_stage_size_in_comment_or_unrelated_css_does_not_count(self):
        for css in (f"/* {CSS} */", ".other{width:1920px;height:1080px}", ".deck-stage .child{width:1920px;height:1080px}"):
            with self.assertRaisesRegex(ValueError, "fixed-stage"):
                validate(deck(linked=True), {"stage.css": css, "stage.js": JS})


class PythonCompatibilityTests(unittest.TestCase):
    def write(self, root, files):
        for name, content in files.items():
            (root / name).parent.mkdir(parents=True, exist_ok=True)
            (root / name).write_text(content, encoding="utf-8")

    def check(self, path):
        command = [sys.executable, "-EsB", str(ROOT / "skills/deck-studio/scripts/validate_deck.py"), str(path)]
        return json.loads(subprocess.run(command, capture_output=True, text=True).stdout)

    def test_every_file_a_deck_names_must_exist(self):
        named = {
            "fonts/face.woff2": "<style>@font-face{font-family:Unused;src:url(fonts/face.woff2)}</style>",
            "images/bed.webp": "<p style=\"background:url('images/bed.webp')\">x</p>",
            "images/inner.png": '<svg><image xlink:href="images/inner.png"/></svg>',
            "images/one.png": '<img srcset="images/one.png 1x, images/two.png 2x" alt="">',
            "images/two.png": '<img srcset="images/one.png, images/two.png 2x" alt="">',
            "images/grain.svg": '<svg><rect mask="url(images/grain.svg#g)"/></svg>',
            "café photo.png": '<img src="caf%C3%A9%20photo.png" alt="">',
            "notes.txt": '<a href="notes.txt#top">Notes</a>',
            "hover.css": '<style>@import"hover.css";</style>',
            "images/after.png": """<style>.a::before{content:"/*"}.a:hover{background:url(images/after.png)}.b::before{content:"*/"}</style>""",
            "images/last.png": "<style>/* unclosed</style><style>.c:hover{background:url(images/last.png)}</style>",
            "images/x2.png": '<style>.d{background:image-set("images/one.png" TYPE("image/png") 1x, "images/x2.png" type("image/png") 2x)}</style>',
        }
        page = deck().replace("</body>", "".join(named.values()) + "</body>")
        with tempfile.TemporaryDirectory() as folder:
            root = Path(folder).resolve()
            self.write(root, {"deck.html": page, **dict.fromkeys(named, "")})
            self.assertEqual(local_assets(root), {"deck.html", *named})
            for name in named:
                (root / name).rename(root / "away")
                self.assertRegex(self.check(root / "deck.html")["error"], f"deck.html needs {name}|missing local .*{name}")
                (root / "away").rename(root / name)
            self.write(root, {"images/grain.svg": '<svg xmlns:xlink="x"><image xlink:href="gone.png"/></svg>'})
            self.assertIn("images/grain.svg needs images/gone.png", self.check(root / "deck.html")["error"])

    def test_scripts_comments_and_words_name_no_files(self):
        script = """/*\nimport "./old.js";\n*/ const help = `\nimport "./theme.css";`, more = "a; import './x.js'";
            const near = new  URL("images/", document.currentScript.src), made = URL.createObjectURL(blob);
            box.innerHTML = '<img src="images/' + name + '.png">'; box.style.background = "url(" + near + ")"; // URL(s)
            box.style.mask = `url(${near}a.png)`; map.url("items"); function url(name) { return name; }"""
        page = deck().replace("</body>", f"""<script src="bed.js"></script><script>{script}</script>
            <style>/* .old {{ background: url(images/draft.png) }} */ .n::after {{ content: "Share URL(s)" }}</style>
            <style>.m {{ color: red }} /* .older {{ background: url(images/draft.png) }}</style><a href="notes.txt">Notes</a>
            <p>Share the public URL(s).</p><pre><code>import React from "react";\nimport "./theme.css";</code></pre></body>""")
        with tempfile.TemporaryDirectory() as folder:
            root = Path(folder).resolve()
            self.write(root, {"deck.html": page, "bed.js": script, "notes.txt": "See the URL(s) below.\nimport './x.js'"})
            self.assertEqual(local_assets(root), {"deck.html", "bed.js", "notes.txt"})

    def test_only_a_page_behind_a_link_has_its_scripts_imports_read(self):
        page = deck().replace("</body>", """<script type="module">import "./seen-by-the-renderer.js";</script>
            <a href="more/map.html">Map</a></body>""")
        with tempfile.TemporaryDirectory() as folder:
            root = Path(folder).resolve()
            self.write(root, {
                "deck.html": page, "more/map.html": """<script type="module">
                    import { draw,
                             zoom } from "./map.js"; const place = "./nowhere.js"; import d3 from "d3"</script><script type="module">import "./key.js"</script>""",
                "more/map.js": """import"../data.mjs";export*from'./tiles.js';export const from = "./nowhere.js";""",
                "data.mjs": "export default [];", "more/tiles.js": "", "more/key.js": ""})
            self.assertEqual(local_assets(root), {"deck.html", "more/map.html", "more/map.js", "data.mjs", "more/tiles.js", "more/key.js"})
            (root / "data.mjs").unlink()
            self.assertIn("more/map.js needs data.mjs", self.check(root / "deck.html")["error"])

    def test_a_script_is_read_for_its_imports_in_whatever_order_it_was_found(self):
        links = ['<a href="demo.html">Demo</a>', '<a download href="main.mjs">Source</a>']
        for markup in (links, links[::-1]):
            for seed in "0", "1", "2", "3":
                with self.subTest(markup=markup, seed=seed), tempfile.TemporaryDirectory() as folder:
                    root = Path(folder).resolve()
                    self.write(root, {"deck.html": deck().replace("</body>", "".join(markup) + "</body>"),
                        "demo.html": '<script type="module" src="main.mjs"></script>', "main.mjs": 'import "./plot.mjs";', "plot.mjs": ""})
                    code = "from pathlib import Path; from validate_deck import local_assets; print(*sorted(local_assets(Path.cwd())))"
                    scripts = str(ROOT / "skills/deck-studio/scripts")
                    found = subprocess.run([sys.executable, "-B", "-c", code], cwd=root, capture_output=True, text=True, check=True,
                                           env={**os.environ, "PYTHONHASHSEED": seed, "PYTHONPATH": scripts})
                    self.assertEqual(found.stdout.split(), ["deck.html", "demo.html", "main.mjs", "plot.mjs"])

    def test_a_placeholder_in_an_address_hides_nothing(self):
        for url in ("/admin/logout#${x}", "../../other/deck.html?${x}", "missing.html#${x}"):
            for markup in (f'<a href="{url}">x</a>', f"<style>.unused{{background:url({url})}}</style>"):
                with self.subTest(markup=markup), tempfile.TemporaryDirectory() as folder:
                    root = Path(folder).resolve()
                    self.write(root, {"deck.html": deck().replace("</body>", markup + "</body>")})
                    with self.assertRaisesRegex(ValueError, "unsafe asset URL|needs missing.html"):
                        local_assets(root)

    def test_a_link_with_an_empty_part_is_refused_because_a_gallery_finds_nothing_there(self):
        pages = {"deck.html": deck(), "files/app.html": "<p>App</p>"}
        for url, asked in {"files//app.html": "files//app.html", "files/app.html/": "files/app.html/", "files/%2Fapp.html": "files//app.html",
                ".//files/app.html": "/files/app.html", "files/app.html/.": "files/app.html/", "files/": "files/", "files//.%2F../..": "files//"}.items():
            for markup in (f'<a href="{url}">x</a>', f"<style>.unused{{background:url({url})}}</style>"):
                with self.subTest(markup=markup), tempfile.TemporaryDirectory() as folder:
                    root = Path(folder).resolve()
                    self.write(root, {**pages, "deck.html": deck().replace("</body>", markup + "</body>")})
                    self.assertIn(f"deck.html names {asked}, where a gallery finds nothing", self.check(root / "deck.html")["error"])
                    if "app" in url:
                        self.assertEqual(local_assets(root), {"deck.html", "files/app.html"}, "a release that has it keeps its proof")
        with tempfile.TemporaryDirectory() as folder:
            root = Path(folder).resolve()
            # What a browser makes of these has no empty part: it follows the dots before it reads %2F.
            self.write(root, {"deck.html": deck().replace("</body>", """<a href="./files/../files/app.html">App</a> <a href="./">Start</a>
                <a href="files//../app.html">App</a> <a href="files%2F/../start.html">Start</a> <a href="files%2Fhelp.html">Help</a></body>"""),
                "files/app.html": '<a href="../">Back</a> <a href="%2E%2e">Back</a>', "start.html": "", "files/start.html": "", "files/help.html": ""})
            self.assertTrue(self.check(root / "deck.html")["ok"])
            self.assertEqual(local_assets(root), {"deck.html", "files/app.html", "start.html", "files/help.html"})

    def test_a_link_to_an_export_that_is_still_to_come_is_a_warning(self):
        page = deck().replace("</body>", '<a href="deck.pdf">PDF</a> <a href="talk.pptx">Slides</a> <a href="pitch.html">Start</a></body>')
        with tempfile.TemporaryDirectory() as folder:
            root = Path(folder).resolve()
            self.write(root, {"real/pitch.html": page})
            (root / "alias.html").symlink_to("real/pitch.html")
            for path in ("real/pitch.html", "alias.html"):
                self.assertEqual(self.check(root / path)["warnings"], ["The deck links to talk.pptx, which isn't there yet."])
            with self.assertRaisesRegex(ValueError, "pitch.html needs talk.pptx"):
                local_assets(root / "real", "pitch.html")
            (root / "real/pitch.html").rename(root / "real/other.html")
            self.assertIn("other.html needs pitch.html", self.check(root / "real/other.html")["error"])

    def test_packager_imports_and_runs_help_with_system_python_when_available(self):
        python = Path("/usr/bin/python3")
        if not python.exists():
            self.skipTest("system Python unavailable")
        result = subprocess.run([str(python), str(ROOT / "scripts/package_deck_release.py"), "--help"], capture_output=True, text=True)
        self.assertEqual(result.returncode, 0, result.stdout + result.stderr)


if __name__ == "__main__":
    unittest.main()
