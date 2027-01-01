"""Native producer/OOXML tests; rendering is an explicitly enabled integration."""
from __future__ import annotations

import base64
import importlib.util
import io
import json
import os
import re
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

    def test_export_checks_sizes_outside_slides_and_picture_formats(self):
        for part, markup, issue in [
            ("ppt/slideMasters/slideMaster1.xml", '<ext cx="30" cy="-1"/>', "invalid cy"),
            ("ppt/slideLayouts/slideLayout2.xml", '<ext cy="30"/>', "invalid cx"),
            ("ppt/slideLayouts/slideLayout2.xml", "<xfrm/>", "missing position or size"),
            ("ppt/charts/chart1.xml", '<srgbClr val="undefined"/>', "invalid color"),
            ("ppt/media/photo.svg", '<svg><image href="photo.png"/></svg>', "unexpected SVG"),
            ("ppt/media/photo.jpg", "RIFF....WEBP", "unexpected picture format"),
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

    def test_a_font_name_in_another_encoding_stops_nothing(self):
        listing = "import sys; sys.stdout.buffer.write(b'Garamond Italiqu\\xe9\\nArial\\n')"
        self.assertEqual(renderer.run([sys.executable, "-c", listing]).splitlines()[1], "Arial")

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


def colors_in(deck):
    """Reads the colors under a node, whether written there or named after the theme."""
    theme = ET.fromstring(deck.read("ppt/theme/theme1.xml"))
    scheme = {n.tag.split("}")[-1]: n[0].get("val") for n in theme.find(".//a:clrScheme", inspection.NS)}
    names = ET.fromstring(deck.read("ppt/slideMasters/slideMaster1.xml")).find("p:clrMap", inspection.NS)
    scheme.update({name: scheme[slot] for name, slot in names.items()})  # a dark deck swaps text and background
    return lambda node: [scheme.get(c.get("val"), c.get("val")) for c in node.iter() if c.tag.endswith(("}srgbClr", "}schemeClr"))]


@unittest.skipUnless(os.environ.get("DECKS_TEST_NATIVE_PPTX") == "1", "enable the installed producer with DECKS_TEST_NATIVE_PPTX=1")
class NativeProducerIntegrationTests(unittest.TestCase):
    """Run the actual command, including Chrome."""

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
        font = SKILL / "styles/smooth-operator/fonts/Raleway-wght.ttf"
        # One static WOFF2 and one variable TTF sharing a typographic
        # family. Only the second face's subfamily indicates its width.
        make = """import subset from 'subset-font'; import fs from 'node:fs';
          process.stdout.write(await subset(fs.readFileSync(process.argv[1]), undefined,
            {keepAllGlyphs:true, targetFormat:'woff2', variationAxes:{wght:400}}));"""
        (cls.root / "regular.woff2").write_bytes(subprocess.check_output(
            ["node", "--input-type=module", "-e", make, font], cwd=SKILL, timeout=30))
        (cls.root / "wide.ttf").write_bytes(font.read_bytes().replace(
            "Thin".encode("utf-16be"), "Wide".encode("utf-16be")))
        css = (SKILL / "runtime/deck-stage.css").read_text()
        js = (SKILL / "runtime/deck-stage.js").read_text()
        cls.source.write_text("""<!doctype html><html lang="en"><title>Weekly review</title>
          <meta charset="utf-8"><style>""" + css + """
          @font-face {font-family:Normal; src:url(regular.woff2)}
          @font-face {font-family:Expanded; src:url(wide.ttf)}
          .slide {padding:60px;font:42px/1.2 Normal;transition:none}
          h1 {font:64px Expanded} th, td {padding:12px}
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
            <div aria-label="Two plates" style="position:absolute;left:1150px;top:380px;width:400px;height:300px;background:cyan">Paper</div>
            <div aria-label="Two plates" style="position:absolute;left:1350px;top:380px;width:400px;height:300px;background:magenta;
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
        self.assertTrue(any("Wide" in f["typeface"] for f in self.summary["fonts"]["embedded"]))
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
        with self.assertRaisesRegex(ValueError, "wrong worksheet cells"):
            inspection._chart_data(ET.fromstring(chart.replace(b"Sheet1!$B$2:", b"Sheet1!$C$2:")),
                                   self.parts["ppt/embeddings/chart1.xlsx"])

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
        self.assertIn(b'descr="Two plates"', slide)
        self.assertNotIn(b"Two plates; Two plates", slide)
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

    def test_inline_objects_isolates_and_fallback_stay_in_their_own_space(self):
        target, report = self.convert("runs", """
          <section class="slide"><p style="width:390px">All fares include
            <b style="display:inline-block;background:navy;color:white">return travel</b> after noon</p>
            <s style="margin-right:60px">Old</s>New
            <style>.tick::before{content:"✓";margin-right:22px}</style><p class="tick">Done</p></section>
          <section class="slide" dir="rtl" lang="ar"><p>العام <bdi dir="ltr">$42.3M</bdi> البنك</p>
            <p>جناح 4B · 5 وحدات، €45 و 15% خصم</p><p>€45</p><table><tr><td><span dir="ltr">+18.5%</span></td></tr></table></section>
          <section class="slide"><p style="font:60px Arial">North ↗ South ⚠</p>
            <div style="display:flex"><b style="font:800 48px system-ui">Estimated results reached a new record</b>
            <span>Note</span></div></section>""")
        ns = inspection.NS
        with zipfile.ZipFile(target) as deck:
            a, b, c = [ET.fromstring(deck.read(f"ppt/slides/slide{i}.xml")) for i in (1, 2, 3)]
        boxes = ["".join(t.text or "" for t in s.findall(".//a:t", ns)) for s in a.findall(".//p:sp", ns)]
        for label in ("return travel", "after", "noon", "Old", "New", "✓", "Done"):
            self.assertIn(label, boxes)
        self.assertNotIn("\u00a0", "".join(boxes))
        for value in ("$42.3M", "+18.5%"):
            p = next(p for p in b.findall(".//a:p", ns) if value in "".join(p.itertext()))
            self.assertEqual(p.find("a:pPr", ns).get("rtl"), "0")
            self.assertEqual(p.find("a:r/a:rPr", ns).get("lang"), "en-US")
            self.assertEqual(p.find("a:r/a:rPr/a:rtl", ns).get("val"), "0")
        # Between Arabic words the browser itself turns "€45" and "15%" round; only what it doesn't is marked.
        marked = [r.findtext("a:t", namespaces=ns) for r in b.iterfind(".//a:r", ns) if r.find("a:rPr/a:rtl", ns) is not None]
        self.assertEqual([t.replace("\u200e", "|") for t in marked], ["$42.3M", "|4B · 5|", "|€|45", "+18.5%"])
        for r in c.findall(".//a:r", ns):
            value = r.findtext("a:t", namespaces=ns)
            if value in ("↗", "⚠"):
                self.assertEqual(r.find("a:rPr/a:latin", ns).get("typeface"), "Segoe UI Symbol")
            elif "Estimated" in value and "system interface font" in json.dumps(report["fonts"]):
                self.assertLess(int(r.find("a:rPr", ns).get("spc", "0")), 0)
        self.assertEqual(sum(r.text in ("↗", "⚠") for r in c.findall(".//a:t", ns)), 2)

    def test_a_line_moved_in_stays_in_its_text_box(self):
        icon = '<i style="display:inline-block;width:40px;height:20px"></i>'
        target, _ = self.convert("indents", f"""
          <section class="slide"><style>.slide{{font:30px/1.4 Arial}} p{{width:500px;margin:0 0 30px}}
              h1{{font:150px/.8 Arial;margin:150px}}</style>
            <h1 style="rotate:-5deg">Sea<br><span style="display:inline-block;margin-left:48px">Legs</span></h1></section>
          <section class="slide"><h1>Up<br><span style="margin-left:80px">and</span><br>
            <span style="margin-left:160px">down</span><br>again</h1></section>
          <section class="slide"><h1 style="rotate:-5deg">Sea <span style="margin-left:48px">Legs</span></h1></section>
          <section class="slide"><p>{icon} An icon stands before a paragraph that wraps over three lines of this box.</p>
            <p>The icon stands after a paragraph that wraps over the lines of this box {icon}</p>
            <p>{icon.replace("height:20px", "height:90px;vertical-align:middle")} A tall icon moves the second line of this
              paragraph down.</p></section>""")
        ns = inspection.NS
        slides = []
        with zipfile.ZipFile(target) as deck:
            for i in range(1, 5):
                boxes = {}
                for shape in ET.fromstring(deck.read(f"ppt/slides/slide{i}.xml")).findall(".//p:sp", ns):
                    paragraphs = shape.findall(".//a:p", ns)
                    text = "|".join("".join("|" if n.tag.endswith("}br") else n.findtext("a:t", "", ns) for n in p)
                                    for p in paragraphs)
                    moved = [tuple(round(int(p.find("a:pPr", ns).get(k)) / 6350) for k in ("marL", "indent"))
                             for p in paragraphs if p.find("a:pPr", ns) is not None]
                    boxes[text] = moved, shape.find("p:spPr", ns)
                slides.append(boxes)
        self.assertEqual(slides[0]["Sea|Legs"][0], [(48, -48)])
        self.assertEqual(slides[1]["Up|and|down|again"][0], [(80, -80), (0, 160)])
        # A piece of a turned line has only its own line's height: PowerPoint seats a taller box's words elsewhere.
        for word in ("Sea", "Legs"):
            self.assertAlmostEqual(int(slides[2][word][1].find("a:xfrm/a:ext", ns).get("cy")) / 6350, 120, delta=1)
        first = next(v for k, v in slides[3].items() if re.match("An icon.*three lines of this box", k))
        self.assertGreater(first[0][0][1], 40)
        texts = [line for k in slides[3] for line in k.split("|")]
        self.assertTrue(any(re.match("The icon stands after.*of this box$", x) for x in texts), texts)
        self.assertTrue(any(x.startswith("A tall icon") and "down" not in x for x in texts), texts)

    def test_unicode_ranges_can_change_in_the_middle_of_an_editable_word(self):
        make = """import subset from 'subset-font'; import fs from 'node:fs';
          for (const [file, text] of [['west','Lódz'], ['east','Łź']])
            fs.writeFileSync(process.argv[2]+'/'+file+'.woff2',
              await subset(fs.readFileSync(process.argv[1]), text, {targetFormat:'woff2'}));"""
        source = SKILL / "styles/smooth-operator/fonts/Raleway-wght.ttf"
        subprocess.run(["node", "--input-type=module", "-e", make, source, self.root],
                       cwd=SKILL, check=True, timeout=30)
        target, report = self.convert("ranges", """
          <section class="slide" style="font-family:Places"><style>
            @font-face {font-family:Places;font-weight:400 700;src:url(west.woff2);unicode-range:U+0-FF}
            @font-face {font-family:Places;font-weight:400 700;src:url(east.woff2);unicode-range:U+01??}
          </style><h1 style="font:700 72px Places">Łódź</h1>
          <table><tr><td>Łódź</td><td>Lodz</td></tr></table></section>""")
        ns = inspection.NS
        with zipfile.ZipFile(target) as deck:
            slide = ET.fromstring(deck.read("ppt/slides/slide1.xml"))
        faces = {f["typeface"] for f in report["fonts"]["embedded"] if not f.get("missingGlyphs")}
        self.assertEqual(len(faces), 2)
        self.assertEqual(len(report["fonts"]["embedded"]), 4)
        by_weight = []
        for box in (slide.find(".//p:sp", ns), slide.find(".//a:tc", ns)):
            runs = box.findall(".//a:r", ns)
            self.assertEqual([r.findtext("a:t", namespaces=ns) for r in runs], ["Ł", "ód", "ź"])
            by_weight.append([r.find("a:rPr/a:latin", ns).get("typeface") for r in runs])
            self.assertEqual(set(by_weight[-1]), faces)
        self.assertEqual(*by_weight)
        self.assertEqual(slide.find(".//a:tc//a:defRPr/a:latin", ns).get("typeface"), by_weight[1][0])

    def test_each_script_keeps_the_typeface_the_browser_drew_it_in(self):
        make = """import subset from 'subset-font'; import fs from 'node:fs';
          for (const [file, name, text] of [['west','Raleway','Lódz Kyoto. '], ['east','VictorMono','Łź12']])
            fs.writeFileSync(process.argv[2]+'/'+file+'.woff2',
              await subset(fs.readFileSync(process.argv[1]+'/'+name+'-wght.ttf'), text, {targetFormat:'woff2'}));"""
        subprocess.run(["node", "--input-type=module", "-e", make, SKILL / "styles/smooth-operator/fonts", self.root],
                       cwd=SKILL, check=True, timeout=30)
        target, report = self.convert("scripts", """
          <section class="slide"><style>@font-face {font-family:West;src:url(west.woff2)}
            @font-face {font-family:East;src:url(east.woff2)} .slide {font-size:48px}</style>
          <div style="font-family:West,East"><h2>Łódź</h2><ol><li>ód</li></ol></div>
          <p dir="rtl" lang="ar" style="font-family:East,West">12.1</p></section>
          <section class="slide" lang="ja" style="font-family:West,Arial"><h2>ód Łź 4.2 Łź</h2><h3>ód ✓</h3>
          <p>Kyoto עברית</p><p lang="zh-CN">简体</p></section>""")
        ns = inspection.NS
        with zipfile.ZipFile(target) as deck:
            slides = [ET.fromstring(deck.read(f"ppt/slides/slide{n}.xml")) for n in (1, 2)]
        lines = [[[(r.findtext("a:t", namespaces=ns), r.find("a:rPr/a:latin", ns).get("typeface"), r.find("a:rPr", ns).get("lang"))
                   for r in p.iterfind("a:r", ns)] for p in slide.iterfind(".//a:p", ns)] for slide in slides]
        words = lambda line: [text for text, *_ in line]
        with self.subTest("a second font of the deck travels too, and numbers a list"):
            title, item, number = lines[0]
            self.assertEqual([words(title), words(item), words(number)], [["Ł", "ód", "ź"], ["\u200b", "ód"], ["12.1"]])
            self.assertEqual({face for _, face, _ in title}, {f["typeface"] for f in report["fonts"]["embedded"]})
            self.assertEqual([face for _, face, _ in item], [face for _, face, _ in title[:2]])
            lacking = {c for f in report["fonts"]["embedded"] for c in f.get("missingGlyphs") or ()}
            self.assertEqual(lacking - set("简体"), {"\u2713"})  # A computer without a Chinese font lacks those too.
            self.assertNotIn("lacks", json.dumps(report["slides"][0]))
        with self.subTest("letters from a font of the computer name it, and lone symbols stay with their text"):
            title, mark, mixed, chinese = lines[1]
            self.assertEqual([words(title), words(mark)], [["ód ", "Łź 4.2 Łź"], ["ód \u2713"]])
            here = {f["typeface"] for f in report["fonts"]["notEmbedded"] if "of this computer" in f["why"]}
            self.assertIn(title[1][1], here)
            self.assertNotIn(title[0][1], here)
        with self.subTest("only what the file names no typeface for is left to PowerPoint"):
            [note] = [note for note in report["slides"][1]["notes"] if "some of these characters" in note["what"]]
            self.assertEqual(note["elements"], ['<h3> "ód \u2713" (h3 1)'])
        with self.subTest("Hebrew in a Japanese deck reads from right to left, in one line with the words beside it"):
            self.assertEqual([lang for _, _, lang in mixed], ["ja-JP", "he-IL"])
            self.assertIsNone(slides[1].find(".//a:rtl", ns))
        with self.subTest("Apple's own Chinese typeface is out of PowerPoint's reach, and one of Office's stands in"):
            if sys.platform == "darwin":
                self.assertEqual([face for _, face, _ in chinese], ["Microsoft YaHei"])

    def test_layout_paint_and_notes_follow_the_visible_objects(self):
        pages = [
            """<style>.items::before,.items::after {content:"";display:block;height:4px;background:red}
              .items p:first-child{font-size:70px}.items p:nth-child(even) b{font-size:52px}
              .items p:last-child{font-size:60px}</style>
              <div class="items"><p>North</p><p><b>East</b></p><p>West</p></div>""",
            """<div style="background-color:navy;color:white;height:200px;
              background-image:linear-gradient(oklch(70% .1 40 / .3),color-mix(in oklch,red,transparent))">
              Tonight</div><div style="opacity:.5;background:black;color:white;height:260px">
              Morning<div style="background:yellow;color:black">Report</div></div>""",
            """<div style="position:relative;overflow:hidden;width:500px;height:300px">
              <svg width="800" height="200"><rect width="800" height="200" fill="navy"/></svg>
              <svg style="position:absolute;left:650px" width="100" height="80"><text y="50">Offstage</text></svg>
              <div style="position:absolute;width:480px;right:-100px;top:50px;text-align:center;
              background:gold;transform:rotate(22deg)">Live</div>
              <div style="position:absolute;bottom:-75px;right:-30px;font-size:180px">79</div></div>""",
            """<div style="margin:100px;width:400px;height:200px;box-shadow:40px 10px 24px black;
              transform:skewX(16deg);background:gold">Badge</div>
              <div style="border:1px solid grey;border-left:20px solid red;border-radius:30px;
              outline:5px dashed navy;background:white">Notice</div>
              <table style="border-collapse:collapse"><tr><td style="border-bottom:7px double navy">
              Total</td></tr></table>""",
            """<div style="clip-path:polygon(0 0,95% 0,100% 50%,95% 100%,0 100%)">
              <p style="font-variant-caps:all-small-caps">Marker</p></div>
              <input type="checkbox" checked><input type="checkbox">
              <a href="tel:123">Reception</a> or <a href="#other">Rebook</a>
              <p><ruby>東京<rt>とうきょう</rt></ruby></p>
              <div style="width:450px;transform:scaleX(-1)">East</div>
              <div style="width:450px;transform:scaleX(-2)">West</div>""",
            """<figure data-chart="doughnut"><svg width="420" height="420" viewBox="0 0 840 840">
              <circle r="340" cx="420" cy="420" stroke="crimson" stroke-width="48" fill="none"
              stroke-dasharray="80 24" stroke-dashoffset="40"/>
              <text x="400" y="420" font-size="120">5</text><text x="380" y="500" font-size="40">Blue</text></svg>
              <table hidden><tr><th>Class</th><th>Qty</th></tr><tr><td>Blue</td><td>5</td></tr>
                <tr><td>Red</td><td>4</td></tr></table></figure>""",
            """<pre style="font:30px monospace;overflow:hidden;width:560px">line_01234567890123456789012345678901234567890123456789</pre>
              <div style="width:430px;box-sizing:border-box;border:30px double gold;background:navy;
                height:130px"></div>""",
        ]
        target, report = self.convert("paint", "".join(f'<section class="slide">{body}</section>' for body in pages))
        ns = inspection.NS
        with zipfile.ZipFile(target) as deck:
            order, layers, crop, edges, _, _, code = [
                ET.fromstring(deck.read(f"ppt/slides/slide{i}.xml")) for i in range(1, len(pages) + 1)]
            # The chart's words take the small size in the ring as shown, not that of its big number.
            self.assertIn('<a:defRPr sz="1000"', deck.read("ppt/charts/chart1.xml").decode())
        notes = [s["notes"] for s in report["slides"]]
        sizes = {r.findtext("a:t", namespaces=ns): r.find("a:rPr", ns).get("sz")
                 for r in order.findall(".//a:r", ns)}
        self.assertEqual([sizes[k] for k in ("North", "East", "West")], ["3500", "2600", "3000"])
        self.assertIsNone(layers.find(".//a:gradFill", ns))
        self.assertGreaterEqual(len(layers.findall(".//a:blip", ns)), 2)
        self.assertIn("Report", [t.text for t in layers.findall(".//a:t", ns)])
        self.assertIn("Live", [t.text for t in crop.findall(".//a:t", ns)])
        self.assertIn("79", json.dumps(notes[2]))
        self.assertNotIn("Offstage", "".join(crop.itertext()))
        for pic in crop.findall(".//p:pic/p:spPr/a:xfrm", ns):
            for axis, limit in [("x", 560), ("y", 360)]:
                pos = int(pic.find("a:off", ns).get(axis))
                size = int(pic.find("a:ext", ns).get("c" + axis))
                self.assertLessEqual(pos + size, limit * 6350 + 1)
        self.assertEqual(len(crop.findall(".//p:pic", ns)), 3)
        self.assertGreater(int(edges.find(".//p:pic/p:spPr/a:xfrm/a:ext", ns).get("cy")), 250 * 6350)
        self.assertIsNotNone(edges.find(".//p:sp/p:spPr/a:blipFill", ns))
        self.assertIsNotNone(edges.find(".//a:tcPr/a:lnB[@cmpd='dbl']", ns))
        self.assertNotIn("outline-style", json.dumps(notes[3]))
        self.assertNotIn("matrix", json.dumps(notes[3:]))
        self.assertNotIn("all-small-caps", json.dumps(notes[4]))
        self.assertIn("leave a gap", json.dumps(notes[4]))
        labels = {n["what"]: n["elements"] for n in notes[4]}
        self.assertEqual(len(labels["Mirrored artwork"]), 2)
        self.assertEqual(len({v for rows in labels.values() for v in rows if v.startswith("<input")}), 2)
        links = labels["A link with no portable destination"]
        for word in ("Reception", "Rebook"):
            self.assertIn(word, str(links))
        self.assertEqual(report["slides"][5]["objects"].get("chart"), 1)
        self.assertNotIn("stroke-dashoffset", json.dumps(notes[5]))
        self.assertIn("Text cut off by its box", json.dumps(notes[6]))
        line = next(r for r in code.findall(".//a:r", ns)
                    if r.findtext("a:t", namespaces=ns).startswith("line_0123456789"))
        self.assertLess(int(line.find("a:rPr", ns).get("spc", "0")), 0)
        widths = {int(ext.get("cx")) for ext in code.findall(".//p:sp/p:spPr/a:xfrm/a:ext", ns)}
        self.assertTrue({430 * 6350, 400 * 6350}.issubset(widths))

    def test_lining_figures_in_a_font_with_no_default_script_features(self):
        # Remove the default script's feature list in memory, leaving Latin's
        # intact. The reference is a digit shaped *in a Latin word*.
        probe = """import {openFont, embedFont} from './scripts/pptx/fonts.mjs';
          import * as hb from 'harfbuzzjs'; import fs from 'node:fs';
          const source = await openFont(fs.readFileSync(process.argv[1]));
          const face = bytes => new hb.Font(new hb.Face(new hb.Blob(bytes)));
          const font = face(source.sfnt);
          const g = Buffer.from(font.face.referenceTable('GSUB'));
          const start = g.readUInt16BE(4);
          const script = start + g.readUInt16BE(g.indexOf('DFLT') + 4);
          source.sfnt.writeUInt16BE(0, source.sfnt.indexOf(g) + script + g.readUInt16BE(script) + 4);
          const shape = text => {
            const b = new hb.Buffer(); b.addText(text); b.guessSegmentProperties();
            hb.shape(face(source.sfnt), b, [hb.Feature.fromString('lnum')]);
            return b.getGlyphInfosAndPositions().at(-1).codepoint;
          };
          const eot = await embedFont(source, {}, 'Lining', {kern:true, language:'en', features:'lnum'});
          const embedded = face(eot.subarray(-eot.readUInt32LE(4)));
          console.log(JSON.stringify([shape('1'), shape('A1'), embedded.glyph(49)]));"""
        plain, lining, actual = json.loads(subprocess.check_output(
            ["node", "--input-type=module", "-e", probe, self.root / "regular.woff2"], cwd=SKILL, timeout=30))
        self.assertNotEqual(plain, lining)
        self.assertEqual(lining, actual)

    def test_a_letter_drawn_by_its_neighbors_is_kerned_as_typed(self):
        # Nightstall draws the Y of this word with a second shape. PowerPoint for Mac kerns the Y that was typed.
        probe = """import {openFont, embedFont} from './scripts/pptx/fonts.mjs';
          import * as hb from 'harfbuzzjs'; import fs from 'node:fs';
          const source = await openFont(fs.readFileSync('styles/two-inks/fonts/Nightstall-Regular.ttf'));
          const eot = await embedFont(source, {}, 'Headline', {strings: ['NOBODY.']});
          const font = new hb.Font(new hb.Face(new hb.Blob(eot.subarray(-eot.readUInt32LE(4)))));
          const b = new hb.Buffer(); b.addText('NOBODY.'); b.guessSegmentProperties(); hb.shape(font, b);
          const [y, dot] = b.getGlyphInfosAndPositions().slice(-2).map(g => g.codepoint);
          const k = Buffer.from(font.face.referenceTable('kern')), pairs = {};
          for (let i = 18; i + 6 <= k.length; i += 6) pairs[[k.readUInt16BE(i), k.readUInt16BE(i + 2)]] = k.readInt16BE(i + 4);
          console.log(JSON.stringify([y !== font.glyph(89), pairs[[y, dot]], pairs[[font.glyph(89), font.glyph(46)]]]));"""
        other, drawn, typed = json.loads(subprocess.check_output(
            ["node", "--input-type=module", "-e", probe], cwd=SKILL, timeout=30))
        self.assertTrue(other)
        self.assertLess(drawn, 0)
        self.assertEqual(typed, drawn)

    def test_small_pages_use_the_painted_text_and_only_unambiguous_chart_data(self):
        def plot(a, b):
            return f"""<figure data-chart="column" style="width:650px;height:340px">
                <div style="width:100px;height:150px;background:navy"></div><figcaption>Monthly fees</figcaption>
                <table hidden><tr><th>Plan</th><th>Fee</th></tr>
                <tr><td>First</td><td>{a}</td></tr><tr><td>Second</td><td>{b}</td></tr></table></figure>"""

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
                  @font-face {font-family:Split;src:url(wide.ttf);unicode-range:U+0400-04FF}
                  @font-face {font-family:Split;src:url(regular.woff2);unicode-range:U+0000-00FF}
                } #split {font-family:Split}</style>Direct text""", ["Direct text"]),
            ("""<p style="position:absolute;z-index:1;background:white;width:500px;height:300px">Paper</p>
                <figure style="margin:0"><svg style="position:relative;z-index:2" width="300" height="250">
                <rect width="100" height="100" fill="blue"/><text y="60">Ink</text></svg></figure>
                <svg width="200" height="200"><image href="icon.png" width="180" height="180"/></svg>""",
             ["Paper", "Ink"]),
            (plot("1.2m", "900k"), ["Monthly fees"]),
            (plot("($120)", "$10"), ["Monthly fees"]),
            (plot("-$50", "$80"), ["Monthly fees"]),
            ("""<div style="isolation:isolate;position:relative">Front
                <div style="position:absolute;inset:0;background:maroon;z-index:-1"></div></div>
                <table><tr><td><span style="display:flex;position:relative;isolation:isolate;padding:12px">Key
                  <i style="position:absolute;inset:0;z-index:-1;background:gold"></i></span></td><td>Help</td></tr>
                <tr><td>Back</td><td>Desk</td></tr></table>""", ["Front", "Key"]),
            ("""<img src="strip.webp" style="position:absolute;left:-100px;width:200px;height:200px;object-fit:cover">
                <img src="strip.webp" style="width:300px;height:180px;object-fit:cover;object-position:right">""", []),
            ("""<p style="font-variant-numeric:lining-nums">14678</p><p style="font-kerning:none">Stop</p>
                <p style="font-size:100px;transform:rotate(-5deg) scaleX(1.3)">Wide</p>
                <p style="font-size:100px;transform:scaleX(.65)">Tight</p><p>AV</p>""", ["14678", "Stop"]),
            # Enlarging the final row of an opaque photograph must not fade to white.
            ("""<svg style="position:absolute;left:1020px;top:332px;display:block"
                       width="201" height="564" viewBox="0 0 201 564">
                <svg width="201" height="564" viewBox="0 999 1000 1" preserveAspectRatio="none">
                  <image id="edge" width="1000" height="1000" preserveAspectRatio="none"/></svg>
                <path d="M0 10H201" stroke="white"/></svg>
                <script>{
                  const image = document.createElement('canvas');
                  image.width = 975; image.height = 1300;
                  const ctx = image.getContext('2d');
                  ctx.fillRect(0, 0, image.width, image.height);
                  document.getElementById('edge').setAttribute('href', image.toDataURL('image/jpeg'));
                }</script>""", []),
            ("""<svg width="720" height="400"><defs><linearGradient id="turned">
                <stop stop-color="red"/><stop offset="1" stop-color="blue"/></linearGradient></defs>
                <g transform="rotate(19 160 160)"><path d="M60 60h200v160H60Z" fill="url(#turned)"/></g>
                <path d="M310 10L390 240L290 80H460L270 250Z" fill="blue"/>
                <path d="M500 20L600 60L640 100L520 150Z" fill="red"/></svg>""", []),
            ("""<table style="table-layout:fixed;width:336px;border-spacing:0">
                <tr><td style="padding:0 0 0 30px">A</td></tr>
                <tr><td style="padding:0 0 0 30px"><span style="font:40px monospace">ABCDEFGHIJKL</span></td></tr>
                </table>
                <table style="table-layout:fixed;width:616px;border-collapse:collapse;font:40px monospace">
                  <thead style="border-bottom:5px solid">
                    <tr><td style="text-align:right;padding:0 16px 0 0">Header<br>One two four</td><td>Item</td></tr>
                  </thead><tbody><tr><td rowspan="2">Group</td><td>First</td></tr><tr><td>Second</td></tr>
                    <tr><td style="border-top:6px solid">Next</td>
                      <td style="text-align:right;padding-right:40px;white-space:nowrap">No more room</td>
                    </tr></tbody>
                </table>""", ["ABCDEFGHIJKL", "One two four", "Group", "Next"]),
            ("""<style>#s16 {background:white}</style>
                <p style="position:absolute;left:60px;top:60px;margin:0">Shadow</p>
                <svg style="position:absolute;left:60px;top:60px" width="300" height="120">
                  <defs><mask id="cut"><rect width="300" height="120" fill="white"/></mask></defs>
                  <rect fill="black" opacity=".6" width="300" height="120"/>
                  <g mask="url(#cut)"><rect style="mix-blend-mode:hard-light" fill="red" width="40" height="40"/></g>
                </svg>""", ["Shadow"]),
            ("""<div style="width:200px;height:120px;background:white;
                box-shadow:0 0 0 8px navy,0 0 0 11px red,0 0 45px orange"></div>
                <div style="width:200px;height:120px;background:#ffe00020;box-shadow:0 0 0 5px navy"></div>""", []),
            ("""<p style="paint-order:stroke fill;-webkit-text-stroke:18px navy;
                font-size:96px;color:gold">Verse</p>""", ["Verse"]),
            # White multiply ink can be opaque in isolation but must not hide a title.
            ("""<style>#s19 {background:white}</style>
                <p style="position:absolute;left:60px;top:60px;margin:0">Title</p>
                <svg style="position:absolute;left:60px;top:60px" width="300" height="120">
                  <g style="mix-blend-mode:multiply">
                    <rect fill="white" width="300" height="120"/>
                    <rect fill="#80a0ff" width="300" height="80"/>
                  </g>
                </svg>""", ["Title"]),
            (plot("10", "20").replace("<td>10", '<td data-value="500">10'), ["Monthly fees"]),
            (plot("-10", "20").replace("column", "pie"), ["Monthly fees"]),
            (plot("10", "20").replace("</div>", "Visible bars</div>"), ["Visible bars", "Monthly fees"]),
            ("""<style>.initial::first-letter { color: red; font-size: 70px }</style>
                <p class="initial">Seven</p><p style="text-emphasis:dot">Priority</p>
                <ul><li>Outer<ul><li>Inner</li></ul></li></ul>
                <div aria-label="Cut tile" style="background:navy;width:96px;height:96px;
                  border-radius:20px;corner-shape:scoop"></div>""", ["Seven", "Priority", "Outer", "Inner"]),
            ("""<table><tr><td>Margin</td><td style="position:relative;background:lightgray">
                <i style="position:absolute;inset:0 70% 0 0;background:navy"></i>
                <span style="position:relative">Forecast</span></td>
                <td><a href="https://example.org/budget">Budget</a></td></tr></table>""",
             ["Margin", "Forecast", "Budget"]),
            ("""<img src="badge.svg" width="800" height="450" alt="Badge">
                <img src="fake.jpg" width="80" height="40" alt="Strip">""", []),
            # A single series name and values on a line chart are in the workbook, not on the slide.
            (plot("10", "20").replace("</div>", "Fee</div>"), ["Fee", "Monthly fees"]),
            (plot("10", "20").replace("column", "line").replace("</div>", "10</div>"), ["10", "Monthly fees"]),
        ]
        # 8 × 4 opaque WebP. Two different crops should share one original-size picture.
        (self.root / "strip.webp").write_bytes(base64.b64decode("UklGRhwAAABXRUJQVlA4TA8AAAAvB8AAAAcQ0f/+ByKi/wEA"))
        (self.root / "fake.jpg").write_bytes((self.root / "strip.webp").read_bytes())
        (self.root / "badge.svg").write_text(
            '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1600 900"><circle cx="640" cy="450" r="200"/></svg>')
        html = "".join(f'<section class="slide" id="{("split" if i == 5 else f"s{i}")}">{body}</section>'
                       for i, (body, _) in enumerate(cases, 1))
        target, report = self.convert("cases", html)
        data = inspection.inspect_pptx(target, len(cases), text=True)
        for i, ((_, expected), slide) in enumerate(zip(cases, data["slides"]), 1):
            with self.subTest(slide=i):
                text = " ".join(slide["text"].replace("\u00ad", "").split())
                for word in expected:
                    self.assertIn(word, text)
                self.assertNotIn("Hidden", text)
        self.assertEqual(data["embeddedWorkbookCount"], 1)
        for i, why in [(7, "“900k” in the hidden table has another unit"), (8, "“($120)” in the hidden table is not one number as “en”")]:
            self.assertIn(why, json.dumps(report["slides"][i-1]["notes"], ensure_ascii=False))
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
            self.assertTrue("Raleway" in face and "Wide" not in face, face)
            self.assertIn(face, [f["typeface"] for f in report["fonts"]["embedded"]])
            drawing = "".join(slides[5].find("p:cSld/p:spTree", ns).itertext())
            self.assertLess(drawing.index("Paper"), drawing.index("Ink"))
            self.assertIsNotNone(slides[5].find(".//p:pic", ns))
            self.assertFalse(any(name.endswith(".svg") for name in deck.namelist()))
            self.assertIn("\u00ad", "".join(slides[3].itertext()))
            for i, why in [(20, "data-value"), (21, "Negative slice"), (22, "“Visible bars”, which the chart"),
                           (26, "“Fee”, which the chart"), (27, "“10”, which the chart")]:
                self.assertIn(why, json.dumps(report["slides"][i-1]["notes"], ensure_ascii=False))
            css = json.dumps(report["slides"][22]["notes"])
            for fragment in ["text-emphasis", "Priority", "corner-", "Cut tile"]:
                self.assertIn(fragment, css)
            self.assertNotIn("first-letter", css)
            initial = next(r for r in slides[22].iterfind(".//a:r", ns) if r.findtext("a:t", namespaces=ns) == "S")
            rest = next(r for r in slides[22].iterfind(".//a:r", ns) if r.findtext("a:t", namespaces=ns) == "even")
            self.assertEqual(initial.find("a:rPr", ns).get("sz"), "3500")
            self.assertNotEqual(*[r.find(".//a:solidFill/*", ns).get("val") for r in (initial, rest)])
            self.assertIsNotNone(slides[22].find(".//p:pic", ns))
            self.assertIsNotNone(slides[22].find(".//a:buChar[@char='◦']", ns))
            self.assertIsNotNone(slides[23].find(".//a:tc//a:rPr/a:hlinkClick", ns))
            layers = list(slides[23].find("p:cSld/p:spTree", ns))
            label = next(i for i, n in enumerate(layers) if "Forecast" in "".join(n.itertext()))
            bar = next(i for i, n in enumerate(layers) if n.find("p:spPr/a:solidFill", ns) is not None)
            self.assertLess(bar, label)
            # A filename isn't a format, and SVG's default intrinsic width isn't its resolution.
            rels = ET.fromstring(deck.read("ppt/slides/_rels/slide25.xml.rels"))
            images = [deck.read("ppt/" + r.get("Target").removeprefix("../"))
                      for r in rels if r.get("Type").endswith("/image")]
            self.assertTrue(any(img.startswith(b"\xff\xd8\xff") for img in images))
            png = next(img for img in images if img.startswith(b"\x89PNG"))
            self.assertGreaterEqual(int.from_bytes(png[16:20], "big"), 800)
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
            faces = {r.find("a:t", ns).text: r.find("a:rPr/a:latin", ns).get("typeface")
                     for r in slides[11].findall(".//a:r", ns) if r.find("a:rPr/a:latin", ns) is not None}
            with self.subTest(case="custom names"):
                for word in ["14678", "Stop"]:
                    self.assertFalse(faces[word].startswith("Raleway"), faces)
            with self.subTest(case="kerning"):
                # The supplied Raleway has a negative AV pair in GPOS only.
                # Check the final glyph IDs and the classic pair, not just
                # the presence of a kern attribute on the paragraph.
                pair = """import * as hb from 'harfbuzzjs'; import fs from 'node:fs';
                  const eot = fs.readFileSync(0);
                  const f = new hb.Font(new hb.Face(new hb.Blob(eot.subarray(-eot.readUInt32LE(4)))));
                  if (f.face.getName(1,'en') === process.argv[1]) {
                    const k = Buffer.from(f.face.referenceTable('kern') ?? []);
                    for (let i=18; i+6<=k.length; i+=6)
                      if (k.readUInt16BE(i) === f.glyph(65) && k.readUInt16BE(i+2) === f.glyph(86))
                        console.log(k.readInt16BE(i+4));
                  }"""
                amounts = [subprocess.check_output(["node", "--input-type=module", "-e", pair, faces["AV"]],
                                                   cwd=SKILL, input=deck.read(n), timeout=30)
                           for n in deck.namelist() if n.endswith(".fntdata")]
                self.assertTrue(any(int(x) < 0 for x in amounts if x))
            with self.subTest(case="stretch"):
                alternatives = [pic.get("descr") for pic in slides[11].findall(".//p:pic/p:nvPicPr/p:cNvPr", ns)]
                self.assertEqual(alternatives, ["Wide", "Tight"])
                self.assertIn("not editable", json.dumps(report["slides"][11]["notes"]))

            # Sample the stored artwork, not just its position in the file.
            images = []
            for number in (13, 16, 19):
                rels = ET.fromstring(deck.read(f"ppt/slides/_rels/slide{number}.xml.rels"))
                strip = next(r.get("Target") for r in rels if r.get("Type").endswith("/image"))
                images.append(base64.b64encode(deck.read("ppt/" + strip.removeprefix("../"))).decode())
            sample = """import {launchBrowser} from './scripts/browser_runtime.mjs';
              import fs from 'node:fs'; await using browser = await launchBrowser();
              const page = await browser.newPage();
              const pixels = await page.evaluate(images => Promise.all(images.map(async data => {
                const pic = await createImageBitmap(new Blob([Uint8Array.fromBase64(data)]));
                const ctx = new OffscreenCanvas(2, 2).getContext('2d');
                ctx.drawImage(pic, -pic.width/2, 2-pic.height);
                const edge = [...ctx.getImageData(0, 0, 1, 1).data];
                ctx.fillStyle = 'white'; ctx.fillRect(0, 0, 2, 2);
                ctx.drawImage(pic, -pic.width/2, -pic.height/2);
                return [edge, [...ctx.getImageData(0, 0, 1, 1).data]];
              })), JSON.parse(fs.readFileSync(0,'utf8'))); console.log(JSON.stringify(pixels));"""
            (edge, _), (shadow, _), (blank, ink) = json.loads(subprocess.check_output(
                ["node", "--input-type=module", "-e", sample], cwd=SKILL,
                input=json.dumps(images).encode(), timeout=40))
            with self.subTest(case="photo edge"):
                self.assertEqual(edge[3], 255)
            with self.subTest(case="isolated blend"):
                self.assertEqual(shadow, [0, 0, 0, 153])
            with self.subTest(case="neutral ink"):
                self.assertEqual(blank[3], 0)
                # Repaint on white: partial ink must not be faded twice.
                for channel, want in zip(ink, (128, 160, 255, 255), strict=True):
                    self.assertAlmostEqual(channel, want, delta=1)
            with self.subTest(case="shadows that only spread are lines, one outside the other"):
                self.assertEqual(report["slides"][16]["notes"], [])
                lines = [ln for ln in slides[16].findall(".//p:spPr/a:ln", ns) if ln.find("a:solidFill", ns) is not None]
                self.assertEqual([ln.get("w") for ln in lines], ["50800", "19050", "31750"])
                navy, red, again = [ET.tostring(ln.find("a:solidFill", ns)) for ln in lines]
                self.assertTrue(navy == again != red)
                self.assertEqual(len(slides[16].findall(".//a:outerShdw", ns)), 1)
            with self.subTest(case="stroke loss"):
                self.assertIsNotNone(slides[17].find(".//a:rPr/a:ln", ns))
                self.assertIn("paint-order", json.dumps(report["slides"][17]["notes"]))
            with self.subTest(case="tilted gradient"):
                self.assertIsNone(slides[13].find(".//a:gradFill", ns))
            with self.subTest(case="winding rule"):
                self.assertIn("overlapping fill", json.dumps(report["slides"][13]["notes"]))
                self.assertIsNotNone(slides[13].find(".//a:custGeom", ns))  # plain path stays native
            with self.subTest(case="cell edge"):
                left, right = slides[14].findall(".//a:tbl", ns)
                margins = [int(x.get("marL")) for x in left.findall(".//a:tcPr", ns)]
                self.assertEqual(margins, [30 * 6350] * 2)
            cells = right.findall(".//a:tc", ns)
            with self.subTest(case="explicit line breaks"):
                self.assertEqual(int(cells[0].find("a:tcPr", ns).get("marR")), 16 * 6350)
                final = cells[0].findall(".//a:rPr", ns)[-1]
                self.assertLess(int(final.get("spc", "0")), 0)
            with self.subTest(case="section border"):
                self.assertEqual(int(cells[0].find("a:tcPr/a:lnB", ns).get("w")), 5 * 6350)
            with self.subTest(case="merged cell meets a border"):
                self.assertEqual(int(cells[2].find("a:tcPr/a:lnB", ns).get("w")), 6 * 6350)
            with self.subTest(case="nowrap overflow"):
                self.assertLess(int(cells[-1].find("a:tcPr", ns).get("marR")), 30 * 6350)
            chart = deck.read("ppt/charts/chart1.xml")
            labels = ET.fromstring(chart).find(".//c:dLbls", ns)
            self.assertEqual(labels.find("c:showVal", ns).get("val"), "1")
            self.assertIn('"$"', labels.find("c:numFmt", ns).get("formatCode"))
            self.assertIn(b">-50<", chart)
            with zipfile.ZipFile(io.BytesIO(deck.read("ppt/embeddings/chart1.xlsx"))) as book:
                self.assertIn(b">-50<", book.read("xl/worksheets/sheet1.xml"))

    def test_paint_lines_and_type_that_come_from_around_an_element_reach_it(self):
        chart = """<figure data-chart="column" style="margin:0;padding:30px;width:600px;height:400px;background:#112233;color:white;font-family:Normal">
            <figcaption style="height:50px">Shares</figcaption><svg width="500" height="250"><rect width="90" height="90"/></svg>
            <table hidden style="color:#111111"><tr><th>Plan</th><th style="color:#111111">Old</th><th>New</th></tr>
            <tr><td>First</td><td>10</td><td>20</td></tr></table></figure>"""
        cases = {
            "gradient": '<div style="width:400px;height:90px;background:linear-gradient(90deg,#000,#fff)"></div>'
                '<div style="width:400px;height:90px;background:linear-gradient(90deg,#f00,rgba(0,0,255,.25))"></div>',
            "list": '<ol style="font-weight:400"><li><b>Bold</b> start</li><li>Plain <b>end</b></li><li><b>All</b></li></ol>',
            "marks": """<div style="position:absolute;left:300px;top:100px;width:500px;padding:20px;background:#123456;color:white;font:32px Arial">
                <ol style="margin:0;padding-left:1.2em"><li>Close to the edge</li></ol></div>
                <ol style="margin:300px 0 0;padding:0;list-style-position:inside;font:32px Arial"><li>Within</li></ol>
                <ol style="width:900px;text-align:center;font:32px Arial"><li>Middle</li></ol>""",
            "initial": """<style>#i p{width:520px;margin:60px;font:32px/1.3 Arial} #i p::first-letter{float:left;font-size:120px;line-height:.8;color:#aa2244;padding-right:12px}
                #i blockquote::before{content:"“"} #i blockquote::first-letter{color:#0000ff}</style><div id="i"><p style="text-align:justify">Last week we went out for lunch near the river,
                and nobody wanted to go back to the office before the rain had stopped.</p><blockquote>Quoted</blockquote></div>""",
            "shade": """<svg width="1000" height="700"><defs><filter id="far" x="0" y="0" width="1000" height="700" filterUnits="userSpaceOnUse">
                <feDropShadow dx="25" dy="48" stdDeviation="20" flood-opacity=".42"/></filter><filter id="tight" x="0" y="0" width="1.1" height="1.2">
                <feGaussianBlur stdDeviation="20"/></filter></defs><rect x="200" y="200" width="500" height="170" fill="#ff6035" filter="url(#far)"/>
                <circle cx="900" cy="60" r="20"/><g filter="url(#tight)"><rect x="200" y="500" width="500" height="100" fill="#ff6035"/></g></svg>
                <img src="icon.png" alt="Lifted" style="position:absolute;left:1200px;top:300px;width:200px;height:200px;filter:drop-shadow(30px 40px 10px #000)">""",
            "table": """<table style="border-spacing:0;width:800px">
                <tr style="background:linear-gradient(90deg,#ff0000,#0000ff)"><td style="width:400px">Left</td><td>Right</td></tr></table>
                <table style="border-spacing:0;width:800px"><colgroup><col><col style="background:#ffcc00"></colgroup>
                <tr style="background:#000000"><td style="background:rgba(255,255,255,.5)">Mixed</td><td>Dark</td></tr>
                <tr><td>Bare</td><td>Column</td></tr></table>""",
            "strike": '<div style="text-decoration:line-through"><p>Gone</p><p style="display:inline-block">Stays</p></div>',
            "lettering": """<h2 style="width:400px;background:linear-gradient(90deg,#ff0000,#0000ff);background-clip:text;color:transparent"><b>Fade</b></h2>
                <h3 style="background:radial-gradient(#123456,#654321);background-clip:text;color:transparent">Round</h3>""",
            "drawing": """<svg style="display:block;background:#abcdef" width="600" height="120"><text x="20" y="60">Near<tspan x="400" y="90">Far</tspan></text></svg>
                <svg width="300" height="120"><g opacity=".5"><g><rect width="90" height="90"/><rect x="50" width="90" height="90"/></g></g></svg>""",
            "columns": """<div style="columns:3;column-gap:60px;column-rule:4px solid #aa5500;width:660px;height:200px;column-fill:auto">
                <p style="margin:0;height:180px">One</p><p style="margin:0;height:180px">Two</p></div>""",
            "corners": """<div style="width:400px;height:100px;border-radius:30%;background:navy"></div>
                <div style="width:400px;border-radius:40px;overflow:hidden"><p style="margin:0;height:100px;border:4px solid red;background:gold">Lid</p></div>
                <div style="width:400px;border-radius:40px;overflow:hidden"><table style="border-spacing:0;width:400px;height:80px;background:#abcdef"><tr><td>Ground</td><td>only</td></tr></table></div>
                <div style="width:400px;border-radius:40px;overflow:hidden"><table style="border-spacing:0;width:400px"><tr><td>Painted</td><td style="background:red">cell</td></tr></table></div>""",
            "edges": """<style>#e table{border-collapse:collapse;border:2px solid #dd0000;border-radius:14px;overflow:hidden;width:400px}</style>
                <div id="e"><table><tr><td style="border-bottom:2px solid #0000dd">Cut</td></tr><tr><td style="border-bottom:2px solid #0000dd">off</td></tr></table>
                <table><tr><td style="border:6px solid #00aa00">Wider</td></tr><tr><td style="border:6px solid #00aa00">line</td></tr></table></div>""",
            "spread": """<div style="columns:2;column-gap:40px;width:840px;text-align:justify;font:24px/1.5 Arial"><p style="margin:0">Full-corridor construction
                emits an estimated 1.18 million tonnes, dominated by tunnel linings and bridge steel. Requiring blended cement cuts upfront carbon by a third, and
                electrified trains displace 1.9 million annual regional flights alongside a drop in urban fumes along the approach ramps.</p></div>
                <p style="width:400px;text-align:justify;font:24px/1.3 Arial">Full-corridor construction emits an estimated 1.18 million tonnes, dominated by
                tunnel linings and bridge steel.<br>Requiring blended cement cuts upfront carbon by a third.</p>""",
            "chart": chart,
            "palette": """<figure data-chart="column" style="margin:0;width:900px;height:400px;background:#112233;color:white"><svg width="900" height="400"></svg>
                <table hidden><tr><th>Plan</th><th style="color:#5fe0c5">A</th>""" + "".join(f"<th>{name}</th>" for name in "BCDEFGHI") +
                "</tr><tr><td>First</td>" + "<td>10</td>" * 9 + "</tr></table></figure>",
            "ink": """<h1 style="position:absolute;left:60px;top:60px;margin:0">Covered</h1>
                <div><div style="position:absolute;left:60px;top:60px;width:400px;height:80px;background:gold;mix-blend-mode:multiply"></div></div>""",
            "letters": '<p style="font-family:Normal">Go \u2197 up</p>',
            "blank": """<table style="border-collapse:collapse;width:700px;font:30px Normal;text-align:right"><thead><tr style="color:white;background:navy"><th>Item</th><th></th></tr></thead>
                <tr><td>Calls</td><td style="font-size:32px"></td></tr><tr><td colspan="2" style="padding:0;height:6px"></td></tr></table>""",
            "spill": """<table style="table-layout:fixed;width:600px;border-spacing:0;font:30px Normal"><tr><td style="width:100px;padding:0;white-space:nowrap">A line that runs on</td><td></td></tr></table>""",
            "heads": "".join(f"""<figure data-chart="column" style="margin:0;width:500px;height:300px"><svg width="500" height="300"></svg>
                <table hidden><thead style="color:white"><tr><th>Plan</th><th style="{own}">Old</th></tr></thead><tr><td>First</td><td>10</td></tr></table></figure>"""
                for own in ("", "color:white")),
        }
        target, report = self.convert("around", "".join(f'<section class="slide" style="background:white">{body}</section>' for body in cases.values()))
        ns = inspection.NS
        notes = {name: json.dumps(slide["notes"]) for name, slide in zip(cases, report["slides"])}
        with zipfile.ZipFile(target) as deck:
            slides = {name: ET.fromstring(deck.read(f"ppt/slides/slide{i}.xml")) for i, name in enumerate(cases, 1)}
            plot, many, inherited, unseen = (ET.fromstring(deck.read(f"ppt/charts/chart{i}.xml")) for i in (1, 2, 3, 4))
            colors = colors_in(deck)

        def saying(name, word, tag="p:sp"):
            return next(n for n in slides[name].iterfind(f".//{tag}", ns) if word in "".join(n.itertext()))

        def left(node):
            return int(node.find(".//a:off", ns).get("x"))

        with self.subTest("two colors get their middle, which PowerPoint would mix paler"):
            fades = slides["gradient"].findall(".//a:gradFill", ns)
            self.assertEqual([colors(fade) for fade in fades], [["000000", "808080", "FFFFFF"], ["FF0000", "CC0033", "0000FF"]])
        with self.subTest("a number has the type of its item, not of the first word"):
            items = saying("list", "Bold").findall(".//a:p", ns)
            self.assertEqual([[(r.findtext("a:t", namespaces=ns), r.find("a:rPr", ns).get("b")) for r in p.findall("a:r", ns)][0] for p in items],
                             [("\u200b", "0"), ("Plain ", "0"), ("\u200b", "0")])
            self.assertEqual(len(slides["list"].findall(".//a:buFontTx", ns)), 3)
        with self.subTest("a number stands as far from its words as in the browser, or is named"):
            close = saying("marks", "Close")
            hung = close.find(".//a:pPr", ns)
            start = left(close) + int(close.find(".//a:bodyPr", ns).get("lIns")) + int(hung.get("marL")) + int(hung.get("indent"))
            self.assertAlmostEqual(start / 6350, 300 + 20 + 1.2 * 32 - 1.112 * 32, delta=2)
            within = saying("marks", "Within")
            self.assertEqual("".join(t.text for t in within.iterfind(".//a:t", ns)), "1. Within")
            self.assertEqual(within.find(".//a:pPr", ns).get("indent"), "0")
            self.assertNotIn("list-style-position", notes["marks"])
            [moved] = [note["elements"] for note in report["slides"][list(cases).index("marks")]["notes"] if note["what"].startswith("Words in another place")]
            self.assertIn("“1.”", " ".join(moved))
        with self.subTest("a large first letter stands beside its words, whose lines keep their places"):
            [letter, first, second] = [saying("initial", word) for word in ("L", "ast week", "near the")]
            self.assertEqual("".join(t.text for t in letter.iterfind(".//a:t", ns)), "L")
            self.assertEqual([letter.find(".//a:rPr", ns).get("sz"), colors(letter.find(".//a:rPr", ns))], ["6000", ["AA2244"]])
            self.assertGreater(left(first), left(letter) + 60 * 6350)
            self.assertEqual(left(first), left(second))
            self.assertTrue(any(int(r.get("spc", 0)) > 20 for r in second.iterfind(".//a:rPr", ns)), "a justified line on its own spreads its spaces")
            self.assertIn("“Quoted", "".join(slides["initial"].itertext()))
            self.assertIn("::first-letter color: rgb(0, 0, 255)", notes["initial"])
            self.assertNotIn("font-size", notes["initial"])
        with self.subTest("a picture has room for all its filter paints, and no more"):
            frames = []
            for pic in slides["shade"].iterfind(".//p:pic", ns):
                at, size = pic.find(".//a:off", ns), pic.find(".//a:ext[@cx]", ns)
                x, y, w, h = [round(int(v) / 6350) for v in (at.get("x"), at.get("y"), size.get("cx"), size.get("cy"))]
                frames.append((x, y, x + w, y + h))
            far, tight, lifted = sorted(frames, key=lambda f: (f[0] > 1000, f[1]))
            self.assertGreaterEqual(far[3], 60 + 370 + 48 + 50)  # 2.5 deviations below the offset nothing is left to see
            self.assertLessEqual(far[2], 60 + 1000)
            self.assertEqual(tight[2:], (60 + 750, 60 + 620))
            self.assertGreaterEqual(lifted[3], 500 + 40 + 20)
            self.assertIn("<rect> in <svg> at 260,260 (500\\u00d7170)", notes["shade"])
        with self.subTest("a cell shows its row, section and column"):
            fills = [colors(list(cell.find("a:tcPr", ns))[-1]) for cell in slides["table"].findall(".//a:tc", ns)]
            self.assertEqual([fills[0][0], fills[0][-1], fills[1][0], fills[1][-1]], ["FF0000", "800080", "800080", "0000FF"])
            self.assertEqual(fills[2:4] + fills[5:], [["808080"], ["000000"], ["FFCC00"]])
        with self.subTest("a line runs through every block that flows"):
            struck = {r.findtext("a:t", namespaces=ns): r.find("a:rPr", ns).get("strike") for r in slides["strike"].iterfind(".//a:r", ns)}
            self.assertEqual([struck["Gone"], struck["Stays"]], ["sngStrike", None])
        with self.subTest("what someone types into an empty cell looks like the rest, and a thin row stays thin"):
            ends = [cell.find(".//a:endParaRPr", ns) for cell in slides["blank"].iterfind(".//a:tc", ns)]
            sizes = [end.get("sz") for end in ends]
            self.assertEqual(sizes, ["1500", "1500", "1500", "1600", "100", "100"])
            self.assertEqual([colors(ends[1]), ends[1].get("b")], [["FFFFFF"], "1"])
            self.assertEqual(ends[3].find("a:latin", ns).get("typeface"), ends[2].find("a:latin", ns).get("typeface"))
            self.assertEqual([p.get("algn") for p in slides["blank"].iterfind(".//a:pPr", ns)], ["r"] * 4)
        with self.subTest("an empty cell leaves its room to a line that runs over it"):
            self.assertGreater(int(slides["spill"].find(".//a:gridCol", ns).get("w")), 200 * 6350)
            self.assertEqual([end.get("sz") for end in slides["spill"].iterfind(".//a:endParaRPr", ns)], ["1500", "1500"])
        with self.subTest("a chart takes the color a heading asks for, not one it inherits, and names one nobody can see"):
            self.assertNotIn("FFFFFF", colors(inherited.find(".//c:ser/c:spPr", ns)))
            self.assertEqual(colors(unseen.find(".//c:ser/c:spPr", ns)), ["FFFFFF"])
            [hidden] = [note for note in report["slides"][list(cases).index("heads")]["notes"] if "color of the background" in note["what"]]
            self.assertEqual([hidden["what"], len(hidden["elements"])], ["“Old” in the color of the background", 1])
        with self.subTest("words in the paint of what they stand in stay visible"):
            fade = colors(saying("lettering", "Fade").find(".//a:rPr/a:gradFill", ns))
            self.assertEqual(fade[0], "FF0000")
            self.assertNotEqual(fade[-1], "0000FF")  # the box goes on to the right of the word
            self.assertIn(colors(saying("lettering", "Round").find(".//a:rPr/a:solidFill", ns))[0], ("123456", "654321"))
        with self.subTest("a drawing keeps its ground, and labels their places"):
            self.assertIn(["ABCDEF"], [colors(fill) for fill in slides["drawing"].findall(".//p:spPr/a:solidFill", ns)])
            self.assertAlmostEqual(left(saying("drawing", "Far")) - left(saying("drawing", "Near")), 380 * 6350, delta=4 * 6350)
            self.assertIn("group opacity", notes["drawing"])
        with self.subTest("the line between two columns stands where both hold something"):
            rules = [n for n in slides["columns"].iterfind(".//p:sp", ns) if "AA5500" in colors(n)]
            self.assertEqual([left(n) - left(saying("columns", "One")) for n in rules], [210 * 6350])
            self.assertNotIn("column-rule", notes["columns"])
        with self.subTest("corners in percent are wider than tall"):
            path = slides["corners"].find(".//a:custGeom//a:path", ns)
            start, turn = [(int(p.get("x")), int(p.get("y"))) for p in path.iter() if p.tag.endswith("}pt")][:2]
            self.assertAlmostEqual(start[0] / int(path.get("w")), 0.3, delta=0.01)
            self.assertAlmostEqual(turn[0] / int(path.get("w")), 0.7, delta=0.01)
            for paint in ("FFD700", "ABCDEF"):  # a bordered box and a table's ground, both cut by a rounded container
                shape = next(n for n in slides["corners"].iterfind(".//p:sp", ns) if paint in colors(n))
                self.assertIsNotNone(shape.find("p:spPr/a:prstGeom[@prst='roundRect']", ns))
            [square] = [note for note in report["slides"][list(cases).index("corners")]["notes"] if note["what"] == "rounded table corners"]
            self.assertEqual(square["elements"], ['<table> "Painted cell" (table 2)'])
        with self.subTest("a table cut to round corners loses its own border's width of the line around it"):
            cut, wider = slides["edges"].findall(".//a:tbl", ns)
            self.assertNotIn("DD0000", colors(slides["edges"]))
            self.assertEqual([[c.tag[-3:] for c in cell.find("a:tcPr", ns) if colors(c)] for cell in cut.iterfind(".//a:tc", ns)], [["lnB"], ["lnT"]])
            widths = [{c.tag[-1]: int(c.get("w")) for c in cell.find("a:tcPr", ns) if colors(c)} for cell in wider.iterfind(".//a:tc", ns)]
            outer, inner = 4 * 6350, 6 * 6350
            self.assertEqual(widths, [{"L": outer, "R": outer, "T": outer, "B": inner}, {"L": outer, "R": outer, "T": inner, "B": outer}])
            [square] = [note for note in report["slides"][list(cases).index("edges")]["notes"] if note["what"] == "rounded table corners"]
            self.assertEqual(square["elements"], ['<table> "Wider line" (table 2)'])
        with self.subTest("spread lines keep the width of their column, and break by themselves"):
            boxes = [n for n in slides["spread"].iterfind(".//p:sp", ns) if n.find(".//a:pPr[@algn='just']", ns) is not None]
            self.assertEqual([round(int(n.find(".//a:ext[@cx]", ns).get("cx")) / 6350) for n in boxes], [400, 400, 400])
            self.assertEqual(slides["spread"].findall(".//a:br", ns), [])
            # PowerPoint leaves the last line of a paragraph alone, and spreads a line that ends in a break. The browser does the
            # opposite where a paragraph goes on in the next column (its spaces are widened) and at a break (a paragraph ends there).
            carried = [[r.find("a:t", ns).text for r in box.iterfind(".//a:r", ns) if int(r.find("a:rPr", ns).get("spc", 0)) > 20] for box in boxes]
            self.assertGreater(len(carried[0]), 2)
            self.assertEqual({text for texts in carried for text in texts}, {" "})
            self.assertEqual(carried[1:], [[]] * (len(boxes) - 1))
            self.assertEqual(len(boxes[-1].findall(".//a:p", ns)), 2)
        with self.subTest("a chart keeps its card, its room and the colors asked for"):
            card = next(n for n in slides["chart"].iterfind(".//p:sp", ns) if n.find("p:spPr/a:solidFill", ns) is not None)
            self.assertEqual(colors(card.find("p:spPr/a:solidFill", ns)), ["112233"])
            frame = slides["chart"].find(".//p:graphicFrame/p:xfrm", ns)
            at, size = frame.find("a:off", ns), frame.find("a:ext", ns)
            self.assertEqual([int(size.get("cx")), int(size.get("cy"))], [540 * 6350, 290 * 6350])
            self.assertEqual(int(at.get("x")) - left(card), 30 * 6350)
            old, new = [colors(s.find("c:spPr/a:solidFill", ns)) for s in plot.iterfind(".//c:ser", ns)]
            self.assertEqual(old, ["111111"])
            first, *others = [colors(s.find("c:spPr/a:solidFill", ns)) for s in many.iterfind(".//c:ser", ns)]
            self.assertEqual([first, len(others)], [["5FE0C5"], 8])
            self.assertNotIn(first, others)
            self.assertIn("categories in another typeface", notes["chart"])
            self.assertNotEqual(new, old)
        with self.subTest("words under an overprint are found outside its wrapper"):
            self.assertIn("show through less", notes["ink"])
            self.assertIn("Covered", "".join(slides["ink"].itertext()))
        with self.subTest("a missing letter is named, not numbered"):
            self.assertIn("it lacks \u2197;", json.dumps(report["fonts"]["notEmbedded"], ensure_ascii=False))

    def test_lines_of_several_colors_scripts_and_marks_stay_as_drawn(self):
        ramp = "background:linear-gradient(90deg,#ff0000,#0000ff);-webkit-background-clip:text;color:transparent"
        cases = {
            "ramp": f"""<h2 style="width:600px;margin:0;font:700 96px/1.1 Arial;{ramp}">Every line starts anew</h2>
                <p style="font:96px Arial">Grow <span style="{ramp}">fast</span></p>""",
            "struck": """<h1 style="font:40px Arial;color:#dd0000"><s style="text-decoration-thickness:6px">$14</s> $12 <s>$11</s></h1>
                <table style="border-spacing:0;font:40px Arial"><tr><td><s style="text-decoration-color:#dd0000">Hall</s></td><td>Yard</td></tr></table>""",
            "scripts": '<p style="font:40px Arial">Ward \u0645\u0631\u062d\u0628\u0627 \u0628\u0643\u0645 open, \u05e9\u05dc\u05d5\u05dd too</p>',
            "square": '<ul style="list-style:square;font:40px Arial"><li>Point</li></ul>',
            "faces": '<p style="font:40px Nowhere,Arial">Go \u2197 up</p>' + '<p style="font:20px Normal;margin:0">Go \u2197</p>' * 12
            + '<p style="font:20px Arial">a \u2197\u2197\u2197</p>',
        }
        target, report = self.convert("lines", "".join(f'<section class="slide">{body}</section>' for body in cases.values()))
        ns = inspection.NS
        notes = {name: slide["notes"] for name, slide in zip(cases, report["slides"])}
        with zipfile.ZipFile(target) as deck:
            slides = {name: ET.fromstring(deck.read(f"ppt/slides/slide{i}.xml")) for i, name in enumerate(cases, 1)}
            colors = colors_in(deck)

        def runs(name):
            return {r.findtext("a:t", namespaces=ns).strip(): r.find("a:rPr", ns) for r in slides[name].iterfind(".//a:r", ns)}

        def bounds(shape):
            at, size = shape.find(".//a:off", ns), shape.find(".//a:ext[@cx]", ns)
            return [int(v) / 6350 for v in (at.get("x"), at.get("y"), size.get("cx"), size.get("cy"))]

        with self.subTest("PowerPoint spreads a gradient over the whole line, whichever words have it"):
            def reds(run):
                return [round(int(stop.get("pos")) / 1000) for stop in run.iterfind(".//a:gs", ns) if colors(stop) == ["FF0000"]]
            self.assertEqual([reds(runs("ramp")[words]) for words in ("Every line", "starts anew")], [[0], [0]])
            self.assertAlmostEqual(reds(runs("ramp")["fast"])[-1], 62, delta=1)  # "Grow " takes that much of the line
        with self.subTest("a line in a color or weight of its own is drawn over the words"):
            self.assertEqual({text: run.get("strike") for text, run in runs("struck").items()},
                             {"$14 $12": None, "$11": "sngStrike", "Hall": None, "Yard": None})
            bars = [bounds(n) for n in slides["struck"].iterfind(".//p:sp", ns) if colors(n.find("p:spPr", ns)) == ["DD0000"]]
            self.assertEqual([round(h) for *_, h in bars], [6, 4])
            self.assertAlmostEqual(bars[0][2], 3 * 0.556 * 40, delta=1)
        with self.subTest("words of another direction get no room added between them"):
            self.assertEqual({text: run.get("spc") for text, run in runs("scripts").items() if abs(int(run.get("spc", 0))) > 20}, {})
        with self.subTest("a square is not the one a Mac shows as an emoji"):
            [mark] = slides["square"].iterfind(".//a:buFont", ns)
            self.assertEqual([mark.get("typeface"), slides["square"].find(".//a:buChar", ns).get("char")], ["Wingdings", "\u00a7"])
        with self.subTest("a text gets one note on its typefaces, and a long list ends with a count"):
            nowhere, lacking = [note for note in notes["faces"] if note["what"].startswith("The browser")]
            self.assertRegex(nowhere["what"], "^The browser used .* and .* for text set in Nowhere$")
            self.assertIn("drew some of these characters", lacking["what"])
            self.assertEqual([len(lacking["elements"]), lacking["elements"][-1]], [9, "and 4 more"])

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

    def test_a_chart_keeps_the_scale_that_its_figure_names(self):
        rows = "<tr><th>Month</th><th>A</th></tr><tr><th>May</th><td>99.1%</td></tr><tr><th>June</th><td>99.4%</td></tr>"
        below = rows.replace("99.1%", "-3%")
        stacks = """<tr><th>Month</th><th>A</th><th>B</th></tr><tr><th>May</th><td>0.1</td><td>0.2</td></tr>
                <tr><th>June</th><td>0.1</td><td>-0.1</td></tr>"""
        whole = stacks.replace("<td>0.1</td>", "<td>1000000000000</td>").replace("0.2", "1").replace("-0.1", "6")
        italian = '<tr><th>Mese</th><th>A</th></tr><tr><th>Maggio</th><td>1.200,5 kg</td></tr>'
        # The scale that the chart gets, or why the drawing stays
        cases = [
            ("line", 'data-min="99" data-max="100"', rows, ("99", "100")),
            ("column", 'data-min="99 %"', rows, ("99", None)),
            ("area", 'data-max="100"', rows, ("0", "100")),
            ("line", "", rows, ("0", None)),
            ("line", "", below, (None, None)),
            ("bar", 'data-min="−5" data-max="100%"', below, ("-5", "100")),
            ("stacked-column", 'data-min="-0.1" data-max="0.3"', stacks, ("-0.1", "0.3")),
            ("stacked-bar", 'data-max="1000000000006"', whole, ("0", "1000000000006")),
            ("stacked-bar", 'data-max="1000000000005"', whole, "Stacks from 0 to 1000000000006"),
            ("line", 'lang="it" data-min="1.000,5 kg" data-max="1.300 kg"', italian, ("1000.5", "1300")),
            ("line", 'data-min="99.2" data-max="100"', rows, "Values from 99.1 to 99.4"),
            ("stacked-area", 'data-min="-1" data-max="0.25"', stacks, "Stacks from -0.1 to 0.3"),
            ("stacked-bar", 'data-min="0.1" data-max="1"', stacks.replace("-0.1", "0.1"), "Stacks from 0 to 0.3"),
            ("line", 'data-min="99 kg"', rows, "is not a number like those"),
            ("line", 'data-min="low"', rows, "is not a number like those"),
            ("line", 'data-min="100" data-max="99"', rows, "A scale from 100 to 99"),
            ("pie", 'data-max="100"', rows, "has no scale"),
        ]
        target, report = self.convert("ends", "".join(
            f"""<section class="slide" style="background:white"><figure data-chart="{kind}" {ends} style="margin:0;width:900px;height:500px">
                <svg width="900" height="400" aria-label="Plot"><path d="M0 300L900 20" stroke="#225577" stroke-width="8"/></svg>
                <table hidden>{table}</table></figure></section>""" for kind, ends, table, _ in cases))
        ns, charts = inspection.NS, 0
        with zipfile.ZipFile(target) as deck:
            for (kind, ends, _, expected), slide in zip(cases, report["slides"]):
                with self.subTest(chart=f"{kind} {ends}"):
                    if isinstance(expected, str):
                        self.assertTrue(any(expected in note["what"] and "Kept the drawing" in note["how"] for note in slide["notes"]), slide["notes"])
                        self.assertNotIn("chart", slide["objects"])
                        self.assertTrue(slide["objects"], "the drawing is gone too")
                        continue
                    charts += 1
                    scaling = ET.fromstring(deck.read(f"ppt/charts/chart{charts}.xml")).find(".//c:valAx/c:scaling", ns)
                    self.assertEqual([node.tag.split("}")[-1] for node in scaling], ["orientation"] + [name for name, end in (("max", expected[1]), ("min", expected[0])) if end])
                    self.assertEqual(tuple(None if (node := scaling.find(f"c:{name}", ns)) is None else node.get("val") for name in ("min", "max")), expected)
                    how = next(note["how"] for note in slide["notes"] if note["what"] == "A chart with a data table")
                    starts, stops = (f"at {end}" if end else "where PowerPoint puts it" for end in expected)
                    self.assertIn(f"on a scale that starts {starts} and ends {stops}", how)
                    self.assertEqual("name its ends in data-min and data-max" in how, ends.count("data-") < 2)
        self.assertEqual(charts, 9)

    def test_the_words_of_a_chart_show_on_what_is_painted_behind_it(self):
        card = "position:absolute;inset:30px;"
        # The slide, what lies between it and the figure, the color of the drawing's words, the one they get in the chart
        cases = {
            "a card beside the figure": ("background:#2343A0", f'<div style="{card}background:#F5CBB6"></div>', "2343A0", "2343A0"),
            "a drawn card": ("background:#2343A0", f'<svg style="{card}" width="1860" height="1020"><rect width="1860" height="1020" fill="#F5CBB6"/></svg>', "2343A0", "2343A0"),
            "a card that lets much through": ("background:white", f'<div style="{card}background:black;opacity:.06"></div>', "101820", "101820"),
            "a drawn one that does": ("background:white", f'<svg style="{card}" width="1860" height="1020"><rect width="1860" height="1020" fill-opacity=".07"/></svg>', "101820", "101820"),
            "a card for no mouse": ("background:#2343A0", f'<div style="{card}background:#F5CBB6;pointer-events:none"></div>', "2343A0", "2343A0"),
            "a card that lets little through": ("background:#101820", f'<div style="{card}background:rgb(255 255 255/.9)"></div>', "101820", "101820"),
            "a gradient": ("background:linear-gradient(#101820,#203040)", "", "F0F0F0", "F0F0F0"),
            "a gradient over a color": ("background:linear-gradient(#101820,#203040) white", "", "F0F0F0", "F0F0F0"),
            "nothing but the slide": ("background:#101820", "", "F0F0F0", "F0F0F0"),
            "a card that is no element": ("background:#2343A0", f'<style>.card::before{{content:"";{card}background:#F5CBB6}}</style>', "2343A0", "2343A0"),
            # PowerPoint writes them beside the bars
            "words on dark bars": ("background:white", "", "FFFFFF", "000000"),
            "words on dark bars over a gradient": ("background:linear-gradient(#fff,#fdfdfd) white", "", "FFFFFF", "000000"),
            # The drawing stays, and so do the colors of its words
            "a word that no chart has": ("background:white", "", "FFFFFF", None),
        }
        target, report = self.convert("papers", "".join(
            f"""<section class="slide{' card' if '::before' in under else ''}" style="{paper}">{under}<figure data-chart="column" style="position:absolute;left:100px;top:100px;margin:0;width:900px;height:500px">
                <svg width="900" height="400" aria-label="Plot"><path d="M100 50H400V350H100ZM500 150H800V350H500Z" fill="#107050"/>
                <text x="200" y="300" font-size="30" fill="#{words}">May</text>{'' if expected else '<text x="200" y="250" font-size="30" fill="#FFFFFF">Best</text>'}<text x="600" y="300" font-size="30" fill="#{words}">June</text></svg>
                <table hidden><tr><th>Month</th><th>Sold</th></tr><tr><th>May</th><td>30</td></tr><tr><th>June</th><td>20</td></tr></table></figure></section>"""
            for paper, under, words, expected in cases.values()))
        ns = inspection.NS
        with zipfile.ZipFile(target) as deck:
            colors = colors_in(deck)
            for i, (name, (*_, words, expected)) in enumerate(cases.items(), 1):
                with self.subTest(behind=name):
                    notes = [note for note in report["slides"][i - 1]["notes"] if note["what"].startswith("The chart's words in")]
                    self.assertEqual(len(notes), int(expected not in (words, None)), notes)
                    if not expected:
                        drawing = ET.fromstring(deck.read(f"ppt/slides/slide{i}.xml"))
                        inks = {r.findtext("a:t", namespaces=ns): colors(r) for r in drawing.iterfind(".//a:r", ns)}
                        self.assertEqual([inks[word] for word in ("May", "June", "Best")], [["FFFFFF"]] * 3)
                        continue
                    chart = ET.fromstring(deck.read(f"ppt/charts/chart{i}.xml"))
                    self.assertEqual(colors(chart.find("c:txPr//a:defRPr", ns)), [expected])

    def test_the_words_of_a_chart_show_on_what_the_file_has_behind_it(self):
        navy, place = "background:#0B1F3A", "position:absolute;left:0;top:0;width:100%;height:100%"

        def figure(style, plot="", ink="white", word="", caption="", under="", slide="background:white", name=""):
            return f"""<section class="slide {name}" style="{slide}"><figure class="it" data-chart="column" style="position:absolute;left:100px;top:100px;margin:0;width:480px;{style}">{under}
                <div style="position:relative;height:200px;{plot}"><svg width="480" height="200" aria-label="Plot"><path d="M40 60H200V180H40ZM280 100H440V180H280Z" fill="#107050"/>
                <text x="90" y="170" font-size="24" fill="{ink}">May</text><text x="330" y="170" font-size="24" fill="{ink}">June</text>{word and f'<text x="200" y="30" font-size="24" fill="{ink}">{word}</text>'}</svg></div>
                <table hidden><tr><th>Month</th><th>Sold</th></tr><tr><th>May</th><td>30</td></tr><tr><th>June</th><td>20</td></tr></table>
                {caption and f'<figcaption style="height:90px;font-size:24px;color:#777">{caption}</figcaption>'}</figure></section>"""
        grid = f'<div style="{place};background:white;{{}}"><svg width="480" height="200"><path d="M0 100H480" stroke="white"/></svg></div>'
        # The slide, and the color that its chart's words get
        cases = {
            "most of the figure is white": (figure("padding:40px;background:white", navy, caption="Below"), "FFFFFF"),
            "a background that goes with the drawing": (figure("", name="lit"), "000000"),
            "an effect that is left out": (figure("background:white;filter:invert(1)", ink="black"), "000000"),
            "a grid that lets much through": (figure(navy, under=grid.format("opacity:.08")), "FFFFFF"),
            "a grid without opacity": (figure(navy, under=grid.format("opacity:0")), "FFFFFF"),
            "a hidden grid": (figure(navy, under=grid.format("visibility:hidden")), "FFFFFF"),
            "a slide that lets the stage through": (figure("", slide="background:rgb(255 255 255/.04)"), "FFFFFF"),
            "a gradient that does": (figure("", slide="background:linear-gradient(rgb(255 255 255/.03),rgb(255 255 255/.1))"), "FFFFFF"),
            "a picture that does": (figure("", slide="background:radial-gradient(rgb(255 255 255/.05),transparent)"), "FFFFFF"),
            "ink printed on such a slide": (figure("", slide="background:rgb(255 255 255/.04)")
                .replace("<figure", f'<div style="{place};background:rgb(255 215 0/.1);mix-blend-mode:multiply"></div><figure', 1), "FFFFFF"),
            "bright words on dark bars": (figure("", ink="#00ED86"), "000000"),
            "a page with transitions": (figure("", navy, caption="Stays", name="slow"), "FFFFFF"),
            "one whose drawing stays": (figure("", navy, word="Best", caption="Stays", name="slow"), None),
        }
        target, report = self.convert("places", f"""<style>.deck-stage {{ {navy} }} .slow, .slow * {{ transition: all .4s }}
            .lit .it::before {{ content: ""; {place}; {navy} }}</style>""" + "".join(slide for slide, _ in cases.values()))
        ns, charts, slides = inspection.NS, 0, {}
        with zipfile.ZipFile(target) as deck:
            colors = colors_in(deck)
            for i, (name, (_, expected)) in enumerate(cases.items(), 1):
                slides[name] = ET.fromstring(deck.read(f"ppt/slides/slide{i}.xml"))
                charts += bool(expected)
                with self.subTest(behind=name):
                    if expected:
                        self.assertEqual(colors(ET.fromstring(deck.read(f"ppt/charts/chart{charts}.xml")).find("c:txPr//a:defRPr", ns)), [expected])
                    self.assertEqual("part of a chart's drawing" in json.dumps(report["slides"][i - 1]["notes"]), "goes with the drawing" in name)
            wash, gradient = [colors(slides[name].find(".//p:bg", ns)) for name in ("a slide that lets the stage through", "a gradient that does")]
        self.assertEqual([wash, gradient[0], gradient[-1]], [["152842"], "122640", "23354E"])
        alphas = [[a.get("val") for a in slides[name].iterfind(".//p:sp/p:spPr/a:solidFill//a:alpha", ns)] for name in ("a grid that lets much through", "a grid without opacity")]
        self.assertEqual(alphas, [["8000"], []])
        words = [{t.text for t in slides[name].iterfind(".//a:t", ns)} for name in ("a page with transitions", "one whose drawing stays")]
        self.assertLessEqual({"Stays"}, words[0])
        self.assertLessEqual({"Best", "May", "June", "Stays"}, words[1])

    def test_a_slide_keeps_the_color_behind_what_lets_light_through(self):
        # Every color between the slide and the page counts, and a picture that is almost clear, or cut, doesn't replace them.
        veil = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGP4//8/BwAJBAMGlR3s1AAAAABJRU5ErkJggg=="
        pale = "R0lGODlhAQABAIAAAP/+6AAAACwAAAAAAQABAAACAkQBADs="
        title = '<h1 style="position:absolute;left:100px;top:100px;color:white;font-size:90px">Harvest</h1>'
        target, report = self.convert("light", f"""<style>.deck-viewport {{ background:white }} .deck-stage {{ background:rgb(11 31 58/.94) }}</style>
            <section class="slide" style="background:none">{title}</section>
            <section class="slide" style="background:radial-gradient(rgb(255 255 255/.05),transparent)">{title}</section>
            <section class="slide" style="background:#0B1F3A"><img alt="" src="data:image/png;base64,{veil}" style="position:absolute;inset:0;width:1920px;height:1080px">{title}</section>""" + "".join(f"""
            <section class="slide" style="background:#0B1F3A"><img alt="" src="data:image/gif;base64,{pale}" style="position:absolute;inset:0;width:1920px;height:1080px;{cut}">{title}</section>"""
            for cut in ("clip-path:polygon(75% 0,100% 0,100% 100%,0 100%)", "border-radius:50%", "")))
        with zipfile.ZipFile(target) as deck:
            colors, slides = colors_in(deck), [ET.fromstring(deck.read(f"ppt/slides/slide{i}.xml")) for i in range(1, 7)]
        self.assertEqual([colors(slide.find(".//p:bg", inspection.NS)) for slide in slides], [["1A2C46"], [], ["0B1F3A"], ["0B1F3A"], ["0B1F3A"], []])
        self.assertEqual([slide["slide"] for slide in report["slides"] if "in the PowerPoint" in json.dumps(slide["notes"])], [])
        self.assertTrue(report["compared"])

    def test_a_chart_elsewhere_changes_nothing_on_a_slide(self):
        # A deck with a chart is written twice, and the second time must fit the words as the first did.
        table = """<section class="slide" style="background:white"><table style="position:absolute;left:100px;top:100px;border-collapse:collapse;font-size:40px;white-space:nowrap">
            <tr><th style="padding:0">Month</th><th style="padding:0">Revenue</th></tr><tr><td style="padding:0">December</td><td style="padding:0;text-align:right">1,100,000</td></tr></table></section>"""
        chart = """<section class="slide" style="background:white"><figure data-chart="column" style="margin:0;width:900px;height:500px">
            <svg width="900" height="400" aria-label="Plot"><path d="M100 50H400V350H100ZM500 150H800V350H500Z" fill="#107050"/></svg>
            <table hidden><tr><th>Month</th><th>Sold</th></tr><tr><th>May</th><td>30</td></tr><tr><th>June</th><td>20</td></tr></table></figure></section>"""
        slides = []
        for name, html in (("table", table), ("table-and-chart", table + chart)):
            with zipfile.ZipFile(self.convert(name, html)[0]) as deck:
                slides.append(deck.read("ppt/slides/slide1.xml").decode())
        self.assertRegex(slides[0], r' spc="-\d+"')
        self.assertEqual(*slides)

    def test_a_number_that_two_languages_read_differently_is_reported(self):
        # What the report says, and the values that the chart carries
        cases = [
            ("it", ("1,125", "1,250"), ("1.125", "1.25"), "“1,125” for the chart, read as 1.125", "write 1125 here"),
            ("en", ("980", "1.250 kg"), None, None, None),
            ("en", ("1.125", "1.250"), ("1.125", "1.25"), "“1.125” for the chart, read as 1.125", "write 1125 here"),
            ("it", ("−1,125 kg", "1,250 kg"), ("-1.125", "1.25"), "“-1,125” for the chart, read as -1.125", "write -1125 here"),
            ("en", ("1,125", "1,250"), ("1125", "1250"), "A chart with a data table", "“1,125” is read as 1125, as “en” writes it"),
            ("it", ("1.125", "1.250"), ("1125", "1250"), "A chart with a data table", "“1.125” is read as 1125, as “it” writes it"),
            ("it", ("0,125", "12,5"), ("0.125", "12.5"), None, None),
            ("it", ("1.200.000", "900000"), ("1200000", "900000"), None, None),
        ]
        target, report = self.convert("languages", "".join(
            f"""<section class="slide" lang="{lang}" style="background:white"><figure data-chart="line" style="margin:0;width:900px;height:500px">
                <svg width="900" height="400" aria-label="Plot"><path d="M0 300L900 20" stroke="#225577" stroke-width="8"/></svg><table hidden>
                <tr><th>Month</th><th>Sold</th></tr><tr><th>May</th><td>{a}</td></tr><tr><th>June</th><td>{b}</td></tr></table></figure></section>"""
            for lang, (a, b), *_ in cases))
        ns, charts = inspection.NS, 0
        with zipfile.ZipFile(target) as deck:
            for (lang, numbers, values, what, how), slide in zip(cases, report["slides"]):
                with self.subTest(lang=lang, numbers=numbers):
                    if values is None:
                        self.assertIn("another unit", json.dumps(slide["notes"]))
                        continue
                    charts += 1
                    chart = ET.fromstring(deck.read(f"ppt/charts/chart{charts}.xml"))
                    self.assertEqual(tuple(v.text for v in chart.iterfind(".//c:val//c:v", ns)), values)
                    notes = [note for note in slide["notes"] if "read as" in note["what"] + note["how"]]
                    self.assertEqual([(note["what"], how in note["how"]) for note in notes], [(what, True)] if what else [])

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
              for (const part of ['ppt/charts/chart1.xml', 'xl/worksheets/sheet1.xml']) {
                if (this.file(part)) this.file(part, (await this.file(part).async('string'))
                  .replaceAll('>1200.5<', '>12005<'));
              }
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
        self.assertIn("chart labels or values differ", errors)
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
