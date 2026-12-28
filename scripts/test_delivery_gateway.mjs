// Actual producer/browser join. Reviews remain explicitly synthetic: these
// assertions qualify delivery and admission, not communication or visual taste.
// Run with DECKS_TEST_SKILL_ROOT pointing at the complete prepared producer.
import test from "node:test";
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { readFile, writeFile, readdir, rm } from "node:fs/promises";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { fixture, writeRelease, fileIdentity, rebindReview } from "../publisher/static-server/test/fixtures.mjs";
import { PolicyStore } from "../publisher/static-server/src/policy.mjs";
import { DECK_CSP, LIBRARY_DELIVERY } from "../skills/deck-studio/scripts/delivery_profile.mjs";

if (!process.env.DECKS_TEST_SKILL_ROOT) throw new Error("Set DECKS_TEST_SKILL_ROOT to a complete prepared Deck Studio package");
const producer = resolve(process.env.DECKS_TEST_SKILL_ROOT);
const { launchBrowser } = await import(pathToFileURL(join(producer, "scripts/browser_runtime.mjs")));
const { observeErrors, prepareDeck, captureSlide } = await import(pathToFileURL(join(producer, "scripts/capture_runtime.mjs")));
const { LIBRARY_DELIVERY: producerProfile } = await import(pathToFileURL(join(producer, "scripts/delivery_profile.mjs")));
assert.deepEqual(producerProfile, LIBRARY_DELIVERY, "prepared producer and gateway must load the same delivery owner");
const execute = promisify(execFile);
const admission = fileURLToPath(new URL("../skills/deck-studio/scripts/release_admission.py", import.meta.url));

async function refreshManifest(release) {
  const artifacts = [];
  for (const entry of await readdir(release.directory, { recursive: true, withFileTypes: true })) {
    if (!entry.isFile()) continue;
    const file = join(entry.parentPath, entry.name);
    const path = relative(release.directory, file);
    if (path !== "deck-manifest.json") artifacts.push(fileIdentity(path, await readFile(file)));
  }
  release.manifest.artifacts = artifacts.sort((a, b) => a.path.localeCompare(b.path));
  await writeFile(join(release.directory, "deck-manifest.json"), JSON.stringify(release.manifest));
}

async function actualRelease(f, deckId) {
  const release = writeRelease(f.libraryRoot, deckId);
  for (const ext of ["js", "css"]) {
    await writeFile(join(release.directory, `assets/deck.${ext}`), await readFile(join(producer, `runtime/deck-stage.${ext}`)));
  }
  await writeFile(join(release.directory, "deck.html"), `<!doctype html><html><head><meta charset="utf-8">
    <title>Delivery contract fixture</title><link rel="icon" href="data:,"><link rel="stylesheet" href="assets/deck.css">
    <style>.slide{padding:140px;font:48px system-ui}button{font-size:32px}</style></head>
    <body data-web-slides-studio><div class="deck-viewport"><main class="deck-stage">
    <section class="slide"><h1>Bound delivery</h1><p>Value: <span id="result">PENDING</span></p>
    <button type="button" onclick="this.textContent='Details shown'">Show details</button></section>
    <section class="slide"><h1>Relative resources</h1><a href="#slide-3">Open conclusion</a></section>
    <section class="slide"><h1>Conclusion</h1></section></main></div>
    <script src="assets/deck.js"></script><script type="module" src="assets/chart.mjs"></script></body></html>`);
  await writeFile(join(release.directory, "assets/chart.mjs"), 'import {value} from "./data.mjs";document.querySelector("#result").textContent=String(value)');
  await writeFile(join(release.directory, "assets/data.mjs"), 'export const value=42;');
  const proof = join(release.directory, "proof");
  // Synthetic receipts and PDF are not earlier exports.
  await rm(join(proof, "pdf-report.json"));
  await rm(join(release.directory, "deck.pdf"));
  const deck = join(release.directory, "deck.html");
  await execute(process.execPath, [join(producer, "scripts/render_qa.mjs"), deck, "--out", proof]);
  await execute(process.execPath, [join(producer, "scripts/export_pdf.mjs"), deck, join(release.directory, "deck.pdf"), "--proof", join(proof, "pdf-report.json")]);
  for (const name of ["report.json", "pdf-report.json"]) {
    const report = JSON.parse(await readFile(join(proof, name)));
    assert.equal(report.ok, true);
    assert.deepEqual(report.delivery_profile, LIBRARY_DELIVERY);
    if (name === "report.json") assert.match(report.warnings.join(), /from disk/);
  }
  await writeFile(join(release.directory, "cover.png"), await readFile(join(proof, "screenshots/desktop-slide-01.png")));
  rebindReview(release);
  await refreshManifest(release);
  return release;
}

// Historical reports can have a second viewport and no profile. Use the
// checkout fixture runtime for this synthetic old release only.
async function historicalRelease(f) {
  const release = writeRelease(f.libraryRoot, "localfetch", "r1", { historical: true });
  const path = join(release.directory, "deck.html");
  const html = (await readFile(path, "utf8")).replace("</body>", `
    <script>fetch("./chart.json?private=never-echo-query").catch(()=>document.body.dataset.result="BLOCKED")</script></body>`);
  await writeFile(path, html);
  await writeFile(join(release.directory, "chart.json"), "{}");
  for (const name of ["report.json", "pdf-report.json"]) {
    const file = join(release.directory, "proof", name);
    const report = JSON.parse(await readFile(file));
    delete report.delivery_profile;
    report.source.files = report.source.files.map(row => row.path === "deck.html" ? fileIdentity(row.path, html) : row);
    if (report.viewports) {
      const phone = structuredClone(report.viewports[0]);
      phone.name = "phone";
      for (const slide of phone.slides) {
        const bytes = await readFile(join(release.directory, "proof", slide.screenshot));
        slide.screenshot = slide.screenshot.replace("desktop", "phone");
        await writeFile(join(release.directory, "proof", slide.screenshot), bytes);
        report.proof_files.push(fileIdentity(slide.screenshot, bytes));
      }
      report.viewports.push(phone);
    }
    await writeFile(file, JSON.stringify(report));
  }
  const reviewPath = join(release.directory, "proof/visual-review.json");
  const review = JSON.parse(await readFile(reviewPath));
  assert.equal(review.synthetic, true);
  review.render_report_sha256 = fileIdentity("proof/report.json", await readFile(join(release.directory, "proof/report.json"))).sha256;
  await writeFile(reviewPath, JSON.stringify(review));
  await refreshManifest(release);
  return release;
}

test("ordinary proof qualifies for the gateway; legacy proof still reads but cannot be selected anew", async t => {
  const f = await fixture(t);
  const good = await actualRelease(f, "relative");
  const local = await historicalRelease(f);
  // The missing profile is the distinction: the stored proof itself is consistent.
  await execute("python3", ["-B", "-E", "-s", "-c", `
from pathlib import Path
import sys
from release_admission import load_object, validate_manifest
root = Path(sys.argv[1])
validate_manifest(root, load_object(root / "deck-manifest.json"), allow_historical=True)
`, local.directory], { cwd: dirname(admission) });
  await assert.rejects(execute("python3", ["-B", "-E", "-s", admission, local.directory]),
    error => JSON.parse(error.stdout).code === "delivery_profile_mismatch");
  const failedProof = join(f.directory, "failed-capture");
  await assert.rejects(execute(process.execPath, [join(producer, "scripts/render_qa.mjs"), join(local.directory, "deck.html"), "--out", failedProof]));
  const failed = JSON.parse(await readFile(join(failedProof, "report.json")));
  assert.match(failed.errors.join(), /csp_connect-src/);
  assert.ok(!JSON.stringify(failed).includes("never-echo-query"));

  await using browser = await launchBrowser();
  const selected = await f.api("decks/relative/publish", { release_id: "r1" });
  assert.equal(selected.status, 200, selected.text);
  assert.equal(selected.json.data.is_public, false);
  assert.equal((await f.request("/decks/relative/r1/")).status, 401, "selection alone grants no anonymous audience");
  assert.equal((await f.api("decks/relative/public", { public: true })).status, 200);
  const page = await browser.newPage({ viewport: { width: 1920, height: 1080 } });
  const authorizations = [];
  page.on("request", request => { if (request.headers().authorization) authorizations.push(request.url()); });
  const check = observeErrors(page);
  await prepareDeck(page, `${f.base}/decks/relative/r1/deck.html`, check);
  assert.equal(await page.locator("#result").textContent(), "42");
  assert.ok((await captureSlide(page, 0, "qa", check)).length > 0);
  await page.getByRole("button", { name: "Show details" }).click();
  assert.equal(await page.getByRole("button", { name: "Details shown" }).count(), 1);
  await page.locator(".deck-stage").focus();
  await page.keyboard.press("ArrowRight");
  await page.waitForFunction(() => WebSlidesStudio.current() === 1);
  await page.getByRole("link", { name: "Open conclusion" }).click();
  await page.waitForFunction(() => WebSlidesStudio.current() === 2);
  await captureSlide(page, 2, "qa", check);
  assert.deepEqual(authorizations, [], "browser must use the audience path, never the management bypass");
  await page.close();

  const html = await f.request("/decks/relative/r1/deck.html");
  assert.equal(html.headers.get("content-security-policy"), DECK_CSP);
  for (const path of ["assets/chart.mjs", "assets/data.mjs", "assets/deck.css", "deck.pdf"]) {
    const response = await f.request(`/decks/relative/r1/${path}`);
    assert.equal(response.status, 200, path);
    assert.equal(response.headers.get("content-security-policy"), DECK_CSP);
  }
  for (const path of ["/assets/chart.mjs", "/decks/relative/r1/proof/report.json", "/decks/relative/r1/deck-manifest.json", "/decks/relative/r1/unknown.bin", "/decks/other/r1/assets/chart.mjs"]) {
    assert.equal((await f.request(path)).status, 404, path);
  }
  const before = (await f.api("decks")).json.data;
  const rejected = await f.api("decks/localfetch/publish", { release_id: "r1" });
  assert.equal(rejected.status, 409, rejected.text);
  assert.equal(rejected.json.error.code, "release_not_admitted");
  assert.deepEqual((await f.api("decks")).json.data, before);

  // Isolated pre-existing selection ONLY: current admission correctly refused
  // this release above. Seeding old policy tests serving CSP independently; it
  // is neither an admission bypass in the product nor valid new publication.
  await f.stop();
  const legacyPolicy = new PolicyStore(f.policyPath, f.libraryRoot);
  try { legacyPolicy.transaction(() => { legacyPolicy.publish("localfetch", "r1"); legacyPolicy.setPublic("localfetch", true); }); }
  finally { legacyPolicy.close(); }
  await f.start();
  const negative = await browser.newPage();
  const negativeAuth = [];
  negative.on("request", request => { if (request.headers().authorization) negativeAuth.push(request.url()); });
  const negativeCheck = observeErrors(negative);
  await assert.rejects(async () => {
    await prepareDeck(negative, `${f.base}/decks/localfetch/r1/deck.html`, negativeCheck);
    await captureSlide(negative, 0, "qa", negativeCheck);
  });
  await negative.waitForFunction(() => document.body.dataset.result === "BLOCKED");
  assert.throws(negativeCheck, /csp_connect-src/);
  assert.deepEqual(negativeAuth, []);
  assert.equal((await f.request("/decks/localfetch/r1/chart.json")).status, 404, "JSON MIME is independently not audience-readable");
  await negative.close();

  assert.equal((await f.api("decks/relative/public", { public: false })).status, 200);
  assert.equal((await f.request("/decks/relative/r1/assets/chart.mjs")).status, 401, "fresh policy also governs dependent resources");
  assert.equal((await f.api("decks/relative/public", { public: true })).status, 200);
  assert.equal((await f.request("/decks/relative/r1/")).status, 200);
  assert.ok(good.manifest.artifacts.some(row => row.path === "assets/data.mjs"));
});
