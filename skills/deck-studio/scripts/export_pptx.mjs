#!/usr/bin/env node
// Measure the finished HTML deck, then check the actual Office file before replacing an earlier export.
import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdir, mkdtemp, readFile, rename, rmdir, unlink, writeFile } from "node:fs/promises";
import { basename, dirname, join, resolve } from "node:path";
import { parseArgs, promisify } from "node:util";
import { captureDeck, DESKTOP, safeError } from "./capture_runtime.mjs";
import { destination, isSealed, replaceFile, seal, unchanged } from "./proof_identity.mjs";
import { standOn } from "./pptx/chart.mjs";
import { compare, record, view } from "./pptx/compare.mjs";
import { embedFont, officeName, openFont, restyled } from "./pptx/fonts.mjs";
import { snapshot } from "./pptx/paint.mjs";
import { writeDeck } from "./pptx/pptx.mjs";

const usage = "node export_pptx.mjs DECK.html DECK.pptx [--report FILE.json]";
const kind = "pptx-conversion";
const stop = new AbortController();
for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"])
  process.on(signal, () => {
    stop.abort();
    process.exitCode = 1;
  });

async function run() {
  const { positionals, values } = parseArgs({
    allowPositionals: true, options: { report: { type: "string", multiple: true }, help: { type: "boolean", short: "h" } },
  });
  if (values.help) return console.log(usage);
  const [source, target] = positionals.map((file) => resolve(file));
  const reportPath = values.report && resolve(values.report[0]);
  if (positionals.length !== 2 || !/\.html?$/i.test(source) || !/\.pptx$/i.test(target) ||
      (values.report && (values.report.length !== 1 || !/\.json$/i.test(reportPath)))) throw new Error(usage);
  const prior = await destination(target);
  if (prior && !isSealed(await readFile(target)))
    throw new Error("Choose a new PowerPoint name: the destination may contain someone’s edits.");
  if (reportPath && await destination(reportPath)) {
    const earlier = await readFile(reportPath, "utf8").then(JSON.parse).catch(() => null);
    if (earlier?.kind !== kind || typeof earlier.ok !== "boolean" || !Array.isArray(earlier.errors) ||
        typeof earlier.deck !== "string" || typeof earlier.pptx !== "string")
      throw new Error("Choose a different report path; this is not a conversion report.");
  }
  const report = { kind, ok: false, deck: basename(source), pptx: basename(target), errors: [] };
  const save = async () => {
    if (reportPath) await replaceFile(reportPath, `${JSON.stringify(report, null, 2)}\n`);
  };
  if (reportPath) {
    await mkdir(dirname(reportPath), { recursive: true });
    report.errors.push("Conversion incomplete");
    await save();
    report.errors.length = 0;
  }
  try {
    const deck = await readDeck(source);
    stop.signal.throwIfAborted();
    const fonts = await chooseFonts(deck);
    for (const { items, notes } of deck.slides)
      if (items.some((item) => item.kind === "chart" && fonts.nameOf(item.run.font).embedded))
        notes.find((note) => note.what === "A chart with a data table").how += "; on a Mac, its legend and categories in another typeface";
    const isChart = (item) => item.kind === "chart";
    // Writing fits the words into their places. A second time starts from the slides as they were measured.
    const measured = deck.slides.some(({ items }) => items.some(isChart)) && structuredClone(deck.slides);
    let bytes = seal(await writeDeck({ ...deck, fonts }));
    const seen = await checkLook(deck, bytes, report);
    if (measured) {
      // Only the finished slides show what a chart stands on, so its words get their color last.
      deck.slides = measured;
      for (const [i, { items, notes }] of measured.entries())
        for (const [k, chart] of items.filter(isChart).entries())
          for (const [what, how] of standOn(chart, seen?.[i].behind[k] ?? chart.paper)) addNote(notes, chart.element, what, how);
      bytes = seal(await writeDeck({ ...deck, fonts }));
    }
    Object.assign(report, summary(deck, fonts, bytes));
    for (const [i, slide] of (seen ?? []).entries()) record(report.slides[i].notes, slide.notes);
    await mkdir(dirname(target), { recursive: true });
    const temp = await mkdtemp(join(dirname(target), ".pptx-"));
    const candidate = join(temp, "candidate.pptx");
    try {
      await writeFile(candidate, bytes, { flag: "wx" });
      await checkWords(candidate, deck.slides, report);
      // What is true of a whole slide needs no list of everything on it.
      for (const { notes } of report.slides) for (const { elements } of notes)
        if (elements.length > 10) elements.splice(8, Infinity, `and ${elements.length - 8} more`);
      if (!report.errors.length) {
        if (!unchanged(prior, await destination(target)))
          throw new Error("The PowerPoint changed during export. Choose a new name.");
        stop.signal.throwIfAborted();
        await rename(candidate, target);
        report.ok = true;
      }
    } finally {
      await unlink(candidate).catch((error) => { if (error.code !== "ENOENT") throw error; });
      await rmdir(temp);
    }
  } catch (error) {
    report.errors.push(error.message);
  }
  await save();
  console.log(JSON.stringify(report, null, 2));
  if (!report.ok) process.exitCode = 1;
}

// Check occurrences, not substrings: "mustbe" must not satisfy either "must" or "be".
// A styled run, including a subscript in the middle of a word, is not a word break.
async function checkWords(file, slides, report) {
  const { stdout } = await promisify(execFile)("python3", [join(import.meta.dirname, "pptx_inspection.py"), file,
    "--text", "--expect-slides", String(slides.length)],
    { encoding: "utf8", maxBuffer: 32 << 20, timeout: 60000, signal: stop.signal }).catch((error) => {
      throw new Error(`PowerPoint inspection failed: ${error.stdout || error.code || "interrupted"}`);
    });
  const words = (s) => s.normalize("NFC").replace(/[\u00ad\u200b\u200e]/gu, "").match(/\S+/gu) ?? [];
  for (const { slide, text, chartData } of JSON.parse(stdout).slides) {
    const expectedCharts = slides[slide - 1].items.filter((item) => item.kind === "chart").map(({ categories, series }) =>
      series.map(({ name, values }) => [name, categories, values]));
    if (JSON.stringify(chartData) !== JSON.stringify(expectedCharts))
      report.errors.push(`Slide ${slide}: chart labels or values differ from the hidden table`);
    const have = Map.groupBy(words(text), (word) => word);
    const expected = words(slides[slide - 1].visible);
    const missing = expected.filter((word) => !have.get(word)?.pop());
    const extra = [...have.values()].flat();
    if (extra.length) report.errors.push(`Slide ${slide}: extra or duplicated words: ${extra.join(", ")}`);
    report.slides[slide - 1].wordsChecked = expected.length;
    if (missing.length) report.errors.push(`Slide ${slide}: missing or joined words: ${missing.join(", ")}`);
  }
}

// Name what an audience would see differently, whatever the cause. If the file cannot be drawn again, the report says so
// and the export stands.
async function checkLook({ views }, bytes, report) {
  try {
    const seen = await compare(views, bytes);
    report.compared = true;
    return seen;
  } catch (error) {
    console.error(`Not compared with the page: ${error.message}`); // in full; a report carries no paths
    Object.assign(report, { compared: false, whyNotCompared: safeError(error) });
  }
}

// Images and fonts have already loaded as such. Read through the same local server
// (and byte checks), not a page fetch, which the audience policy forbids.
async function asset(page, address) {
  const url = new URL(address);
  if (url.protocol === "data:") return Buffer.from(await (await fetch(url)).arrayBuffer());
  if (url.origin !== new URL(page.url()).origin || url.protocol !== "http:") throw new Error("external_resource");
  const response = await page.request.get(url.href, { maxRedirects: 0, failOnStatusCode: true });
  return response.body();
}

async function readDeck(path) {
  let deck, current;
  await captureDeck(path, DESKTOP, "pptx", async (page, total, screenshotAt) => {
    const media = new Map();
    const pictures = new Map();
    const slides = [];
    const views = [];
    await page.evaluate(await readFile(new URL("pptx/page.js", import.meta.url), "utf8"));
    const cdp = await page.context().newCDPSession(page);
    await cdp.send("DOM.enable");
    await cdp.send("CSS.enable");
    const faces = await page.evaluate(() => readFonts());
    const drawn = new Map();
    for (const face of faces) {
      try {
        face.font = await openFont(await asset(page, face.url));
      } catch {
        // Unavailable faces in use are reported by chooseFonts.
      }
    }
    const store = (data, extension) => {
      const name = `${createHash("sha256").update(data).digest("hex").slice(0, 16)}.${extension}`;
      media.set(name, data);
      return name;
    };
    for (let index = 0; index < total; index++) {
      stop.signal.throwIfAborted();
      current = index + 1;
      const frame = await screenshotAt(index);
      const paint = await snapshot(cdp, index);
      views.push(await view(page, frame, paint));
      const slide = await page.evaluate(({ i, paint }) => readSlide(i, paint), { i: index, paint });
      if (slide.error) throw new Error(slide.error);
      const taken = new Map();
      await fontsDrawn(cdp, page, drawn, slide.notes);
      const shots = new Map(slide.shots.map((shot) => [shot.id, shot]));
      const settle = async (item) => {
        for (const holder of [item.image, item.fill, item.background]) {
          if (holder?.shot) {
            const shot = shots.get(holder.shot);
            if (holder === item.image && (Math.abs(item.w - shot.area.w) > 1 || Math.abs(item.h - shot.area.h) > 1))
              throw new Error("picture_bounds_mismatch");
            if (!taken.has(shot.id)) {
              const data = await takeShot(page, cdp, shot);
              taken.set(shot.id, store(data, data[0] === 0xff ? "jpg" : "png"));
            }
            holder.media = taken.get(shot.id);
          } else if (holder?.url) {
            if (!pictures.has(holder.url)) {
              let data = holder.decode ? null : await asset(page, holder.url);
              if (!data || !/^(?:89504e470d0a1a0a|474946383[79]61|ffd8ff)/.test(data.toString("hex", 0, 8)))
                data = Buffer.from(await page.evaluate(decodePicture, holder.url), "base64");
              pictures.set(holder.url, store(data, data[0] === 0xff ? "jpg" : data[0] === 0x47 ? "gif" : "png"));
            }
            holder.media = pictures.get(holder.url);
          }
        }
        for (const child of [...(item.items ?? []), ...(item.cells ?? [])]) await settle(child);
      };
      await settle(slide);
      slides.push(slide);
    }
    await sortCharacters(cdp, page, drawn);
    deck = {
      title: await page.title(),
      lang: await page.evaluate(() => document.documentElement.lang || "en"),
      slides,
      views,
      media,
      faces,
      drawn,
    };
  }).catch((err) => {
    throw new Error((current ? `Slide ${current}: ` : "") + safeError(err), { cause: err });
  });
  return deck;
}

// Decode the loaded original, not its visible rectangle. Reuse this media part across all crops.
function decodePicture(url) {
  const img = [...document.images].find((el) => (el.currentSrc || el.src) === url);
  const canvas = document.createElement("canvas");
  const { naturalWidth: w, naturalHeight: h } = img;
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  ctx.drawImage(img, 0, 0, w, h);
  const pixels = ctx.getImageData(0, 0, w, h).data;
  for (let i = 3; i < pixels.length; i += 4)
    if (pixels[i] !== 255) return canvas.toDataURL("image/png").split(",")[1];
  return canvas.toDataURL("image/jpeg", 0.94).split(",")[1];
}

// Keep transparency for cut-outs, full-screen JPEG for an opaque background.
async function takeShot(page, cdp, { id, area, bare, solid, under, blend, scale, level = "" }) {
  const it = `[data-ds-pptx-shot~="${id}"]`;
  const clear =
    "color: transparent !important; -webkit-text-fill-color: transparent !important; text-shadow: none !important";
  const plain = `${bare === "border" ? "" : "border-color: transparent !important;"} box-shadow: none !important`;
  // A universal visibility rule also matches inside SVG <use> shadow trees.
  // Hide siblings instead when printing an intact drawing on its paper.
  const content = blend ? `
    html, body, .deck-viewport, .deck-stage { background: transparent !important; box-shadow: none !important; }
    ${blend === "paper" ? `.slide.active :is(${it}, :has(${it})) ~ :not(${it}, :has(${it})) { visibility:hidden !important; }`
      : `.slide.active { background:${blend === "overprint" ? "black" : "transparent"} !important; }
        .slide.active *:not(${it}, ${it} *, :has(${it})) { visibility:hidden !important; }`}
    .slide.active, .slide.active * { -webkit-text-fill-color:transparent !important; -webkit-text-stroke-color:transparent !important; text-shadow:none !important; }
    .slide.active svg text, .slide.active svg text * { visibility:hidden !important; }
  ` : `
    html, body, .deck-viewport, .deck-stage { background: transparent !important; box-shadow: none !important; }
    * { visibility: hidden !important; transition: none !important; }
    ${bare ? it : `${it}, ${it} *`} { visibility: visible !important; }
    /* An invisible SVG viewport can make Chrome blend the edge of a
       greatly magnified image with transparency. Reveal the viewports
       without revealing the other shapes and lettering inside them. */
    svg:has(image${it}) { visibility: visible !important; }
    /* never drawn themselves, but used by what is */
    :is(defs, pattern, clipPath, mask, marker, symbol) * { visibility: visible !important; }
    ${bare ? `${it} { ${bare === "border" ? "-webkit-text-fill-color:transparent!important;text-shadow:none!important" : clear}; ${plain}; }` : ""}
  `;
  const style = await page.addStyleTag({ content: content + level });
  const clip = { x: area.x, y: area.y, width: Math.max(1, area.w), height: Math.max(1, area.h), scale };
  const capture = async (format) => Buffer.from((await cdp.send("Page.captureScreenshot",
    { clip, format, ...(format === "jpeg" ? { quality: 88 } : {}) })).data, "base64");
  const [r, g, b] = Buffer.from(solid ? under || "FFFFFF" : "000000", "hex");
  await cdp.send("Emulation.setDefaultBackgroundColorOverride", { color: { r, g, b, a: solid ? 1 : 0 } });
  try {
    if (solid) return await capture("jpeg");
    let data = await capture("png");
    if (blend === "overprint") {
      // A white multiply layer can be opaque on transparency but invisible
      // over the title. Measure how much backdrop passes through each pixel
      // on black and white, then keep the ink as printed on its actual paper.
      await style.evaluate((el) => { el.textContent += ".slide.active { background:white !important; }"; });
      const white = await capture("png");
      await style.evaluate((el, { it, level }) => {
        el.textContent = `${level}
          .slide.active :is(${it}, :has(${it})) ~ :not(${it}, :has(${it})) { visibility:hidden !important; }
          .slide.active, .slide.active * { -webkit-text-fill-color:transparent !important; -webkit-text-stroke-color:transparent !important; text-shadow:none !important; }
          .slide.active svg text, .slide.active svg text * { visibility:hidden !important; }`;
      }, { it, level });
      const paper = await capture("png");
      const layer = await page.evaluate(async (images) => {
        const canvas = document.createElement("canvas");
        const ctx = canvas.getContext("2d", { willReadFrequently: true });
        const pixels = [];
        for (const image of images) {
          const picture = await createImageBitmap(new Blob([Uint8Array.fromBase64(image)], { type: "image/png" }));
          canvas.width = picture.width;
          canvas.height = picture.height;
          ctx.drawImage(picture, 0, 0);
          picture.close();
          pixels.push(ctx.getImageData(0, 0, canvas.width, canvas.height));
        }
        const [{ data: dark }, { data: light }, ink] = pixels;
        for (let i = 0; i < ink.data.length; i += 4) {
          const through = Math.min(light[i] - dark[i], light[i + 1] - dark[i + 1], light[i + 2] - dark[i + 2]);
          if (through <= 0) continue;
          ink.data[i + 3] = Math.min(ink.data[i + 3], 255 - through);
          if (through === 255) continue;
          // Paper is already present in the captured color. Remove its
          // share before PowerPoint composites the translucent pixel again.
          // Multiply and screen are linear in each channel of the backdrop.
          for (let c = i; c < i + 3; c++) {
            const backdrop = (ink.data[c] - dark[c]) / (light[c] - dark[c]);
            ink.data[c] = 255 * (ink.data[c] - through * backdrop) / (255 - through);
          }
        }
        ctx.putImageData(ink, 0, 0);
        return canvas.toDataURL().split(",")[1];
      }, [data, white, paper].map((image) => image.toString("base64")));
      data = Buffer.from(layer, "base64");
    } else if (scale > 1.25 && data[25] === 6 && data.length > 500000) {
      // Large noisy cut-outs can dominate a file even though most of the slide is flat.
      clip.scale = 1.25;
      data = await capture("png");
    }
    if (Math.abs(data.readUInt32BE(16) - clip.width * clip.scale) > 3 || Math.abs(data.readUInt32BE(20) - clip.height * clip.scale) > 3)
      throw new Error("picture_size_mismatch");
    // PNG color type 2 has no alpha channel. Small, flat drawings compress better without loss.
    if (data[25] === 2 && data.length > 200000) {
      const jpeg = await capture("jpeg");
      if (jpeg.length < data.length) return jpeg;
    }
    return data;
  } finally {
    await cdp.send("Emulation.setDefaultBackgroundColorOverride");
    await style.evaluate((el) => el.remove());
  }
}

// Asks Chrome which fonts it really drew each piece of text in.
async function fontsDrawn(cdp, page, drawn, notes) {
  const wanted = await page.evaluate(() => typedFonts());
  const generic = /^(?:-apple-system|system-ui|ui-\w+|sans-serif|serif|monospace|cursive|fantasy|emoji|math|fangsong)$/i;
  const { root } = await cdp.send("DOM.getDocument", { depth: 0 });
  const { nodeIds } = await cdp.send("DOM.querySelectorAll", {
    nodeId: root.nodeId,
    selector: ".slide.active[data-ds-pptx-type], .slide.active [data-ds-pptx-type]",
  });
  for (const [i, nodeId] of nodeIds.entries()) {
    const key = JSON.stringify(wanted[i].font);
    // Nobody has typed into an empty table cell yet. Which font Chrome would use there is asked for later.
    if (wanted[i].blank && !drawn.has(key))
      drawn.set(key, { glyphCount: 0, isCustomFont: false, chars: new Set(), strings: new Set(), lacking: [] });
    // Parent counts can include a longer run in a different typeface.
    let ids = [nodeId];
    if (wanted[i].mixed && wanted[i].chars.trim()) {
      const { node } = await cdp.send("DOM.describeNode", { nodeId, depth: 1 });
      const backendNodeIds = node.children.filter((child) => child.nodeType === 3).map((child) => child.backendNodeId);
      ids = (await cdp.send("DOM.pushNodesByBackendIdsToFrontend", { backendNodeIds })).nodeIds;
    }
    const fonts = [];
    for (const id of ids) fonts.push(...(await cdp.send("CSS.getPlatformFontsForNode", { nodeId: id })).fonts);
    const [main, ...others] = fonts.sort((a, b) => b.isCustomFont - a.isCustomFont || b.glyphCount - a.glyphCount);
    if (!main || !wanted[i].chars.trim()) continue;
    const previous = drawn.get(key);
    const chars = previous?.chars ?? new Set();
    const strings = previous?.strings ?? new Set();
    strings.add(wanted[i].chars);
    for (const c of wanted[i].chars + wanted[i].number) if (!/[\s\p{Cf}]/u.test(c)) chars.add(c.codePointAt(0));
    const lacking = previous?.lacking ?? [];
    if (!previous || (main.isCustomFont !== previous.isCustomFont ? main.isCustomFont : previous.glyphCount < main.glyphCount))
      drawn.set(key, { ...main, chars, strings, lacking });

    if (wanted[i].markOnly) continue; // Chrome can't tell the mark of a list from the words after it.
    // A web font's CSS alias need not be its family name, and a weight of a computer's font can have a name of its own.
    const first = wanted[i].font.families.split(",")[0].trim().replace(/^["']|["']$/g, "");
    const asked = main.isCustomFont || generic.test(first) ? main.familyName : first;
    const weight = /^( (thin|hairline|extra|ultra|semi|demi|light|book|regular|medium|bold|heavy|black))*$/i;
    const isAsked = (name) => name.toLowerCase().startsWith(asked.toLowerCase()) && weight.test(name.slice(asked.length));
    const names = [...new Set([main, ...others].map((font) => font.familyName))];
    const instead = names.filter((name) => !isAsked(name));
    if (instead.length && names.some(isAsked)) lacking.push({ notes, element: wanted[i].text, asked, instead, words: wanted[i].chars });
    else if (instead.length)
      addNote(notes, wanted[i].text, `The browser used ${instead.join(" and ")} for text set in ${asked}`,
        "Check the replacement font and line breaks in PowerPoint");
  }
}

// The deck's own fonts are told apart by their files; a computer's by name.
const sourceOf = (font) => font.isCustomFont ? "" : font.familyName;

// One CSS font can need several typefaces. Find out which of them drew each character.
async function sortCharacters(cdp, page, drawn) {
  for (const [key, used] of drawn) {
    used.by = new Map();
    const ask = async (codes) => {
      await page.evaluate(([font, words]) => sample(font, words), [JSON.parse(key), String.fromCodePoint(...codes)]);
      const { root } = await cdp.send("DOM.getDocument", { depth: 0 });
      const { nodeId } = await cdp.send("DOM.querySelector", { nodeId: root.nodeId, selector: "ds-pptx-sample" });
      const sources = new Set((await cdp.send("CSS.getPlatformFontsForNode", { nodeId })).fonts.map(sourceOf));
      if (sources.size > 1 && codes.length > 1) {
        const half = codes.length >> 1;
        await ask(codes.slice(0, half));
        await ask(codes.slice(half));
      } else for (const code of codes) used.by.set(code, [...sources][0]);
    };
    await ask(used.chars.size ? [...used.chars].sort((a, b) => a - b) : [48]);
    if (!used.familyName) Object.assign(used, { familyName: used.by.get(48), isCustomFont: !used.by.get(48) });
  }
}

// ---------- fonts ----------

// The declared faces CSS would pick for this weight and style, from each family in turn.
function matchingFaces(faces, { families, weight, italic }) {
  const found = [];
  for (const name of families.split(",").map((part) =>
    part
      .trim()
      .replace(/^["']|["']$/g, "")
      .toLowerCase(),
  )) {
    const same = faces.filter((face) => face.family.toLowerCase() === name);
    if (!same.length) continue;
    const styled = same.filter((face) => face.italic === italic);
    const pool = styled.length ? styled : same;
    const inRange = (face) => weight >= face.weight[0] && weight <= face.weight[1];
    const cost = (face) => {
      if (inRange(face)) return 0;
      const w = weight < face.weight[0] ? face.weight[0] : face.weight[1];
      const heavier = w > weight;
      return (
        Math.abs(w - weight) +
        (weight > 500 ? (heavier ? 0 : 1000) : weight < 400 ? (heavier ? 1000 : 0) : heavier && w > 500 ? 1000 : 0)
      );
    };
    const best = Math.min(...pool.map(cost));
    found.push(...pool.filter((face) => cost(face) === best).reverse());
  }
  return found;
}
function instanceOf(face, { weight, width, axes, optical, italic }) {
  const own = face.font.axes;
  const pick = {};
  const limit = (tag, v) => Math.min(Math.max(v, own[tag].min), own[tag].max);
  const drawn = Math.min(Math.max(weight, face.weight[0]), face.weight[1]);
  const asked = Object.fromEntries([...(axes ?? "").matchAll(/"(\w{4})" (-?[\d.]+)/g)].map((m) => [m[1], +m[2]]));
  // A nearby preset optical size can change the width of an entire line.
  for (const tag of Object.keys(own))
    pick[tag] = limit(
      tag,
      asked[tag] ??
        {
          wght: drawn,
          wdth: width,
          opsz: optical || undefined,
          ital: italic ? 1 : 0,
          slnt: italic && !face.italic ? own.slnt?.min : undefined,
        }[tag] ??
        own[tag].default,
    );
  const heavy = Math.round(own.wght ? pick.wght : drawn);
  const name = officeName(face.font, heavy, own.wdth ? Math.round(pick.wdth) : 100, pick.opsz);
  const slanted = face.italic || pick.ital === 1 || pick.slnt < 0;
  return {
    axes: pick,
    family: name.family || face.family,
    bold: name.bold,
    italic: slanted,
    fake: { bold: weight >= 600 && heavy < 600, italic: italic && !slanted },
  };
}
// Typefaces of a Mac that PowerPoint doesn't find there, or finds in too bold a cut, and what stands in for them.
const STAND_INS = [
  [/^(PingFang SC|[苹蘋]方-[简簡])$/u, "Microsoft YaHei"],
  [/^(PingFang |[苹蘋]方-)/u, "Microsoft JhengHei"],
  [/^Hiragino Kaku Gothic Pro/, "Hiragino Sans"],
];

// Gives every piece of text a typeface PowerPoint can name, and embeds the ones whose license allows it.
async function chooseFonts({ faces, drawn, slides }) {
  const names = new Map();
  const embedded = new Map();
  const familyRanges = new Map();
  const missing = new Map();
  // A CSS face may be several files with disjoint unicode-ranges. Keep the
  // original outlines and licensing of each file, not just the largest one.
  const parts = new Map();
  const asked = [];
  for (const [key, used] of drawn) {
    const font = JSON.parse(key);
    const pool = used.isCustomFont ? matchingFaces(faces, font) : [];
    const files = new Map();
    const route = new Map();
    for (const face of pool) {
      const ranges = [...face.range.matchAll(/U\+([\da-f?]+)(?:-([\da-f]+))?/gi)].map(([, lo, hi]) =>
        [parseInt(lo.replaceAll("?", "0"), 16), parseInt(hi ?? lo.replaceAll("?", "F"), 16)]);
      const chars = new Set([...used.chars].filter((c) => !route.has(c) && !used.by.get(c) && face.font?.glyphs.has(c) &&
        (!ranges.length || ranges.some(([lo, hi]) => c >= lo && c <= hi))));
      if (!chars.size) continue;
      files.set(face, chars);
      for (const c of chars) route.set(c, face);
    }
    const [main = pool[0]] = [...files.keys()].sort((a, b) => files.get(b).size - files.get(a).size);
    const chars = new Set(used.chars);
    const part = (subset, sub, drawer, face) => {
      asked.push({ key: JSON.stringify(sub), used: { ...used, ...drawer, chars: subset }, font: sub, face });
      if (!parts.has(key)) parts.set(key, new Map());
      for (const code of subset) {
        parts.get(key).set(code, sub);
        chars.delete(code);
      }
    };
    for (const [face, subset] of files) if (face !== main) part(subset, { ...font, part: faces.indexOf(face) }, {}, face);
    // Another script in a typeface of this computer. PowerPoint would choose its own, such as a serif for English in
    // Arabic. Lone symbols stay with their text: which typeface has them differs between computers.
    for (const [familyName, codes] of Map.groupBy([...chars], (c) => used.by.get(c)))
      if (familyName && !familyName.startsWith(".") && familyName !== used.familyName &&
          /[\p{L}\p{Nd}]/u.test(String.fromCodePoint(...codes)))
        part(new Set(codes), { ...font, computer: familyName }, { familyName, isCustomFont: false });
    // The file names no typeface for what is left of the others' characters.
    for (const { notes, element, asked: first, instead, words } of used.lacking) {
      const left = new Set([...words].map((c) => c.codePointAt(0)).filter((c) => chars.has(c)).map((c) => used.by.get(c)));
      const others = instead.filter((name) => name !== used.familyName && left.has(name)).join(" and ");
      if (others) addNote(notes, element, `The browser drew some of these characters in ${others}, which ${first} lacks`,
        "PowerPoint can choose different substitutes for them");
    }
    asked.push({ key, used: { ...used, chars }, font, face: main });
  }
  const along = ({ features }) => features ? "; the deck's alternate glyphs need it too" : "";
  for (const { key, used, font, face } of asked) {
    if (!face?.font || (!face.font.embeddable && used.familyName.startsWith("."))) {
      const system = used.familyName.startsWith(".") || used.familyName === "System Font";
      const standIn = system ? (/mono/i.test(used.familyName) ? "Courier New" : "Arial")
        : !used.isCustomFont && STAND_INS.find(([name]) => name.test(used.familyName))?.[1];
      const typeface = standIn || used.familyName;
      const earlier = missing.get(typeface);
      missing.set(
        typeface,
        standIn ? `${system ? "the system interface font" : used.familyName}, which PowerPoint cannot use; ${typeface} stands in`
          : used.isCustomFont ? "the deck's font file could not be read" : "a font of this computer, not supplied by the deck",
      );
      if (earlier && !along(font)) missing.set(typeface, earlier);
      else missing.set(typeface, missing.get(typeface) + along(font));
      names.set(key, { typeface, bold: font.weight >= 600, italic: font.italic, substitute: system && typeface === "Arial" });
      continue;
    }
    const one = instanceOf(face, font);
    const absent = [...used.chars].filter((c) => !face.font.glyphs.has(c));
    const mapped = restyled(face.font, one.axes, font.features, font.language);
    const features = mapped.size ? font.features : undefined;
    const variant = JSON.stringify([one.axes, [...mapped]]);
    const slot = one.bold ? (one.italic ? "boldItalic" : "bold") : one.italic ? "italic" : "regular";
    // Even a regular face has new metrics after embedding. An installed
    // font can override it in PowerPoint for Mac, even with a suffix.
    const family = face.font.embeddable ? `DS ${one.family}` : one.family;
    let typeface = family.slice(0, 31);
    // Two files can claim one name, as when a family is split by script or set with two kinds of figures; the second gets its own.
    for (let n = 2; ; n++) {
      const other = embedded.get(`${typeface}|${slot}`);
      // Regular and bold must cover the same range even when the most
      // frequently used letters differ between the two weights.
      if ((!familyRanges.has(typeface) || familyRanges.get(typeface) === face.range) &&
          (!other || (other.face === face && other.variant === variant))) break;
      const suffix = ` ${n}`;
      typeface = family.slice(0, 31 - suffix.length) + suffix;
    }
    if (face.font.embeddable) {
      familyRanges.set(typeface, face.range);
      if (!embedded.has(`${typeface}|${slot}`))
        embedded.set(`${typeface}|${slot}`, {
          typeface,
          slot,
          face,
          variant,
          one,
          features,
          language: font.language,
          strings: new Set(),
        });
      const instance = embedded.get(`${typeface}|${slot}`);
      for (const text of used.strings) instance.strings.add(text);
    } else
      missing.set(typeface, !face.font.truetype ? "PowerPoint needs TrueType outlines for editable type" : `its license does not allow embedding in an editable file${along({ ...font, features })}`);
    if (face.font.embeddable && absent.length) {
      const file = embedded.get(`${typeface}|${slot}`);
      file.missingGlyphs = [...new Set([...(file.missingGlyphs ?? []), ...absent.map((c) => String.fromCodePoint(c))])];
      const [shown, more] = [file.missingGlyphs.slice(0, 12), file.missingGlyphs.length - 12];
      missing.set(typeface, `it lacks ${shown.join(" ")}${more > 0 ? ` and ${more} more` : ""}; PowerPoint takes them from another typeface`);
    }
    names.set(key, {
      typeface,
      bold: one.bold || one.fake.bold,
      italic: one.italic || one.fake.italic,
      embedded: face.font.embeddable && embedded.get(`${typeface}|${slot}`),
    });
  }
  const symbol = { families: "Segoe UI Symbol" };
  const clusters = new Intl.Segmenter(undefined, { granularity: "grapheme" });
  function split(run, slide, p) {
    const key = JSON.stringify(run.font);
    const route = parts.get(key);
    // Office can turn plain text arrows and warnings into colored emoji.
    // Leave emoji clusters, colour selectors and supplied glyphs intact.
    const symbols = names.get(key)?.typeface === "Arial" && /\p{Extended_Pictographic}/u.test(run.text);
    if (run.stop || !(route || symbols)) return [run];
    if (route) p.splitFont = true;
    const mixed = /[\u0590-\u08ff]/u.test(run.text);
    const out = [];
    for (const { segment } of clusters.segment(run.text)) {
      const font = symbols && /^[\u2000-\u2bff]\ufe0e?$/u.test(segment) && /\p{Emoji}/u.test(segment) &&
        (!/\p{Emoji_Presentation}/u.test(segment) || segment.endsWith("\ufe0e"))
        ? symbol : route?.get(segment.codePointAt(0)) ?? run.font;
      if (route && !font.computer && [...segment].some((c) => (route.get(c.codePointAt(0)) ?? run.font) !== font))
        addNote(slide.notes, p.element, "One character spans font files",
          "Kept together in the base letter’s font; a combining mark may change or disappear");
      if (font === symbol) {
        names.set(JSON.stringify(symbol), { typeface: symbol.families });
        missing.set(symbol.families, "Keeps text symbols monochrome; without it PowerPoint may show colored emoji");
      }
      const [before, between] = out.slice(-2);
      if (out.at(-1)?.font === font) out.at(-1).text += segment;
      // "98.2" or two words stay whole where only the point or the space came from the other typeface. In Arabic,
      // PowerPoint would put the pieces of such a number in the wrong order.
      else if (before?.font === font && /^[\s!-/:;?]+$/.test(between.text) &&
          (font.computer || (p.rtl && /\p{Nd}$/u.test(before.text) && /^\p{Nd}/u.test(segment)))) before.text += out.pop().text + segment;
      else out.push({ ...run, text: segment, font, mixed });
    }
    return out;
  }
  for (const slide of slides) {
    const visit = (item) => {
      item.items?.forEach(visit);
      item.cells?.forEach(visit);
      if (item.kind === "chart") {
        const route = parts.get(JSON.stringify(item.run.font));
        if (route && [...item.categories, ...item.series.map((s) => s.name)].some((word) =>
          [...word].some((c) => route.has(c.codePointAt(0)))))
          addNote(slide.notes, item.element, "Chart labels need more than one typeface",
            "The chart names one; PowerPoint chooses the others");
      }
      const text = item.kind === "text" ? item : item.text;
      for (const p of text?.paragraphs ?? []) {
        const fit = p.fit;
        if (fit && p.runs.every((r) => names.get(JSON.stringify(r.font))?.substitute)) {
          const count = p.runs.reduce((n, r) => n + [...r.text].length, 0);
          const by = (fit.width - fit.limit) / Math.max(1, count - 1);
          for (const r of p.runs) r.spacing -= Math.min(by, r.size * 0.06);
          if (by > p.sizes[0] * 0.06 || fit.width > Math.max(text.sides.right - text.sides.left, fit.limit) + 2)
            addNote(slide.notes, p.element, "Arial is wider than the system font",
              "Letter spacing tightened; check for overlap with neighboring text");
        }
        const first = p.runs.find((run) => !run.stop);
        p.runs = p.runs.flatMap((run) => split(run, slide, p));
        // PowerPoint numbers a paragraph in the type of its first letter, so one that nobody sees may have to go first.
        const digit = first && p.bullet?.number && (parts.get(JSON.stringify(first.font))?.get(String(p.bullet.place).codePointAt(0)) ?? first.font);
        if (digit && p.runs[0].text === "\u200b") p.runs[0].font = digit;
        else if (digit && p.runs[0].font !== digit)
          p.runs.unshift({ ...p.runs[0], text: "\u200b", font: digit, underline: undefined, strike: undefined });
      }
    };
    slide.items.forEach(visit);
  }
  for (const file of embedded.values()) {
    const { face, one, typeface } = file;
    file.data = await embedFont(face.font, one.axes, typeface, { ...one, ...file });
  }
  const spare = { typeface: "Arial" };
  // PowerPoint wants every embedded face used.
  const nameOf = (font) => {
    const name = names.get(JSON.stringify(font)) ?? spare;
    if (font && name === spare)
      missing.set(font.families, "The browser did not identify this face. Arial stands in.");
    if (name.embedded) name.embedded.used = true;
    return name;
  };
  return {
    get embedded() {
      return [...embedded.values()].filter((font) => font.used);
    },
    missing,
    nameOf,
  };
}

function addNote(notes, element, what, how) {
  const prior = notes.find((n) => n.what === what && n.how === how);
  if (!prior) notes.push({ what, how, elements: [element] });
  else if (!prior.elements.includes(element)) prior.elements.push(element);
}

function summary(deck, fonts, bytes) {
  const count = (items, into = {}) => {
    for (const item of items) {
      into[item.kind] = (into[item.kind] ?? 0) + 1;
      if (item.items) count(item.items, into);
    }
    return into;
  };
  return {
    bytes: bytes.length,
    slideCount: deck.slides.length,
    fonts: {
      embedded: fonts.embedded.map(({ typeface, slot, data, missingGlyphs }) => ({ typeface, slot, bytes: data.length, missingGlyphs })),
      notEmbedded: [...fonts.missing].map(([typeface, why]) => ({ typeface, why })),
    },
    slides: deck.slides.map((s, i) => ({ slide: i + 1, title: s.title, objects: count(s.items), notes: s.notes })),
  };
}

run().catch((error) => {
  console.error(JSON.stringify({ ok: false, error: error.message }, null, 2));
  process.exitCode = 1;
});
