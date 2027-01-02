#!/usr/bin/env python3
"""Read-only structural validation of inline or local-linked Deck Studio HTML.

Static checks establish document and resource structure. Computed layout,
runtime behavior and visual quality are checked by rendered QA and review.
"""
from __future__ import annotations

import argparse
import json
import re
from html.parser import HTMLParser
from pathlib import Path, PurePosixPath
from urllib.parse import unquote, urlsplit

from proof_identity import forbidden_text

CSS_STRING = r'"(?:[^"\\\n]|\\.)*"' r"|'(?:[^'\\\n]|\\.)*'"
# A comment, or whatever names a file, or a string that only looks like either.
CSS_TOKEN_RE = re.compile(rf"""/\*.*?(?:\*/|\Z)|image-set\((?P<choices>(?:[^()"']|{CSS_STRING}|\((?:[^()"']|{CSS_STRING})*\))*)\)
    |(?P<imported>@import\s*)?(?:url\(\s*(?P<url>{CSS_STRING}|[^)]*)|(?P<string>{CSS_STRING}))""",
                          re.IGNORECASE | re.DOTALL | re.VERBOSE)
JS_IMPORT_RE = re.compile(r"""(?:^|;)\s*(?:import\s*|(?:import|export)\b[^;"'`()]*?\bfrom\s*)["'](\.{0,2}/[^"'\n]+)["']""", re.MULTILINE)
SRCSET_RE = re.compile(r"[\s,]*(\S*[^\s,])[^,]*")
# Attributes that hold CSS: style, and those with which SVG paints from a file.
CSS_ATTRIBUTES = {"style", "fill", "stroke", "filter", "mask", "clip-path", "cursor", "marker", "marker-start", "marker-mid", "marker-end"}
VOID_TAGS = {"area", "base", "br", "col", "embed", "hr", "img", "input", "link", "meta", "param", "source", "track", "wbr"}


class DeckParser(HTMLParser):
    def __init__(self) -> None:
        super().__init__(convert_charrefs=True)
        self.stack = []
        self.errors = []
        self.viewports = 0
        self.stages = 0
        self.slides = 0
        self.marker = False
        self.css = []
        self.js = []
        self.resources = []
        self.module = False  # the script being read
        self.module_files = False
        self.text = []

    def handle_starttag(self, tag, attrs):
        attrs = dict(attrs)
        classes = set((attrs.get("class") or "").split())
        ancestors = [row[1] for row in self.stack]
        inert = any(row[0] in {"template", "noscript"} for row in self.stack)
        if not inert:
            if tag == "body" and "data-web-slides-studio" in attrs:
                self.marker = True
            if "deck-viewport" in classes:
                self.viewports += 1
            if "deck-stage" in classes:
                self.stages += 1
                if not any("deck-viewport" in row for row in ancestors):
                    self.errors.append(".deck-stage must be inside .deck-viewport")
            if "slide" in classes:
                self.slides += 1
                if not any("deck-stage" in row for row in ancestors):
                    self.errors.append("every .slide must be inside .deck-stage")
                if any("slide" in row for row in ancestors):
                    self.errors.append(".slide elements must not be nested")
            if tag == "link" and "stylesheet" in (attrs.get("rel") or "").lower().split():
                self.resources.append(("css", attrs.get("href") or ""))
            if tag == "script":
                self.module = (attrs.get("type") or "").strip().lower() == "module"
                if "src" in attrs:
                    self.resources.append(("js", attrs.get("src") or ""))
                    self.module_files |= self.module
        if tag not in VOID_TAGS:
            self.stack.append((tag, classes))

    def handle_startendtag(self, tag, attrs):
        self.handle_starttag(tag, attrs)
        if tag not in VOID_TAGS:
            self.handle_endtag(tag)

    def handle_endtag(self, tag):
        for index in range(len(self.stack) - 1, -1, -1):
            if self.stack[index][0] == tag:
                del self.stack[index:]
                break

    def handle_data(self, data):
        tags = {row[0] for row in self.stack}
        if tags & {"template", "noscript"}:
            return
        if "style" in tags:
            self.css.append(data)
        elif "script" in tags:
            self.js.append(data)
            self.module_files |= self.module and bool(re.search(r"(?:^|;)\s*(?:import|export)\b", data, re.MULTILINE))
        elif "body" in tags:
            self.text.append(data)


def clean_text(text: str, label: str, errors: list[str]) -> None:
    if token := forbidden_text(text):
        errors.append(f"{label} contains {token}, which looks like a private path or a secret")


def local_code(root: Path, base: Path, url: str, errors: list[str]) -> tuple[Path, str] | None:
    parts = urlsplit(url)
    decoded = unquote(parts.path)
    target = (base / decoded).resolve()
    if not decoded or parts.scheme or parts.netloc or decoded.startswith("/") or "\\" in decoded or not target.is_relative_to(root):
        errors.append("stylesheet/script must be a local resource inside the deck folder")
        return None
    if not target.is_file():
        errors.append(f"missing local stylesheet/script: {decoded}")
        return None
    try:
        code = target.read_text(encoding="utf-8")
    except (OSError, UnicodeError):
        errors.append(f"unreadable local stylesheet/script: {decoded}")
        return None
    clean_text(code, decoded, errors)
    return target, code


def css_urls(code: str, *, only_imported: bool = False, choices: bool = False) -> list[str]:
    """What CSS names in url(), after @import and among the choices of image-set()."""
    urls = []
    for token in CSS_TOKEN_RE.finditer(code):
        if token["choices"] is not None and not only_imported:
            urls += css_urls(re.sub(r"\btype\([^)]*\)", "", token["choices"], flags=re.IGNORECASE), choices=True)
        name = token["url"] or (token["string"] if token["imported"] or choices else None)
        if name and (token["imported"] or not only_imported):
            urls.append(name.strip().strip("\"'"))
    return urls


class AssetReferenceParser(HTMLParser):
    """The files that HTML or SVG names; not what its text says, nor what a script may put together."""

    def __init__(self):
        super().__init__()
        self.urls: list[str] = []
        self.styles: list[str] = []
        self.script = ""
        self.element = ""

    def handle_starttag(self, tag, attrs):
        self.element = tag
        if tag == "style":
            self.styles.append("")
        elif tag == "script":
            self.script += "\n"
        for key, value in attrs:
            if key in {"href", "xlink:href", "poster", "src"}:
                self.urls.append(value or "")
            elif key in {"srcset", "imagesrcset"}:
                self.urls.extend(SRCSET_RE.findall(value or ""))
            elif key in CSS_ATTRIBUTES:
                self.urls.extend(css_urls(value or ""))

    def handle_endtag(self, tag):
        self.element = ""

    def handle_data(self, data):
        if self.element == "style":
            self.styles[-1] += data
        elif self.element == "script":
            self.script += data


def normalize_local_url(value: str, label: str, base_dir: PurePosixPath) -> str | None:
    """The file a browser asks for: it follows . and .. first, reads %2F afterwards, and keeps an empty part, as in
    files//app.html."""
    raw = value.strip()
    if not raw or raw.startswith("#"):
        return None
    parts = urlsplit(raw)
    if parts.scheme or parts.netloc:
        return None
    if not parts.path:
        return None
    decoded = unquote(parts.path)
    if decoded.startswith("/") or "\\" in decoded or "\x00" in decoded:
        raise ValueError(f"{label} contains root-relative or unsafe asset URL {raw}")
    path = list(base_dir.parts)
    for step in parts.path.split("/"):
        dots = re.sub("%2e", ".", step, flags=re.IGNORECASE)
        if dots not in {".", ".."}:
            path.append(unquote(step))
        elif dots == ".." and not path:
            raise ValueError(f"{label} contains unsafe asset URL {raw}")
        elif dots == "..":
            path.pop()
    if dots in {".", ".."}:
        path.append("")
    name = "/".join(path)
    if {".", ".."} & set(name.split("/")):
        raise ValueError(f"{label} contains unsafe asset URL {raw}")
    return name or None


def referenced_local_assets(text: str, name: str, *, imports: bool = False) -> set[str]:
    """What one file names by the rules of its own type, with `imports` also what its scripts import."""
    suffix = PurePosixPath(name).suffix.lower()
    urls = []
    if suffix in {".html", ".htm", ".svg"}:
        parser = AssetReferenceParser()
        parser.feed(text)
        parser.close()
        urls = parser.urls + [url for style in parser.styles for url in css_urls(style)]
        text = parser.script
    elif suffix == ".css":
        urls = css_urls(text)
    if imports and suffix != ".css":
        urls += JS_IMPORT_RE.findall(text)
    refs = {normalize_local_url(url, name, PurePosixPath(name).parent) for url in urls}
    return refs - {None, "deck.pdf"}  # The PDF has a report of its own.


def input_file(root: Path, name: str, reader: str = "the review") -> Path:
    path = root / name
    if not path.is_file() or not path.resolve().is_relative_to(root.resolve()):
        raise ValueError(f"{reader} needs {name}, which is missing or lies outside the deck folder")
    return path


def local_assets(root: Path, deck: str = "deck.html", *, unexported: list[str] | None = None) -> set[str]:
    """Every file a deck names, even where neither capture needed it: behind a link, for a sharper screen,
    under the pointer. This finds what an author forgot. It keeps nobody out: publishers are trusted, and the
    gateway decides each request. A deck may link to a PDF or PowerPoint before it is exported: `unexported`
    collects those, and without it they must be there. The renderer opens the deck but no page behind a link, so
    only there are a script's imports read from its text; what such a script asks for later, nobody sees."""
    pending = [(deck, "the check", False)]
    seen: dict[str, bool] = {}  # Each file, and whether it was read as part of a page behind a link.
    while pending:
        address, reader, linked = pending.pop()
        name = "/".join(filter(None, address.split("/")))
        # Only for an author: a release that was made with such a link keeps its proof.
        if unexported is not None and name != address:
            raise ValueError(f"{reader} names {address}, where a gallery finds nothing: name a file, without an extra slash")
        kind = PurePosixPath(name).suffix.lower()
        linked |= name != deck and kind in {".html", ".htm"}
        if seen.get(name) in {True, linked}:
            continue
        if unexported is not None and name.lower().endswith((".pdf", ".pptx")) and not (root / name).exists():
            unexported.append(name)
            continue
        path = input_file(root, name, reader)
        seen[name] = linked
        if kind in {".html", ".htm", ".svg", ".css"} or linked and kind in {".js", ".mjs"}:
            text = path.read_text(encoding="utf-8")
            pending.extend((asset, name, linked) for asset in referenced_local_assets(text, name, imports=linked))
    return set(seen)


def css_rules(css: str) -> list[list[str]]:
    """Every rule as its selector and the declarations of its own, without those of the rules nested in it."""
    rules: list[list[str]] = []
    around = [["", ""]]
    for text, brace in re.findall(r"([^{}]*)([{}]|\Z)", css):
        if brace == "{":
            own, _, selector = text.rpartition(";")
            around[-1][1] += own + ";"
            around.append([selector, ""])
            rules.append(around[-1])
        else:
            around[-1][1] += text
            if len(around) > 1:
                around.pop()
    return rules


def validate_document(path: Path, expect_slides: int | None = None) -> dict[str, object]:
    """Pure validation entry point shared by standalone release admission."""
    path = path.resolve()
    html = path.read_text(encoding="utf-8")
    parser = DeckParser()
    parser.feed(html)
    errors = parser.errors
    # Once as written and once as read, where letters may be spelled as entities and words split by tags.
    clean_text(html if forbidden_text(html) else "".join(parser.text), "deck", errors)
    if parser.viewports != 1:
        errors.append("expected exactly one .deck-viewport")
    if parser.stages != 1:
        errors.append("expected exactly one .deck-stage")
    if not parser.marker:
        errors.append("missing data-web-slides-studio marker on body")
    if parser.slides == 0:
        errors.append("no .slide elements found")
    if expect_slides is not None and parser.slides != expect_slides:
        errors.append(f"slide count {parser.slides} does not match expected {expect_slides}")

    pending = [(kind, path.parent, url) for kind, url in parser.resources]
    pending.extend(("css", path.parent, url) for code in parser.css for url in css_urls(code, only_imported=True))
    seen = set()
    while pending:
        kind, base, url = pending.pop(0)
        resource = local_code(path.parent, base, url, errors)
        if resource is None:
            continue
        target, code = resource
        if (kind, target) in seen:
            continue
        seen.add((kind, target))
        (parser.css if kind == "css" else parser.js).append(code)
        if kind == "css":
            pending.extend(("css", target.parent, url) for url in css_urls(code, only_imported=True))

    css = re.sub(rf"{CSS_STRING}|/\*.*?(?:\*/|\Z)", "", "\n".join(parser.css), flags=re.DOTALL)
    fixed_stage = False
    for selectors, body in css_rules(css):
        selectors = selectors.split(",")
        if any(re.search(r"\.deck-stage(?:\.[\w-]+|#[\w-]+)*$", selector.strip()) for selector in selectors):
            if re.search(r"\bwidth\s*:\s*1920px\b", body, re.IGNORECASE) and re.search(r"\bheight\s*:\s*1080px\b", body, re.IGNORECASE):
                fixed_stage = True
        if any(re.fullmatch(r"\.slide(?:\.[\w-]+|:[\w().-]+)*", selector.strip()) for selector in selectors) and re.search(r"\bdisplay\s*:\s*none\b", body, re.IGNORECASE):
            errors.append(".slide CSS uses display:none")
    if not fixed_stage:
        errors.append("missing 1920x1080 fixed-stage CSS rule")
    # A module may import the runtime; whether it runs, the renderer sees.
    if not parser.module_files and not re.search(r"\bwindow\s*\.\s*WebSlidesStudio\s*=", "\n".join(parser.js)):
        errors.append("missing WebSlidesStudio runtime API assignment")
    if errors:
        raise ValueError("; ".join(errors))
    warnings = []
    if parser.module_files:
        warnings.append("Module files can be blocked when opening HTML from disk. Use classic scripts and inline data for standalone delivery.")
    return {"ok": True, "path": str(path), "slide_count": parser.slides, "warnings": warnings,
            "visible_text_chars": len(" ".join(" ".join(parser.text).split()))}


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("deck", type=Path)
    parser.add_argument("--expect-slides", type=int)
    args = parser.parse_args()
    try:
        result = validate_document(args.deck, args.expect_slides)
        deck, unexported = args.deck.resolve(), []
        local_assets(deck.parent, deck.name, unexported=unexported)
        result["warnings"] += [f"The deck links to {name}, which isn't there yet." for name in sorted(set(unexported))]
        print(json.dumps(result, indent=2))
    except (OSError, UnicodeError, ValueError) as exc:
        print(json.dumps({"ok": False, "error": str(exc)}, indent=2))
        raise SystemExit(1)


if __name__ == "__main__":
    main()
