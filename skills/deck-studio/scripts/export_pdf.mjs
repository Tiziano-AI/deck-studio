#!/usr/bin/env node
/**
 * Screenshot-based PDF export for Deck Studio decks.
 *
 * Input: deck.html, output.pdf, optional --compact and --proof report.json.
 * Output: PDF plus JSON proof report.
 * Side effects: starts a local HTTP server during the run and writes output files.
 */

import { mkdir, readFile, rmdir, stat, unlink, writeFile } from "node:fs/promises";
import { basename, dirname, resolve } from "node:path";
import { launchBrowser } from "./browser_runtime.mjs";
import { PDFDocument } from "pdf-lib";
import { identity, sourceCapture } from "./proof_identity.mjs";
import { createStaticServer, observeErrors, prepareDeck, captureSlide, safeError } from "./capture_runtime.mjs";
import { LIBRARY_DELIVERY } from "./delivery_profile.mjs";

function usage() {
  console.error("usage: export_pdf.mjs <deck.html> <output.pdf> [--compact] [--proof report.json] [--delivery local|library]");
  process.exit(1);
}

function parseArgs(argv) {
  const deck = argv[2];
  const pdf = argv[3];
  if (!deck || !pdf) usage();
  const proofIndex = argv.indexOf("--proof");
  if (proofIndex !== -1 && !argv[proofIndex + 1]) usage();
  const deliveryIndex = argv.indexOf("--delivery");
  const delivery = deliveryIndex === -1 ? "local" : argv[deliveryIndex + 1];
  if (!["local", "library"].includes(delivery)) usage();
  return {
    deck: resolve(deck),
    pdf: resolve(pdf),
    compact: argv.includes("--compact"),
    proof: proofIndex === -1 ? null : resolve(argv[proofIndex + 1]),
    delivery,
  };
}

async function sameFile(first, second) {
  const [a, b] = await Promise.all([first, second].map((path) =>
    // Only a name that leads nowhere is a different file; a file that cannot be examined is not known to be.
    stat(path, { bigint: true }).catch((error) => { if (["ENOENT", "ENOTDIR"].includes(error.code)) return null; throw error; })));
  return a !== null && b !== null && a.dev === b.dev && a.ino === b.ino;
}

// The fields run() writes into every report, from the one it writes before capture starts, with their
// types; a delivery profile, and a completed run's source and artifact identities, may join them.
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

// The report target may only hold this exporter's own earlier report, even a failed or interrupted
// one; any other file there belongs to someone else and is left untouched. Nor may it be the output
// PDF, which another spelling can still reach (a case-insensitive volume, a symlinked directory or a
// hard link): only once the report exists can the filesystem say whether both names reach one file,
// so a new report, and any directory made for it, is created first and removed again when they do.
// The report starts as failed.
async function claimProof(path, pdf, report) {
  let exists = true;
  let earlier;
  try {
    earlier = JSON.parse(await readFile(path, "utf8"));
  } catch (error) {
    exists = error.code !== "ENOENT";
  }
  if (exists && !isExportReport(earlier)) {
    throw new Error(`refusing to overwrite ${path}: it is not an earlier PDF export report`);
  }
  const failed = `${JSON.stringify(report, null, 2)}\n`;
  let made;
  if (!exists) {
    made = await mkdir(dirname(path), { recursive: true });
    await writeFile(path, failed, { flag: "wx" });
  }
  // Until the filesystem says otherwise, including when it cannot be asked, both names may reach one file.
  let same = true;
  try {
    same = await sameFile(path, pdf);
  } finally {
    if (same && !exists) {
      await unlink(path);
      // mkdir names the first directory it made; remove it and each one below it, innermost first.
      for (let directory = dirname(path); made && directory.length >= made.length; directory = dirname(directory)) await rmdir(directory);
    }
  }
  if (same) throw new Error("the --proof report cannot be the output PDF");
  if (exists) await writeFile(path, failed);
}

async function run() {
  const args = parseArgs(process.argv);
  const viewport = args.compact ? { width: 1280, height: 720 } : { width: 1920, height: 1080 };
  const report = {
    schema_version: 2,
    ok: false,
    deck: basename(args.deck),
    pdf: basename(args.pdf),
    compact: args.compact,
    viewport,
    slideCount: 0,
    pageCount: 0,
    bytes: 0,
    errors: ["capture_incomplete"],
  };
  if (args.delivery === "library") report.delivery_profile = LIBRARY_DELIVERY;
  if (args.proof) await claimProof(args.proof, args.pdf, report);
  await mkdir(dirname(args.pdf), { recursive: true });
  const capture = sourceCapture(dirname(args.deck));
  let server;
  let browser;

  try {
    await stat(args.deck);
    const serving = await createStaticServer(dirname(args.deck), basename(args.deck), capture, { delivery: args.delivery });
    server = serving.server;
    const { url } = serving;
    browser = await launchBrowser();
    const page = await browser.newPage({ viewport });
    capture.observe(page, new URL(url).origin);
    const checkErrors = observeErrors(page);
    await prepareDeck(page, url, checkErrors);
    report.errors = [];
    const slideCount = await page.evaluate(() => document.querySelectorAll(".slide").length);
    report.slideCount = slideCount;
    if (slideCount < 1) throw new Error("no .slide elements found");

    const pdfDoc = await PDFDocument.create();
    const title = await page.title();
    if (title) pdfDoc.setTitle(title);
    for (let index = 0; index < slideCount; index += 1) {
      const png = await captureSlide(page, index, "pdf", checkErrors);
      const image = await pdfDoc.embedPng(png);
      const pdfPage = pdfDoc.addPage([viewport.width, viewport.height]);
      pdfPage.drawImage(image, { x: 0, y: 0, width: viewport.width, height: viewport.height });
    }

    const bytes = await pdfDoc.save();
    const loaded = await PDFDocument.load(bytes);
    report.pageCount = loaded.getPageCount();
    report.bytes = bytes.length;
    report.source = await capture.finish();
    checkErrors();
    await writeFile(args.pdf, bytes);
    report.artifact = identity(basename(args.pdf), bytes);
    report.ok = report.pageCount === report.slideCount && report.bytes > 0;
  } catch (error) {
    report.ok = false;
    report.errors.push(safeError(error));
  } finally {
    await browser?.close();
    if (server) await new Promise((done) => server.close(done));
  }

  if (args.proof) await writeFile(args.proof, `${JSON.stringify(report, null, 2)}\n`);
  console.log(JSON.stringify(report, null, 2));
  if (!report.ok) process.exit(1);
}

run().catch(async (error) => {
  console.error(JSON.stringify({ ok: false, error: error.message }, null, 2));
  process.exit(1);
});
