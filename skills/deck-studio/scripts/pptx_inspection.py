#!/usr/bin/env python3
"""Bounded, read-only OOXML inspection; appearance requires a separate render."""
from __future__ import annotations

import argparse
import io
import json
import posixpath
import re
import stat
import struct
import zipfile
from pathlib import Path
from urllib.parse import urlsplit
import xml.etree.ElementTree as ET

NS = {
    "p": "http://schemas.openxmlformats.org/presentationml/2006/main",
    "a": "http://schemas.openxmlformats.org/drawingml/2006/main",
    "r": "http://schemas.openxmlformats.org/officeDocument/2006/relationships",
    "c": "http://schemas.openxmlformats.org/drawingml/2006/chart",
    "rel": "http://schemas.openxmlformats.org/package/2006/relationships",
}
MAX_ARCHIVE = 100 * 1024 * 1024
MAX_EXPANDED = 256 * 1024 * 1024
MAX_PART = 32 * 1024 * 1024
MAX_ENTRIES = 10000


def png_size(path: Path) -> tuple[int, int]:
    with path.open("rb") as stream:
        header = stream.read(24)
    if len(header) != 24 or header[:8] != b"\x89PNG\r\n\x1a\n" or header[12:16] != b"IHDR":
        raise ValueError("native renderer did not produce a PNG screenshot")
    return struct.unpack(">II", header[16:24])


def _safe_name(name: str) -> str:
    if (not name or "\\" in name or "\x00" in name or name.startswith("/")
            or any(part in {"", ".", ".."} for part in name.rstrip("/").split("/"))):
        raise ValueError("unsafe Office ZIP member path")
    return name


def _xml(data: bytes, name: str) -> ET.Element:
    if re.search(br"<!\s*(?:DOCTYPE|ENTITY)", data, re.IGNORECASE):
        raise ValueError(f"XML declarations are not allowed in {name}")
    try:
        return ET.fromstring(data)
    except ET.ParseError as exc:
        raise ValueError(f"malformed Office XML: {name}") from exc


def _relationship_source(name: str) -> str:
    if name == "_rels/.rels":
        return ""
    parent, filename = posixpath.split(name)
    if not parent.endswith("/_rels") or not filename.endswith(".rels"):
        raise ValueError("invalid relationship part location")
    return posixpath.join(parent[:-6], filename[:-5])


def _target(source: str, value: str) -> str:
    if not value or "\\" in value or "\x00" in value or urlsplit(value).scheme or "#" in value:
        raise ValueError("invalid internal Office relationship target")
    target = posixpath.normpath(posixpath.join(posixpath.dirname(source), value))
    if value.startswith("/"):
        target = posixpath.normpath(value.lstrip("/"))
    _safe_name(target)
    return target


def _slide_text(slide: ET.Element) -> str:
    """Keep run boundaries invisible and real paragraph and line breaks visible."""
    drawing = "{" + NS["a"] + "}"
    # An outline title above the slide is not a second copy of visible content.
    skip = set()
    for shape in slide.findall(".//p:sp", NS):
        if shape.find("p:nvSpPr/p:nvPr/p:ph[@type='title']", NS) is not None:
            frame = shape.find("p:spPr/a:xfrm", NS)
            if frame is not None:
                off, size = frame.find("a:off", NS), frame.find("a:ext", NS)
                if off is not None and size is not None and int(off.get("y", "0")) + int(size.get("cy", "0")) <= 0:
                    skip.update(shape.iter(drawing + "p"))
    def visible(node):
        if node.tag == drawing + "r":
            value = node.findtext(drawing + "t", "")
            return value.upper() if node.find("a:rPr[@cap='all']", NS) is not None else value
        if node.tag == drawing + "br":
            return "\n"
        if node.tag == drawing + "pPr":
            bullet = node.find(drawing + "buChar")
            if bullet is not None:
                return bullet.get("char", "") + " "
        return ""

    return "\n".join("".join(visible(node) for node in para) for para in slide.iter(drawing + "p") if para not in skip)


def _check_drawing(name, root):
    """Check writer invariants on the actual parts, including master and layout."""
    for node in root.iter():
        tag = node.tag.rsplit("}", 1)[-1]

        def require(condition, detail):
            if not condition:
                raise ValueError(f"{name}: {tag}: {detail}")

        def number(key, low, high=2**63):
            value = node.get(key, "")
            require(re.fullmatch(r"-?\d+", value) and low <= int(value) <= high, f"invalid {key}={value!r}")

        if tag == "xfrm":
            require(node.find("a:ext", NS) is not None and node.find("a:off", NS) is not None,
                    "missing position or size")
        if tag in {"chExt", "sldSz", "notesSz"} or (tag == "ext" and "uri" not in node.attrib):
            number("cx", 0)
            number("cy", 0)
        if tag == "tr":
            number("h", 0)
        if tag == "gridCol":
            number("w", 0)
        if tag == "path":
            for key in ("w", "h"):
                if key in node.attrib:
                    number(key, 0)
        if tag in {"outerShdw", "innerShdw"}:
            for key in ("sx", "sy", "dist", "blurRad"):
                if key in node.attrib:
                    number(key, 0)
        if tag in {"off", "chOff"}:
            number("x", -(2**63))
            number("y", -(2**63))
        if tag in {"rPr", "endParaRPr", "defRPr"} and "sz" in node.attrib:
            number("sz", 100, 400000)
        if tag == "buAutoNum" and "startAt" in node.attrib:
            number("startAt", 1, 32767)
        if tag == "buChar":
            require(len(node.get("char", "")) == 1, "invalid bullet")
        if tag in {"spcPct", "spcPts"}:
            number("val", 0)
        if tag == "srgbClr":
            require(re.fullmatch(r"[a-fA-F0-9]{6}", node.get("val", "")), "invalid color")
        if tag == "grpSp":
            require(node.find(".//p:ph", NS) is None and node.find(".//p:graphicFrame", NS) is None,
                    "placeholder, chart or table in group")
        for key in ("ang", "rot", "dir"):
            if key in node.attrib and (key != "dir" or tag in {"outerShdw", "innerShdw"}):
                number(key, 0, 21599999)
        for key, value in node.attrib.items():
            if key not in {"name", "descr", "typeface", "char"}:
                require(value not in {"NaN", "undefined", "Infinity", "-Infinity"}, f"invalid {key}")


def check_archive_size(path: Path) -> None:
    if not path.exists():
        raise ValueError("PPTX file not found")
    if not path.is_file() or path.stat().st_size > MAX_ARCHIVE:
        raise ValueError("PPTX must be a local file no larger than 100 MiB")


def _chart_data(chart, workbook):
    """The caches Office plots and the cells it opens for editing must describe the same series."""
    with zipfile.ZipFile(io.BytesIO(workbook)) as book:
        sheet = book.getinfo("xl/worksheets/sheet1.xml")
        if sheet.file_size > MAX_PART:
            raise ValueError("oversized chart worksheet")
        rows = _xml(book.read(sheet), sheet.filename).findall(".//{*}c")
        cells = {c.attrib["r"]: "".join(c.itertext()) for c in rows}
        if len(cells) != len(rows):
            raise ValueError("duplicate chart worksheet cells")

    def points(series, tag, column, start):
        cache = series.find(f"c:{tag}/*/*/c:ptCount", NS)
        count = int(cache.attrib["val"])
        if not 1 <= count <= MAX_ENTRIES or (tag == "tx" and count != 1):
            raise ValueError("invalid chart series length")
        ref = f"Sheet1!${column}${start}"
        if tag != "tx":
            ref += f":${column}${start + count - 1}"
        if series.findtext(f"c:{tag}/*/c:f", namespaces=NS) != ref:
            raise ValueError("chart points at the wrong worksheet cells")
        values = [None] * count
        for pt in series.findall(f"c:{tag}/*/*/c:pt", NS):
            i = int(pt.attrib["idx"])
            if not 0 <= i < count or values[i] is not None:
                raise ValueError("invalid chart point index")
            values[i] = pt.findtext("c:v", namespaces=NS)
        if values != [cells.get(f"{column}{start + i}") for i in range(count)]:
            raise ValueError("chart cache and editable worksheet disagree")
        return [float(v) if tag == "val" and v is not None else v for v in values]

    series = chart.findall(".//c:ser", NS)
    if not 1 <= len(series) <= 25:
        raise ValueError("invalid number of chart series")
    return [[points(s, "tx", col, 1)[0], points(s, "cat", "A", 2), points(s, "val", col, 2)]
            for s, col in zip(series, "BCDEFGHIJKLMNOPQRSTUVWXYZ")]


def inspect_pptx(path: Path, expected_slides: int | None = None, *, text: bool = False) -> dict:
    """Return stable structural facts, rejecting corrupt or unsafe Office packages.

    Object counts establish native structures, not that all meaningful content
    remains editable. A reviewer must compare the render with the meaning source.
    """
    path = Path(path)
    check_archive_size(path)
    try:
        archive = zipfile.ZipFile(path)
    except (OSError, zipfile.BadZipFile) as exc:
        raise ValueError("not a readable PPTX ZIP package") from exc
    with archive:
        entries = archive.infolist()
        if len(entries) > MAX_ENTRIES or sum(row.file_size for row in entries) > MAX_EXPANDED:
            raise ValueError("Office ZIP exceeds entry or expanded-size limit")
        names: set[str] = set()
        for row in entries:
            name = _safe_name(row.filename)
            if name in names:
                raise ValueError("duplicate Office ZIP member")
            names.add(name)
            if (row.flag_bits & 1 or row.compress_type not in {zipfile.ZIP_STORED, zipfile.ZIP_DEFLATED}
                    or row.file_size > MAX_PART or stat.S_ISLNK(row.external_attr >> 16)):
                raise ValueError("unsupported or oversized Office ZIP member")
        for required in ("[Content_Types].xml", "_rels/.rels", "ppt/presentation.xml", "ppt/_rels/presentation.xml.rels"):
            if required not in names:
                raise ValueError(f"missing Office part: {required}")
        try:
            if archive.testzip() is not None:
                raise ValueError("Office ZIP member checksum mismatch")
        except (OSError, RuntimeError, zipfile.BadZipFile) as exc:
            raise ValueError("unreadable Office ZIP member") from exc
        documents = {}
        try:
            for name in sorted(names):
                if text and name.endswith(".svg"):
                    raise ValueError(f"{name}: unexpected SVG part")
                if text and name.startswith("ppt/media/") and not name.endswith("/"):
                    signature = {".png": b"\x89PNG\r\n\x1a\n", ".jpg": b"\xff\xd8\xff", ".gif": b"GIF8"}.get(Path(name).suffix)
                    with archive.open(name) as media:
                        if not signature or not media.read(8).startswith(signature):
                            raise ValueError(f"{name}: unexpected picture format")
                if name.endswith((".xml", ".rels")):
                    documents[name] = _xml(archive.read(name), name)
                    if text and name.startswith("ppt/"):
                        _check_drawing(name, documents[name])
        except (OSError, RuntimeError, zipfile.BadZipFile) as exc:
            raise ValueError("unreadable Office ZIP member") from exc
        types = documents["[Content_Types].xml"]
        if any("macroenabled" in row.get("ContentType", "").lower() for row in types):
            raise ValueError("macro-enabled Office packages are not native PPTX output")
        if any("vbaproject" in name.lower() for name in names):
            raise ValueError("Office macros are not allowed")
        relationships: dict[str, dict[str, dict]] = {}
        external_hyperlinks = 0
        for name, document in documents.items():
            if not name.endswith(".rels"):
                continue
            source = _relationship_source(name)
            rows = {}
            for row in document:
                identity, target, kind = row.get("Id"), row.get("Target"), row.get("Type", "")
                if not identity or identity in rows or not target:
                    raise ValueError("missing or duplicate Office relationship identity")
                if row.get("TargetMode") == "External":
                    uri = urlsplit(target)
                    scheme = uri.scheme.lower()
                    if text and (not target.isascii() or re.search(r"\s", target) or
                                 not (uri.path if scheme == "mailto" else uri.netloc)):
                        raise ValueError(f"{name}: invalid external link")
                    if not kind.endswith("/hyperlink") or scheme not in {"https", "http", "mailto"}:
                        raise ValueError("external linked Office resources are not allowed; embed resources")
                    external_hyperlinks += 1
                    rows[identity] = {"type": kind, "external": True}
                else:
                    resolved = _target(source, target)
                    if resolved not in names:
                        raise ValueError(f"missing Office relationship target: {resolved}")
                    rows[identity] = {"type": kind, "target": resolved, "external": False}
            relationships[source] = rows
        presentation = documents["ppt/presentation.xml"]
        size = presentation.find("p:sldSz", NS)
        try:
            width, height = int(size.get("cx")), int(size.get("cy"))
        except (TypeError, AttributeError, ValueError):
            raise ValueError("missing or invalid slide dimensions") from None
        if width <= 0 or height <= 0:
            raise ValueError("invalid slide dimensions")
        identifiers = presentation.findall("p:sldIdLst/p:sldId", NS)
        if not identifiers or len(identifiers) > 1000:
            raise ValueError("PPTX must contain between 1 and 1000 slides")
        if expected_slides is not None and len(identifiers) != expected_slides:
            raise ValueError("PPTX slide count does not match expected count")
        slides, used_parts, fonts = [], set(), set()
        for number, identifier in enumerate(identifiers, 1):
            relation = relationships["ppt/presentation.xml"].get(identifier.get(f"{{{NS['r']}}}id"))
            if not relation or relation["external"] or not relation["type"].endswith("/slide"):
                raise ValueError("invalid presentation slide relationship")
            part = relation["target"]
            if part in used_parts or part not in documents:
                raise ValueError("missing or duplicated presentation slide")
            used_parts.add(part)
            document = documents[part]
            shapes = document.findall(".//p:sp", NS)
            text_shapes = [shape for shape in shapes if any((row.text or "").strip() for row in shape.findall(".//a:t", NS))]
            for row in document.findall(".//a:latin", NS):
                if row.get("typeface"):
                    fonts.add(row.get("typeface"))
            slides.append({
                "slide": number,
                "textShapes": len(text_shapes),
                "textRuns": len(document.findall(".//a:t", NS)),
                "nativeShapes": len(shapes) - len(text_shapes),
                "tables": len(document.findall(".//a:tbl", NS)),
                "charts": len(document.findall(".//c:chart", NS)),
                "pictures": len(document.findall(".//p:pic", NS)),
            })
            if text:
                slides[-1]["text"] = _slide_text(document)
                slides[-1]["chartData"] = []
                for ref in document.findall(".//c:chart", NS):
                    try:
                        chart = relationships[part][ref.attrib[f"{{{NS['r']}}}id"]]["target"]
                        data = documents[chart].find("c:externalData", NS)
                        book = relationships[chart][data.attrib[f"{{{NS['r']}}}id"]]["target"]
                        slides[-1]["chartData"].append(_chart_data(documents[chart], archive.read(book)))
                    except (AttributeError, KeyError, zipfile.BadZipFile) as exc:
                        raise ValueError("invalid chart data or workbook") from exc
        keys = ("textShapes", "textRuns", "nativeShapes", "tables", "charts", "pictures")
        return {
            "slideCount": len(slides),
            "slideSizeEmu": {"width": width, "height": height},
            "slides": slides,
            "totals": {key: sum(row[key] for row in slides) for key in keys},
            "fonts": sorted(fonts),
            "embeddedWorkbookCount": sum(name.startswith("ppt/embeddings/") and name.endswith(".xlsx") for name in names),
            "externalHyperlinks": external_hyperlinks,
            "rasterOnlySlides": [row["slide"] for row in slides if row["pictures"] and not any(row[key] for key in ("textShapes", "nativeShapes", "tables", "charts"))],
        }


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("pptx", type=Path)
    parser.add_argument("--expect-slides", type=int)
    parser.add_argument("--text", action="store_true", help="include editable slide text grouped by paragraph")
    args = parser.parse_args()
    try:
        print(json.dumps(inspect_pptx(args.pptx, args.expect_slides, text=args.text), indent=2))
    except (OSError, ValueError) as exc:
        print(json.dumps({"ok": False, "error": str(exc)}))
        return 1
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
