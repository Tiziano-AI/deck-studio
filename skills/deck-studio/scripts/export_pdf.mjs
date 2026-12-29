#!/usr/bin/env node
// Independent screenshot PDF: never promote a partial capture.
import { lstat, mkdir, readFile, stat } from "node:fs/promises";
import { basename, dirname, extname, resolve } from "node:path";
import { PDFDocument } from "pdf-lib";
import { identity, isSealed, replaceFile, seal, unsealed } from "./proof_identity.mjs";
import { captureDeck, DESKTOP, safeError } from "./capture_runtime.mjs";
import { LIBRARY_DELIVERY } from "./delivery_profile.mjs";

function parseArgs([deck, pdf, ...options]) {
  const usage = () => { throw new Error("usage: export_pdf.mjs <deck.html> <output.pdf> [--compact] [--proof report.json]"); };
  const path = value => value && !value.startsWith("-") ? resolve(value) : usage();
  const args = { deck: path(deck), pdf: path(pdf), compact: false };
  if (extname(args.pdf).toLowerCase() !== ".pdf") usage();
  while (options.length) {
    const option = options.shift();
    if (option === "--compact" && !args.compact) args.compact = true;
    else if (option === "--proof" && !args.proof) args.proof = path(options.shift());
    else usage();
  }
  // Distinct file types cannot alias even under case-folding or a directory symlink.
  // Existing leaf symlinks and multi-linked files are refused below.
  if (args.proof && extname(args.proof).toLowerCase() !== ".json") usage();
  return args;
}

// Recognize our reports, including interrupted and pre-profile exports.
const count = (value) => Number.isInteger(value) && value >= 0;
const name = (value) => typeof value === "string" && value !== "";
const object = (value) => value !== null && typeof value === "object" && !Array.isArray(value);
const REPORT_FIELDS = {
  schema_version: (value) => value === 2,
  ok: (value) => typeof value === "boolean",
  deck: name,
  pdf: name,
  compact: (value) => typeof value === "boolean",
  viewport: (value) => object(value) && count(value.width) && count(value.height),
  slideCount: count,
  pageCount: count,
  bytes: count,
  errors: (value) => Array.isArray(value) && value.every((error) => typeof error === "string"),
};
const OPTIONAL_FIELDS = ["delivery_profile", "source", "artifact"];

function isExportReport(value) {
  return (
    object(value) &&
    Object.entries(REPORT_FIELDS).every(([field, valid]) => Object.hasOwn(value, field) && valid(value[field])) &&
    Object.entries(value).every(([field, entry]) => Object.hasOwn(REPORT_FIELDS, field) || (OPTIONAL_FIELDS.includes(field) && object(entry)))
  );
}

async function destination(path) {
  const file = await lstat(path, { bigint: true }).catch(error => {
    if (error.code !== "ENOENT") throw error;
  });
  if (file && (!file.isFile() || file.nlink !== 1n)) throw new Error("Choose a regular output file, not a symlink, hard link or directory.");
  return file;
}

// Replace only an export nobody has changed since: by its seal or, for versions that wrote none, by its report,
// which goes on naming that export while a new one fails.
async function preflight(pdf, proof) {
  let earlier;
  if (proof && await destination(proof)) {
    try { earlier = JSON.parse(await readFile(proof, "utf8")); } catch { /* not ours */ }
    if (!isExportReport(earlier)) throw new Error("Choose a different --proof path: not an earlier PDF export report.");
  }
  const target = await destination(pdf);
  if (!target) return {};
  const bytes = await readFile(pdf);
  const artifact = identity(basename(pdf), bytes);
  const bound = earlier?.pdf === artifact.path && Object.entries(artifact).every(([field, value]) => earlier.artifact?.[field] === value);
  if (!bound && !isSealed(bytes))
    throw new Error("Choose a new PDF name: the destination may contain someone’s notes or edits. An export older than 0.3.0 is recognized by its report: name that with --proof.");
  return { target, artifact };
}

async function run() {
  const { deck, pdf, proof, compact } = parseArgs(process.argv.slice(2));
  const viewport = compact ? { width: 1280, height: 720 } : DESKTOP;
  const report = {
    schema_version: 2, ok: false, deck: basename(deck), pdf: basename(pdf), delivery_profile: LIBRARY_DELIVERY,
    compact, viewport, slideCount: 0, pageCount: 0, bytes: 0, errors: ["capture_incomplete"],
  };
  const { target, artifact } = await preflight(pdf, proof);
  if (artifact) report.artifact = artifact;
  const save = () => replaceFile(proof, `${JSON.stringify(report, null, 2)}\n`);
  if (proof) {
    await mkdir(dirname(proof), { recursive: true });
    await save();
  }

  try {
    const doc = await PDFDocument.create();
    doc.setProducer("Deck Studio");
    let bytes;
    report.source = await captureDeck(deck, viewport, "pdf", async (page, count, screenshotAt) => {
      report.slideCount = count;
      const title = await page.title();
      if (title) doc.setTitle(title);
      for (let index = 0; index < count; index++) {
        const image = await doc.embedPng(await screenshotAt(index));
        doc.addPage([viewport.width, viewport.height]).drawImage(image, viewport);
      }
      bytes = seal(Buffer.concat([await doc.save(), Buffer.from(`\n%${unsealed}`)]));
      report.pageCount = (await PDFDocument.load(bytes)).getPageCount();
      if (!bytes.length || report.pageCount !== count) throw new Error("pdf_page_count_mismatch");
    });
    await mkdir(dirname(pdf), { recursive: true });
    const current = await destination(pdf);
    if (current?.ino !== target?.ino || current?.dev !== target?.dev || current?.ctimeNs !== target?.ctimeNs) {
      throw new Error("pdf_target_changed_during_export");
    }
    if (current) {
      for (const { path } of report.source.files) {
        const file = await stat(resolve(dirname(deck), path), { bigint: true });
        if (current.dev === file.dev && current.ino === file.ino) throw new Error("pdf_target_is_a_source_file");
      }
    }
    await replaceFile(pdf, bytes);
    report.bytes = bytes.length;
    report.artifact = identity(report.pdf, bytes);
    report.errors = [];
    report.ok = true;
  } catch (error) {
    report.errors = [safeError(error)];
  }

  if (proof) await save();
  console.log(JSON.stringify(report, null, 2));
  if (!report.ok) process.exitCode = 1;
}

run().catch((error) => {
  console.error(JSON.stringify({ ok: false, error: error.message }, null, 2));
  process.exit(1);
});
