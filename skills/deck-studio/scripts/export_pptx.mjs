#!/usr/bin/env node
// Measure the finished HTML deck, then check the actual Office file before replacing an earlier export.
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { lstat, mkdir, mkdtemp, readFile, rename, rmdir, unlink, writeFile } from "node:fs/promises";
import { basename, dirname, join, resolve } from "node:path";
import { parseArgs } from "node:util";
import { captureDeck, DESKTOP, safeError } from "./capture_runtime.mjs";
import { replaceFile } from "./proof_identity.mjs";
import { embedFont, officeName, openFont, outlineText, restyled } from "./pptx/fonts.mjs";
import { exportMark, writeDeck } from "./pptx/pptx.mjs";

const usage = "node export_pptx.mjs DECK.html DECK.pptx [--report FILE.json]";
const kind = "pptx-conversion";

async function destination(path) {
  const file = await lstat(path, { bigint: true }).catch((error) => {
    if (error.code !== "ENOENT") throw error;
  });
  if (file && (!file.isFile() || file.nlink !== 1n)) throw new Error("Choose a regular output file, not a link or directory.");
  return file;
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
  // PowerPoint drops the ZIP comment when someone saves their edits.
  if (prior && !(await readFile(target)).subarray(-exportMark.length).equals(Buffer.from(exportMark)))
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
    const fonts = await chooseFonts(deck);
    const bytes = await writeDeck({ ...deck, fonts });
    Object.assign(report, summary(deck, fonts, bytes));
    await mkdir(dirname(target), { recursive: true });
    const temp = await mkdtemp(join(dirname(target), ".pptx-"));
    const candidate = join(temp, "candidate.pptx");
    try {
      await writeFile(candidate, bytes, { flag: "wx" });
      checkWords(candidate, deck.slides, report);
      if (!report.errors.length) {
        const current = await destination(target);
        if (current?.ino !== prior?.ino || current?.dev !== prior?.dev || current?.ctimeNs !== prior?.ctimeNs)
          throw new Error("The PowerPoint changed during export. Choose a new name.");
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
function checkWords(file, slides, report) {
  const probe = spawnSync("python3", [join(import.meta.dirname, "pptx_inspection.py"), file, "--text",
    "--expect-slides", String(slides.length)], { encoding: "utf8", maxBuffer: 32 << 20, timeout: 60000 });
  if (probe.error || probe.status !== 0)
    throw new Error(`PowerPoint inspection failed: ${probe.error?.message ?? probe.stdout}`);
  const words = (s) => s.normalize("NFKC").toLowerCase().match(/[\p{L}\p{M}\p{N}]+/gu) ?? [];
  for (const { slide, text } of JSON.parse(probe.stdout).slides) {
    const have = Map.groupBy(words(text), (word) => word);
    const expected = words(slides[slide - 1].visible);
    const missing = expected.filter((word) => !have.get(word)?.pop());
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
      current = index + 1;
      await screenshotAt(index);
      const slide = await page.evaluate((i) => readSlide(i), index);
      const taken = new Map();
      await fontsDrawn(cdp, page, index, drawn, slide.notes);
      const shots = new Map(slide.shots.map((shot) => [shot.id, shot]));
      const settle = async (item) => {
        for (const holder of [item.image, item.fill, item.background]) {
          if (holder?.shot) {
            const shot = shots.get(holder.shot);
            if (!taken.has(shot.id))
              taken.set(shot.id, store(await takeShot(page, cdp, shot), shot.solid ? "jpg" : "png"));
            holder.media = taken.get(shot.id);
          } else if (holder?.url) {
            const data = await asset(page, holder.url);
            holder.media = store(data, data[0] === 0xff ? "jpg" : data[0] === 0x47 ? "gif" : "png");
          }
        }
        if (item.svg) {
          const vector = letters(item.svg, faces);
          item.svg = vector && store(Buffer.from(vector), "svg");
        } else if (item.svgUrl) item.svg = store(await asset(page, item.svgUrl), "svg");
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

// Keep transparency for cut-outs, full-screen JPEG for an opaque background.
async function takeShot(page, cdp, { id, area, bare, solid, blend }) {
  const it = `[data-shot~="${id}"]`;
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
  const style = await page.addStyleTag({ content });
  const clip = { x: area.x, y: area.y, width: Math.max(1, area.w), height: Math.max(1, area.h), scale: solid || blend ? 1 : 2 };
  if (!solid) await cdp.send("Emulation.setDefaultBackgroundColorOverride", { color: { r: 0, g: 0, b: 0, a: 0 } });
  const { data } = await cdp.send("Page.captureScreenshot", {
    clip,
    ...(solid ? { format: "jpeg", quality: 95 } : { format: "png" }),
  });
  await cdp.send("Emulation.setDefaultBackgroundColorOverride");
  await style.evaluate((el) => el.remove());
  return Buffer.from(data, "base64");
}

// Asks Chrome which fonts it really drew each piece of text in.
async function fontsDrawn(cdp, page, index, drawn, notes) {
  const wanted = await page.evaluate((i) => typedFonts(i), index);
  const generic = /^(?:-apple-system|system-ui|ui-\w+|sans-serif|serif|monospace|cursive|fantasy|emoji|math|fangsong)$/i;
  const { root } = await cdp.send("DOM.getDocument", { depth: 0 });
  const { nodeIds } = await cdp.send("DOM.querySelectorAll", {
    nodeId: root.nodeId,
    selector: `.slide.active [data-type]`,
  });
  for (const [i, nodeId] of nodeIds.entries()) {
    const { fonts } = await cdp.send("CSS.getPlatformFontsForNode", { nodeId });
    const key = JSON.stringify(wanted[i].font);
    const [main, ...others] = fonts.sort((a, b) => b.glyphCount - a.glyphCount || b.isCustomFont - a.isCustomFont);
    if (!main) continue;
    if (wanted[i].mixed) main.glyphCount /= 1000; // counts the elements inside it too
    if (!drawn.has(key) || drawn.get(key).glyphCount < main.glyphCount) drawn.set(key, main);
    if (wanted[i].mixed) continue;
    // A web font's CSS alias need not be its family name.
    const first = wanted[i].font.families.split(",")[0].trim().replace(/^["']|["']$/g, "");
    if (!main.isCustomFont && !generic.test(first) && first.toLowerCase() !== main.familyName.toLowerCase()) {
      const what = `The browser used ${main.familyName} for text set in ${first}`;
      const prior = notes.find((n) => n.what === what);
      if (prior) prior.elements.push(wanted[i].text);
      else notes.push({ what, how: "The export follows the browser's choice of font", elements: [wanted[i].text] });
    }
    for (const other of others) notes.push({
      elements: [wanted[i].text],
      what: `The browser used ${other.familyName} for ${other.glyphCount} character(s) alongside ${main.familyName}`,
      how: "PowerPoint picks its own substitute for them",
    });
  }
}

// ---------- fonts ----------

// The declared face CSS would pick for this family, weight and style.
function matchFace(faces, { families, weight, italic }) {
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
    return pool.toSorted((a, b) => cost(a) - cost(b))[0];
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
    const face = matchFace(faces, letter.font);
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
    const face = used.isCustomFont && matchFace(faces, font);
    if (!face?.font) {
      const typeface = used.familyName.startsWith(".") || used.familyName === "System Font" ? "Arial" : used.familyName;
      missing.set(
        typeface,
        used.isCustomFont
          ? "the deck's font file could not be read"
          : typeface === used.familyName
            ? "a font of this computer, not supplied by the deck"
            : "the system interface font, which PowerPoint cannot name; Arial stands in",
      );
      missing.set(typeface, missing.get(typeface) + along(font));
      names.set(key, { typeface, bold: font.weight >= 600, italic: font.italic });
      continue;
    }
    const one = instanceOf(face, font);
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
      embedded: fonts.embedded.map(({ typeface, slot, data }) => ({ typeface, slot, bytes: data.length })),
      notEmbedded: [...fonts.missing].map(([typeface, why]) => ({ typeface, why })),
    },
    slides: deck.slides.map((s, i) => ({ slide: i + 1, title: s.title, objects: count(s.items), notes: s.notes })),
  };
}

run().catch((error) => {
  console.error(JSON.stringify({ ok: false, error: error.message }, null, 2));
  process.exitCode = 1;
});
