"""What the source validator refuses, on a copy of the files it reads and no installed packages."""
import contextlib
import importlib.util
import io
import json
from pathlib import Path
import shutil
import tempfile
import unittest
from unittest.mock import patch

SPEC = importlib.util.spec_from_file_location("product_validator", Path(__file__).with_name("validate_product.py"))
validator = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(validator)
SOURCE = Path(__file__).resolve().parents[1]
PLUGIN, CLAUDE = "plugin.json", ".claude-plugin/plugin.json"
PRODUCER, LOCK = "skills/deck-studio/package.json", "skills/deck-studio/package-lock.json"


class SourceTests(unittest.TestCase):
    def setUp(self):
        temporary = tempfile.TemporaryDirectory()
        self.addCleanup(temporary.cleanup)
        self.root = Path(temporary.name).resolve()
        for name in (PLUGIN, CLAUDE, PRODUCER, LOCK, "publisher/static-server/package.json"):
            self.write(name, (SOURCE / name).read_text())
        patcher = patch.object(validator, "REPO_ROOT", self.root)
        patcher.start()
        self.addCleanup(patcher.stop)

    def write(self, name, text):
        path = self.root / name
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(text, encoding="utf-8")

    def edit(self, name, change):
        value = json.loads((self.root / name).read_text())
        change(value)
        self.write(name, json.dumps(value))

    def refused(self, check):
        output = io.StringIO()
        with contextlib.redirect_stdout(output), self.assertRaises(SystemExit):
            check()
        return json.loads(output.getvalue())["error"]

    def write_skill(self, body="", size=0):
        entry = "---\nname: deck-studio\ndescription: Decks\n---\nDECKS.md é " + body
        self.write("skills/deck-studio/SKILL.md", entry + "x" * (size - len(entry.encode())))
        self.write("skills/deck-studio/DECKS.md", "doctrine")
        self.write("skills/deck-studio/agents/openai.yaml", "default_prompt: Use $deck-studio\nallow_implicit_invocation: true\n")

    def test_plugin_manifests(self):
        self.assertEqual(validator.validate_plugin()["name"], "deck-studio")
        interface = lambda value: value["extensions"]["com.openai"]["interface"]
        for label, name, change, message in (
            ("one host's version left behind", CLAUDE, lambda value: value.update(version="0.0.0"), "differ in version"),
            ("one host's description changed", CLAUDE, lambda value: value.update(description="Other"), "differ in description"),
            ("the private predecessor's address", PLUGIN, lambda value: value.update(repository="https://github.com/Tiziano-AI/decks"), "public source"),
            ("a hook", CLAUDE, lambda value: value.update(hooks={}), "must not declare hooks"),
            ("a server", PLUGIN, lambda value: value.update(mcpServers={}), "must not declare mcpServers"),
            ("no website before installation", PLUGIN, lambda value: interface(value).pop("websiteURL"), "website"),
            ("a producer left at another version", PRODUCER, lambda value: value.update(version="0.0.0"), "share the plugin version"),
            ("a producer that npm could publish", PRODUCER, lambda value: value.pop("private"), "npm-private"),
            ("a Node.js floor the description lacks", PRODUCER, lambda value: value["engines"].update(node="^24.24.0 || ^26.99.0"), "26.99.0"),
            ("a description that only mentions the floors", PLUGIN,
             lambda value: interface(value).update(longDescription=interface(value)["longDescription"].replace("24.x (24.24.0+) or 26.x (26.15.1+)", "25.x")), "must require"),
        ):
            with self.subTest(label):
                original = (self.root / name).read_text()
                self.edit(name, change)
                self.assertIn(message, self.refused(validator.validate_plugin))
                self.write(name, original)
        self.write("hooks/hooks.json", "{}")
        self.assertIn("must not ship hooks", self.refused(validator.validate_plugin))

    def test_dependency_pins(self):
        self.assertFalse((self.root / "skills/deck-studio/node_modules").exists())
        self.assertIn("playwright", validator.validate_dependency_pins())
        for label, name, change, message in (
            ("a version range", PRODUCER, lambda value: value["dependencies"].update(playwright="^1.0.0"), "disagree"),
            ("a range in both files", None, lambda value: value["dependencies"].update(playwright="^1.0.0"), "exact matching lock: playwright"),
            ("a lockfile of another version", LOCK, lambda value: value["packages"][""].update(version="0.0.0"), "disagree"),
            ("another version locked", LOCK, lambda value: value["packages"]["node_modules/playwright"].update(version="0.0.1"), "exact matching lock: playwright"),
        ):
            with self.subTest(label):
                originals = {path: (self.root / path).read_text() for path in (PRODUCER, LOCK)}
                if name is None:
                    self.edit(PRODUCER, change)
                    self.edit(LOCK, lambda value: change(value["packages"][""]))
                else:
                    self.edit(name, change)
                self.assertIn(message, self.refused(validator.validate_dependency_pins))
                for path, text in originals.items():
                    self.write(path, text)

    def test_skill_entry_must_fit_its_reader_in_bytes(self):
        self.write_skill(size=8_000)
        self.assertEqual(validator.validate_skill()["entry_bytes"], 8_000)
        self.write_skill(size=8_001)
        self.assertLessEqual(len((self.root / "skills/deck-studio/SKILL.md").read_text()), 8_000)  # in characters it would fit
        self.assertIn("8001 bytes", self.refused(validator.validate_skill))

    def test_skill_must_ship_the_doctrine_it_names(self):
        self.write_skill()
        (self.root / "skills/deck-studio/DECKS.md").unlink()
        self.write("DECKS.md", "a copy at the root does not reach an installed skill")
        self.assertIn("doctrine", self.refused(validator.validate_skill))

    def test_links_must_resolve_inside_the_package(self):
        self.write_skill("[guide](references/guide.md)")
        self.write("skills/deck-studio/references/guide.md", "[back](../SKILL.md) [web](https://example.com)\n```\n[example](absent.md)\n```\n")
        for tree in ("node_modules", ".runtime-staging-Ab12Cd/previous_node_modules"):
            self.write(f"skills/deck-studio/{tree}/dependency/readme.md", "[missing](./not-here.md)\n")
        self.assertEqual(validator.validate_skill()["checked_links"], 2)
        self.write("outside.md", "")
        for link in ("absent.md", "../../../outside.md"):
            with self.subTest(link):
                self.write("skills/deck-studio/references/guide.md", f"[broken]({link})")
                self.assertIn(f"unreachable package resource {link}", self.refused(validator.validate_skill))

    def test_a_checkout_below_a_dependency_directory_is_still_checked(self):
        self.write_skill("[broken](absent.md)")
        nested = self.root / "node_modules/checkout"
        shutil.copytree(self.root / "skills", nested / "skills")
        with patch.object(validator, "REPO_ROOT", nested):
            self.assertIn("absent.md", self.refused(validator.validate_skill))


if __name__ == "__main__":
    unittest.main()
