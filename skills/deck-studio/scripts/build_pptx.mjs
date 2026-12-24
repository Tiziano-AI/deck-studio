#!/usr/bin/env node
/** Execute a trusted local authoring module through PptxGenJS's native API. */
import { spawnSync } from "node:child_process";
import { realpathSync } from "node:fs";
import { lstat, mkdir, mkdtemp, readFile, rename, rm, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import JSZip from "jszip";
import pptxgen from "pptxgenjs";

const scriptPath = realpathSync(fileURLToPath(import.meta.url));
const scripts = dirname(scriptPath);
// Shape names Office defines and PptxGenJS's own list lacks.
const UNLISTED_SHAPES = ["foldedCorner", "straightConnector1", ...["bent", "curved"].flatMap(kind =>
  [2, 3, 4, 5].map(corners => `${kind}Connector${corners}`))];

/** Export the presentation without two PptxGenJS 4.0.1 mistakes, and refuse unknown shapes.
 *
 * It writes a paragraph's settings again before every later run, where Office
 * allows them once, first; and it spells foldedCorner "folderCorner".
 */
async function exportPackage(presentation) {
  const shapes = new Set([...Object.values(presentation.ShapeType), ...UNLISTED_SHAPES]);
  const archive = await JSZip.loadAsync(await presentation.write({ outputType: "nodebuffer" }));
  for (const part of archive.file(/^ppt\/(?:slides|slideLayouts|slideMasters)\/[^/]+\.xml$/)) {
    const xml = (await part.async("string"))
      .replaceAll('prst="folderCorner"', 'prst="foldedCorner"')
      .replace(/<a:p>.*?<\/a:p>/gs, paragraph => {
        let written = false;
        return paragraph.replace(/<a:pPr\b(?:[^>]*\/>|.*?<\/a:pPr>)/gs, settings => {
          const kept = written ? "" : settings;
          written = true;
          return kept;
        });
      });
    for (const [, shape] of xml.matchAll(/<a:prstGeom prst="([^"]*)"/g)) {
      if (!shapes.has(shape)) throw new Error(`${part.name}: PowerPoint has no shape named "${shape}"; use a name from presentation.ShapeType, such as "ellipse" or "rect"`);
    }
    archive.file(part.name, xml);
  }
  return archive.generateAsync({ type: "nodebuffer", compression: "DEFLATE" });
}

export async function buildPptx(source, output, { python = process.env.DECK_STUDIO_PYTHON || "python3" } = {}) {
  source = resolve(source);
  output = resolve(output);
  if (!source.endsWith(".mjs") || !output.endsWith(".pptx")) throw new Error("Use an .mjs authoring module and a .pptx output");
  const sourceStat = await lstat(source);
  if (!sourceStat.isFile() || sourceStat.isSymbolicLink()) throw new Error("Authoring source must be a regular local .mjs file");
  try {
    const outputStat = await lstat(output);
    if (!outputStat.isFile() || outputStat.isSymbolicLink()) throw new Error("Refusing to replace a non-regular output file");
  } catch (error) { if (error.code !== "ENOENT") throw error; }
  const { default: build } = await import(pathToFileURL(source).href);
  if (typeof build !== "function") throw new Error("Authoring module must default-export build(presentation, context)");
  const presentation = new pptxgen();
  presentation.layout = "LAYOUT_WIDE";
  presentation.author = "Deck Studio";
  presentation.subject = "Native editable presentation";
  await build(presentation, { PptxGenJS: pptxgen, sourceDir: dirname(source) });
  await mkdir(dirname(output), { recursive: true });
  const temporary = await mkdtemp(join(dirname(output), ".deck-studio-pptx-"));
  try {
    const candidate = join(temporary, "candidate.pptx");
    await writeFile(candidate, await exportPackage(presentation));
    const probe = spawnSync(python, [join(scripts, "pptx_inspection.py"), candidate], {
      encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], maxBuffer: 4 * 1024 * 1024,
    });
    if (probe.error || probe.status !== 0) throw new Error(`Native package inspection failed: ${probe.error?.message || probe.stdout || probe.stderr}`);
    const inspection = JSON.parse(probe.stdout);
    await rename(candidate, output);
    return { ok: true, output, bytes: (await readFile(output)).length, native: inspection };
  } finally { await rm(temporary, { recursive: true, force: true }); }
}

async function main(args) {
  if (args.length === 1 && ["--help", "-h"].includes(args[0])) {
    console.log(`Usage: node build_pptx.mjs <authoring.mjs> <deck.pptx>

The trusted local module default-exports build(presentation, {PptxGenJS, sourceDir}).
Use the standard PptxGenJS API to create editable text, shapes, tables, charts,
images and speaker notes. The module is executable code, not sandboxed input.
The output is structurally inspected and atomically replaces an existing regular
output file. It is not visually accepted until rendered and inspected separately.
No PowerPoint, network access, service or proprietary artifact runtime is needed.
DECK_STUDIO_PYTHON selects the Python 3 executable used for package inspection.`);
    return;
  }
  if (args.length !== 2) throw new Error("Choose an authoring module and PPTX output; use --help");
  console.log(JSON.stringify(await buildPptx(args[0], args[1]), null, 2));
}

// Hosts expose the skill through linked directories; compare real paths.
// An importer's argv[1] need not be a file, so a failed lookup means "imported".
function invokedDirectly() {
  try {
    return realpathSync(process.argv[1]) === scriptPath;
  } catch {
    return false;
  }
}

if (invokedDirectly()) {
  main(process.argv.slice(2)).catch(error => {
    console.error(JSON.stringify({ ok: false, error: error.message }));
    process.exitCode = 1;
  });
}
