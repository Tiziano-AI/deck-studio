#!/usr/bin/env python3
"""Validate this checkout's product source: skill, styles, gateway syntax and plugin metadata.

It says nothing about a stored release, a library, an installed runtime or a deployment. A release
is admitted by skills/deck-studio/scripts/release_admission.py; an installed runtime is checked by
skills/deck-studio/scripts/setup_runtime.mjs --check. Needs Node.js, but no installed packages.

Output: JSON summary on stdout; non-zero exit on the first failure.
Side effects: none.
"""

from __future__ import annotations

import json
import re
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path
from urllib.parse import unquote, urlsplit


REPO_ROOT = Path(__file__).resolve().parents[1]
sys.dont_write_bytecode = True  # never write into the installed package
sys.path.insert(0, str(REPO_ROOT / "skills/deck-studio/scripts"))
from proof_identity import load_object
from validate_deck import clean_text, validate_document
RUNTIME_CHECK = REPO_ROOT / "skills/deck-studio/scripts/runtime_check.mjs"
# When a message names a plugin skill, Codex shows the model only the first 8,000
# bytes of its SKILL.md and drops the rest. Depth belongs in linked references.
ENTRY_MAX_BYTES = 8_000
# Every installation downloads every style.
STYLE_MAX_BYTES = 2_000_000
PUBLIC_REPOSITORY = "https://github.com/Tiziano-AI/deck-studio"


def label(path: Path) -> str:
    return str(path.relative_to(REPO_ROOT)) if path.is_relative_to(REPO_ROOT) else str(path)


def fail(message: str) -> None:
    print(json.dumps({"ok": False, "error": message}, indent=2))
    raise SystemExit(1)


def load_json(path: Path) -> dict[str, object]:
    try:
        return load_object(path)
    except ValueError as exc:
        fail(str(exc))


def run(*command: str) -> str:
    result = subprocess.run(command, cwd=REPO_ROOT, text=True, capture_output=True)
    if result.returncode != 0:
        fail(f"command failed: {' '.join(command)}\n{result.stdout}\n{result.stderr}")
    return result.stdout


def parse_frontmatter(path: Path) -> dict[str, str]:
    lines = path.read_text().splitlines()
    if not lines or lines[0] != "---":
        fail(f"{label(path)} missing frontmatter")
    fields: dict[str, str] = {}
    for line in lines[1:]:
        if line == "---":
            break
        match = re.fullmatch(r"([a-z_]+):\s*(.+)", line)
        if not match:
            fail(f"{label(path)} invalid frontmatter line: {line}")
        value = match.group(2)
        if value.startswith('"') and value.endswith('"'):
            value = value[1:-1]
        fields[match.group(1)] = value
    return fields


def validate_skill() -> dict[str, object]:
    """The one public skill, its entry within what Codex reads, and everything it links to."""
    skills = REPO_ROOT / "skills"
    names = sorted(path.parent.name for path in skills.glob("*/SKILL.md"))
    if names != ["deck-studio"]:
        fail(f"public skill set differs from product contract: {names}")
    root = skills / "deck-studio"
    entry = root / "SKILL.md"
    entry_bytes = entry.stat().st_size
    if entry_bytes > ENTRY_MAX_BYTES:
        fail(f"SKILL.md is {entry_bytes} bytes; Codex drops everything past {ENTRY_MAX_BYTES}, so move depth into references")
    frontmatter = parse_frontmatter(entry)
    if frontmatter.get("name") != "deck-studio":
        fail("SKILL.md frontmatter name mismatch")
    description = frontmatter.get("description", "")
    if not 1 <= len(description) <= 1024:
        fail("SKILL.md description must contain 1–1024 characters")
    metadata = root / "agents/openai.yaml"
    metadata_text = metadata.read_text() if metadata.is_file() else ""
    if not re.search(r"^\s*allow_implicit_invocation:\s*true\s*$", metadata_text, re.MULTILINE):
        fail("agents/openai.yaml must permit implicit invocation")
    if "$deck-studio" not in metadata_text:
        fail("agents/openai.yaml default prompt must name the skill's public entrypoint")
    return {"entry_bytes": entry_bytes, "description_chars": len(description), "checked_links": check_links(root)}


def check_links(root: Path) -> int:
    """Authored Markdown links resolve inside the package; incidental mentions and fenced examples are not links."""
    checked = 0
    for path in sorted(root.rglob("*.md")):
        # A dependency tree inside the package, live or left beside it by an interrupted runtime install.
        if any(part == "node_modules" or part.startswith(".runtime-") for part in path.relative_to(root).parts):
            continue
        text = re.sub(r"```.*?```", "", path.read_text(), flags=re.DOTALL)
        for raw in re.findall(r"\[[^\]]*\]\(([^\s)]+)\)", text):
            url = urlsplit(raw.strip("<>"))
            if url.scheme or url.netloc or not url.path:
                continue
            target = (path.parent / unquote(url.path)).resolve()
            if not target.is_relative_to(root) or not target.exists():
                fail(f"{label(path)} has unreachable package resource {raw}")
            checked += 1
    return checked


def validate_styles() -> dict[str, object]:
    """Each style is listed, complete, licensed, light and free of private paths, and its deck passes
    the package's own check. How it looks is settled only by rendering it and looking."""
    root = REPO_ROOT / "skills/deck-studio"
    page = root / "references/styles.md"
    names = sorted(path.name for path in (root / "styles").iterdir() if path.name != ".DS_Store")
    listed = sorted(re.findall(r"\(\.\./styles/([^/)]+)/style\.md\)", page.read_text(encoding="utf-8")))
    if listed != names:
        wrong = sorted({name for name in names + listed if names.count(name) != listed.count(name)})
        fail(f"{label(page)} and the folders in styles/ differ, or an entry repeats: {', '.join(wrong)}")
    total = 0
    for name in names:
        folder = root / "styles" / name
        files = {path.relative_to(folder).as_posix(): path.read_bytes() for path in sorted(folder.rglob("*")) if path.is_file()}
        errors = [f"missing {required}" for required in ("deck.html", "style.md", "sheet.jpg") if required not in files]
        if any(path.startswith("runtime/") for path in files):
            errors.append("carries a runtime; the package has one")
        for path, content in files.items():
            clean_text(content.decode("utf-8", "ignore"), path, errors)
        errors += [f"{path} writes a whole page; words and sizes stand only in deck.html" for path, content in files.items()
                   if re.fullmatch(r"source/.+\.(?:py|m?js|sh)", path) and b"data-web-slides-studio" in content]
        code = "".join(content.decode() for path, content in files.items() if re.fullmatch(r"[^/]+\.(?:html|js)", path))
        named = re.findall(r"""\b(?:fonts|images|source)/[\w./-]+\.\w+|(?<=<script src=")(?!runtime/)[\w./-]+""", code)
        errors += [f"missing {path}" for path in sorted(set(named)) if path not in files]
        # A TrueType font names its copyright holder in UTF-16; a licence beside it must name the same one.
        licences = [content.decode() for path, content in files.items() if re.fullmatch(r"fonts/[^/]+\.txt", path)]
        holders = [holder for text in licences if "SIL OPEN FONT LICENSE" in text for holder in
                   re.findall(r"^Copyright\W+(?:c\W+)?\d{4}\W+(?:by |The )?(.+?)(?: Project| Corp|\W*(?:\(|$))", text, re.MULTILINE)]
        errors += [f"{path} has no licence beside it" for path, content in files.items() if re.search(r"\.(?:[ot]tf|woff2?)$", path)
                   and not any(holder.encode("utf-16-be") in content for holder in holders)]
        weight = sum(map(len, files.values()))
        if weight > STYLE_MAX_BYTES:
            errors.append(f"weighs {weight} bytes, over {STYLE_MAX_BYTES}")
        if not errors:
            with tempfile.TemporaryDirectory() as temporary:  # as an agent copies it
                deck = shutil.copytree(folder, Path(temporary) / name)
                shutil.copytree(root / "runtime", deck / "runtime")
                try:
                    validate_document(deck / "deck.html", 8)
                except ValueError as exc:
                    errors.append(str(exc))
        if errors:
            fail(f"{label(folder)}: {'; '.join(errors)}")
        total += weight
    return {"count": len(names), "bytes": total}


def validate_gateway() -> dict[str, object]:
    # Source syntax is not authorization evidence. The publisher's HTTP suite
    # exercises policy, direct assets, session revocation and traversal.
    files = sorted((REPO_ROOT / "publisher/static-server/src").glob("*.mjs"))
    for path in files:
        run("node", "--check", str(path))
    return {"syntax_checked": len(files), "behavior_check": "npm test --prefix publisher/static-server"}


def validate_plugin() -> dict[str, object]:
    """Both hosts' manifests describe one plugin, and every package carries its version."""
    portable = load_json(REPO_ROOT / "plugin.json")
    claude = load_json(REPO_ROOT / ".claude-plugin/plugin.json")
    version = portable.get("version")
    if not isinstance(version, str) or not re.fullmatch(r"\d+\.\d+\.\d+", version):
        fail("plugin version must be a release semantic version")
    if portable.get("$schema") != "https://agent-plugins.org/schemas/1.0.0/plugin.schema.json":
        fail("plugin.json must name the portable plugin schema")
    if portable.get("name") != "deck-studio" or portable.get("license") != "MIT" or portable.get("author", {}).get("name") != "Tiziano AI":
        fail("plugin.json name, license or author mismatch")
    if portable.get("repository") != PUBLIC_REPOSITORY or portable.get("homepage") != PUBLIC_REPOSITORY:
        fail("plugin.json must identify its public source and website")
    for field in ("name", "version", "description", "author", "homepage", "repository", "license", "keywords"):
        if claude.get(field) != portable.get(field):
            fail(f"the two plugin manifests differ in {field}")
    # Both hosts find skills/ by themselves. The product installs no hook and starts no server.
    for name, manifest in (("plugin.json", portable), (".claude-plugin/plugin.json", claude)):
        for field in ("skills", "hooks", "mcpServers"):
            if field in manifest:
                fail(f"{name} must not declare {field}")
    for name in ("hooks", ".mcp.json"):  # where hosts look when no manifest names one
        if (REPO_ROOT / name).exists():
            fail(f"the plugin must not ship {name}")
    interface = portable.get("extensions", {}).get("com.openai", {}).get("interface", {})
    if (interface.get("displayName") != "Deck Studio" or claude.get("displayName") != "Deck Studio"
            or interface.get("developerName") != "Tiziano AI" or interface.get("websiteURL") != PUBLIC_REPOSITORY):
        fail("both hosts must show Deck Studio, and OpenAI's its publisher and website")
    producer = load_json(REPO_ROOT / "skills/deck-studio/package.json")
    for name, package in (("producer", producer), ("gateway", load_json(REPO_ROOT / "publisher/static-server/package.json"))):
        if package.get("version") != version or package.get("private") is not True:
            fail(f"the {name}'s package.json must share the plugin version and remain npm-private")
    # The plugin description is what a user reads before choosing a Node to install.
    floors = re.findall(r"\^(\d+\.\d+\.\d+)", producer.get("engines", {}).get("node", ""))
    description = interface.get("longDescription", "")
    requirement = "Node.js " + " or ".join(f"{floor.split('.')[0]}.x ({floor}+)" for floor in floors) + ","
    if not floors or requirement not in description or set(re.findall(r"\b\d+\.\d+\.\d+\b", description)) != set(floors):
        fail(f'plugin description must require "{requirement[:-1]}", as the producer\'s engines field does, and name no other version')
    return {"name": "deck-studio", "version": version, "repository": PUBLIC_REPOSITORY}


def validate_dependency_pins() -> dict[str, object]:
    """The check that setup makes before it installs: exact versions, and a lockfile that matches them."""
    script = ("const [check, root] = process.argv.slice(1); const { packageConfiguration } = await import(check);"
              "console.log(JSON.stringify(packageConfiguration(root).manifest.dependencies));")
    return json.loads(run("node", "--input-type=module", "-e", script, RUNTIME_CHECK.as_uri(), str(REPO_ROOT / "skills/deck-studio")))


def main() -> None:
    if len(sys.argv) > 1:
        fail("validate_product.py checks this checkout's source and takes no arguments; "
             "admit a release with skills/deck-studio/scripts/release_admission.py")
    print(json.dumps({
        "ok": True,
        "scope": "product source only; no release, library, installed runtime or deployment",
        "skill": validate_skill(),
        "styles": validate_styles(),
        "gateway": validate_gateway(),
        "plugin": validate_plugin(),
        "dependency_pins": validate_dependency_pins(),
    }, indent=2))


if __name__ == "__main__":
    main()
