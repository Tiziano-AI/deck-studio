#!/usr/bin/env python3
"""Read-only structural validation of inline or local-linked Deck Studio HTML.

Static checks establish document and resource structure. Computed layout,
runtime behavior and visual quality are checked by rendered QA and review.
"""
from __future__ import annotations

import argparse
import json
import posixpath
import re
from html.parser import HTMLParser
from pathlib import Path, PurePosixPath
from urllib.parse import unquote, urlsplit

from proof_identity import SECRET_WORDS, safe_relative

CSS_URL_RE = re.compile(r"url\(\s*(['\"]?)(.*?)\1\s*\)", re.IGNORECASE)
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
        self.module_script = False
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
            if tag == "script" and "src" in attrs:
                self.resources.append(("js", attrs.get("src") or ""))
                if (attrs.get("type") or "").strip().lower() == "module":
                    self.module_script = True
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
        elif "body" in tags:
            self.text.append(data)


def clean_text(text: str, label: str, errors: list[str]) -> None:
    lowered = text.lower()
    if "/users/" in lowered or "file://" in lowered:
        errors.append(f"{label} contains a private filesystem path or file URL")
    for token in SECRET_WORDS:
        if token.lower() in lowered:
            errors.append(f"{label} contains secret-like token {token}")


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


def without_comments(css: str) -> str:
    return re.sub(r"/\*.*?\*/", "", css, flags=re.DOTALL)


def css_imports(code: str) -> list[str]:
    pattern = r'''@import\s+(?:url\(\s*(?:["']([^"']+)["']|([^\s)]+))\s*\)|["']([^"']+)["'])'''
    return [next(value for value in match.groups() if value is not None)
            for match in re.finditer(pattern, without_comments(code), re.IGNORECASE)]


def css_urls(code: str) -> list[str]:
    return css_imports(code) + [match.group(2) for match in CSS_URL_RE.finditer(without_comments(code))]


def js_imports(code: str) -> list[str]:
    # Resolve literal ES-module imports; executed/computed imports remain the
    # renderer's responsibility and are included in its served-byte capture.
    pattern = r'''(?:^|[;\n])\s*(?:import\s*(?:[^;"']*?\sfrom\s*)?|export\s+[^;"']*?\sfrom\s*)["']([^"']+)["']'''
    return [match.group(1) for match in re.finditer(pattern, code)]


class AssetReferenceParser(HTMLParser):
    """The files that HTML or SVG names; not what its text says, nor what a script may put together."""

    def __init__(self):
        super().__init__()
        self.urls: list[str] = []
        self.code = {"style": "", "script": ""}
        self.element = ""

    def handle_starttag(self, tag, attrs):
        self.element = tag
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
        if self.element in self.code:
            self.code[self.element] += data


def normalize_local_url(value: str, label: str, base_dir: PurePosixPath) -> str | None:
    raw = value.strip()
    if not raw or raw.startswith("#"):
        return None
    parts = urlsplit(raw)
    if parts.scheme or parts.netloc:
        return None
    decoded = unquote(parts.path)
    if not decoded:
        return None
    if decoded.startswith("/") or "\\" in decoded or "\x00" in decoded:
        raise ValueError(f"{label} contains root-relative or unsafe asset URL {raw}")
    combined = posixpath.normpath(posixpath.join(base_dir.as_posix(), decoded))
    if combined == ".":
        return None
    try:
        return safe_relative(combined)
    except ValueError:
        raise ValueError(f"{label} contains unsafe asset URL {raw}") from None


def referenced_local_assets(text: str, name: str) -> set[str]:
    """What one file names by the rules of its own type. What a script asks for later, the renderer sees."""
    suffix = PurePosixPath(name).suffix.lower()
    urls = []
    if suffix in {".html", ".svg"}:
        parser = AssetReferenceParser()
        parser.feed(text)
        parser.close()
        urls = parser.urls + css_urls(parser.code["style"]) + js_imports(parser.code["script"])
    elif suffix == ".css":
        urls = css_urls(text)
    elif suffix in {".js", ".mjs"}:
        urls = js_imports(text)
    refs = {normalize_local_url(url, name, PurePosixPath(name).parent) for url in urls}
    return refs - {None, "deck.pdf"}  # The PDF has a report of its own.


def input_file(root: Path, name: str, reader: str = "the review") -> Path:
    path = root / name
    if not path.is_file() or not path.resolve().is_relative_to(root.resolve()):
        raise ValueError(f"{reader} needs {name}, which is missing or lies outside the deck folder")
    return path


def local_assets(root: Path, deck: str = "deck.html", *, unexported: list[str] | None = None) -> set[str]:
    """Follow authored links even when neither capture visited them. A deck may link to a PDF or PowerPoint
    before it is exported: `unexported` collects those, and without it they must be there."""
    pending = [(deck, "the check")]
    seen: set[str] = set()
    while pending:
        name, reader = pending.pop()
        if name in seen:
            continue
        if unexported is not None and name.lower().endswith((".pdf", ".pptx")) and not (root / name).exists():
            unexported.append(name)
            continue
        path = input_file(root, name, reader)
        seen.add(name)
        if path.suffix.lower() in {".html", ".svg", ".css", ".js", ".mjs"}:
            pending.extend((asset, name) for asset in referenced_local_assets(path.read_text(encoding="utf-8"), name))
    return seen


def validate_document(path: Path, expect_slides: int | None = None) -> dict[str, object]:
    """Pure validation entry point shared by standalone release admission."""
    path = path.resolve()
    html = path.read_text(encoding="utf-8")
    parser = DeckParser()
    parser.feed(html)
    errors = parser.errors
    clean_text(html, "deck", errors)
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
    pending.extend(("css", path.parent, url) for code in parser.css for url in css_imports(code))
    imports = [url for code in parser.js for url in js_imports(code)]
    pending.extend(("js", path.parent, url) for url in imports)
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
            pending.extend(("css", target.parent, url) for url in css_imports(code))
        elif kind == "js":
            pending.extend(("js", target.parent, url) for url in js_imports(code))

    css = without_comments("\n".join(parser.css))
    fixed_stage = False
    for selectors, body in re.findall(r"([^{}]+)\{([^{}]*)\}", css):
        selectors = selectors.split(",")
        if any(re.search(r"\.deck-stage(?:\.[\w-]+|#[\w-]+)*$", selector.strip()) for selector in selectors):
            if re.search(r"\bwidth\s*:\s*1920px\b", body, re.IGNORECASE) and re.search(r"\bheight\s*:\s*1080px\b", body, re.IGNORECASE):
                fixed_stage = True
        if any(re.fullmatch(r"\.slide(?:\.[\w-]+|:[\w()-]+)*", selector.strip()) for selector in selectors) and re.search(r"\bdisplay\s*:\s*none\b", body, re.IGNORECASE):
            errors.append(".slide CSS uses display:none")
    if not fixed_stage:
        errors.append("missing 1920x1080 fixed-stage CSS rule")
    if not re.search(r"\bwindow\s*\.\s*WebSlidesStudio\s*=", "\n".join(parser.js)):
        errors.append("missing WebSlidesStudio runtime API assignment")
    if errors:
        raise ValueError("; ".join(errors))
    warnings = []
    if parser.module_script or imports:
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
