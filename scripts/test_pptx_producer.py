"""Native producer/OOXML tests; rendering is an explicitly enabled integration."""
from __future__ import annotations

import base64
import importlib.util
import io
import json
import os
import shutil
import subprocess
import sys
import tempfile
import unittest
import warnings
import xml.etree.ElementTree as ET
import zipfile
from pathlib import Path
from unittest.mock import patch

REPO = Path(__file__).resolve().parents[1]
SKILL = Path(os.environ.get("DECKS_TEST_SKILL_ROOT", REPO / "skills/deck-studio"))
SCRIPTS = SKILL / "scripts"
sys.dont_write_bytecode = True  # The selected package may be an installed one.
spec = importlib.util.spec_from_file_location("pptx_inspection", SCRIPTS / "pptx_inspection.py")
inspection = importlib.util.module_from_spec(spec)
spec.loader.exec_module(inspection)
render_spec = importlib.util.spec_from_file_location("render_pptx", SCRIPTS / "render_pptx.py")
renderer = importlib.util.module_from_spec(render_spec)
with patch.dict(sys.modules, {"pptx_inspection": inspection}):
    render_spec.loader.exec_module(renderer)


sys.path.insert(0, str(REPO / "scripts"))
from test_release_admission import fixture


class NativeInspectionTests(unittest.TestCase):
    def setUp(self):
        self.temporary = tempfile.TemporaryDirectory(prefix="deck-studio-pptx-test-")
        self.addCleanup(self.temporary.cleanup)
        self.root = Path(self.temporary.name)
        self.path = self.root / "deck.pptx"

    def test_literal_native_fixture_has_expected_object_and_font_facts(self):
        fixture(self.path)
        result = inspection.inspect_pptx(self.path, expected_slides=1)
        self.assertEqual(result["slideSizeEmu"], {"width": 12192000, "height": 6858000})
        self.assertEqual(result["totals"], {"textShapes": 1, "textRuns": 1, "nativeShapes": 0, "tables": 0, "charts": 0, "pictures": 0})
        self.assertEqual(result["fonts"], ["Arial"])
        self.assertNotIn(str(self.root), json.dumps(result))
        self.assertEqual(result, inspection.inspect_pptx(self.path))

    def test_export_checks_sizes_outside_slides_and_refs_inside_svg(self):
        for part, markup, issue in [
            ("ppt/slideMasters/slideMaster1.xml", '<ext cx="30" cy="-1"/>', "invalid cy"),
            ("ppt/slideLayouts/slideLayout2.xml", '<ext cy="30"/>', "invalid cx"),
            ("ppt/slideLayouts/slideLayout2.xml", "<xfrm/>", "missing position or size"),
            ("ppt/charts/chart1.xml", '<srgbClr val="undefined"/>', "invalid color"),
            ("ppt/media/photo.svg", '<svg><image href="photo.png"/></svg>', "linked SVG"),
        ]:
            with self.subTest(part=part):
                fixture(self.path)
                with zipfile.ZipFile(self.path, "a") as doc:
                    doc.writestr(part, markup)
                with self.assertRaisesRegex(ValueError, part + ".*" + issue):
                    inspection.inspect_pptx(self.path, text=True)

    def test_missing_file_has_its_own_message(self):
        with self.assertRaisesRegex(ValueError, r"\APPTX file not found\Z"):
            inspection.inspect_pptx(self.path)
        self.path.mkdir()
        with self.assertRaisesRegex(ValueError, r"\APPTX must be a local file no larger than 100 MiB\Z"):
            inspection.inspect_pptx(self.path)

    def test_slide_count_and_missing_relationship_are_real_failures(self):
        fixture(self.path)
        with self.assertRaisesRegex(ValueError, "slide count"):
            inspection.inspect_pptx(self.path, expected_slides=2)
        fixture(self.path, target="slides/missing.xml")
        with self.assertRaisesRegex(ValueError, "relationship target"):
            inspection.inspect_pptx(self.path)

    def test_external_resources_are_rejected_not_falsely_reported_embedded(self):
        fixture(self.path, external=True)
        with self.assertRaisesRegex(ValueError, "external linked"):
            inspection.inspect_pptx(self.path)

    def test_duplicate_and_escaped_members_fail_before_xml_use(self):
        fixture(self.path)
        with warnings.catch_warnings():
            warnings.simplefilter("ignore", UserWarning)
            with zipfile.ZipFile(self.path, "a") as archive:
                archive.writestr("ppt/slides/slide1.xml", "<different/>")
        with self.assertRaisesRegex(ValueError, "duplicate"):
            inspection.inspect_pptx(self.path)
        fixture(self.path)
        with zipfile.ZipFile(self.path, "a") as archive:
            archive.writestr("../outside.xml", "<outside/>")
        with self.assertRaisesRegex(ValueError, "unsafe"):
            inspection.inspect_pptx(self.path)

    def test_xml_entities_and_macros_are_rejected(self):
        fixture(self.path)
        with zipfile.ZipFile(self.path, "a") as archive:
            archive.writestr("ppt/hostile.xml", '<!DOCTYPE x [<!ENTITY e "content">]><x>&e;</x>')
        with self.assertRaisesRegex(ValueError, "XML declarations"):
            inspection.inspect_pptx(self.path)
        fixture(self.path)
        with zipfile.ZipFile(self.path, "a") as archive:
            archive.writestr("ppt/vbaProject.bin", b"not-supported")
        with self.assertRaisesRegex(ValueError, "macros"):
            inspection.inspect_pptx(self.path)


class NativeRenderOutputTests(unittest.TestCase):
    def test_atomic_proof_replacement_leaves_no_scratch(self):
        with tempfile.TemporaryDirectory(prefix="deck-studio-pptx-output-") as temporary:
            root = Path(temporary)
            output = root / "capture.png"
            output.write_bytes(b"before")
            renderer.replace_output(output, b"after", root)
            self.assertEqual(output.read_bytes(), b"after")
            self.assertEqual([item.name for item in root.iterdir()], ["capture.png"])

    def test_proof_files_take_ordinary_permissions_from_the_umask(self):
        with tempfile.TemporaryDirectory(prefix="deck-studio-pptx-output-") as temporary:
            root = Path(temporary)
            output = root / "pptx-report.json"
            for umask, expected in ((0o022, 0o644), (0o027, 0o640)):
                previous = os.umask(umask)
                try:
                    renderer.replace_output(output, b"{}", root)
                finally:
                    os.umask(previous)
                self.assertEqual(output.stat().st_mode & 0o777, expected)

    def test_proof_destinations_cannot_follow_file_or_directory_links(self):
        with tempfile.TemporaryDirectory(prefix="deck-studio-pptx-output-") as temporary:
            root = Path(temporary) / "deck"
            root.mkdir()
            foreign = Path(temporary) / "other"
            foreign.mkdir()
            original = foreign / "original.png"
            original.write_bytes(b"untouched")
            output = root / "capture.png"
            output.symlink_to(original)
            with self.assertRaisesRegex(ValueError, "symlink"):
                renderer.replace_output(output, b"replaced", root)
            (root / "pptx").symlink_to(foreign, target_is_directory=True)
            with self.assertRaisesRegex(ValueError, "symlink"):
                renderer.prepare_output(root / "pptx", root, directory=True)
            self.assertEqual(original.read_bytes(), b"untouched")


class RenderFontTests(unittest.TestCase):
    def test_inventory_includes_master_chart_and_only_used_theme_faces(self):
        ns = inspection.NS
        with tempfile.TemporaryDirectory(prefix="deck-studio-fonts-") as directory:
            deck = Path(directory) / "fonts.pptx"
            fixture(deck)
            with zipfile.ZipFile(deck, "a") as z:
                z.writestr("ppt/slideMasters/slideMaster1.xml",
                           f'<p:sldMaster xmlns:p="{ns["p"]}" xmlns:a="{ns["a"]}"><p:cSld>'
                           '<a:latin typeface="Master"/></p:cSld></p:sldMaster>')
                z.writestr("ppt/charts/chart1.xml", f'<a:latin xmlns:a="{ns["a"]}" typeface="Chart"/>')
                z.writestr("ppt/theme/theme1.xml",
                           f'<a:theme xmlns:a="{ns["a"]}"><a:majorFont><a:latin typeface="Unused"/></a:majorFont>'
                           '<a:minorFont><a:latin typeface="Body"/></a:minorFont></a:theme>')
            self.assertEqual(renderer.fonts_used(deck), {"Arial", "Master", "Chart"})
            with zipfile.ZipFile(deck, "a") as z:
                z.writestr("ppt/slides/slide2.xml", f'<a:r xmlns:a="{ns["a"]}"><a:t>Unstyled</a:t></a:r>')
            self.assertEqual(renderer.fonts_used(deck), {"Arial", "Master", "Chart", "Body"})

    def test_powerpoint_for_mac_typefaces_reach_the_renderer(self):
        with tempfile.TemporaryDirectory(prefix="deck-studio-fonts-") as temporary, \
                patch.dict(os.environ), patch.object(renderer.Path, "is_dir", return_value=True):
            os.environ.pop("FONTCONFIG_FILE", None)
            environment = renderer.font_environment(Path(temporary))
            self.assertIn("<dir>/Applications/Microsoft PowerPoint.app/Contents/Resources/DFonts</dir>",
                          Path(environment["FONTCONFIG_FILE"]).read_text(encoding="utf-8"))

    def test_a_family_is_found_only_under_its_own_name(self):
        # Arial Narrow installed without Arial must not hide that Arial was replaced.
        listed = "Arial Narrow\nAvenir Next,Avenir Next Demi Bold\n"
        used = {"Arial", "Arial Narrow", "avenir next demi bold", "Calibri"}
        with patch.object(renderer, "fonts_used", return_value=used), \
                patch.object(renderer, "run", return_value=listed), \
                patch.object(renderer.shutil, "which", return_value="/usr/bin/fc-list"):
            self.assertEqual(renderer.fonts_not_found(Path("deck.pptx"), {}), ["Arial", "Calibri"])
        with patch.object(renderer.shutil, "which", return_value=None):
            self.assertIsNone(renderer.fonts_not_found(Path("deck.pptx"), {}))


class InstalledPackageTests(unittest.TestCase):
    def test_entry_scripts_write_no_bytecode_into_the_package(self):
        # A host may replace an installed package that no longer matches its source.
        with tempfile.TemporaryDirectory(prefix="deck-studio-bytecode-") as temporary:
            root = Path(temporary)
            (root / "library").mkdir()
            runs = {
                "render_pptx.py": ["--check"],
                "review_deck.py": [str(root)],
                "release_admission.py": [str(root)],
                "release_store.py": ["promote", str(root / "library/.incoming/missing"), "--library-root", str(root / "library")],
                "validate_template_index.py": [str(SKILL / "templates/index.json")],
            }
            for script, args in runs.items():
                with self.subTest(script=script):
                    package = root / script.removesuffix(".py")
                    shutil.copytree(SCRIPTS, package, ignore=shutil.ignore_patterns("__pycache__"))
                    # -E ignores PYTHONDONTWRITEBYTECODE and PYTHONPYCACHEPREFIX from the caller.
                    result = subprocess.run([sys.executable, "-E", "-s", str(package / script), *args],
                                            cwd=root, capture_output=True, text=True, timeout=60)
                    self.assertEqual(result.stderr, "")
                    self.assertNotIn("validator_unavailable", result.stdout)
                    self.assertIsInstance(json.loads(result.stdout), dict)
                    self.assertFalse((package / "__pycache__").exists())


@unittest.skipUnless(os.environ.get("DECKS_TEST_NATIVE_PPTX") == "1", "enable the installed producer with DECKS_TEST_NATIVE_PPTX=1")
class NativeProducerIntegrationTests(unittest.TestCase):
    """Run the actual command, including Chrome, once for the successful cases."""

    @classmethod
    def setUpClass(cls):
        temp = tempfile.TemporaryDirectory(prefix="deck-studio-pptx-")
        cls.addClassCleanup(temp.cleanup)
        cls.root = Path(temp.name)
        linked = cls.root / "linked-skill"
        linked.symlink_to(SKILL.resolve(), target_is_directory=True)
        cls.entry = linked / "scripts/export_pptx.mjs"
        cls.output = cls.root / "deck.pptx"
        cls.source = cls.root / "deck.html"
        cls.report = cls.root / "conversion.json"
        shutil.copyfile(SKILL / "assets/deck-studio.png", cls.root / "icon.png")
        fonts = SKILL / "templates/house/_smoothoperator-assets/fonts"
        shutil.copyfile(fonts / "raleway-400-normal.woff2", cls.root / "regular.woff2")
        # A local test face sharing its typographic family with the regular face,
        # with "Narrow" in the subfamily name only. No installed system font required.
        unpack = """import f from 'fontverter'; import fs from 'node:fs';
          process.stdout.write(await f.convert(fs.readFileSync(process.argv[1]), 'sfnt'));"""
        font = subprocess.check_output(["node", "--input-type=module", "-e", unpack,
                                        fonts / "raleway-600-normal.woff2"], cwd=SKILL, timeout=30)
        (cls.root / "narrow.ttf").write_bytes(font.replace("SemiBold".encode("utf-16be"), "Narrow  ".encode("utf-16be")))
        css = (SKILL / "runtime/deck-stage.css").read_text()
        js = (SKILL / "runtime/deck-stage.js").read_text()
        cls.source.write_text("""<!doctype html><html lang="en"><title>Weekly review</title>
          <meta charset="utf-8"><style>""" + css + """
          @font-face {font-family:Normal; src:url(regular.woff2)}
          @font-face {font-family:Compact; src:url(narrow.ttf)}
          .slide {padding:60px;font:42px/1.2 Normal;transition:none}
          h1 {font:64px Compact} th, td {padding:12px}
          .floating tr {display:flex;position:absolute;align-items:start;gap:40px}
          .floating td:last-child {height:140px}
          </style><body data-web-slides-studio><main class="deck-viewport"><div class="deck-stage">
          <section class="slide" style="background:linear-gradient(gold 0 286px,teal 286px)">
            <h1>Weekly review</h1><p style="width:5ch">must be</p>
            <p>US -12% $8 1.25 2² once</p>
            <ul><li>Count <b>each</b> box</li><li>Count each box</li></ul>
            <p><a href="https://example.com/">Details</a> in <span lang="it">italiano</span></p>
            <img src="icon.png" alt="The company logo" width="100">
            <aside class="notes" hidden>First <strong>cue</strong><!-- not spoken --><p>Second cue</p></aside>
          </section>
          <section class="slide" data-title="Flow">
            <p style="columns:2;column-gap:100px;width:1500px">
              Left line<br>Left end<br>Right line<br>Right end</p>
            <div style="display:flex;gap:70px"><strong>Before</strong>Between<span>After</span></div>
            <p>H<sub>2</sub>O and <em>edi</em>table</p>
          </section>
          <section class="slide"><h1>Tables</h1>
            <table><tr><th>Month</th><th>Rent</th></tr><tr><td>June</td><td>1250</td></tr></table>
            <table class="floating"><tr style="top:500px"><td>One</td><td>Extra<br>lines</td></tr>
              <tr style="top:680px"><td>Two</td><td>Short</td></tr></table>
          </section>
          <section class="slide" lang="it"><h1>Andamento</h1>
            <figure data-chart="column" style="width:700px;height:340px" aria-label="Vendite">
              <svg width="700" height="340"><rect width="300" height="100"/></svg>
              <table hidden><tr><th>Mese</th><th>Ricavi</th></tr>
                <tr><td>Marzo</td><td>1.200,5</td></tr><tr><td>Aprile</td><td>−12</td></tr></table>
            </figure>
            <figure data-chart="line"><svg width="800" height="220" aria-label="Saldo">
              <rect x="30" y="10" width="300" height="110"/><circle cx="500" cy="50" r="30"/>
              <text x="50" y="175">Totale</text></svg></figure>
          </section>
          <section class="slide"><h1>Inks</h1>
            <svg width="600" height="300" aria-label="Overprint">
              <defs><rect id="plate" width="400" height="300"/></defs>
              <use href="#plate" fill="red"/><use href="#plate" x="200" fill="blue" style="mix-blend-mode:multiply"/>
              <text x="220" y="170" fill="white">Label</text>
            </svg>
            <svg width="300" height="300">
              <defs><linearGradient id="tint" gradientTransform="rotate(15)">
                <stop stop-color="red"/><stop offset="1" stop-color="blue"/>
              </linearGradient></defs><rect width="300" height="300" fill="url(#tint)"/>
            </svg>
            <div style="position:absolute;left:1150px;top:380px;width:400px;height:300px;background:cyan">Paper</div>
            <div style="position:absolute;left:1350px;top:380px;width:400px;height:300px;background:magenta;
                        mix-blend-mode:multiply;color:white;line-height:300px;padding-left:20px">Stamp</div>
            <p style="font-family:AbsentFace,sans-serif;filter:blur(1px)">This effect is not portable</p>
          </section>
          </div></main><script>""" + js + "</script></body></html>", encoding="utf-8")
        command = ["node", cls.entry, cls.source, cls.output, "--report", cls.report]
        result = subprocess.run(command, cwd=cls.root, capture_output=True, text=True, timeout=100)
        if result.returncode:
            raise AssertionError(result.stdout + result.stderr)
        cls.summary = json.loads(result.stdout)
        with zipfile.ZipFile(cls.output) as z:
            cls.parts = {n: z.read(n) for n in z.namelist()}
        cls.slides = [ET.fromstring(cls.parts[f"ppt/slides/slide{i}.xml"]) for i in range(1, 6)]

    def test_editable_words_list_title_links_notes_image_and_fonts(self):
        self.assertEqual(self.summary, json.loads(self.report.read_text()))
        self.assertTrue(all(s["wordsChecked"] for s in self.summary["slides"]))
        self.assertTrue(any("Narrow" in f["typeface"] for f in self.summary["fonts"]["embedded"]))
        self.assertTrue((self.root / "icon.png").read_bytes() in self.parts.values())
        ns = inspection.NS
        for slide in self.slides:
            self.assertEqual(len(slide.findall(".//p:ph[@type='title']", ns)), 1)
        first = self.slides[0]
        self.assertIsNotNone(first.find(".//p:cNvPr[@descr='The company logo']", ns))
        self.assertIsNotNone(first.find(".//a:rPr[@lang='it-IT']", ns))
        self.assertIn(b'https://example.com/', self.parts["ppt/slides/_rels/slide1.xml.rels"])
        self.assertTrue(any(len(box.findall("a:p", ns)) == 2 and len(box.findall(".//a:buChar", ns)) == 2
                            for box in first.findall(".//p:txBody", ns)))
        text = inspection.inspect_pptx(self.output, 5, text=True)["slides"][0]["text"]
        self.assertRegex(text, r"must\s+be")
        self.assertNotIn("cue", text)
        notes = self.parts["ppt/notesSlides/notesSlide1.xml"]
        self.assertIn(b"First cue", notes)
        self.assertIn(b"Second cue", notes)
        self.assertNotIn(b"not spoken", notes)
        stops = first.findall(".//p:bg//a:gs", ns)
        positions = [int(s.get("pos")) for s in stops]
        self.assertEqual((positions[0], positions[-1]), (0, 100000))
        self.assertGreaterEqual(positions[2] - positions[1], 100)  # Closer stops collapse on Office import.
        self.assertAlmostEqual(sum(positions[1:3]) * 1080 / 200000, 286, delta=1)

    def test_columns_and_anonymous_flex_item_have_their_own_positions(self):
        boxes = {}
        for shape in self.slides[1].findall(".//p:sp", inspection.NS):
            text = "".join(t.text or "" for t in shape.findall(".//a:t", inspection.NS))
            off = shape.find("p:spPr/a:xfrm/a:off", inspection.NS)
            boxes[text] = int(off.get("x")) / 6350
        def start(word):
            return next(x for text, x in boxes.items() if word in text)
        self.assertGreater(start("Right line") - start("Left line"), 700)
        self.assertLess(start("Before"), start("Between"))
        self.assertLess(start("Between"), start("After"))
        self.assertTrue(any("H2O and editable" in text for text in boxes))

    def test_only_real_grid_is_a_table_and_default_spacing_is_not_a_border(self):
        slide = self.slides[2]
        tables = slide.findall(".//a:tbl", inspection.NS)
        self.assertEqual(len(tables), 1)
        self.assertEqual(len(tables[0].findall(".//a:tc", inspection.NS)), 4)
        self.assertNotIn("Extra", "".join(tables[0].itertext()))
        self.assertTrue(any("Extra" in "".join(s.itertext()) for s in slide.findall(".//p:sp", inspection.NS)))
        for props in tables[0].findall(".//a:tcPr", inspection.NS):
            for line in props:
                if line.tag.split("}")[-1].startswith("ln"):
                    self.assertIsNotNone(line.find("a:noFill", inspection.NS))

    def test_only_the_requested_chart_has_a_workbook_and_it_matches_its_labels(self):
        native = inspection.inspect_pptx(self.output, 5)
        self.assertEqual(native["totals"]["charts"], 1)
        self.assertEqual(native["embeddedWorkbookCount"], 1)
        self.assertTrue(any("Totale" in "".join(g.itertext())
                            for g in self.slides[3].findall(".//p:grpSp", inspection.NS)))
        chart = self.parts["ppt/charts/chart1.xml"]
        self.assertIn(b'lang="it-IT"', chart)
        with zipfile.ZipFile(io.BytesIO(self.parts["ppt/embeddings/chart1.xlsx"])) as book:
            sheet = book.read("xl/worksheets/sheet1.xml")
        for value in (b"Ricavi", b"Marzo", b"1200.5", b"-12"):
            self.assertIn(value, sheet)
            self.assertIn(value, chart)

    def test_report_names_replaced_font_and_effects(self):
        changes = json.dumps(self.summary["slides"][4]["notes"]).lower()
        self.assertIn("blur", changes)
        self.assertIn("gradient", changes)
        self.assertIn("absentface", changes)

    def test_overprint_in_svg_and_between_boxes_keeps_the_inks_together_and_labels_editable(self):
        slide = self.parts["ppt/slides/slide5.xml"]
        self.assertIn(b">Label<", slide)
        self.assertIn(b">Paper<", slide)
        self.assertIn(b">Stamp<", slide)
        photos = [base64.b64encode(b).decode() for n, b in self.parts.items() if n.endswith(".jpg")]
        self.assertEqual(len(photos), 2)
        sample = """import {launchBrowser} from './scripts/browser_runtime.mjs';
          import fs from 'node:fs';
          await using browser = await launchBrowser();
          const page = await browser.newPage();
          const pixels = await page.evaluate(images => Promise.all(images.map(async data => {
            const img = new Image(); img.src = 'data:image/jpeg;base64,' + data; await img.decode();
            const ctx = new OffscreenCanvas(600,300).getContext('2d');
            ctx.drawImage(img, 0, 0, 600, 300);
            const overlap = ctx.getImageData(210, 80, 175, 120).data;
            if (overlap.some((value, i) => i % 4 < 2 && value > 80))
              throw new Error('The picture still contains the white label');
            return [100,300,500].map(x => [...ctx.getImageData(x, 150, 1, 1).data].slice(0,3));
          })), JSON.parse(fs.readFileSync(0, 'utf8')));
          console.log(JSON.stringify(pixels));"""
        pixels = subprocess.check_output(["node", "--input-type=module", "-e", sample], cwd=SKILL,
                                         input=json.dumps(photos).encode(), timeout=40)
        expected = [[(0, 255, 255), (0, 0, 255), (255, 0, 255)], [(255, 0, 0), (0, 0, 0), (0, 0, 255)]]
        for actual, plate in zip(sorted(json.loads(pixels)), expected, strict=True):
            for rgb, target in zip(actual, plate, strict=True):
                for channel, want in zip(rgb, target):
                    self.assertAlmostEqual(channel, want, delta=5)

    def convert(self, name, html):
        prefix, rest = self.source.read_text().split('<section class="slide"', 1)
        suffix = "</div></main>" + rest.split("</div></main>", 1)[1]
        source, target = self.root / f"{name}.html", self.root / f"{name}.pptx"
        source.write_text(prefix + html + suffix, encoding="utf-8")
        result = subprocess.run(["node", self.entry, source, target], capture_output=True, timeout=100)
        self.assertEqual(result.returncode, 0, result.stdout + result.stderr)
        return target, json.loads(result.stdout)

    def test_small_pages_use_the_painted_text_and_only_unambiguous_chart_data(self):
        def plot(a, b):
            return f"""<figure data-chart="column" style="width:650px;height:340px">
                <p style="height:150px">Visible bars</p><figcaption>Monthly fees</figcaption>
                <table hidden><tr><th>Plan</th><th>Fee</th></tr>
                <tr><td>First</td><td data-value="">{a}</td></tr><tr><td>Second</td><td>{b}</td></tr></table></figure>"""

        cases = [
            ("""<style>body{counter-reset:chapter 3}.title{counter-set:chapter 7}
                .title::before{content:counter(chapter) ". " / "summary"}
                .title::after{content:"!";text-transform:uppercase}.tag::after{content:"Final"}</style>
                <div style="position:absolute;right:60px"><span class="tag"></span></div>
                <p class="title">See <q style="quotes:'[' ']'">here</q></p>
                <ol reversed><li>Apple</li><li>Berry</li></ol><ol start="0"><li>None</li></ol>
                <ol start="40000"><li>Many</li></ol><ul style="list-style-type:'Step '"><li>Next</li></ul>
                <aside hidden class="notes">First note</aside><aside hidden class="notes">Last note</aside>""",
             ["7. See [here]!", "Final", "2. Apple", "1. Berry", "0. None", "40000. Many", "Step Next"]),
            ("""<p>edi<span style="display:contents">table</span></p>
                <div style="display:contents;overflow:hidden"><p>Visible</p></div>
                <p data-type="callout" data-shot="1" style="font-size:1px">Tiny</p>
                <div style="font-size:0">HiddenZero</div><div style="transform:scale(0)">HiddenScale</div>
                <span style="position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0,0,0,0)">HiddenSR</span>
                <div style="opacity:.06"><p style="opacity:.06">HiddenInk</p></div>
                <svg width="200" height="180"><text transform="rotate(30)"></text>
                  <text x="0" y="40"><tspan>Top</tspan><tspan x="0" y="100">Bottom</tspan></text></svg>
                <progress value="1" max="2"></progress><meter value=".5"></meter>""",
             ["editable", "Visible", "Top", "Bottom", "Tiny"]),
            ("""<h1 style="position:absolute;top:900px;margin:0">Low title</h1>
                <div style="width:40px;height:40px;box-shadow:inset 0 0 0 60px red"></div>
                <div style="width:40px;height:40px;outline:4px solid green;outline-offset:-50px"></div>
                <p style="background:linear-gradient(-300deg,red,blue)">Band</p>
                <p><a href="https://example.com/a b?q=café">Link</a> <a href="https://">Plain</a></p>
                <div style="transform:rotate(5deg)">
                <table style="border-collapse:collapse"><tr><td style="border:2px solid" colspan="2"
                rowspan="2">Merged</td><td>B</td></tr><tr><td>C</td></tr>
                <tr><td>D</td><td>E</td><td>F</td></tr></table><p>Under</p></div>""",
             ["Low title", "Band", "Link", "Plain", "Merged", "Under"]),
            ("""<p lang="en" style="width:180px;hyphens:auto">Internationalization representation</p>
                <p dir="rtl" style="width:300px">שלום עולם זהו טקסט בעברית שצריך לעבור שורה אחת לפחות</p>""",
             ["Internationalization representation", "שלום עולם"]),
            ("""<style>@layer fonts {
                  @font-face {font-family:Split;src:url(narrow.ttf);unicode-range:U+0400-04FF}
                  @font-face {font-family:Split;src:url(regular.woff2);unicode-range:U+0000-00FF}
                } #split {font-family:Split}</style>Direct text""", ["Direct text"]),
            ("""<p style="position:absolute;z-index:1;background:white;width:500px;height:300px">Paper</p>
                <figure style="margin:0"><svg style="position:relative;z-index:2" width="300" height="250">
                <rect width="100" height="100" fill="blue"/><text y="60">Ink</text></svg></figure>
                <svg width="200" height="200"><image href="icon.png" width="180" height="180"/></svg>""",
             ["Paper", "Ink"]),
            (plot("1.2m", "900k"), ["Visible bars", "Monthly fees"]),
            (plot("($120)", "$10"), ["Visible bars", "Monthly fees"]),
            (plot("-$50", "$80"), ["Monthly fees"]),
            ("""<div style="isolation:isolate;position:relative">Front
                <div style="position:absolute;inset:0;background:maroon;z-index:-1"></div></div>
                <table><tr><td><span style="display:flex;position:relative;isolation:isolate;padding:12px">Key
                  <i style="position:absolute;inset:0;z-index:-1;background:gold"></i></span></td><td>Help</td></tr>
                <tr><td>Back</td><td>Desk</td></tr></table>""", ["Front", "Key"]),
            ("""<img src="strip.webp" style="position:absolute;left:-100px;width:200px;height:200px;object-fit:cover">
                <img src="strip.webp" style="width:300px;height:180px;object-fit:cover;object-position:right">""", []),
        ]
        # 8 × 4 opaque WebP. Two different crops should share one original-size picture.
        (self.root / "strip.webp").write_bytes(base64.b64decode("UklGRhwAAABXRUJQVlA4TA8AAAAvB8AAAAcQ0f/+ByKi/wEA"))
        html = "".join(f'<section class="slide" id="{("split" if i == 5 else f"s{i}")}">{body}</section>'
                       for i, (body, _) in enumerate(cases, 1))
        target, report = self.convert("cases", html)
        data = inspection.inspect_pptx(target, len(cases), text=True)
        for i, ((_, expected), slide) in enumerate(zip(cases, data["slides"]), 1):
            with self.subTest(slide=i):
                text = " ".join(slide["text"].split())
                for word in expected:
                    self.assertIn(word, text)
                self.assertNotIn("Hidden", text)
        self.assertEqual(data["embeddedWorkbookCount"], 1)
        for i in [7, 8]:
            self.assertIn("Mixed units", json.dumps(report["slides"][i-1]["notes"]))
        ns = inspection.NS
        with zipfile.ZipFile(target) as deck:
            slides = [ET.fromstring(deck.read(f"ppt/slides/slide{i}.xml")) for i in range(1, len(cases)+1)]
            for note in [b"First note", b"Last note"]:
                self.assertIn(note, deck.read("ppt/notesSlides/notesSlide1.xml"))
            self.assertEqual(len(slides[1].findall(".//p:pic", ns)), 2)
            self.assertIn(b"a%20b?q=caf%C3%A9", deck.read("ppt/slides/_rels/slide3.xml.rels"))
            merged = slides[2].findall(".//a:tcPr", ns)
            self.assertIsNotNone(merged[0].find("a:lnB/a:solidFill", ns))
            for cell, side in [(1, "lnL"), (1, "lnB"), (3, "lnT"), (3, "lnR")]:
                self.assertIsNotNone(merged[cell].find(f"a:{side}/a:noFill", ns))
            self.assertIsNone(slides[3].find(".//a:br", ns))
            face = slides[4].find(".//a:latin", ns).get("typeface")
            self.assertTrue(face.startswith("Raleway") and "Narrow" not in face, face)
            self.assertIn(face, [f["typeface"] for f in report["fonts"]["embedded"]])
            drawing = "".join(slides[5].find("p:cSld/p:spTree", ns).itertext())
            self.assertLess(drawing.index("Paper"), drawing.index("Ink"))
            self.assertIsNotNone(slides[5].find(".//p:pic", ns))
            for name in deck.namelist():
                if name.endswith(".svg"):
                    self.assertNotIn(b"icon.png", deck.read(name))
            tree = list(slides[9].find("p:cSld/p:spTree", ns))
            # The wide plate belongs behind Front. The narrow one sits in
            # the cell below and must precede the native table, not cover it.
            plates = [(int(n.find("p:spPr/a:xfrm/a:ext", ns).get("cx")), i)
                      for i, n in enumerate(tree) if n.find("p:spPr/a:solidFill", ns) is not None]
            (_, badge), (_, plate) = sorted(plates)
            front = next(i for i, n in enumerate(tree) if "Front" in "".join(n.itertext()))
            self.assertLess(plate, front)
            self.assertIn("Key", "".join(slides[9].find(".//a:tbl", ns).itertext()))
            self.assertLess(badge, next(i for i, n in enumerate(tree) if n.find(".//a:tbl", ns) is not None))
            rels = ET.fromstring(deck.read("ppt/slides/_rels/slide11.xml.rels"))
            targets = {r.get("Target") for r in rels if r.get("Type").endswith("/image")}
            self.assertEqual(len(targets), 1)
            media = deck.read("ppt/" + targets.pop().removeprefix("../"))
            # JPEG start-of-frame: precision 8, height 4, width 8.
            self.assertIn(b"\xff\xc0\x00\x11\x08\x00\x04\x00\x08", media)
            crops = slides[10].findall(".//a:srcRect", ns)
            self.assertEqual(len(crops), 2)
            self.assertNotEqual(crops[0].attrib, crops[1].attrib)
            chart = deck.read("ppt/charts/chart1.xml")
            labels = ET.fromstring(chart).find(".//c:dLbls", ns)
            self.assertEqual(labels.find("c:showVal", ns).get("val"), "1")
            self.assertIn('"$"', labels.find("c:numFmt", ns).get("formatCode"))
            self.assertIn(b">-50<", chart)
            with zipfile.ZipFile(io.BytesIO(deck.read("ppt/embeddings/chart1.xlsx"))) as book:
                self.assertIn(b">-50<", book.read("xl/worksheets/sheet1.xml"))

    def test_chart_amounts_units_and_series_are_visible_on_a_plain_slide(self):
        # A legend alone cannot tell a reader the amount or unit. Placing labels
        # on all three points at the same height would hide them on a line chart.
        multi = ("stacked-column", "stacked-bar", "stacked-area", "line", "column", "area")
        series = """<tr><th>Month</th><th>A</th><th>B</th><th>C</th></tr>
                <tr><td>Jan</td><td>40 kg</td><td>30 kg</td><td>10 kg</td></tr>
                <tr><td>Feb</td><td>20 kg</td><td>20 kg</td><td>20 kg</td></tr>"""
        single = "<tr><th>Day</th><th>Weight</th></tr>" + "".join(
            f"<tr><td>{day}</td><td>{day+8} kg</td></tr>" for day in range(1, 9))
        plots = (*multi, "column", "pie", "doughnut")
        charts = "".join(f"""<figure data-chart="{kind}" style="margin:0;width:560px;height:285px;font-size:24px">
                <table hidden>{series if i < len(multi) else single}</table></figure>"""
                         for i, kind in enumerate(plots))
        html = f'<section class="slide" style="background:white;display:grid;grid-template-columns:repeat(3,570px)">{charts}</section>'
        target, _ = self.convert("scales", html)
        self.assertEqual(inspection.inspect_pptx(target, 1)["embeddedWorkbookCount"], len(plots))
        ns = inspection.NS
        with zipfile.ZipFile(target) as deck:
            theme = ET.fromstring(deck.read("ppt/theme/theme1.xml"))
            colors = {n.tag.split("}")[-1]: n[0].get("val") for n in theme.find(".//a:clrScheme", ns)}
            colors.update(tx1=colors["dk1"], bg1=colors["lt1"])
            stacked = ET.fromstring(deck.read("ppt/charts/chart1.xml"))
            fills = [f[0].get("val") for f in stacked.findall(".//c:ser/c:spPr/a:solidFill", ns)]
            paints = {colors.get(c, c) for c in fills}
            self.assertEqual(len(paints), 3)
            self.assertNotIn("FFFFFF", paints)
            for i, kind in enumerate(plots):
                with self.subTest(chart=kind):
                    plot = ET.fromstring(deck.read(f"ppt/charts/chart{i+1}.xml"))
                    self.assertEqual(len(plot.findall(".//c:ser", ns)), 3 if i < len(multi) else 1)
                    labels = plot.find(".//c:dLbls", ns)
                    if kind in ("pie", "doughnut"):
                        self.assertEqual(labels.find("c:showVal", ns).get("val"), "1")
                        self.assertIn("kg", labels.find("c:numFmt", ns).get("formatCode"))
                        continue
                    axis = plot.find(".//c:valAx", ns)
                    self.assertEqual(axis.find("c:delete", ns).get("val"), "0")
                    self.assertNotEqual(axis.find("c:tickLblPos", ns).get("val"), "none")
                    self.assertIn("kg", axis.find("c:numFmt", ns).get("formatCode"))
                    self.assertNotEqual(labels.find("c:showVal", ns).get("val"), "1")

    def test_lost_and_glued_words_in_the_written_file_block_promotion(self):
        # Inject a faulty ZIP writer, not a fake inspector. The command must catch
        # both a lost repeat and a missing separator in the artifact it would ship.
        hook = self.root / "damage.cjs"
        hook.write_text("""const JSZip = require('node:module').createRequire(process.argv[1])('jszip');
            const original = JSZip.prototype.generateAsync;
            JSZip.prototype.generateAsync = async function (...args) {
              const slide = 'ppt/slides/slide1.xml';
              if (this.file(slide)) this.file(slide, (await this.file(slide).async('string'))
                .replace('Count each box', 'Counteach').replace('Weekly review', 'Weeklyreview')
                .replace('US -12% $8 1.25 2² once', 'us 12 8 125 22 once once'));
              return original.apply(this, args);
            };""")
        before = self.output.read_bytes()
        result = subprocess.run(["node", "--require", hook, self.entry, self.source, self.output],
                                capture_output=True, text=True, timeout=100)
        self.assertEqual(result.returncode, 1, result.stdout + result.stderr)
        errors = " ".join(json.loads(result.stdout)["errors"])
        self.assertRegex(errors, "Slide 1: .*Weekly, review")
        for changed in ("box", "US", "-12%", "$8", "1.25", "2²"):
            self.assertIn(changed, errors)
        self.assertRegex(errors, "extra or duplicated words: .*once")
        self.assertEqual(self.output.read_bytes(), before)

    def test_interrupted_inspection_leaves_no_candidate_or_partial_deck(self):
        # Signal only the Node process we started, after it writes its candidate.
        hook = self.root / "stop.cjs"
        hook.write_text("""const child = require('node:child_process');
            const real = child.execFile;
            child.execFile = function (file, args, ...rest) {
              if (args[0].endsWith('pptx_inspection.py') && require('node:fs').existsSync(args[1]))
                process.kill(process.pid, 'SIGTERM');
              return real(file, args, ...rest);
            };
            require('node:module').syncBuiltinESMExports();""")
        before = self.output.read_bytes()
        result = subprocess.run(["node", "--require", hook, self.entry, self.source, self.output],
                                text=True, capture_output=True, timeout=100)
        self.assertNotEqual(result.returncode, 0)
        self.assertIn("inspection failed", result.stdout)
        self.assertEqual(self.output.read_bytes(), before)
        self.assertFalse(list(self.root.glob(".pptx-*")))

    def test_an_editor_preserving_the_export_comment_cannot_lose_its_changes(self):
        target = self.root / "repacked.pptx"
        with zipfile.ZipFile(self.output) as src, zipfile.ZipFile(target, "w") as edited:
            edited.comment = src.comment
            for name in src.namelist():
                data = src.read(name)
                if name == "ppt/slides/slide1.xml":
                    data = data.replace(b"Weekly review", b"Approved review")
                    self.assertIn(b"Approved review", data)
                edited.writestr(name, data)
        before = target.read_bytes()
        result = subprocess.run(["node", self.entry, self.source, target], capture_output=True, timeout=20)
        self.assertNotEqual(result.returncode, 0)
        self.assertIn("edits", json.loads(result.stderr)["error"])
        self.assertEqual(target.read_bytes(), before)

    def test_foreign_presentation_is_never_overwritten(self):
        target = self.root / "edited.pptx"
        target.write_bytes(b"edited")
        result = subprocess.run(["node", self.entry, self.source, target], capture_output=True, timeout=20)
        self.assertNotEqual(result.returncode, 0)
        self.assertIn("edits", json.loads(result.stderr)["error"])
        self.assertEqual(target.read_bytes(), b"edited")

    def test_ambiguous_or_unrelated_report_is_not_overwritten(self):
        other = self.root / "other.json"
        other.write_text('{"kind":"pptx-conversion","work":"unrelated"}')
        before = self.output.read_bytes()
        for flags, problem in [(["--report", other], "not a conversion report"),
                               (["--report", other, "--report", self.report], "DECK.html")]:
            result = subprocess.run(["node", self.entry, self.source, self.output, *flags],
                                    capture_output=True, timeout=20)
            self.assertNotEqual(result.returncode, 0)
            self.assertIn(problem, json.loads(result.stderr)["error"])
            self.assertEqual(json.loads(other.read_text())["work"], "unrelated")
            self.assertEqual(self.output.read_bytes(), before)

    @unittest.skipUnless(os.environ.get("DECKS_TEST_NATIVE_RENDER") == "1", "enable LibreOffice/Poppler with DECKS_TEST_NATIVE_RENDER=1")
    def test_real_render_binds_the_actual_file_and_every_slide_at_the_requested_dpi(self):
        result = subprocess.check_output([sys.executable, SCRIPTS / "render_pptx.py", self.output,
                                          "--expect-slides", "5", "--dpi", "96"], timeout=100)
        report = json.loads(result)
        self.assertEqual(report["artifact"], report["source"]["files"][0])
        self.assertEqual(report["native"], inspection.inspect_pptx(self.output, 5))
        self.assertEqual([row["slide"] for row in report["slides"]], [1, 2, 3, 4, 5])
        self.assertEqual({(row["width"], row["height"]) for row in report["slides"]}, {(1280, 720)})
        self.assertTrue(all((self.root / row["screenshot"]["path"]).is_file() for row in report["slides"]))
        self.assertTrue(report["renderer"]["pdfFonts"])
        self.assertFalse((self.root / "proof/pptx-visual-review.json").exists())


if __name__ == "__main__":
    unittest.main()
