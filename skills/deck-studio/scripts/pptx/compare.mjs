// Finds what an audience would see differently in PowerPoint, whatever the cause: draws the finished file again
// (redraw.js), holds it beside the deck, and names each difference with its element and place.
import { readFile } from "node:fs/promises";
import JSZip from "jszip";
import { launchBrowser } from "../browser_runtime.mjs";
import { DESKTOP } from "../capture_runtime.mjs";

// Without words, and without a transition on the way there or back
const STILL = "*, *::before, *::after { transition: none !important; }";
const HIDE = `[data-ds-lettering] { background: none !important; }
  *, *::before, *::after, *::marker { -webkit-text-fill-color: transparent !important; -webkit-text-stroke-color: transparent !important;
    text-decoration-color: transparent !important; text-emphasis-color: transparent !important; text-shadow: none !important; }
  svg text, svg text * { fill: transparent !important; stroke: transparent !important; }`;

/** What the browser shows of the open slide, with its settled picture and what it painted of each node. Leaves the page
 *  as it was, and a page it cannot read to `compare` to report. */
export async function view(page, frame, paint) {
  // Chrome calls a list's square a large one, and draws it small.
  const marks = paint.flatMap(({ marker }, i) => (marker?.text?.trim() ? [[i, marker.text.trim().replace("■", "▪"), marker.at]] : []));
  const seen = await page.evaluate(look, [".slide.active", marks]).catch((error) => ({ error }));
  const still = await page.addStyleTag({ content: STILL });
  const hide = await page.addStyleTag({ content: HIDE });
  const bare = await page.screenshot();
  await hide.evaluate((el) => {
    el.remove();
    for (const it of document.querySelectorAll("[data-ds-lettering]")) delete it.dataset.dsLettering;
    getComputedStyle(document.body).color;
  });
  await still.evaluate((el) => el.remove());
  return { ...seen, pictures: [frame, bare] };
}

/** For each slide the notes on how the finished file differs from these views, and the color behind each of its charts. */
export async function compare(views, bytes) {
  for (const { error } of views) if (error) throw error;
  const zip = await JSZip.loadAsync(bytes);
  const text = (path) => zip.file(path).async("string");
  const relations = async (path) => {
    const list = (await text(path.replace(/([^/]+)$/, "_rels/$1.rels"))).match(/<Relationship\b[^>]*>/g) ?? [];
    return Object.fromEntries(list.map((tag) => [/ Id="([^"]*)"/.exec(tag)[1], / Target="([^"]*)"/.exec(tag)[1].replace(/^\.\.\//, "")]));
  };
  const parts = await relations("ppt/presentation.xml");
  const fonts = [];
  for (const [, family, faces] of (await text("ppt/presentation.xml")).matchAll(/<p:embeddedFont><p:font typeface="([^"]*)"\/>(.*?)<\/p:embeddedFont>/gs))
    for (const [, slot, id] of faces.matchAll(/<p:(\w+) r:id="([^"]*)"/g)) {
      const envelope = await zip.file(`ppt/${parts[id]}`).async("nodebuffer"); // the typeface stands at its end
      fonts.push([family, slot, envelope.subarray(-envelope.readUInt32LE(4)).toString("base64")]);
    }
  const pictures = await Promise.all(zip.file(/^ppt\/media\/./).map(async (file) => [file.name.slice(4), await file.async("base64")]));
  await using browser = await launchBrowser();
  const twin = await browser.newPage({ viewport: DESKTOP });
  await twin.setContent("<!doctype html><title>PowerPoint</title>");
  await twin.evaluate(await readFile(new URL("redraw.js", import.meta.url), "utf8"));
  await twin.evaluate((file) => openFile(file), { themeXml: await text("ppt/theme/theme1.xml"),
    masterXml: await text("ppt/slideMasters/slideMaster1.xml"), pictures, fonts });
  const result = [];
  for (const [i, { pictures, pieces, boxes }] of views.entries()) {
    const path = `ppt/slides/slide${i + 1}.xml`;
    const { charts, unread } = await twin.evaluate(([xml, links]) => drawSlide(xml, links), [await text(path), await relations(path)]);
    const file = await twin.evaluate(look, ["#slide", []]);
    const files = [await twin.screenshot()];
    await twin.evaluate(() => document.body.classList.add("bare"));
    files.push(await twin.screenshot());
    const [pages, twins] = [pictures, files].map((list) => list.map((picture) => picture.toString("base64")));
    const { found, behind } = await twin.evaluate(judge, { pages, files: twins, seen: { pieces, boxes }, file, charts });
    result.push({ notes: told(found, boxes, unread), behind });
  }
  return result;
}

const DREW = "Seen by drawing the finished file again";
const KINDS = {
  hidden: "Words hidden or run over in the PowerPoint", pale: "Words hard to read in the PowerPoint", bared: "Words that only the PowerPoint shows",
  color: "Words in another color in the PowerPoint", order: "Signs on the other side of a number in the PowerPoint",
  apart: "Words pulled apart in the PowerPoint", wide: "Words much wider in the PowerPoint", narrow: "Words much narrower in the PowerPoint", moved: "Words in another place in the PowerPoint",
  out: "Words run out of their box in the PowerPoint", on: "A line under or through words runs on in the PowerPoint",
  spilled: "Large letters show where the browser cuts them off", cut: "Large letters are cut off in the PowerPoint",
  missing: "Something drawn here is missing in the PowerPoint", extra: "Something drawn here shows only in the PowerPoint",
  other: "Another color in the PowerPoint", mixed: "Drawn differently in the PowerPoint",
  "much lighter": "Much lighter in the PowerPoint", "much darker": "Much darker in the PowerPoint",
  lighter: "Lighter in the PowerPoint", darker: "Darker in the PowerPoint",
};

// One note for each kind of difference, one line for each element
function told(found, boxes, unread) {
  const notes = [];
  for (const [kind, list] of Map.groupBy(found, (one) => one.kind)) {
    const elements = [...Map.groupBy(list, (one) => one.box)].map(([box, own]) => {
      const [l, t, r, b] = [0, 1, 2, 3].map((i) => Math.round(Math[i < 2 ? "min" : "max"](...own.map(({ area: [x, y, w, h] }) => [x, y, x + w, y + h][i]))));
      const words = own.flatMap((one) => one.words ?? []);
      return `${boxes[box].name} at ${l},${t} (${r - l}×${b - t})${own.every((one) => one.thin) ? ", only thin lines of it" : ""}${words.length ? `: ${words.slice(0, 8).join(", ")}${words.length > 8 ? " …" : ""}` : ""}`;
    });
    notes.push({ what: KINDS[kind], how: DREW, elements });
  }
  if (unread.length) notes.push({ what: `Not compared: ${unread.join(", ")}`, how: "The check does not know this part of the format; look at the slide in PowerPoint", elements: [] });
  return notes;
}

// A note that admits a loss already names it: what was seen of it joins that note. "Kept as a picture" admits none.
const ADMITS = /strongest is kept|left out|not reproduced exactly|square corners|only the part|runs above/i;
/** Adds what the comparison saw to the notes a slide already has. */
export function record(notes, seen) {
  const known = notes.filter((note) => ADMITS.test(note.how));
  const nameOf = (element) => {
    const [, tag, label] = /^<([^>:]*)[^"]*(?:"([^"]{0,30}))?/.exec(element) ?? [];
    return tag?.includes(".") ? tag : `${tag} ${label}`;
  };
  for (const { what, how, elements } of seen) {
    const rest = elements.filter((element) => {
      const note = what !== KINDS.hidden && known.find((one) => one.elements.some((name) => nameOf(name) === nameOf(element)));
      if (note) note.seen = [...(note.seen ?? []), `${what}: ${element}`];
      return !note;
    });
    if (rest.length || !elements.length) notes.push({ what, how, elements: rest });
  }
}

// ---------- in the page: every piece of text with its place, and every box that could be what differs ----------

export function look([selector, marks]) {
  const root = document.querySelector(selector);
  const boxes = [];
  const index = new Map();
  // The words somebody sees in it, those of two blocks apart
  const wordsOf = (el) => {
    const nodes = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    let words = "";
    let last;
    while (nodes.nextNode()) {
      let block = nodes.currentNode.parentElement;
      if (!block.checkVisibility()) continue;
      while (block !== el && getComputedStyle(block).display.startsWith("inline")) block = block.parentElement;
      words += (block === last ? "" : " ") + nodes.currentNode.data;
      last = block;
    }
    return words.trim().replace(/\s+/g, " ");
  };
  const label = (el) => (wordsOf(el) || el.getAttribute("alt") || el.getAttribute("aria-label") ||
    [el.currentSrc, el.getAttribute("href")].find((path) => path && !path.startsWith("data:"))?.split(/[?#]/)[0].split("/").pop() || el.id).slice(0, 60);
  const tag = (el) => `<${el.localName}${[...el.classList].map((name) => `.${name}`).join("")}>`;
  const nameOf = (el) => {
    if (el === root) return "the slide itself";
    let up = el;
    while (up !== root && !label(up)) up = up.parentElement;
    return up === root ? tag(el) : `${up === el ? "" : `${tag(el)} in `}${tag(up)} "${label(up)}"`;
  };
  const box = (el) => {
    if (!index.has(el)) {
      index.set(el, boxes.length);
      const s = getComputedStyle(el);
      const { x, y, width, height } = el.getBoundingClientRect();
      const sides = ["Top", "Right", "Bottom", "Left"].filter((side) => parseFloat(s[`border${side}Width`]));
      const filled = s.backgroundImage !== "none" || !/, 0\)$/.test(s.backgroundColor);
      const paints = el === root || filled || sides.length || s.boxShadow !== "none" || s.outlineStyle !== "none" || s.columnRuleStyle !== "none" ||
        el.matches("img, video, canvas, input, textarea, select, meter, progress, hr, svg :not(svg, g, defs, symbol, title, desc)") ||
        ["::before", "::after"].some((part) => !["none", "normal"].includes(getComputedStyle(el, part).content));
      // A shadow lies outside the box that casts it. One made by an SVG filter has its sizes there, for a whole group perhaps.
      const cast = [...`${s.boxShadow} ${s.filter}`.matchAll(/(-?[\d.]+)px/g)].map(([, px]) => Math.abs(px));
      for (let up = el; up.ownerSVGElement; up = up.parentElement)
        for (const step of document.getElementById(/^url\("#(.+)"\)$/.exec(getComputedStyle(up).filter)?.[1])?.children ?? [])
          cast.push(["dx", "dy", "stdDeviation"].reduce((sum, name) => sum + 2 * Math.abs(parseFloat(step.getAttribute(name)) || 0), 0));
      const reach = Math.max(3, ...cast);
      // Tilted, its edge lies this far inside
      const tilt = Math.min(40, Math.max(0, width - el.offsetWidth || 0, height - el.offsetHeight || 0));
      boxes.push({ name: nameOf(el), at: [x, y, width, height], reach, tilt, paints: Boolean(paints), holds: el !== root && (filled || sides.length === 4) });
    }
    return index.get(el);
  };
  const cardOf = (el) => {
    while (el !== root && !boxes[box(el)].holds) el = el.parentElement;
    return el === root ? undefined : box(el);
  };
  // Lettering cut out of a background goes with the words.
  for (const el of root.querySelectorAll("*")) if (getComputedStyle(el).webkitBackgroundClip === "text") el.dataset.dsLettering = "";
  for (const el of [root, ...root.querySelectorAll("*")]) if (el.getClientRects().length && !el.closest("defs, symbol")) box(el);
  // A piece is what stands between spaces on one line, and each sign of a script written without spaces. Where the reading
  // direction changes within a word, the rest of it stands somewhere else on the line.
  const pieces = [];
  const range = document.createRange();
  const pen = new OffscreenCanvas(1, 1).getContext("2d");
  const takePen = (style) => {
    pen.font = `${style.fontStyle} ${style.fontWeight} 100px ${style.fontFamily}`;
    return pen.measureText("x");
  };
  // The line box says little about the letters in it: fonts differ in the room they claim above and below.
  const trim = (piece, { fontBoundingBoxAscent: up, fontBoundingBoxDescent: down }, { actualBoundingBoxAscent: above, actualBoundingBoxDescent: below }) => {
    const slope = piece.h - ((up + down) * piece.size) / 100; // what a little tilt adds to its height
    if (slope > -2 && slope < 0.4 * piece.h)
      [piece.y, piece.h] = [piece.y + ((up - above) * piece.size) / 100, Math.max(2, ((above + below) * piece.size) / 100 + slope)];
  };
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  while (walker.nextNode()) {
    const node = walker.currentNode;
    const parent = node.parentElement;
    if (!node.data.trim() || parent.closest("script, style, title, desc") || !parent.checkVisibility({ visibilityProperty: true, opacityProperty: true })) continue;
    const style = getComputedStyle(parent);
    const size = parseFloat(style.fontSize);
    const gap = Math.max(0, parseFloat(style.letterSpacing) || 0);
    const lined = style.textDecorationLine !== "none";
    const line = takePen(style);
    let block = parent;
    while (block !== root && getComputedStyle(block).display.startsWith("inline")) block = block.parentElement;
    for (const { 0: word, index: from } of node.data.matchAll(/[\p{sc=Han}\p{sc=Hira}\p{sc=Kana}\p{sc=Hang}]|[^\s\p{sc=Han}\p{sc=Hira}\p{sc=Kana}\p{sc=Hang}]+/gu)) {
      let piece;
      const turns = /[\u0590-\u08ff]/.test(word);
      const ink = pen.measureText(style.textTransform === "uppercase" ? word.toUpperCase() : word);
      for (let i = from; i < from + word.length; i++) {
        range.setStart(node, i);
        range.setEnd(node, i + 1);
        const r = range.getBoundingClientRect();
        const c = node.data[i].replace(/\p{Cf}/u, "");
        if (!r.width || !c) continue;
        const away = turns && piece && Math.max(r.x - piece.x - piece.w, piece.x - r.right) > gap + size / 2;
        if (!piece || away || Math.abs(r.y + r.height / 2 - piece.y - piece.h / 2) > piece.h * 0.6) {
          piece = { text: "", signs: [], x: r.x, y: r.y, w: 0, h: r.height, box: box(block), card: cardOf(parent), size, lined, ink };
          pieces.push(piece);
        }
        const [right, bottom] = [Math.max(piece.x + piece.w, r.right - gap), Math.max(piece.y + piece.h, r.bottom)];
        [piece.x, piece.y] = [Math.min(piece.x, r.x), Math.min(piece.y, r.y)];
        [piece.w, piece.h] = [right - piece.x, bottom - piece.y];
        piece.text += c;
        if (!/\p{M}/u.test(c)) piece.signs.push([r.x, c]); // a vowel mark has no place of its own
      }
    }
    for (const piece of pieces.filter((one) => one.ink)) {
      trim(piece, line, piece.ink);
      piece.shown = piece.signs.sort((a, b) => a[0] - b[0]).map(([, c]) => c).join("");
      delete piece.ink;
      delete piece.signs;
    }
  }
  // The numbers and other marks of a list belong to no node: the browser's own record says where they are.
  const nodes = document.createTreeWalker(root, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT);
  let at = 0;
  for (const [index, text, [x, y, w, h]] of marks) {
    for (; at < index; at++) nodes.nextNode();
    const el = nodes.currentNode;
    const style = getComputedStyle(el, "::marker");
    const size = parseFloat(style.fontSize);
    const line = takePen(style);
    const ink = pen.measureText(text);
    const wide = (ink.width * size) / 100;
    const piece = { text, shown: text, x: style.direction === "rtl" ? x + w - wide : x, y, w: wide, h, box: box(el), card: cardOf(el), size, mark: true };
    trim(piece, line, ink);
    pieces.push(piece);
  }
  return { pieces, boxes };
}

// ---------- beside each other, in the empty page ----------

async function judge({ pages, files, seen, file, charts }) {
  const [W, H] = [960, 540]; // half the slide's size: it evens out how each side rounds its edges
  const canvas = new OffscreenCanvas(W, H).getContext("2d", { willReadFrequently: true });
  const read = async (data) => {
    canvas.drawImage(await createImageBitmap(new Blob([Uint8Array.fromBase64(data)])), 0, 0, W, H);
    return canvas.getImageData(0, 0, W, H).data;
  };
  // With their words, and without
  const [page, pageBare, twin, twinBare] = [await read(pages[0]), await read(pages[1]), await read(files[0]), await read(files[1])];
  const gap = (a, i, b, j) => Math.max(Math.abs(a[4 * i] - b[4 * j]), Math.abs(a[4 * i + 1] - b[4 * j + 1]), Math.abs(a[4 * i + 2] - b[4 * j + 2]));
  const far = (p, q) => Math.max(...p.map((v, c) => Math.abs(v - q[c])));
  const total = (list, one) => list.reduce((sum, it) => sum + one(it), 0);
  const tone = (picture, list) => [0, 1, 2].map((c) => total(list, (i) => picture[4 * i + c]) / list.length);
  const cellsOf = ({ x, y, w, h }) => {
    const list = [];
    for (let row = Math.max(0, Math.floor(y / 2)); row < Math.min(H, (y + h) / 2); row++)
      for (let col = Math.max(0, Math.floor(x / 2)); col < Math.min(W, (x + w) / 2); col++) list.push(row * W + col);
    return list;
  };
  const overlap = (a, b) => Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x)) * Math.max(0, Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y));
  const found = [];
  // What a chart stands on: the middle one of the colors there, by lightness. The file is drawn without its charts.
  const light = (i) => 0.3 * twinBare[4 * i] + 0.59 * twinBare[4 * i + 1] + 0.11 * twinBare[4 * i + 2];
  const behind = charts.map(([x, y, w, h]) => {
    const cells = cellsOf({ x, y, w, h }).sort((i, j) => light(i) - light(j));
    const at = 4 * cells[cells.length >> 1];
    return cells.length ? new Uint8Array(twinBare.slice(at, at + 3)).toHex().toUpperCase() : undefined;
  });
  charts = charts.map(([x, y, w, h]) => ({ x: x - 4, y: y - 4, w: w + 8, h: h + 8 }));

  // --- what is drawn: it differs both with and without the words, which are looked at one by one below

  // How far each pixel lies outside the range of what the other picture shows there and right beside it, either way
  // round. An edge that falls between two pixels, or half a pixel on, stays within that range.
  const apart = (a, b) => {
    const d = new Uint8Array(W * H);
    const beyond = (a, b, i) => {
      let most = 0;
      for (let c = 0; c < 3; c++) {
        let [low, high] = [255, 0];
        for (let j = i - W; j <= i + W; j += W) for (let k = 4 * j - 4 + c; k <= 4 * j + 4 + c; k += 4) {
          if (b[k] < low) low = b[k];
          if (b[k] > high) high = b[k];
        }
        most = Math.max(most, a[4 * i + c] - high, low - a[4 * i + c]);
      }
      return most;
    };
    for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) {
      const i = y * W + x;
      if (gap(a, i, b, i) > 8) d[i] = Math.max(beyond(a, b, i), beyond(b, a, i));
    }
    return d;
  };
  const [whole, bare] = [apart(page, twin), apart(pageBare, twinBare)];
  const both = whole.map((d, i) => Math.min(d, bare[i]));
  for (const chart of charts) for (const i of cellsOf(chart)) both[i] = 0;
  // The mean difference once the 10 slide pixels around each are taken together, as from a seat: rounded lines and
  // fine textures hardly count, a lost shadow does.
  const strength = (a, b, patch) => {
    const some = patch.filter((_, n) => n % Math.ceil(patch.length / 4000) === 0);
    return total(some, (i) => {
      const sum = [0, 0, 0];
      for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) for (let c = 0; c < 3; c++) {
        const k = 4 * (i + dy * W + dx) + c;
        if (k >= 0 && k < a.length) sum[c] += a[k] - b[k];
      }
      return Math.max(...sum.map(Math.abs)) / 25;
    }) / some.length;
  };
  const widened = (patch, steps) => {
    const mark = new Uint8Array(W * H);
    for (const i of patch) for (const dy of steps) for (const dx of steps) {
      const [x, y] = [(i % W) + dx, Math.floor(i / W) + dy];
      if (x >= 0 && x < W && y >= 0 && y < H) mark[y * W + x] = 1;
    }
    return [...mark.keys()].filter((i) => mark[i]);
  };
  // The same thing a few pixels on, or a dash that starts later, is no difference to an audience.
  const shifted = (a, b, patch) => {
    const near = widened(patch, [-3, 0, 3]);
    const limit = 0.35 * total(near, (i) => gap(a, i, b, i));
    for (let dy = -4; dy <= 4; dy++) for (let dx = -4; dx <= 4; dx++) {
      let rest = 0;
      for (const i of near) {
        const j = i + dy * W + dx;
        if (j >= 0 && j < W * H) rest += gap(a, i, b, j);
        if (rest > limit) break;
      }
      if (rest <= limit) return true;
    }
    if (patch.length > 200) return false;
    const wide = widened(patch, [-8, -4, 0, 4, 8]);
    return [0, 1, 2].every((c) => Math.abs(total(wide, (i) => a[4 * i + c] - b[4 * i + c])) <= 0.22 * total(wide, (i) => Math.abs(a[4 * i + c] - b[4 * i + c])));
  };
  const pairsOfPictures = [[pageBare, twinBare], [page, twin]];
  const open = both.map((d) => (d > 20 ? 1 : 0));
  for (let start = 0; start < open.length; start++) {
    if (!open[start]) continue;
    const patch = [start];
    open[start] = 0;
    for (const i of patch) for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) {
      const [x, j] = [(i % W) + dx, i + dy * W + dx];
      if (x >= 0 && x < W && open[j]) {
        open[j] = 0;
        patch.push(j);
      }
    }
    const weight = total(patch, (i) => both[i]) / 255;
    if (weight < 3) continue;
    const strong = Math.min(...pairsOfPictures.map(([a, b]) => strength(a, b, patch)));
    if (strong < 18 || strong * weight < 300) continue;
    if (patch.length < 20000 && pairsOfPictures.some(([a, b]) => shifted(a, b, patch))) continue;

    let [l, t, r, b] = [W, H, 0, 0];
    for (const i of patch) [l, t, r, b] = [Math.min(l, i % W), Math.min(t, Math.floor(i / W)), Math.max(r, (i % W) + 1), Math.max(b, Math.floor(i / W) + 1)];
    const area = [l * 2, t * 2, (r - l) * 2, (b - t) * 2];
    // The element whose box fits the place best
    let [box, best] = [0, Infinity];
    for (const [i, { paints, reach, at: [x, y, w, h] }] of seen.boxes.entries()) {
      const common = overlap({ x: x - reach, y: y - reach, w: w + 2 * reach, h: h + 2 * reach }, { x: area[0], y: area[1], w: area[2], h: area[3] });
      const cost = w * h - 2 * common;
      if (paints && common >= (area[2] * area[3]) / 2 && cost <= best) [best, box] = [cost, i];
    }
    // A thin difference in the shadow beside another box is that box's, not the one's it falls on.
    if (patch.length * 40 < seen.boxes[box].at[2] * seen.boxes[box].at[3]) {
      const within = (i, [x, y, w, h], by) => (i % W) * 2 > x - by - 2 && (i % W) * 2 < x + w + by && Math.floor(i / W) * 2 > y - by - 2 && Math.floor(i / W) * 2 < y + h + by;
      let most = patch.length / 2;
      for (const [i, { reach, tilt, at }] of seen.boxes.entries()) if (reach > 3) {
        const cast = patch.filter((j) => within(j, at, reach) && !within(j, at, -4 - tilt)).length;
        if (cast > most) [most, box] = [cast, i];
      }
    }
    const mine = new Set(patch);
    const around = widened(patch, [-3, 0, 3]).filter((i) => !mine.has(i));
    const [was, is] = [pageBare, twinBare].map((picture) => tone(picture, patch));
    const [stood, stands] = around.length ? [far(was, tone(pageBare, around)), far(is, tone(twinBare, around))] : [255, 255];
    const change = 0.3 * (is[0] - was[0]) + 0.59 * (is[1] - was[1]) + 0.11 * (is[2] - was[2]); // in lightness
    const fill = patch.length * 4 > (area[2] * area[3]) / 2 && area[2] * area[3] > (seen.boxes[box].at[2] * seen.boxes[box].at[3]) / 2;
    const kind = !fill && stood > 40 && stands < stood / 3 ? "missing" : !fill && stands > 40 && stood < stands / 3 ? "extra"
      : far(was, is) < total(patch, (i) => gap(pageBare, i, twinBare, i)) / patch.length / 2 ? "mixed" : Math.abs(change) < far(was, is) / 2 ? "other"
        : `${Math.abs(change) > 60 ? "much " : ""}${change > 0 ? "lighter" : "darker"}`;
    // Of a frame or an outline, only the lines may differ, and the place says little about that.
    found.push({ kind, box, area, thin: Math.min(area[2], area[3]) > 30 && patch.length * 4 < (area[2] * area[3]) / 5 });
  }

  // --- the words

  const plain = (text) => text.toLocaleLowerCase();
  const share = (a, b) => overlap(a, b) / Math.min(a.w * a.h, b.w * b.h);
  const without = (cells, others) => cells.filter((i) => !others.some((o) => overlap(o, { x: 2 * (i % W), y: 2 * Math.floor(i / W), w: 2, h: 2 })));
  // The strongest sixteenth of a word's cells shows its ink; the mean of all of them, how much of it there is.
  const inkOf = (cells, full, bare) => {
    const list = cells.map((i) => [gap(full, i, bare, i), i]).sort((a, b) => b[0] - a[0]);
    const top = list.slice(0, Math.max(1, cells.length >> 4));
    const contrast = total(top, ([d]) => d) / top.length;
    return { contrast, color: tone(full, top.map(([, i]) => i)), much: total(list, ([d]) => d) / list.length / Math.max(1, contrast) };
  };
  // A word may stand in one piece here and in several there: join those that touch, where that makes a word of the other side.
  const joined = (pieces, others) => {
    const known = new Set(others.map((piece) => plain(piece.text)));
    const list = [];
    for (let i = 0; i < pieces.length; i++) {
      let [whole, end] = [pieces[i], i];
      for (let j = i + 1, piece = whole; j < pieces.length; j++) {
        const next = pieces[j];
        const [l, r] = [Math.min(piece.x, next.x), Math.max(piece.x + piece.w, next.x + next.w)];
        const [t, b] = [Math.min(piece.y, next.y), Math.max(piece.y + piece.h, next.y + next.h)];
        if (r - l > piece.w + next.w + 0.3 * piece.size || Math.abs(piece.y + piece.h - next.y - next.h) > piece.size) break;
        piece = { ...next, box: piece.box, card: piece.card, text: piece.text + next.text, shown: next.x < piece.x ? next.shown + piece.shown : piece.shown + next.shown, x: l, y: t, w: r - l, h: b - t };
        if (known.has(plain(piece.text))) [whole, end] = [piece, j];
      }
      list.push(whole);
      i = end;
    }
    return list;
  };
  const words = joined(seen.pieces, file.pieces);
  const twins = joined(file.pieces, words).map((piece, order) => ({ ...piece, order }));
  // Each word goes with the nearest of the same letters.
  const waiting = Map.groupBy(twins, (piece) => plain(piece.text));
  const partner = new Map();
  for (const [word, list] of Map.groupBy(words.filter((piece) => !charts.some((chart) => overlap(piece, chart))), (piece) => plain(piece.text))) {
    const all = list.flatMap((a) => (waiting.get(word) ?? []).map((b) => [Math.hypot(a.x - b.x, 2 * (a.y - b.y)), a, b])).sort((a, b) => a[0] - b[0]);
    for (const [, a, b] of all) if (!partner.has(a) && !partner.has(b)) partner.set(a, b).set(b, a);
  }
  for (const [box, block] of Map.groupBy(words.filter((a) => partner.has(a)), (a) => a.box)) {
    const pairs = [];
    const say = (kind, list, one = ({ a }) => `“${a.text}”`) => {
      for (const pair of list) found.push({ kind, box, words: one(pair), area: [pair.b.x, pair.b.y, pair.b.w, pair.b.h] });
    };
    for (const a of block) {
      const b = partner.get(a);
      const [cells, there] = [cellsOf(a), cellsOf(b)];
      if (a.w < 2 || a.h < 6 || b.w < 2 || !cells.length || !there.length || !(a.mark || /[\p{L}\p{N}]/u.test(a.text))) continue;
      const over = twins.filter((o) => o !== b && overlap(b, o));
      const free = without(there, over);
      const was = inkOf(cells, page, pageBare);
      const own = without(cells, words.filter((o) => o !== a && overlap(a, o)));
      if (own.length < 0.3 * cells.length) continue;
      Object.assign(was, inkOf(own, page, pageBare));
      const is = free.length > 0.3 * there.length ? inkOf(free, twin, twinBare) : was;
      if (was.contrast < 25 || was.much < 0.1) { // hardly to be seen in the browser either
        if (was.contrast < 8 && is.contrast > 60) say("bared", [{ a, b }]);
        continue;
      }
      // Later words now on top of these. Words without a partner may be the page's own, made by its styles: ask the pictures.
      const changed = there.filter((i) => !free.includes(i) && gap(page, i, twin, i) > 60).length / Math.max(1, there.length - free.length);
      const by = over.filter((o) => o.order > b.order && share(b, o) > 0.1 && (partner.has(o) ? changed > 0.08 && share(a, partner.get(o)) < 0.05 : changed > 0.25));
      const lost = is !== was && (is.contrast < 0.12 * was.contrast || !a.mark && is.much * there.length < 0.6 * was.much * cells.length * Math.min(1, (b.w / a.w) ** 2));
      // A line through the words belongs to them in the one and is drawn over them in the other: the whole must differ too.
      pairs.push({ a, b, was, is, by, far: far(tone(page, cells), tone(twin, there)), hidden: by.length > 0 || lost });
    }
    if (!pairs.length) continue;
    const wide = (list, side) => total(list, (pair) => pair[side].w);
    // Most of the block, or large letters
    const most = (list) => (wide(list, "a") > 0.4 * wide(pairs, "a") || total(list, ({ a }) => a.w * a.h) > 4000 ? list : []);
    say("hidden", pairs.filter((p) => p.hidden), ({ a, by }) => `“${a.text}”${by.length ? ` under “${by.map((o) => o.text).join(" ")}”` : ""}`);
    const clear = pairs.filter((p) => !p.hidden);
    const pale = most(clear.filter((p) => p.is.contrast < 0.5 * p.was.contrast));
    say("pale", pale);
    if (!pale.length) say("color", most(clear.filter((p) => far(p.was.color, p.is.color) > 60 && p.far > 0.05 * far(p.was.color, p.is.color))));
    say("order", pairs.filter(({ a, b }) => !a.mark && plain(a.shown) !== plain(b.shown)), ({ a, b }) => `“${a.shown}” reads “${b.shown}”`);
    const ratio = wide(pairs, "b") / wide(pairs, "a");
    const { size } = pairs[0].a;
    if (ratio > 1.25 || ratio < 0.8) say(ratio > 1 ? "wide" : "narrow", pairs);
    else say("wide", pairs.filter(({ a, b }) => b.w > 1.4 * a.w && b.w > a.w + size));
    // How far it is from each word to the one on its right, whatever comes next in reading order
    const large = Math.max(...pairs.map(({ a }) => a.size));
    const [open, opened] = ["a", "b"].map((side) => new Map(pairs.map(({ [side]: one }) => {
      const right = pairs.map((pair) => pair[side]).filter((o) => o.x > one.x && Math.abs(o.y + o.h / 2 - one.y - one.h / 2) < 0.6 * large);
      return [one, right.length ? Math.max(0, Math.min(...right.map((o) => o.x)) - one.x - one.w) : 0];
    })));
    const usual = Math.max(...open.values()) + 1.2 * large;
    say("apart", pairs.filter(({ a, b }) => !a.mark && opened.get(b) > usual));
    // Reflow within a block is ordinary; a block that has gone somewhere else as a whole is not.
    const shift = ({ a, b }) => [b.x + b.w / 2 - a.x - a.w / 2, b.y + b.h / 2 - a.y - a.h / 2];
    const [dx, dy] = [0, 1].map((i) => pairs.map((pair) => shift(pair)[i]).sort((a, b) => a - b)[pairs.length >> 1]);
    const along = pairs.filter((pair) => Math.abs(shift(pair)[0] - dx) < size && Math.abs(shift(pair)[1] - dy) < size / 2);
    if ((Math.abs(dy) > 1.1 * size || Math.abs(dx) > 1.5 * size) && along.length > 0.8 * pairs.length) say("moved", pairs);
    else say("moved", pairs.filter((pair) => pair.a.mark && Math.abs(shift(pair)[0]) > 1.5 * size));
    say("out", pairs.filter(({ a, b }) => {
      if (a.card === undefined) return false;
      const [x, y, w, h] = seen.boxes[a.card].at;
      const past = (p) => Math.max(x - p.x, y - p.y, p.x + p.w - x - w, p.y + p.h - y - h);
      return past(a) < 1 && past(b) > 4;
    }));
    say("on", pairs.filter(({ a, b }) => {
      const next = words[words.indexOf(a) + 1];
      const then = partner.get(next);
      if (!b.lined || !then || next.lined) return false;
      const strip = (p, q) => (Math.abs(p.y + p.h / 2 - q.y - q.h / 2) < p.h ? cellsOf({ x: p.x + p.w + 2, y: p.y, w: q.x - p.x - p.w - 4, h: p.h + 0.4 * p.size }) : []);
      const [was, is] = [strip(a, next), strip(b, then)];
      return was.length > 4 && is.length > 4 && inkOf(was, page, pageBare).contrast < 12 && inkOf(is, twin, twinBare).contrast > 30;
    }));
    // Large letters that stay where they were but show more of themselves, or less
    for (const { a, b, hidden } of pairs) if (a.h > 50 && !hidden && Math.hypot(b.x - a.x, b.y - a.y) < 0.3 * a.size) {
      const cells = [...new Set([...cellsOf(a), ...cellsOf(b)])];
      const [then, now] = [[page, pageBare], [twin, twinBare]].map(([full, bare]) => new Set(cells.filter((i) => gap(full, i, bare, i) > 12)));
      const steps = [-6, -3, 0, 3, 6];
      const alone = (mine, other) => [...mine].filter((i) => !steps.some((dy) => steps.some((dx) => other.has(i + dy * W + dx)))).length / mine.size;
      const [more, less] = [alone(now, then), alone(then, now)];
      if (Math.max(more, less) > 0.12) say(more > less ? "spilled" : "cut", [{ a, b }]);
    }
  }
  return { found, behind };
}
