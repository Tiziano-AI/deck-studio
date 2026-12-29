#!/usr/bin/env node
// Measure the finished HTML deck, then check the actual Office file before replacing an earlier export.
import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { lstat, mkdir, mkdtemp, readFile, rename, rmdir, unlink, writeFile } from "node:fs/promises";
import { basename, dirname, join, resolve } from "node:path";
import { parseArgs, promisify } from "node:util";
import { captureDeck, DESKTOP, safeError } from "./capture_runtime.mjs";
import { replaceFile } from "./proof_identity.mjs";
import { embedFont, officeName, openFont, outlineText, restyled } from "./pptx/fonts.mjs";
import { exportMark, writeDeck } from "./pptx/pptx.mjs";

const usage = "node export_pptx.mjs DECK.html DECK.pptx [--report FILE.json]";
const kind = "pptx-conversion";
const stop = new AbortController();
for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"])
  process.on(signal, () => {
    stop.abort();
    process.exitCode = 1;
  });

async function destination(path) {
  const file = await lstat(path, { bigint: true }).catch((error) => {
    if (error.code !== "ENOENT") throw error;
  });
  if (file && (!file.isFile() || file.nlink !== 1n)) throw new Error("Choose a regular output file, not a link or directory.");
  return file;
}

const stamp = (data) => createHash("sha256").update(data.subarray(0, -64)).digest("hex");
function isExport(data) {
  return data.subarray(-64 - exportMark.length).equals(Buffer.from(exportMark + stamp(data)));
}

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
  // Some editors preserve ZIP comments, but not the exact bytes we exported.
  if (prior && !isExport(await readFile(target)))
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
    const bytes = await writeDeck({ ...deck, fonts });
    bytes.write(stamp(bytes), bytes.length - 64, "ascii");
    Object.assign(report, summary(deck, fonts, bytes));
    await mkdir(dirname(target), { recursive: true });
    const temp = await mkdtemp(join(dirname(target), ".pptx-"));
    const candidate = join(temp, "candidate.pptx");
    try {
      await writeFile(candidate, bytes, { flag: "wx" });
      await checkWords(candidate, deck.slides, report);
      if (!report.errors.length) {
        const current = await destination(target);
        if (current?.ino !== prior?.ino || current?.dev !== prior?.dev || current?.ctimeNs !== prior?.ctimeNs)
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
  const words = (s) => s.normalize("NFC").replaceAll("\u00ad", "").match(/\S+/gu) ?? [];
  for (const { slide, text } of JSON.parse(stdout).slides) {
    const have = Map.groupBy(words(text), (word) => word);
    const expected = words(slides[slide - 1].visible);
    const missing = expected.filter((word) => !have.get(word)?.pop());
    const extra = [...have.values()].flat();
    if (extra.length) report.errors.push(`Slide ${slide}: extra or duplicated words: ${extra.join(", ")}`);
    report.slides[slide - 1].wordsChecked = expected.length;
    if (missing.length) report.errors.push(`Slide ${slide}: missing or joined words: ${missing.join(", ")}`);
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
      await screenshotAt(index);
      const paint = await snapshot(cdp, index);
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
              const data = holder.decode
                ? Buffer.from(await page.evaluate(decodePicture, holder.url), "base64")
                : await asset(page, holder.url);
              pictures.set(holder.url, store(data, data[0] === 0xff ? "jpg" : data[0] === 0x47 ? "gif" : "png"));
            }
            holder.media = pictures.get(holder.url);
          }
        }
        if (item.svg || item.svgUrl) {
          const vector = item.svg ? letters(item.svg, faces) : (await asset(page, item.svgUrl)).toString("utf8");
          // Office prefers an SVG to its preview even when that SVG can no longer find its photograph.
          if (vector && !/<(?:\w+:)?(?:image|script|foreignObject)\b|<!DOCTYPE|@import|xml:base|(?:href|src)\s*=\s*["'](?!#)|url\(\s*["']?(?!["']?#)/i.test(vector))
            item.svg = store(Buffer.from(vector), "svg");
          else {
            delete item.svg;
            const what = "SVG with linked resources or unavailable lettering";
            const note = slide.notes.find((n) => n.what === what);
            const el = item.alt || "SVG";
            if (!note) slide.notes.push({ what, how: "Kept the browser picture only", elements: [el] });
            else if (!note.elements.includes(el)) note.elements.push(el);
          }
        }
        for (const child of [...(item.items ?? []), ...(item.cells ?? [])]) await settle(child);
      };
      await settle(slide);
      slides.push(slide);
    }
    deck = {
      title: await page.title(),
      lang: await page.evaluate(() => document.documentElement.lang || "en"),
      slides,
      media,
      faces,
      drawn,
    };
  }).catch((err) => {
    throw new Error((current ? `Slide ${current}: ` : "") + safeError(err), { cause: err });
  });
  return deck;
}

// Take this before inserting stand-ins. Blink lists ::after before its owner's text,
// and can return several layout rows for a single pseudo-element (e.g. quotes).
async function snapshot(cdp, index) {
  const { documents: [{ nodes, layout }], strings } = await cdp.send("DOMSnapshot.captureSnapshot", {
    computedStyles: ["z-index"], includePaintOrder: true,
  });
  const pseudos = new Map(nodes.pseudoType.index.map((id, i) => [id, strings[nodes.pseudoType.value[i]]]));
  const shadow = new Set(nodes.shadowRootType.index);
  const seen = new Map();
  const result = [];
  let root = -1;
  for (const [i, parent] of nodes.parentIndex.entries()) {
    if (root < 0) {
      const attrs = nodes.attributes[i];
      if (!attrs?.some((k, j) => !(j % 2) && strings[k] === "class" && strings[attrs[j + 1]]?.split(/\s+/).includes("slide"))
          || index-- !== 0) continue;
      root = i;
    } else if (parent < root) break;
    if (shadow.has(i) || (i !== root && !seen.has(parent))) continue;
    const pseudo = pseudos.get(i);
    if (pseudo) {
      const owner = seen.get(parent);
      owner[pseudo] = {};
      seen.set(i, owner[pseudo]);
    } else if (nodes.nodeType[i] === 1 || nodes.nodeType[i] === 3) {
      const row = { name: strings[nodes.nodeName[i]] };
      seen.set(i, row);
      result.push(row);
    }
  }
  const contexts = new Set(layout.stackingContexts.index);
  for (const [i, id] of layout.nodeIndex.entries()) {
    const row = seen.get(id);
    if (!row) continue;
    row.order = layout.paintOrders[i];
    if (contexts.has(i)) {
      row.context = true;
      // The layer index starts at the context's background. Its negative
      // children follow that background, but precede the context's flow text.
      if (+strings[layout.styles[i][0]] < 0) row.behind = row.order - layout.nodeIndex.length;
    }
    if (layout.text[i] >= 0) row.text = (row.text ?? "") + strings[layout.text[i]];
  }
  return result;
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
async function takeShot(page, cdp, { id, area, bare, solid, blend, scale, level = "" }) {
  const it = `[data-ds-pptx-shot~="${id}"]`;
  const clear =
    "color: transparent !important; -webkit-text-fill-color: transparent !important; text-shadow: none !important";
  const plain = "border-color: transparent !important; box-shadow: none !important";
  // A universal visibility rule also matches inside SVG <use> shadow trees.
  // Hide siblings instead when printing an intact drawing on its paper.
  const content = blend ? `
    html, body, .deck-viewport, .deck-stage { background: transparent !important; box-shadow: none !important; }
    .slide.active *:not(${it}, ${it} *, :has(${it})) { visibility:hidden !important; }
    ${solid ? "" : ".slide.active { background:transparent !important; }"}
    .slide.active, .slide.active * { -webkit-text-fill-color:transparent !important; -webkit-text-stroke-color:transparent !important; text-shadow:none !important; }
    .slide.active svg text, .slide.active svg text * { visibility:hidden !important; }
  ` : `
    html, body, .deck-viewport, .deck-stage { background: transparent !important; box-shadow: none !important; }
    * { visibility: hidden !important; transition: none !important; }
    ${bare ? it : `${it}, ${it} *`} { visibility: visible !important; }
    /* never drawn themselves, but used by what is */
    :is(defs, pattern, clipPath, mask, marker, symbol) * { visibility: visible !important; }
    ${bare ? `${it} { ${clear}; ${plain}; }` : ""}
  `;
  const style = await page.addStyleTag({ content: content + level });
  const clip = { x: area.x, y: area.y, width: Math.max(1, area.w), height: Math.max(1, area.h), scale };
  const capture = async (format) => Buffer.from((await cdp.send("Page.captureScreenshot",
    { clip, format, ...(format === "jpeg" ? { quality: 88 } : {}) })).data, "base64");
  try {
    if (solid) return await capture("jpeg");
    await cdp.send("Emulation.setDefaultBackgroundColorOverride", { color: { r: 0, g: 0, b: 0, a: 0 } });
    let data = await capture("png");
    if (blend) {
      // A multiply plate photographed on transparency has white fringes.
      // Print it on its actual paper, but cut out its original silhouette
      // so editable words below still show through the holes.
      await style.evaluate((el, it) => {
        el.textContent = `
          .slide.active :is(${it}, :has(${it})) ~ :not(${it}, :has(${it})) { visibility:hidden !important; }
          .slide.active, .slide.active * { -webkit-text-fill-color:transparent !important; -webkit-text-stroke-color:transparent !important; text-shadow:none !important; }
          .slide.active svg text, .slide.active svg text * { visibility:hidden !important; }`;
      }, it);
      const paper = await capture("png");
      const layer = await page.evaluate(async (images) => {
        const canvas = document.createElement("canvas");
        const ctx = canvas.getContext("2d");
        for (const [i, image] of images.entries()) {
          const picture = await createImageBitmap(new Blob([Uint8Array.fromBase64(image)], { type: "image/png" }));
          if (i === 0) {
            canvas.width = picture.width;
            canvas.height = picture.height;
          } else ctx.globalCompositeOperation = "destination-in";
          ctx.drawImage(picture, 0, 0);
          picture.close();
        }
        return canvas.toDataURL().split(",")[1];
      }, [paper.toString("base64"), data.toString("base64")]);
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
    if (!solid) await cdp.send("Emulation.setDefaultBackgroundColorOverride");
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
    const { fonts } = await cdp.send("CSS.getPlatformFontsForNode", { nodeId });
    const key = JSON.stringify(wanted[i].font);
    const [main, ...others] = fonts.sort((a, b) => b.glyphCount - a.glyphCount || b.isCustomFont - a.isCustomFont);
    if (!main) continue;
    if (wanted[i].mixed) main.glyphCount /= 1000; // counts the elements inside it too
    const previous = drawn.get(key);
    const chars = previous?.chars ?? new Set();
    for (const c of wanted[i].chars) if (!/[\s\p{Cf}]/u.test(c)) chars.add(c.codePointAt(0));
    if (!previous || previous.glyphCount < main.glyphCount) drawn.set(key, { ...main, chars });

    // A web font's CSS alias need not be its family name.
    const first = wanted[i].font.families.split(",")[0].trim().replace(/^["']|["']$/g, "");
    if (!main.isCustomFont && !generic.test(first) && first.toLowerCase() !== main.familyName.toLowerCase()) {
      const what = `The browser used ${main.familyName} for text set in ${first}`;
      const prior = notes.find((n) => n.what === what);
      if (prior) prior.elements.push(wanted[i].text);
      else notes.push({ what, how: "The export follows the browser's choice of font", elements: [wanted[i].text] });
    }
    for (const other of wanted[i].mixed ? [] : others) notes.push({
      elements: [wanted[i].text],
      what: `The browser used ${other.familyName} for ${other.glyphCount} character(s) alongside ${main.familyName}`,
      how: "PowerPoint picks its own substitute for them",
    });
  }
}

// ---------- fonts ----------

// The declared face CSS would pick for this family, weight and style.
function matchFace(faces, { families, weight, italic }, chars = new Set()) {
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
    // Prefer the declared range that actually has these glyphs, not the first
    // file for this weight (often a different script).
    const covered = (face) => {
      const ranges = [...face.range.matchAll(/U\+([\da-f?]+)(?:-([\da-f]+))?/gi)].map(([, lo, hi]) =>
        [parseInt(lo.replaceAll("?", "0"), 16), parseInt(hi ?? lo.replaceAll("?", "F"), 16)]);
      return [...chars].filter((c) => face.font?.glyphs.has(c) &&
        (!ranges.length || ranges.some(([lo, hi]) => c >= lo && c <= hi))).length;
    };
    return pool.toSorted((a, b) => cost(a) - cost(b) || covered(b) - covered(a))[0];
  }
  return null;
}
function instanceOf(face, { weight, width, axes, optical, italic }) {
  const own = face.font.axes;
  const pick = {};
  const limit = (tag, v) => Math.min(Math.max(v, own[tag].min), own[tag].max);
  const drawn = Math.min(Math.max(weight, face.weight[0]), face.weight[1]);
  const asked = Object.fromEntries([...(axes ?? "").matchAll(/"(\w{4})" (-?[\d.]+)/g)].map((m) => [m[1], +m[2]]));
  // Google's own static files come at these optical sizes, and carry them in their names.
  const step =
    own.opsz && optical
      ? [own.opsz.min, 24, 36, 72, 144]
          .map((v) => limit("opsz", v))
          .toSorted((a, b) => Math.abs(Math.log(a / optical)) - Math.abs(Math.log(b / optical)))[0]
      : undefined;
  for (const tag of Object.keys(own))
    pick[tag] = limit(
      tag,
      asked[tag] ??
        {
          wght: drawn,
          wdth: width,
          opsz: step,
          ital: italic ? 1 : 0,
          slnt: italic && !face.italic ? own.slnt?.min : undefined,
        }[tag] ??
        own[tag].default,
    );
  const heavy = Math.round(own.wght ? pick.wght : drawn);
  const name = officeName(face.font, heavy, own.wdth ? Math.round(pick.wdth) : 100, step);
  const slanted = face.italic || pick.ital === 1 || pick.slnt < 0;
  return {
    axes: pick,
    family: name.family || face.family,
    bold: name.bold,
    italic: slanted,
    fake: { bold: weight >= 600 && heavy < 600, italic: italic && !slanted },
  };
}
// Lettering inside a drawing, written into its SVG as outlines.
function letters({ text, letters: list }, faces) {
  const paths = list.map((letter) => {
    const face = matchFace(faces, letter.font, new Set([...letter.text].map((c) => c.codePointAt(0))));
    return face?.font && outlineText(face.font, instanceOf(face, letter.font).axes, letter);
  });
  // When the source font isn't available, keep the browser's bitmap rather
  // than risk dropping a label from the Office SVG.
  return paths.every(Boolean) ? text.replace(/@(\d+)@/g, (match, i) => paths[i] ?? match) : null;
}

// Gives every piece of text a typeface PowerPoint can name, and embeds the ones whose license allows it.
async function chooseFonts({ faces, drawn }) {
  const names = new Map();
  const embedded = new Map();
  const missing = new Map();
  const asked = [...drawn]
    .map(([key, used]) => ({ key, used, font: JSON.parse(key) }))
    .sort((a, b) => (a.font.word === undefined) - (b.font.word === undefined));
  const along = ({ word, features }) =>
    word || features ? "; the deck's word spacing or style of figures goes with it" : "";
  for (const { key, used, font } of asked) {
    const face = used.isCustomFont && matchFace(faces, font, used.chars);
    if (!face?.font) {
      const typeface = used.familyName.startsWith(".") || used.familyName === "System Font" ? "Arial" : used.familyName;
      const earlier = missing.get(typeface);
      missing.set(
        typeface,
        used.isCustomFont
          ? "the deck's font file could not be read"
          : typeface === used.familyName
            ? "a font of this computer, not supplied by the deck"
            : "the system interface font, which PowerPoint cannot name; Arial stands in",
      );
      if (earlier && !along(font)) missing.set(typeface, earlier);
      else missing.set(typeface, missing.get(typeface) + along(font));
      names.set(key, { typeface, bold: font.weight >= 600, italic: font.italic });
      continue;
    }
    const one = instanceOf(face, font);
    const absent = [...used.chars].filter((c) => !face.font.glyphs.has(c));
    const features = restyled(face.font, one.axes, font.features).size ? font.features : undefined;
    const slot = one.bold ? (one.italic ? "boldItalic" : "bold") : one.italic ? "italic" : "regular";
    let typeface = one.family;
    // Two files can claim one name, as when a family is split by script or set with two kinds of figures; the second gets its own.
    for (let n = 2; ; n++) {
      const other = embedded.get(`${typeface}|${slot}`);
      if (!other || (other.face === face && other.kern === font.kern && other.features === features &&
          (font.word === undefined || font.word === other.word))) break;
      typeface = `${one.family} ${n}`;
    }
    if (face.font.embeddable) {
      if (!embedded.has(`${typeface}|${slot}`))
        embedded.set(`${typeface}|${slot}`, {
          typeface,
          slot,
          face,
          word: font.word,
          kern: font.kern,
          features,
          data: await embedFont(face.font, one.axes, typeface, { ...one, word: font.word, kern: font.kern, features }),
        });
    } else
      missing.set(typeface, `its license does not allow embedding in an editable file${along({ ...font, features })}`);
    if (face.font.embeddable && absent.length) {
      const file = embedded.get(`${typeface}|${slot}`);
      file.missingGlyphs = [...new Set([...(file.missingGlyphs ?? []),
        ...absent.map((c) => `U+${c.toString(16).toUpperCase()}`)])];
      missing.set(typeface, `PowerPoint substitutes missing characters: ${file.missingGlyphs.join(", ")}`);
    }
    names.set(key, {
      typeface,
      bold: one.bold || one.fake.bold,
      italic: one.italic || one.fake.italic,
      embedded: face.font.embeddable && embedded.get(`${typeface}|${slot}`),
    });
  }
  const spare = { typeface: "Arial" };
  // A font that only appears in outlined lettering has no use in the file, and PowerPoint wants every embedded one used.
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
