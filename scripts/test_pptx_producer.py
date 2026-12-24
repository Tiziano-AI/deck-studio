"""Native producer/OOXML tests; rendering is an explicitly enabled integration."""
from __future__ import annotations

import importlib.util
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


def fixture(path: Path, *, target="slides/slide1.xml", external=False) -> None:
    p = "http://schemas.openxmlformats.org/presentationml/2006/main"
    a = "http://schemas.openxmlformats.org/drawingml/2006/main"
    r = "http://schemas.openxmlformats.org/officeDocument/2006/relationships"
    rel = "http://schemas.openxmlformats.org/package/2006/relationships"
    parts = {
        "[Content_Types].xml": '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"/>',
        "_rels/.rels": f'<Relationships xmlns="{rel}"><Relationship Id="root" Type="{r}/officeDocument" Target="ppt/presentation.xml"/></Relationships>',
        "ppt/presentation.xml": f'<p:presentation xmlns:p="{p}" xmlns:r="{r}"><p:sldIdLst><p:sldId id="256" r:id="slide"/></p:sldIdLst><p:sldSz cx="12192000" cy="6858000"/></p:presentation>',
        "ppt/_rels/presentation.xml.rels": f'<Relationships xmlns="{rel}"><Relationship Id="slide" Type="{r}/slide" Target="{target}"/></Relationships>',
        "ppt/slides/slide1.xml": f'<p:sld xmlns:p="{p}" xmlns:a="{a}"><p:cSld><p:spTree><p:sp><p:txBody><a:p><a:r><a:rPr><a:latin typeface="Arial"/></a:rPr><a:t>Editable text</a:t></a:r></a:p></p:txBody></p:sp></p:spTree></p:cSld></p:sld>',
    }
    if external:
        parts["ppt/slides/_rels/slide1.xml.rels"] = f'<Relationships xmlns="{rel}"><Relationship Id="image" Type="{r}/image" Target="https://example.invalid/image.png" TargetMode="External"/></Relationships>'
    with zipfile.ZipFile(path, "w", zipfile.ZIP_DEFLATED) as archive:
        for name, data in parts.items():
            archive.writestr(name, data)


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
                "validate_visual_review.py": ["proof/visual-review.json", "--deck", "deck.html"],
                "release_admission.py": [str(root)],
                "release_store.py": ["catalog", "--library-root", str(root / "library")],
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


@unittest.skipUnless(os.environ.get("DECKS_TEST_NATIVE_PPTX") == "1", "set DECKS_TEST_NATIVE_PPTX=1 for the installed producer integration")
class NativeProducerIntegrationTests(unittest.TestCase):
    def setUp(self):
        self.temporary = tempfile.TemporaryDirectory(prefix="deck-studio-pptx-integration-")
        self.addCleanup(self.temporary.cleanup)
        self.root = Path(self.temporary.name)

    def command(self, *args):
        result = subprocess.run(list(args), capture_output=True, text=True, cwd=self.root, timeout=180)
        self.assertEqual(result.returncode, 0, result.stdout + result.stderr)
        return json.loads(result.stdout)

    def test_real_upstream_export_retains_table_chart_workbook_and_diagram(self):
        output = self.root / "deck.pptx"
        built = self.command(shutil.which("node") or "node", str(SCRIPTS / "build_pptx.mjs"), str(SKILL / "examples/native-pptx/deck.mjs"), str(output))
        native = inspection.inspect_pptx(output, 4)
        self.assertEqual(built["native"], native)
        self.assertEqual(native["slides"][2]["tables"], 1)
        self.assertEqual(native["slides"][3]["charts"], 1)
        self.assertEqual(native["embeddedWorkbookCount"], 1)
        self.assertGreaterEqual(native["slides"][1]["nativeShapes"], 5)
        self.assertEqual(native["rasterOnlySlides"], [])
        self.assertEqual(native["totals"]["pictures"], 0)

    def test_native_image_export_embeds_original_png_bytes(self):
        image = SKILL / "assets/deck-studio.png"
        author = self.root / "image-deck.mjs"
        author.write_text("export default function build(pptx) {\n"
                          "  pptx.layout = 'LAYOUT_WIDE';\n"
                          "  const slide = pptx.addSlide();\n"
                          "  slide.addText('An editable title with an embedded image', "
                          "{x: 0.7, y: 0.7, w: 11.9, h: 0.8, fontFace: 'Arial', fontSize: 28});\n"
                          f"  slide.addImage({{path: {json.dumps(str(image))}, x: 0.7, y: 2, w: 3, h: 3}});\n"
                          "}\n")
        output = self.root / "image-deck.pptx"
        self.command(shutil.which("node") or "node", str(SCRIPTS / "build_pptx.mjs"), str(author), str(output))
        native = inspection.inspect_pptx(output, 1)
        self.assertEqual(native["totals"]["pictures"], 1)
        self.assertEqual(native["totals"]["textShapes"], 1)
        self.assertEqual(native["rasterOnlySlides"], [])
        with zipfile.ZipFile(output) as archive:
            pictures = [name for name in archive.namelist() if name.startswith("ppt/media/") and name.endswith(".png")]
            self.assertEqual(len(pictures), 1)
            self.assertEqual(archive.read(pictures[0]), image.read_bytes())

    def test_builder_runs_through_a_symlinked_skill_directory(self):
        # Installed hosts expose the skill through a linked directory; the
        # builder must still treat that invocation as its own program.
        linked = self.root / "linked-skill"
        linked.symlink_to(SKILL.resolve(), target_is_directory=True)
        output = self.root / "deck.pptx"
        result = subprocess.run([shutil.which("node") or "node", str(linked / "scripts/build_pptx.mjs"),
                                 str(linked / "examples/native-pptx/deck.mjs"), str(output)],
                                capture_output=True, text=True, cwd=self.root, timeout=180)
        self.assertEqual(result.returncode, 0, result.stdout + result.stderr)
        self.assertTrue(output.is_file(), f"no PPTX written; stdout={result.stdout!r} stderr={result.stderr!r}")
        self.assertEqual(json.loads(result.stdout)["native"], inspection.inspect_pptx(output, 4))

    def test_text_takes_the_language_its_authoring_calls_name(self):
        # PptxGenJS has no deck-wide language; untagged runs keep its en-US default.
        author = self.root / "italian.mjs"
        author.write_text("const lang = 'it-IT';\n"
                          "export default function build(pptx) {\n"
                          "  const slide = pptx.addSlide();\n"
                          "  slide.addText('Una revisione collegata', {x: 0.7, y: 0.6, w: 11, h: 0.8, lang});\n"
                          "  slide.addTable([[{text: 'Giudizio', options: {lang}}, {text: 'Domanda', options: {lang}}]], {x: 0.7, y: 2, w: 11});\n"
                          "  slide.addChart(pptx.ChartType.bar, [{name: 'Voci', labels: ['A', 'B'], values: [1, 2]}], {x: 0.7, y: 3.5, w: 6, h: 3, lang});\n"
                          "  pptx.addSlide().addText('Untagged text', {x: 0.7, y: 0.6, w: 11, h: 0.8});\n"
                          "}\n")
        output = self.root / "italian.pptx"
        self.command(shutil.which("node") or "node", str(SCRIPTS / "build_pptx.mjs"), str(author), str(output))
        with zipfile.ZipFile(output) as archive:
            tags = {name: set(re.findall(r'\slang="([^"]+)"', archive.read(name).decode("utf-8")))
                    for name in ("ppt/slides/slide1.xml", "ppt/charts/chart1.xml", "ppt/slides/slide2.xml")}
        self.assertEqual(tags, {"ppt/slides/slide1.xml": {"it-IT"}, "ppt/charts/chart1.xml": {"it-IT"},
                                "ppt/slides/slide2.xml": {"en-US"}})

    def test_built_paragraphs_carry_their_settings_once_and_first(self):
        author = self.root / "runs.mjs"
        author.write_text("export default function build(pptx) {\n"
                          "  const slide = pptx.addSlide();\n"
                          "  const runs = () => [{text: 'One ', options: {bold: true}}, {text: 'two '}, {text: 'three', options: {softBreakBefore: true, breakLine: true}}, {text: 'Next'}];\n"
                          "  slide.addText(runs(), {x: 1, y: 1, w: 8, h: 1, align: 'center', paraSpaceAfter: 6});\n"
                          "  slide.addTable([[{text: runs()}]], {x: 1, y: 3, w: 8});\n"
                          "}\n")
        raw = self.root / "raw.mjs"
        raw.write_text(f"import pptxgen from {json.dumps(str(SKILL / 'node_modules/pptxgenjs/dist/pptxgen.cjs.js'))};\n"
                       f"import build from {json.dumps(str(author))};\n"
                       "const pptx = new pptxgen(); build(pptx); await pptx.writeFile({fileName: process.argv[2]});\n")
        node = shutil.which("node") or "node"
        subprocess.run([node, str(raw), str(self.root / "raw.pptx")], check=True, capture_output=True, text=True, timeout=180)
        self.command(node, str(SCRIPTS / "build_pptx.mjs"), str(author), str(self.root / "deck.pptx"))

        def paragraphs(name):
            found = []
            with zipfile.ZipFile(self.root / name) as archive:
                for part in archive.namelist():
                    if re.fullmatch(r"ppt/slides/[^/]+\.xml", part):
                        root = ET.fromstring(archive.read(part))
                        found += [[ET.tostring(child, encoding="unicode") for child in row] for row in root.iter(f"{{{inspection.NS['a']}}}p")]
            return found

        def settings(child):
            return re.match(r"<\w+:pPr\b", child) is not None

        def misplaced(rows):
            return [row for row in rows if any(map(settings, row[1:]))]

        # When this fails, PptxGenJS no longer repeats the settings and the builder's repair can go.
        self.assertEqual(len(misplaced(paragraphs("raw.pptx"))), 2)
        built = paragraphs("deck.pptx")
        self.assertEqual(misplaced(built), [])
        self.assertEqual(built, [[child for place, child in enumerate(row) if place == 0 or not settings(child)]
                                 for row in paragraphs("raw.pptx")])
        self.assertIn('algn="ctr"', built[0][0])
        with zipfile.ZipFile(self.root / "deck.pptx") as archive:
            self.assertEqual({row.compress_type for row in archive.infolist() if row.file_size}, {zipfile.ZIP_DEFLATED})

    def test_shape_names_are_the_ones_office_defines(self):
        author = self.root / "shapes.mjs"
        output = self.root / "shapes.pptx"
        command = [shutil.which("node") or "node", str(SCRIPTS / "build_pptx.mjs"), str(author), str(output)]

        def write(*names):
            shapes = "".join(f"  slide.addShape({name}, {{x: 1, y: 1, w: 1, h: 1}});\n" for name in names)
            author.write_text(f"export default function build(pptx) {{\n  const slide = pptx.addSlide();\n{shapes}}}\n")

        write("pptx.ShapeType.ellipse", "pptx.ShapeType.folderCorner", "'straightConnector1'")
        self.command(*command)
        with zipfile.ZipFile(output) as archive:
            names = re.findall(r'prst="([^"]+)"', archive.read("ppt/slides/slide1.xml").decode("utf-8"))
        self.assertEqual(names, ["ellipse", "foldedCorner", "straightConnector1"])
        before = output.read_bytes()
        write("'oval'")
        refused = subprocess.run(command, capture_output=True, text=True, cwd=self.root, timeout=180)
        self.assertEqual(refused.returncode, 1)
        self.assertRegex(json.loads(refused.stderr)["error"], r'slide1\.xml: PowerPoint has no shape named "oval"')
        self.assertEqual(output.read_bytes(), before)

    @unittest.skipUnless(os.environ.get("DECKS_TEST_NATIVE_RENDER") == "1", "set DECKS_TEST_NATIVE_RENDER=1 for actual LibreOffice/Poppler rendering")
    def test_real_render_binds_artifact_and_every_native_slide(self):
        output = self.root / "deck.pptx"
        self.command(shutil.which("node") or "node", str(SCRIPTS / "build_pptx.mjs"), str(SKILL / "examples/native-pptx/deck.mjs"), str(output))
        report = self.command(shutil.which("python3") or "python3", str(SCRIPTS / "render_pptx.py"), str(output), "--expect-slides", "4")
        self.assertEqual(report["artifact"], report["source"]["files"][0])
        self.assertEqual(report["native"], inspection.inspect_pptx(output, 4))
        self.assertEqual([row["slide"] for row in report["slides"]], [1, 2, 3, 4])
        self.assertEqual({(row["width"], row["height"]) for row in report["slides"]}, {(1920, 1080)})
        self.assertTrue(all((self.root / row["screenshot"]["path"]).is_file() for row in report["slides"]))
        self.assertTrue(report["renderer"]["pdfFonts"])
        self.assertFalse((self.root / "proof/pptx-visual-review.json").exists())

    @unittest.skipUnless(os.environ.get("DECKS_TEST_NATIVE_RENDER") == "1", "set DECKS_TEST_NATIVE_RENDER=1 for actual LibreOffice/Poppler rendering")
    def test_report_names_missing_families_wherever_the_deck_uses_them(self):
        author = self.root / "faces.mjs"
        author.write_text("export default function build(pptx) {\n"
                          "  pptx.theme = {headFontFace: 'Absent Unused', bodyFontFace: 'Absent Theme'};\n"
                          "  pptx.defineSlideMaster({title: 'M', objects: [{text: {text: 'Running head', options: {x: 1, y: 6.5, w: 5, h: 0.5, fontFace: 'Absent Master'}}}]});\n"
                          "  const slide = pptx.addSlide({masterName: 'M'});\n"
                          "  slide.addText('Named', {x: 1, y: 0.5, w: 5, h: 0.5, fontFace: 'Absent Slide'});\n"
                          "  if (process.env.UNSTYLED) slide.addText('Unnamed', {x: 1, y: 1, w: 5, h: 0.5});\n"
                          "  slide.addChart(pptx.ChartType.bar, [{name: 'V', labels: ['A'], values: [1]}], {x: 1, y: 2, w: 5, h: 3,\n"
                          "    catAxisLabelFontFace: 'Absent Chart', valAxisLabelFontFace: 'Absent Chart', dataLabelFontFace: 'Absent Chart'});\n"
                          "}\n")
        output = self.root / "faces.pptx"
        named = ["Absent Chart", "Absent Master", "Absent Slide"]
        for unstyled, expected in (("", named), ("1", [*named, "Absent Theme"])):
            with self.subTest(unstyled=unstyled), patch.dict(os.environ, {"UNSTYLED": unstyled}):
                self.command(shutil.which("node") or "node", str(SCRIPTS / "build_pptx.mjs"), str(author), str(output))
                report = self.command(shutil.which("python3") or "python3", str(SCRIPTS / "render_pptx.py"), str(output))
                self.assertEqual(report["renderer"]["fontsNotFound"], expected)
                self.assertEqual(report["native"], inspection.inspect_pptx(output))

    @unittest.skipUnless(os.environ.get("DECKS_TEST_NATIVE_RENDER") == "1", "set DECKS_TEST_NATIVE_RENDER=1 for actual LibreOffice/Poppler rendering")
    def test_render_frames_match_the_slide_size_at_the_requested_dpi(self):
        author = self.root / "narrow.mjs"
        author.write_text("export default function build(pptx) {\n"
                          "  pptx.layout = 'LAYOUT_16x9';\n"
                          "  pptx.addSlide().addText('Ten by 5.625 inches', {x: 0.5, y: 0.5, w: 9, h: 1, fontFace: 'Arial', fontSize: 24});\n"
                          "}\n")
        output = self.root / "narrow.pptx"
        self.command(shutil.which("node") or "node", str(SCRIPTS / "build_pptx.mjs"), str(author), str(output))
        report = self.command(shutil.which("python3") or "python3", str(SCRIPTS / "render_pptx.py"), str(output),
                              "--expect-slides", "1", "--dpi", "96")
        self.assertEqual([(row["width"], row["height"]) for row in report["slides"]], [(960, 540)])


if __name__ == "__main__":
    unittest.main()
