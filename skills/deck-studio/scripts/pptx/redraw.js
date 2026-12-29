// Runs in an empty page and draws the slides of a finished PowerPoint file there, from the file's XML alone, for
// compare.mjs to hold beside the deck. It knows the format and how PowerPoint seats a line of type. It shares no
// code with the converter, which would only make it agree with the converter's mistakes.
(() => {
  const PX = 6350; // of the format's units in a slide pixel; half a point
  const get = (node, ...path) => path.reduce((at, name) => at && [...at.children].find((c) => c.localName === name), node);
  const all = (node, name) => [...(node?.children ?? [])].filter((c) => c.localName === name);
  const num = (node, name, or = 0) => (node?.hasAttribute(name) ? +node.getAttribute(name) : or);
  const px = (node, name, or = 0) => num(node, name, or * PX) / PX;
  const esc = (text) => text.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);
  const xmlOf = (text) => new DOMParser().parseFromString(text, "application/xml");
  const canvas = new OffscreenCanvas(1, 1).getContext("2d");
  // Everything the drawing below reads or may ignore. Anything else in a file is named in the report, not passed over.
  const KNOWN = new Set(`sld cSld bg bgPr clrMapOvr masterClrMapping spTree nvGrpSpPr cNvPr cNvGrpSpPr nvPr grpSpPr grpSp sp
    nvSpPr cNvSpPr spLocks ph spPr pic nvPicPr cNvPicPr picLocks graphicFrame nvGraphicFramePr cNvGraphicFramePr
    graphicFrameLocks extLst ext decorative hlinkClr hlinkClick xfrm off chOff chExt prstGeom custGeom avLst gd gdLst ahLst
    cxnLst rect pathLst path moveTo lnTo cubicBezTo arcTo close pt noFill solidFill gradFill gsLst gs lin blipFill blip
    alphaModFix srcRect stretch fillRect srgbClr schemeClr alpha ln lnL lnR lnT lnB prstDash custDash ds round bevel miter
    effectLst outerShdw innerShdw txBody bodyPr lstStyle spAutoFit noAutofit p pPr lnSpc spcBef spcPct spcPts buNone buClr
    buFont buFontTx buChar buAutoNum r rPr defRPr rtl endParaRPr br t latin ea cs uFill graphic graphicData chart tbl tblPr tblGrid
    gridCol tr tc tcPr`.split(/\s+/));
  const SHAPES = ["rect", "roundRect", "ellipse", "line"];
  let theme, media, count, unread, charts;

  // ---------- paint ----------

  const color = (holder) => {
    const c = holder.firstElementChild;
    const hex = c.localName === "schemeClr" ? theme[c.getAttribute("val")] : c.getAttribute("val");
    return `#${hex}${Math.round(num(get(c, "alpha"), "val", 1e5) * 0.00255).toString(16).padStart(2, "0")}`;
  };
  // PowerPoint mixes two colors as light, the browser as numbers: a few stops in between make up for it. Three colors or
  // more it mixes as the browser does.
  const GAMMA = 2.6;
  const light = (v) => (v / 255) ** GAMMA;
  function stopsOf(fill) {
    const stops = all(get(fill, "gsLst"), "gs").map((gs) => ({ at: num(gs, "pos") / 1000, color: color(gs) }));
    const parts = (hex) => [1, 3, 5, 7].map((i) => parseInt(hex.slice(i, i + 2), 16));
    return stops.flatMap((stop, i) => {
      const next = stops[i + 1];
      if (!next || stops.length > 2) return [stop];
      const [a, b] = [parts(stop.color), parts(next.color)];
      return Array.from({ length: 8 }, (_, j) => ({ at: stop.at + ((next.at - stop.at) * j) / 8,
        color: `rgb(${[0, 1, 2].map((c) => (255 * (light(a[c]) * (1 - j / 8) + light(b[c]) * (j / 8)) ** (1 / GAMMA)).toFixed(1)).join(" ")} / ${(a[3] * (1 - j / 8) + b[3] * (j / 8)) / 255})` }));
    });
  }
  const turnOf = (fill) => num(get(fill, "lin"), "ang") / 60000;

  // What fills these outlines: a color, a gradient that reaches from corner to corner, or a picture cut to them.
  function filled(from, d, w, h) {
    const fill = ["solidFill", "gradFill", "blipFill"].map((name) => get(from, name)).find(Boolean);
    if (!fill) return "";
    const id = `x${++count}`;
    if (fill.localName === "solidFill") return d.map((path) => `<path d="${path}" fill="${color(fill)}" fill-rule="evenodd"/>`).join("");
    if (fill.localName === "gradFill") {
      const angle = (turnOf(fill) * Math.PI) / 180;
      const [x, y] = [Math.cos(angle), Math.sin(angle)];
      const half = (Math.abs(w * x) + Math.abs(h * y)) / 2;
      return `<linearGradient id="${id}" gradientUnits="userSpaceOnUse" x1="${w / 2 - x * half}" y1="${h / 2 - y * half}" x2="${w / 2 + x * half}" y2="${h / 2 + y * half}">
        ${stopsOf(fill).map((s) => `<stop offset="${s.at}%" stop-color="${s.color}"/>`).join("")}</linearGradient>
        ${d.map((path) => `<path d="${path}" fill="url(#${id})" fill-rule="evenodd"/>`).join("")}`;
    }
    const [l, t, r, b] = ["l", "t", "r", "b"].map((side) => num(get(fill, "srcRect"), side) / 1e5);
    const [wide, high] = [w / (1 - l - r), h / (1 - t - b)];
    const blip = get(fill, "blip");
    return `<clipPath id="${id}"><path d="${d.join("")}" clip-rule="evenodd"/></clipPath><g clip-path="url(#${id})"><image
      href="${media(blip.getAttribute("r:embed"))}" x="${-l * wide}" y="${-t * high}" width="${wide}" height="${high}"
      preserveAspectRatio="none" opacity="${num(get(blip, "alphaModFix"), "amt", 1e5) / 1e5}"/></g>`;
  }

  function lineOf(ln) {
    if (!ln || !get(ln, "solidFill")) return null;
    const w = px(ln, "w", 1.5);
    const preset = { sysDot: [1, 1], sysDash: [3, 1], dot: [1, 3], dash: [4, 3], lgDash: [8, 3] }[get(ln, "prstDash")?.getAttribute("val")];
    // Round ends lie within the length of a dash, not beyond it.
    const round = ln.getAttribute("cap") === "rnd" ? 0.99 : 0;
    const dash = (preset ?? all(get(ln, "custDash"), "ds").flatMap((ds) => [num(ds, "d") / 1e5, num(ds, "sp") / 1e5]))
      .map((run, i) => (i % 2 ? run + round : Math.max(0.01, run - round)));
    return { w, color: color(get(ln, "solidFill")), dash: dash.map((run) => run * w), double: ln.getAttribute("cmpd") === "dbl",
      cap: { rnd: "round", sq: "square" }[ln.getAttribute("cap")] ?? "butt", join: get(ln, "round") ? "round" : get(ln, "bevel") ? "bevel" : "miter" };
  }
  function stroked(ln, d) {
    const line = lineOf(ln);
    if (!line) return "";
    const id = `x${++count}`;
    const path = (ink, w, more = "") => `<path d="${d.join("")}" fill="none" stroke="${ink}" stroke-width="${w}" stroke-linejoin="${line.join}" stroke-miterlimit="8" ${more}/>`;
    if (line.double) return `<mask id="${id}" maskUnits="userSpaceOnUse" x="-9999" y="-9999" width="19999" height="19999">${path("#fff", line.w)}${path("#000", line.w / 3)}</mask>${path(line.color, line.w, `mask="url(#${id})"`)}`;
    return path(line.color, line.w, `stroke-linecap="${line.cap}" stroke-dasharray="${line.dash.join(" ") || "none"}"`);
  }

  function presetOf(props) {
    const preset = get(props, "prstGeom");
    const adjust = +(get(preset, "avLst", "gd")?.getAttribute("fmla").split(" ")[1] ?? 16667) / 1e5;
    return { name: preset?.getAttribute("prst") ?? "rect", adjust: Math.min(0.5, adjust) };
  }
  function outline(props, w, h) {
    const custom = get(props, "custGeom", "pathLst");
    if (!custom) {
      const { name, adjust } = presetOf(props);
      if (!SHAPES.includes(name)) unread.add(name);
      if (name === "line") return [`M0 0L${w} ${h}`];
      const oval = name === "ellipse";
      const [rx, ry] = oval ? [w / 2, h / 2] : Array(2).fill(name === "roundRect" ? adjust * Math.min(w, h) : 0);
      const arc = (x, y) => `A${rx} ${ry} 0 0 1 ${x} ${y}`;
      return [`M${rx} 0H${w - rx}${arc(w, ry)}V${h - ry}${arc(w - rx, h)}H${rx}${arc(0, h - ry)}V${ry}${arc(rx, 0)}Z`];
    }
    return all(custom, "path").map((path) => {
      const [sx, sy] = [w / num(path, "w", w * PX), h / num(path, "h", h * PX)];
      let at = [0, 0];
      return [...path.children].map((step) => {
        const points = all(step, "pt").map((pt) => [num(pt, "x") * sx, num(pt, "y") * sy]);
        if (step.localName === "arcTo") {
          const [rx, ry] = [num(step, "wR") * sx, num(step, "hR") * sy];
          const [from, by] = ["stAng", "swAng"].map((name) => (num(step, name) / 60000) * (Math.PI / 180));
          const [cx, cy] = [at[0] - rx * Math.cos(from), at[1] - ry * Math.sin(from)];
          return [0.5, 1].map((part) => {
            at = [cx + rx * Math.cos(from + by * part), cy + ry * Math.sin(from + by * part)];
            return `A${rx} ${ry} 0 0 ${by > 0 ? 1 : 0} ${at.join(" ")}`;
          }).join("");
        }
        at = points.at(-1) ?? at;
        return { moveTo: "M", lnTo: "L", cubicBezTo: "C", close: "Z" }[step.localName] + points.join(" ");
      }).join("");
    });
  }

  function shadowOf(effects) {
    const cast = get(effects, "outerShdw") ?? get(effects, "innerShdw");
    if (!cast) return null;
    const angle = (num(cast, "dir") / 60000) * (Math.PI / 180);
    return { x: px(cast, "dist") * Math.cos(angle), y: px(cast, "dist") * Math.sin(angle), blur: px(cast, "blurRad") / 2,
      sx: num(cast, "sx", 1e5) / 1e5, sy: num(cast, "sy", 1e5) / 1e5, color: color(cast), inner: cast.localName === "innerShdw" };
  }

  function drawn(props, fill, w, h) {
    const d = outline(props, w, h);
    const own = filled(fill, presetOf(props).name === "line" ? [] : d, w, h) + stroked(get(props, "ln"), d);
    const cast = shadowOf(get(props, "effectLst"));
    if (!cast) return own;
    const id = `x${++count}`;
    const soft = (what) => `<filter id="${id}" filterUnits="userSpaceOnUse" x="-1920" y="-1080" width="${w + 3840}" height="${h + 2160}">
      <feFlood flood-color="${cast.color}"/><feComposite in2="SourceAlpha" operator="in"/><feGaussianBlur stdDeviation="${cast.blur}"/></filter>${what}`;
    if (cast.inner) return `${own}<clipPath id="${id}c"><path d="${d.join("")}" clip-rule="evenodd"/></clipPath><g clip-path="url(#${id}c)">${soft(`<path
      filter="url(#${id})" transform="translate(${cast.x} ${cast.y})" fill-rule="evenodd" d="M-999-999H${w + 999}V${h + 999}H-999Z${d.join("")}"/>`)}</g>`;
    return soft(`<g filter="url(#${id})"><g transform="translate(${cast.x + (w / 2) * (1 - cast.sx)} ${cast.y + (h / 2) * (1 - cast.sy)}) scale(${cast.sx} ${cast.sy})">${own}</g></g>`) + own;
  }

  // ---------- type ----------

  const DECORATIONS = { sng: "solid", dbl: "double", dotted: "dotted", dash: "dashed", wavy: "wavy" };
  function runStyle(props) {
    const face = get(props, "latin")?.getAttribute("typeface") ?? "Arial";
    const size = num(props, "sz", 1800) / 50;
    const raised = num(props, "baseline") / 1e5;
    const under = DECORATIONS[props.getAttribute("u")];
    const struck = props.getAttribute("strike") === "sngStrike";
    const grad = get(props, "gradFill");
    const ink = get(props, "solidFill") ? color(get(props, "solidFill")) : "#0000";
    const line = lineOf(get(props, "ln"));
    const cast = shadowOf(get(props, "effectLst"));
    return `line-height:0;font:${num(props, "i") ? "italic" : "normal"} ${num(props, "b") ? 700 : 400} ${raised ? (size * 2) / 3 : size}px/0 '${face}',Arial;
      color:${ink};letter-spacing:${num(props, "spc") / 50}px;font-kerning:${num(props, "kern") ? "normal" : "none"};
      ${raised ? `position:relative;top:${-raised * size}px;` : ""}
      ${grad ? `-webkit-text-fill-color:transparent;-webkit-background-clip:text;background-repeat:no-repeat;background-image:linear-gradient(${turnOf(grad) + 90}deg,${stopsOf(grad).map((s) => `${s.color} ${s.at}%`)});` : ""}
      ${under || struck ? `text-decoration:${[under && "underline", struck && "line-through"].filter(Boolean).join(" ")} ${under ?? "solid"} ${get(props, "uFill") ? color(get(props, "uFill", "solidFill")) : ink};` : ""}
      ${line ? `-webkit-text-stroke:${line.w}px ${line.color};` : ""}${cast ? `text-shadow:${cast.x}px ${cast.y}px ${cast.blur * 2}px ${cast.color};` : ""}
      ${{ all: "text-transform:uppercase", small: "font-variant-caps:small-caps" }[props.getAttribute("cap")] ?? ""}`;
  }
  // PowerPoint spreads a gradient over the whole line its words stand on, from the room left before the line to the last
  // letter of whatever run, and starts it again on the next.
  function spread(line) {
    const rows = [];
    for (const word of line.querySelectorAll("[data-word]")) {
      const middle = word.offsetTop + word.offsetHeight / 2;
      const size = parseFloat(getComputedStyle(word).fontSize);
      if (!rows.length || Math.abs(rows.at(-1).middle - middle) > Math.max(size, rows.at(-1).size) / 2) rows.push({ middle, size, words: [] });
      rows.at(-1).words.push(word);
      rows.at(-1).size = Math.max(rows.at(-1).size, size);
    }
    const style = getComputedStyle(line);
    for (const [i, { words, size }] of rows.entries()) {
      const inked = words.filter((word) => word.textContent.trim());
      const lead = parseFloat(getComputedStyle(line.parentElement).paddingInlineStart) + (i ? 0 : parseFloat(style.textIndent));
      const left = Math.min(...inked.map((word) => word.offsetLeft)) - (style.direction === "rtl" ? 0 : lead);
      const right = Math.max(...inked.map((word) => word.offsetLeft + word.offsetWidth)) + (style.direction === "rtl" ? lead : 0);
      const top = (i + 0.5) * parseFloat(style.lineHeight) - 0.975 * size;
      for (const word of inked) {
        word.style.backgroundSize = `${right - left}px ${1.2 * size}px`;
        word.style.backgroundPosition = `${left - word.offsetLeft}px ${top - word.offsetTop}px`;
      }
    }
  }
  const below = new Map(); // the part of an em each of this computer's own faces keeps under its line
  function descent(props) {
    const face = get(props, "latin")?.getAttribute("typeface");
    if ([...document.fonts].some((font) => font.family.replaceAll('"', "") === face)) return Infinity;
    if (!below.has(face)) {
      canvas.font = `100px "${face}", Arial`;
      below.set(face, canvas.measureText("x").fontBoundingBoxDescent / 100);
    }
    return below.get(face);
  }
  // In a right-to-left language PowerPoint sets a sign before a number apart from it, and in Arabic script one after it
  // too, unless the last letters before it are Latin or another number follows: "+18.5%" reads "%18.5+", but "24/7" and
  // "SpO₂ < 94%" stay. A mark without width has the browser do the same. A text that
  // brings such marks itself is left to them.
  const RTL = /^(ar|fa|ur|he|yi)\b/;
  function ordered(run) {
    const text = get(run, "t").textContent;
    const lang = get(run, "rPr").getAttribute("lang");
    if (!RTL.test(lang) || /[\u200e\u200f\u202a-\u202e\u2066-\u2069]/.test(text)) return text;
    return text.replace(/\S*\d\S*/gu, (word, at) => /\p{Script=Latin}[^\p{L}\d]*$/u.test(text.slice(0, at) + /^\D*/.exec(word)[0]) ? word
      : word.replace(/([^\d\p{L}])(?=\d)(?<!\d.)/gu, "$1\u200f").replace(/^(\D*\d[\d.,:]*)(?=[^\d.,:](?!\d))/u, RTL.exec(lang)[1] === "he" ? "$1" : "$1\u200f"));
  }
  const numeral = (type, n) => /^alpha/.test(type) ? String.fromCharCode((/Uc/.test(type) ? 64 : 96) + n) : String(n);

  function typed(body, box) {
    const frame = get(body, "bodyPr");
    const loose = frame.getAttribute("wrap") === "none";
    let [series, count] = ["", 0];
    let first;
    const text = all(body, "p").map((p) => {
      const props = get(p, "pPr");
      const align = { ctr: "center", r: "right", just: "justify" }[props?.getAttribute("algn")] ?? "left";
      first ??= align;
      const auto = get(props, "buAutoNum");
      const [type, start] = [auto?.getAttribute("type") ?? "", num(auto, "startAt", 1)];
      count = series === type + start ? count + 1 : 0;
      series = type + start;
      const char = get(props, "buChar")?.getAttribute("char");
      const mark = auto ? `${numeral(type, start + count)}.` : get(props, "buFont")?.getAttribute("typeface") === "Wingdings" && char === "§" ? "▪" : char;
      const ramped = [...p.children].some((run) => get(run, "rPr", "gradFill"));
      const lines = [[]];
      for (const run of p.children) {
        if (run.localName === "r") lines.at(-1).push(run);
        if (run.localName === "br") { lines.at(-1).end = run; lines.push([]); }
      }
      const share = num(get(props, "lnSpc", "spcPct"), "val", 1e5) / 1e5;
      const lead = lines[0][0] && get(lines[0][0], "rPr");
      const indent = px(props, "indent");
      const bullet = mark && lead && `<span style="${runStyle(lead)};display:inline-block;text-indent:0;width:${-indent}px;color:${get(props, "buClr") ? color(get(props, "buClr")) : "inherit"};-webkit-text-fill-color:currentcolor;background:none" data-mark>${esc(mark)}</span>`;
      const strong = /\p{L}/u.test(p.textContent) || !lead;
      const rtl = props?.hasAttribute("rtl") || strong ? num(props, "rtl") : RTL.test(lead.getAttribute("lang"));
      return `<div dir="${rtl ? "rtl" : "ltr"}" style="text-align:${align};margin-top:${num(get(props, "spcBef", "spcPts"), "val") / 50}px;
        padding-inline-start:${px(props, "marL")}px">${lines.map((runs, i) => {
          const styles = runs.length ? runs.map((run) => get(run, "rPr")) : [get(runs.end ?? p, runs.end ? "rPr" : "endParaRPr")];
          const size = Math.max(...styles.map((style) => num(style, "sz", 1800) / 50));
          // PowerPoint makes a line 1.2 times its type high, whatever the font says, and seats the type at three
          // quarters of that. One of the computer's own fonts keeps its descent below, unless the line is opened up.
          const pitch = 1.2 * size * share;
          const seat = Math.max(0.75 * pitch, share > 1.001 ? 0 : pitch - descent(styles[0]) * size);
          return `<div style="position:relative;top:${seat - pitch / 2}px;font-size:0;line-height:${pitch}px;min-height:${pitch}px;text-indent:${i ? 0 : indent}px">${
            i ? "" : (bullet ?? "")}${runs.map((run) => {
              const words = ramped ? ordered(run).split(/(?<=[\s\u2010-\u2014-])(?=\S)/) : [ordered(run)]; // where a line can break
              return `<span lang="${get(run, "rPr").getAttribute("lang")}"${get(run, "rPr", "rtl") && !num(get(run, "rPr", "rtl"), "val", 1) ? ' dir="ltr"' : ""}>${
                words.map((word) => `<span${ramped ? " data-word" : ""} style="${runStyle(get(run, "rPr"))}">${esc(word)}</span>`).join("")}</span>`;
            }).join("")}</div>`;
        }).join("")}</div>`;
    }).join("");
    const [l, t, r, b] = box.insets;
    return `<div class="type" style="left:${l}px;top:${t}px;width:${box.w - l - r}px;height:${box.h - t - b}px;justify-content:${{ ctr: "center", b: "flex-end" }[box.anchor] ?? "flex-start"}">
      <div style="${loose ? `white-space:pre;align-self:${{ center: "center", right: "flex-end" }[first] ?? "flex-start"}` : "width:100%"}">${text}</div></div>`;
  }

  // ---------- objects ----------

  function placed(at, inner) {
    const [off, ext] = [get(at, "off"), get(at, "ext")];
    const [x, y, w, h] = [px(off, "x"), px(off, "y"), px(ext, "cx"), px(ext, "cy")];
    const flip = `scale(${num(at, "flipH") ? -1 : 1},${num(at, "flipV") ? -1 : 1})`;
    return `<div class="at" style="left:${x}px;top:${y}px;width:${w}px;height:${h}px;transform:rotate(${num(at, "rot") / 60000}deg)">${inner(w, h, flip)}</div>`;
  }
  const picture = (inside, flip = "none") => `<svg style="transform:${flip}">${inside}</svg>`;

  function table(node) {
    const tbl = get(node, "graphic", "graphicData", "tbl");
    const rows = all(tbl, "tr");
    const columns = all(get(tbl, "tblGrid"), "gridCol");
    const long = (list, from, count, name) => list.slice(from, from + count).reduce((sum, one) => sum + px(one, name), 0);
    const cells = [];
    const rules = new Map();
    for (const [r, row] of rows.entries()) for (const [c, tc] of all(row, "tc").entries()) {
      if (num(tc, "hMerge") || num(tc, "vMerge")) continue; // PowerPoint takes all of a merged cell from its first one
      const props = get(tc, "tcPr");
      const [down, along] = [num(tc, "rowSpan", 1), num(tc, "gridSpan", 1)];
      const edge = (name, across, row, column) => { // two cells share it; the heavier line shows, once
        const line = lineOf(get(props, name));
        const key = `${row}/${column}/${across}`;
        if (line && !(rules.get(key)?.w >= line.w)) rules.set(key, { ...line, across, row, column });
      };
      for (let i = 0; i < along; i++) for (const [name, row] of [["lnT", r], ["lnB", r + down]]) edge(name, true, row, c + i);
      for (let i = 0; i < down; i++) for (const [name, column] of [["lnL", c], ["lnR", c + along]]) edge(name, false, r + i, column);
      const pad = ["marL", "marT", "marR", "marB"].map((name, i) => px(props, name, i % 2 ? 7.2 : 14.4));
      const solid = get(props, "solidFill");
      const image = get(props, "blipFill") ?? get(props, "gradFill");
      cells.push(`<div class="cell" style="grid-area:${r + 1}/${c + 1}/span ${down}/span ${along};padding:${[1, 2, 3, 0].map((i) => `${pad[i]}px`).join(" ")};justify-content:${{ ctr: "center", b: "flex-end" }[props.getAttribute("anchor")] ?? "flex-start"};
        background:${solid ? color(solid) : "none"}">${image ? `<div class="back">${picture(filled(props, ["M0 0H9999V9999H0Z"], long(columns, c, along, "w"), long(rows, r, down, "h")))}</div>` : ""}${
        typed(get(tc, "txBody"), { w: 0, h: 0, insets: [0, 0, 0, 0] })}</div>`);
    }
    const lines = [...rules.values()].map(({ w, color, dash, double, across, row, column }) => {
      const [last, end] = [row === rows.length, column === columns.length];
      const ink = dash.length ? `repeating-linear-gradient(${across ? 90 : 180}deg,${color} 0 ${dash[0]}px,#0000 0 ${dash[0] + dash[1]}px)`
        : double ? `linear-gradient(${across ? 0 : 90}deg,${color} 33.3%,#0000 0 66.7%,${color} 0)` : color;
      return `<div style="grid-area:${row + (across && last ? 0 : 1)}/${column + (!across && end ? 0 : 1)};position:relative"><div style="position:absolute;background:${ink};${
        across ? `left:0;right:0;height:${w}px;${last ? "bottom" : "top"}` : `top:0;bottom:0;width:${w}px;${end ? "right" : "left"}`}:${-w / 2}px"></div></div>`;
    });
    return (w) => `<div class="table" style="width:${w}px;grid-template:${rows.map((row) => `minmax(${px(row, "h")}px,auto)`).join(" ")}/${
      columns.map((col) => `${px(col, "w")}px`).join(" ")}">${cells.join("")}${lines.join("")}</div>`;
  }

  function object(node) {
    const props = get(node, "spPr") ?? get(node, "grpSpPr");
    const at = get(props ?? node, "xfrm");
    if (node.localName === "grpSp") return placed(at, (w, h, flip) => {
      const [from, size] = [get(at, "chOff"), get(at, "chExt")];
      return `<div class="at" style="transform-origin:${w / 2}px ${h / 2}px;transform:${flip}"><div class="at" style="transform-origin:0 0;transform:scale(${w / px(size, "cx") || 1},${h / px(size, "cy") || 1}) translate(${-px(from, "x")}px,${-px(from, "y")}px)">${
        [...node.children].map(object).join("")}</div></div>`;
    });
    if (node.localName === "graphicFrame" && get(node, "graphic", "graphicData", "tbl")) return placed(at, table(node));
    if (node.localName === "graphicFrame") {
      charts.push([px(get(at, "off"), "x"), px(get(at, "off"), "y"), px(get(at, "ext"), "cx"), px(get(at, "ext"), "cy")]);
      return "";
    }
    if (node.localName === "pic") return placed(at, (w, h, flip) => picture(drawn(props, node, w, h), flip));
    if (node.localName !== "sp") return "";
    const body = get(node, "txBody");
    const frame = get(body, "bodyPr");
    return placed(at, (w, h, flip) => {
      // A round shape keeps its type off the corners.
      const { name, adjust } = presetOf(props);
      const [dx, dy] = name === "ellipse" ? [w * 0.14645, h * 0.14645] : Array(2).fill(name === "roundRect" ? 0.29289 * adjust * Math.min(w, h) : 0);
      return picture(drawn(props, props, w, h), flip) + (body ? typed(body, { w, h, anchor: frame.getAttribute("anchor"),
        insets: ["lIns", "tIns", "rIns", "bIns"].map((side, i) => px(frame, side, i % 2 ? 7.2 : 14.4) + (i % 2 ? dy : dx)) }) : "");
    });
  }

  // files: the package's XML parts as text, its pictures and fonts in base64
  window.openFile = async ({ themeXml, masterXml, pictures, fonts }) => {
    const scheme = get(xmlOf(themeXml).documentElement, "themeElements", "clrScheme");
    const named = Object.fromEntries([...scheme.children].map((c) => [c.localName, c.firstElementChild.getAttribute("val")]));
    const map = get(xmlOf(masterXml).documentElement, "clrMap");
    theme = { ...named, ...Object.fromEntries([...map.attributes].map((a) => [a.name, named[a.value]])) };
    const bytes = (data) => Uint8Array.fromBase64(data);
    media = new Map(pictures.map(([name, data]) => [name, URL.createObjectURL(new Blob([bytes(data)]))]));
    window.media = media;
    await Promise.all(fonts.map(async ([family, slot, data]) => {
      const face = new FontFace(family, bytes(data), { weight: /bold/i.test(slot) ? "700" : "400", style: /italic/i.test(slot) ? "italic" : "normal" });
      document.fonts.add(await face.load());
    }));
    document.head.insertAdjacentHTML("beforeend", `<style>*{margin:0;box-sizing:border-box}
      #slide{position:relative;width:1920px;height:1080px;overflow:hidden;background:#fff}.at,.type,.back{position:absolute}
      .at>svg,#slide>svg,.back>svg{position:absolute;inset:0;width:100%;height:100%;min-width:1px;min-height:1px;overflow:visible}.back{inset:0;overflow:hidden}
      .type{display:flex;flex-direction:column;white-space:pre-wrap;overflow-wrap:anywhere;font-variant-ligatures:none}
      .table{display:grid}.cell{position:relative;display:flex;flex-direction:column;min-width:0}.cell>.type{position:relative;width:auto!important;height:auto!important}
      .bare .type{visibility:hidden}</style>`);
  };
  window.drawSlide = async (xml, links) => {
    const files = media;
    const slide = xmlOf(xml).documentElement;
    [count, unread, charts] = [0, new Set(), []];
    for (const node of slide.getElementsByTagName("*")) if (!KNOWN.has(node.localName)) unread.add(node.localName);
    media = (id) => files.get(links[id]);
    const back = get(slide, "cSld", "bg", "bgPr");
    document.body.innerHTML = `<div id="slide">${picture(filled(back, ["M0 0H1920V1080H0Z"], 1920, 1080))}${
      [...get(slide, "cSld", "spTree").children].map(object).join("")}</div>`;
    for (const line of new Set([...document.querySelectorAll("[data-word]")].map((word) => word.parentElement.parentElement))) spread(line);
    media = files;
    document.body.className = "";
    await Promise.all([...document.querySelectorAll("image")].map(async (image) => {
      const copy = new Image();
      copy.src = image.getAttribute("href");
      await copy.decode();
    }));
    return { unread: [...unread], charts };
  };
})();
