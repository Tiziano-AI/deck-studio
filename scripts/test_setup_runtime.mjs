/**
 * Runtime setup as real processes on throwaway packages: the real scripts and manifest and part of
 * the real lockfile, with local stand-ins for the installed packages, npm and the browser download.
 */
import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import {
  chmodSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync,
  realpathSync, renameSync, rmSync, symlinkSync, writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, dirname, join, resolve } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { fileURLToPath, pathToFileURL } from "node:url";
import { browserVersion, qualifiedBrowserVersion, verifyBrowserMetadata } from "../skills/deck-studio/scripts/browser_contract.mjs";
import { requireSupportedNode } from "../skills/deck-studio/scripts/runtime_check.mjs";
import { npmEntry } from "../skills/deck-studio/scripts/runtime_install.mjs";

const skill = resolve(dirname(fileURLToPath(import.meta.url)), "../skills/deck-studio");
const manifest = JSON.parse(readFileSync(join(skill, "package.json"), "utf8"));
const lockFile = ".runtime-install.sqlite";
const nested = "node_modules/cliui/node_modules/string-width"; // a real transitive package in a nested place
const extraSkill = "node_modules/playwright-core/lib/SKILL.md";
const pdfLibrary = "node_modules/pdf-lib/cjs/api.js";

// Like the real packages, entries load further files, as ES modules and as CommonJS.
const packageSources = {
  "@puppeteer/browsers": [{ type: "module", main: "main.js" }, {
    "main.js": 'export * from "./lib/browsers.js";\n',
    "lib/browsers.js": `export const Browser = { CHROME: "chrome" };
export const computeExecutablePath = ({ cacheDir, buildId }) => [cacheDir, "chrome", buildId, "chrome"].join("/");\n`,
  }],
  playwright: [{ type: "module", main: "index.js" }, { "index.js": `import { spawnSync } from "node:child_process";
import "playwright-core";
export const chromium = { async launch({ executablePath, chromiumSandbox }) {
  // As the real one does, unless it is asked for the sandbox.
  const args = ["--headless", ...(chromiumSandbox ? [] : ["--no-sandbox"])];
  const run = spawnSync(executablePath, args, { encoding: "utf8" });
  if (run.status !== 0) throw new Error("browserType.launch: " + run.stderr);
  const page = { async setContent() {}, async screenshot() {}, async goto() {}, locator: () => ({ textContent: async () => [executablePath, ...args].join(" ") }) };
  return { newPage: async () => page, async close() {} };
} };\n` }],
  "playwright-core": [{ main: "index.js" }, { "index.js": 'require("./lib/core.js");\n', "lib/core.js": "" }],
  "pdf-lib": [{ main: "index.js" }, {
    "index.js": 'module.exports = require("./cjs/api.js");\n',
    "cjs/api.js": "exports.PDFDocument = { create: async () => ({ addPage() {}, async save() {} }) };\n",
  }],
  jszip: [{ main: "index.js" }, { "index.js": "module.exports = class { file() { return this; } async generateAsync() {} };\n" }],
  pptxgenjs: [{ main: "index.js" }, { "index.js": "module.exports = class { addSlide() { return { addText() {} }; } async write() {} };\n" }],
};

/** What npm ci writes for this lockfile. */
function runtimeFiles(lock) {
  const files = { "node_modules/.package-lock.json": "{}", "node_modules/.bin/tool": "" };
  for (const [key, { version, dev, optional }] of Object.entries(lock.packages)) {
    if (!key || dev || optional) continue;
    const [fields = {}, sources = {}] = packageSources[key.split("node_modules/").at(-1)] ?? [];
    files[`${key}/package.json`] = JSON.stringify({ version, ...fields });
    for (const [path, source] of Object.entries(sources)) files[`${key}/${path}`] = source;
  }
  return files;
}

function writeFiles(root, files) {
  for (const [path, content] of Object.entries(files)) {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), content);
  }
}

const chromePath = (root) => join(root, "node_modules/playwright-core/.local-browsers/chrome", browserVersion, "chrome");
const chromeScript = ({ version = browserVersion, versionError = "", launchError = "" } = {}) => `#!/bin/sh
if [ "$1" = "--version" ]; then echo "Google Chrome for Testing ${version}"; echo "${versionError}" >&2; exit ${versionError ? 127 : 0}; fi
echo "${launchError}" >&2; exit ${launchError ? 1 : 0}
`;

/**
 * A package with a complete runtime, unless `runtime` is false or a `stray` package outdates it.
 * Its download stand-in installs a browser that behaves as `download` says; the npm stand-in reads `npm` from a file that a test can rewrite between runs.
 */
function fixture(t, { runtime = true, stray = false, chrome, download = chrome, npm = {} } = {}) {
  const parent = realpathSync(mkdtempSync(join(tmpdir(), "decks-setup-test-")));
  t.after(() => rmSync(parent, { recursive: true, force: true }));
  const root = join(parent, "skill");
  const lock = JSON.parse(readFileSync(join(skill, "package-lock.json"), "utf8"));
  const kept = ["", nested, ...[...Object.keys(manifest.dependencies), "playwright-core", "cliui"].map((name) => `node_modules/${name}`)];
  lock.packages = Object.fromEntries(Object.entries(lock.packages).filter(([key]) => kept.includes(key)));
  lock.packages["node_modules/other-platform"] = { version: "1.0.0", optional: true };
  lock.packages["node_modules/development"] = { version: "1.0.0", dev: true };
  mkdirSync(join(root, "scripts"), { recursive: true });
  for (const name of ["setup_runtime", "runtime_check", "runtime_install", "browser_runtime", "browser_contract"]) {
    copyFileSync(join(skill, `scripts/${name}.mjs`), join(root, `scripts/${name}.mjs`));
  }
  writeFiles(root, { "package.json": JSON.stringify(manifest), "package-lock.json": JSON.stringify(lock) });
  writeFileSync(join(root, "scripts/install_browser.mjs"), `import { appendFileSync, mkdirSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { computeExecutablePath } from "@puppeteer/browsers";
import { browserRoot, browserVersion } from "./browser_contract.mjs";
const browserPath = computeExecutablePath({ cacheDir: browserRoot, buildId: browserVersion });
appendFileSync(${JSON.stringify(join(parent, "downloads.log"))}, browserPath + "\\n");
mkdirSync(dirname(browserPath), { recursive: true });
writeFileSync(browserPath, ${JSON.stringify(chromeScript(download))}, { mode: 0o755 });
`);
  if (runtime) {
    writeFiles(root, runtimeFiles(lock));
    writeFiles(root, { [chromePath("")]: chromeScript(chrome) });
    chmodSync(chromePath(root), 0o755);
  }
  if (stray) writeFiles(root, { "node_modules/stray/marker": "" });
  // Complete lines only: the writer may still be at work.
  const lines = (name) => (existsSync(join(parent, name)) ? readFileSync(join(parent, name), "utf8").split("\n").slice(0, -1) : []);
  const value = {
    parent, root, lock,
    npmRuns: () => lines("npm.log").map((line) => JSON.parse(line)),
    downloads: () => lines("downloads.log"),
    signals: () => lines("signals.log"),
    /** `hold`: wait for the file "go" before writing; `stubborn`: also ignore stop signals, as its child always does. */
    setNpm: (options) => writeFileSync(join(parent, "npm.json"), JSON.stringify({ files: { ...runtimeFiles(lock), [extraSkill]: "a dependency's skill" }, omit: [], exitCode: 0, ...options })),
    leftovers: () => readdirSync(root).filter((name) => name.startsWith(".runtime-") && !name.startsWith(lockFile)),
  };
  value.setNpm(npm);
  writeFileSync(join(parent, "npm-cli.cjs"), npmStandIn);
  writeFileSync(join(parent, "driver.mjs"), driver);
  return value;
}

// Finds its root as npm does: --prefix, or the nearest directory upwards that holds a project.
const npmStandIn = `const fs = require("node:fs");
const { dirname, join } = require("node:path");
const { spawn } = require("node:child_process");
const cwd = process.cwd();
const config = JSON.parse(fs.readFileSync(join(__dirname, "npm.json"), "utf8"));
const child = config.hold && spawn(process.execPath, ["-e", 'process.on("SIGTERM", () => {}); process.on("SIGHUP", () => {}); process.on("SIGINT", () => {}); console.log("up"); setInterval(() => {}, 1000)'], { stdio: ["ignore", "pipe", "ignore"] });
if (config.stubborn) for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"]) process.on(signal, () => fs.appendFileSync(join(__dirname, "signals.log"), signal + "\\n"));
const log = () => fs.appendFileSync(join(__dirname, "npm.log"), JSON.stringify({ argv: process.argv.slice(2), cwd, pid: process.pid, child: child ? child.pid : null }) + "\\n");
if (child) child.stdout.once("data", log); else log();
const timer = setInterval(() => {
  if (config.hold && !fs.existsSync(join(__dirname, "go"))) return;
  clearInterval(timer);
  if (child) child.kill("SIGKILL");
  const prefix = process.argv.indexOf("--prefix");
  let root = prefix > 0 ? process.argv[prefix + 1] : cwd;
  if (prefix < 0) while (!fs.existsSync(join(root, "package.json")) && !fs.existsSync(join(root, "node_modules"))) root = dirname(root);
  fs.rmSync(join(root, "node_modules"), { recursive: true, force: true });
  for (const [path, content] of Object.entries(config.files)) {
    if (config.omit.includes(path)) continue;
    fs.mkdirSync(dirname(join(root, path)), { recursive: true });
    fs.writeFileSync(join(root, path), content);
  }
  process.exit(config.exitCode);
}, 25);
`;

const driver = `import { pathToFileURL } from "node:url";
const [root, npmCli, options] = process.argv.slice(2);
const { installRuntime } = await import(pathToFileURL(root + "/scripts/runtime_install.mjs"));
try { console.log(JSON.stringify(await installRuntime({ npmCli, ...JSON.parse(options) }))); }
catch (error) { console.log(JSON.stringify({ ready: false, reason: error.reason, error: error.message, signal: error.signal })); }
`;

function start(args) {
  const child = spawn(process.execPath, args, { stdio: ["ignore", "pipe", "pipe"] });
  const run = { child, stdout: "", stderr: "" };
  child.stdout.on("data", (chunk) => { run.stdout += chunk; });
  child.stderr.on("data", (chunk) => { run.stderr += chunk; });
  run.done = new Promise((settle) => child.on("close", (code, signal) => {
    let result;
    try { result = JSON.parse(run.stdout); } catch { /* killed, or --help */ }
    settle({ code, signal, result, stdout: run.stdout, stderr: run.stderr });
  }));
  return run;
}
const startInstall = ({ root, parent }, options = {}) => start([join(parent, "driver.mjs"), root, join(parent, "npm-cli.cjs"), JSON.stringify(options)]);
const install = async (value, options) => (await startInstall(value, options).done).result;
const check = async ({ root }) => (await start([join(root, "scripts/setup_runtime.mjs"), "--check"]).done).result;

async function until(probe, what) {
  for (const end = Date.now() + 30000; Date.now() < end; await sleep(25)) if (probe()) return;
  assert.fail(`timed out waiting for ${what}`);
}
const running = (pid) => { try { process.kill(pid, 0); return true; } catch { return false; } };

/** An install whose npm is running and waits for the file "go"; later runs of npm do not wait. */
async function heldInstall(t, { npm, ...options } = {}) {
  const value = fixture(t, { ...options, npm: { hold: true, ...npm } });
  const holder = startInstall(value);
  t.after(async () => {
    holder.child.kill("SIGKILL");
    await holder.done;
    // Only real pids: 0 would name this process's own group.
    for (const one of value.npmRuns().flatMap(({ pid, child }) => [pid, child]).filter((pid) => pid > 1)) try { process.kill(one, "SIGKILL"); } catch { /* gone */ }
  });
  await until(() => value.npmRuns().length === 1, "npm to start");
  const [{ pid, child }] = value.npmRuns();
  value.setNpm({});
  return { ...value, holder, npm: pid, npmChild: child, go: () => writeFileSync(join(value.parent, "go"), "") };
}

test("the Node.js floor is the one package.json declares, on each release line", () => {
  assert.equal(manifest.engines.node, "^24.24.0 || ^26.15.1");
  for (const version of ["24.24.0", "24.25.0", "26.15.1", "26.16.0"]) assert.doesNotThrow(() => requireSupportedNode(version));
  for (const version of ["22.24.0", "24.23.0", "24.24.0-rc.1", "25.0.0", "26.0.0", "26.15.0", "27.0.0"]) {
    assert.throws(() => requireSupportedNode(version), { reason: "unsupported_node" }, version);
  }
});

test("only the reviewed browser version and its unchanged official metadata are accepted", async () => {
  assert.equal(qualifiedBrowserVersion(`Google Chrome for Testing ${browserVersion}\n`), true);
  assert.equal(qualifiedBrowserVersion(`Google Chrome for Testing ${browserVersion}0`), false);
  assert.equal(qualifiedBrowserVersion(`Google Chrome ${browserVersion}`), false);
  await assert.rejects(verifyBrowserMetadata(async () => new Response("", { status: 404 })), /BROWSER_METADATA_UNAVAILABLE/);
  await assert.rejects(verifyBrowserMetadata(async () => new Response(JSON.stringify({ version: browserVersion }))), /BROWSER_METADATA_CHANGED/);
});

test("npm is found beside this Node.js, under it or on PATH, and a shell shim is passed over", (t) => {
  const base = realpathSync(mkdtempSync(join(tmpdir(), "decks-npm-layout-")));
  t.after(() => rmSync(base, { recursive: true, force: true }));
  writeFiles(base, { "a/lib/node_modules/npm/bin/npm-cli.js": "", "a/bin/node": "", "b/bin/npm": "#!/bin/sh\n", "b/bin/node": "", "b/lib/node_modules/npm/bin/npm-cli.js": "", "c/bin/node": "", "d/npm/npm-cli.js": "", "d/bin/node": "" });
  symlinkSync("../lib/node_modules/npm/bin/npm-cli.js", join(base, "a/bin/npm")); // official builds, Homebrew
  symlinkSync("../npm/npm-cli.js", join(base, "d/bin/npm")); // Debian
  const path = ["relative/bin", join(base, "absent"), join(base, "b/bin"), join(base, "d/bin")].join(delimiter);
  assert.equal(npmEntry(join(base, "a/bin/node"), path), join(base, "a/lib/node_modules/npm/bin/npm-cli.js"));
  assert.equal(npmEntry(join(base, "b/bin/node"), path), join(base, "b/lib/node_modules/npm/bin/npm-cli.js"));
  assert.equal(npmEntry(join(base, "c/bin/node"), path), join(base, "d/npm/npm-cli.js"));
  assert.throws(() => npmEntry(join(base, "c/bin/node"), ""), /Cannot find npm/);
});

describe("--check", { concurrency: 4 }, () => {
  test("reports a complete runtime ready, and a leftover of a killed install only as a note", async (t) => {
    const value = fixture(t);
    const result = await check(value);
    assert.equal(result.ready, true, result.error);
    assert.equal(result.chromium, chromePath(value.root));
    assert.equal(result.probes.sandbox, "on");
    assert.equal(result.versions["pdf-lib"], manifest.dependencies["pdf-lib"]);
    assert.equal(result.note, undefined);
    writeFiles(value.root, { ".runtime-staging-a1B2c3/previous_node_modules/marker": "" });
    const noted = await check(value);
    assert.equal(noted.ready, true);
    assert.match(noted.note, /\.runtime-staging-a1B2c3/);
    assert.deepEqual(value.leftovers(), [".runtime-staging-a1B2c3"], "a check removes nothing");
  });

  const write = (path, content) => ({ root }) => writeFiles(root, { [path]: content });
  const remove = (path) => ({ root }) => rmSync(join(root, path), { recursive: true });
  const link = (path) => ({ root, parent }) => { renameSync(join(root, path), join(parent, "elsewhere")); symlinkSync(join(parent, "elsewhere"), join(root, path)); };
  const chrome = (options) => ({ root }) => writeFileSync(chromePath(root), chromeScript(options));
  for (const [label, change, reason, error] of [
    ["no node_modules", remove("node_modules"), "runtime_missing", /node_modules/],
    ["a transitive package absent", remove(nested), "runtime_missing", /not installed: .*string-width$/],
    ["a transitive package at another version", write(`${nested}/package.json`, '{"version":"7.1.0"}'), "runtime_outdated", /string-width \(7\.1\.0, locked/],
    ["a package.json cut short", write("node_modules/cliui/package.json", '{"vers'), "runtime_outdated", /cliui \(malformed package\.json/],
    ["a package.json absent", remove("node_modules/cliui/package.json"), "runtime_outdated", /cliui \(no package\.json/],
    ["a file absent that the browser launcher loads", remove("node_modules/playwright-core/lib/core.js"), "runtime_missing", /core\.js/],
    ["an ES module absent that the browser launcher loads", remove("node_modules/@puppeteer/browsers/lib/browsers.js"), "runtime_missing", /browsers\.js/],
    ["a file absent that a library loads", remove(pdfLibrary), "runtime_missing", /pdf-lib probe failed/],
    ["a script of this package absent", remove("scripts/browser_runtime.mjs"), "package_invalid", /browser_runtime\.mjs/],
    ["a stray package", write("node_modules/stray/index.js", ""), "runtime_outdated", /not in the lockfile: node_modules\/stray$/],
    ["a stray package in a scope", write("node_modules/@puppeteer/stray/index.js", ""), "runtime_outdated", /@puppeteer\/stray$/],
    ["a stray copy that shadows a locked package", write("node_modules/playwright/node_modules/playwright-core/package.json", "{}"), "runtime_outdated", /playwright\/node_modules\/playwright-core$/],
    ["a development package", write("node_modules/development/package.json", '{"version":"1.0.0"}'), "runtime_outdated", /development$/],
    ["a dependency's SKILL.md", write(extraSkill, ""), "runtime_outdated", /1 found/],
    ["a linked node_modules", link("node_modules"), "package_invalid", /not a symlink/],
    ["a linked dependency", link("node_modules/cliui"), "package_invalid", /not a symlink: node_modules\/cliui$/],
    ["the browser absent", ({ root }) => rmSync(chromePath(root)), "runtime_missing", /is not installed/],
    ["a browser behind a link", ({ root }) => link(dirname(chromePath("")))({ root, parent: dirname(root) }), "package_invalid", /not behind a link/],
    ["another browser version", chrome({ version: "160.0.8195.18" }), "runtime_outdated", /found "Google Chrome for Testing 160\.0\.8195\.18"/],
    ["a browser that lacks a system library", chrome({ versionError: "libnss3.so: cannot open" }), "launch_failed", /exit 127.*libnss3/],
    ["a browser that stops while starting", chrome({ launchError: "libgbm.so.1: cannot open" }), "launch_failed", /libgbm/],
    ["a sandbox refused, in Chromium's words", chrome({ launchError: "FATAL:credentials.cc No usable sandbox!" }), "sandbox_refused", /No usable sandbox/],
    ["a sandbox refused, in Playwright's words", chrome({ launchError: "Chromium sandboxing failed!" }), "sandbox_refused", /sandboxing failed/],
    ["a launcher that no longer asks for the sandbox", ({ root }) => {
      const path = join(root, "scripts/browser_runtime.mjs");
      const source = readFileSync(path, "utf8");
      assert.ok(source.includes(", chromiumSandbox: true"));
      writeFileSync(path, source.replace(", chromiumSandbox: true", ""));
    }, "package_invalid", /with --no-sandbox/],
    ["a library that fails", write(pdfLibrary, 'exports.PDFDocument = { create() { throw new Error("broken"); } };'), "probe_failed", /pdf-lib probe failed: broken/],
    ["a manifest and lockfile that disagree", write("package.json", JSON.stringify({ ...manifest, version: "0.0.0" })), "package_invalid", /disagree/],
  ]) {
    test(`names ${label}`, async (t) => {
      const value = fixture(t);
      change(value);
      const result = await check(value);
      assert.equal(result.reason, reason, result.error);
      assert.match(result.error, error);
      assert.ok(result.next);
    });
  }

  test("does not take an unreadable dependency for a missing one", { skip: process.getuid?.() === 0 && "root reads everything" }, async (t) => {
    const value = fixture(t);
    chmodSync(join(value.root, "node_modules/cliui"), 0o000);
    const result = await check(value);
    chmodSync(join(value.root, "node_modules/cliui"), 0o755); // so that the fixture can be removed
    assert.equal(result.reason, "package_invalid", result.error);
  });

  test("does not borrow a package from a parent directory", async (t) => {
    const value = fixture(t);
    writeFiles(value.parent, runtimeFiles(value.lock));
    rmSync(join(value.root, "node_modules/pdf-lib/index.js"));
    assert.equal((await check(value)).reason, "runtime_missing");
  });
});

describe("--install", { concurrency: 4 }, () => {
  test("several at once download one runtime and all end ready", async (t) => {
    const value = fixture(t, { runtime: false });
    const results = await Promise.all(Array.from({ length: 5 }, () => install(value)));
    for (const result of results) assert.equal(result.ready, true, result.error);
    assert.equal(results.filter(({ reinstalled }) => reinstalled).length, 1);
    assert.equal(value.npmRuns().length, 1);
    assert.equal(value.downloads().length, 1);
    assert.equal(existsSync(join(value.root, extraSkill)), false, "a dependency's skill was left in place");
    assert.deepEqual(value.leftovers(), []);
    assert.equal(readFileSync(join(value.root, lockFile), "utf8"), "", "the lock file ships empty, so it must stay so");
  });

  test("a waiting install takes over from one killed outright, and the orphaned npm cannot reach the new runtime", async (t) => {
    const value = await heldInstall(t, { runtime: false });
    const successor = startInstall(value);
    await until(() => successor.stderr.includes("Waiting for another runtime install"), "the second install to wait");
    value.holder.child.kill("SIGKILL");
    const { result } = await successor.done;
    assert.equal(result.ready, true, result.error);
    assert.equal(result.reinstalled, true);
    // The first npm still runs, in a directory that the successor has removed.
    assert.equal(running(value.npm), true);
    assert.equal(existsSync(value.npmRuns()[0].cwd), false);
    writeFiles(value.root, { "node_modules/.bin/successor": "" });
    value.go();
    await until(() => !running(value.npm), "the orphaned npm to end");
    assert.equal(existsSync(join(value.root, "node_modules/.bin/successor")), true, "the orphan replaced the new runtime");
    // What the orphan wrote is removed by the next install, which has nothing else to do.
    assert.equal(value.leftovers().length, 1);
    const next = await install(value);
    assert.equal(next.ready, true, next.error);
    assert.equal(next.reinstalled, false);
    assert.deepEqual(value.leftovers(), []);
  });

  test("a waiting install gives up at its limit or when interrupted, and leaves the running one alone", async (t) => {
    const value = await heldInstall(t, { runtime: false });
    const impatient = await install(value, { waitMs: 100 });
    assert.equal(impatient.reason, "install_failed");
    assert.match(impatient.error, /Another runtime install still holds .*rerun --install after it finishes/);
    const waiting = startInstall(value);
    await until(() => waiting.stderr.includes("Waiting for"), "the third install to wait");
    waiting.child.kill("SIGINT");
    assert.equal((await waiting.done).result.signal, "SIGINT");
    value.go();
    const { result } = await value.holder.done;
    assert.equal(result.ready, true, result.error);
    assert.equal(value.npmRuns().length, 1);
  });

  test("a lock that cannot be taken for another reason is reported at once", async (t) => {
    for (const [breakLock, error] of [
      [(path) => mkdirSync(path), /EISDIR/],
      [(path) => writeFileSync(path, "not a database".repeat(100)), /Cannot lock .*file is not a database/],
    ]) {
      const value = fixture(t, { runtime: false });
      breakLock(join(value.root, lockFile));
      const result = await install(value);
      assert.equal(result.reason, "install_failed");
      assert.match(result.error, error);
      assert.deepEqual(value.npmRuns(), []);
    }
  });

  for (const [signal, stubborn] of [["SIGINT", false], ["SIGHUP", false], ["SIGTERM", true]]) {
    test(`${signal} ends ${stubborn ? "even an npm that ignores it" : "npm and what npm started"}, and the old runtime stays`, async (t) => {
      const value = await heldInstall(t, { npm: { stubborn }, stray: true });
      value.holder.child.kill(signal);
      const { result } = await value.holder.done;
      assert.equal(result.reason, "install_failed");
      assert.equal(result.signal, signal);
      // It could have ended by itself: a check closes its browser when it is asked to stop, not when it is killed.
      if (stubborn) assert.deepEqual(value.signals(), [signal]);
      await until(() => !running(value.npm) && !running(value.npmChild), "npm and its child to end");
      assert.deepEqual(value.leftovers(), []);
      assert.equal(existsSync(join(value.root, "node_modules/stray/marker")), true);
      const next = await install(value);
      assert.equal(next.ready, true, next.error);
    });
  }

  test("stops without touching a package that replaced this one meanwhile", async (t) => {
    const value = await heldInstall(t, { runtime: false });
    renameSync(value.root, join(value.parent, "removed"));
    writeFiles(value.root, { "package.json": "{}", "node_modules/marker": "the new version's own" });
    value.go();
    const { result } = await value.holder.done;
    assert.equal(result.reason, "install_failed");
    assert.match(result.error, /was replaced during this install/);
    assert.deepEqual(readdirSync(join(value.root, "node_modules")), ["marker"]);
    assert.deepEqual(value.leftovers(), []);
  });

  test("a runtime that arrives incomplete is not installed, and the old one stays", async (t) => {
    for (const [options, error] of [
      [{ npm: { exitCode: 3 } }, /npm ci failed \(exit 3\)/],
      [{ npm: { omit: ["node_modules/playwright-core/lib/core.js"] } }, /was not installed \(runtime_missing: .*core\.js/],
      [{ download: { version: "160.0.8195.18" } }, /was not installed \(runtime_outdated: .*160\.0\.8195\.18/],
    ]) {
      const value = fixture(t, { ...options, stray: true });
      const result = await install(value);
      assert.equal(result.reason, "install_failed");
      assert.match(result.error, error);
      assert.equal(existsSync(join(value.root, "node_modules/stray/marker")), true);
      assert.deepEqual(value.leftovers(), []);
    }
  });

  test("a new browser that this host cannot run is installed once, and later installs only say why", async (t) => {
    const value = fixture(t, { runtime: false, download: { launchError: "libgbm.so.1: cannot open" } });
    for (const reinstalled of [true, false]) {
      const result = await install(value);
      assert.equal(result.reason, "launch_failed");
      assert.match(result.error, /libgbm/);
      assert.equal(result.reinstalled, reinstalled);
    }
    assert.equal(value.downloads().length, 1);
  });

  test("damaged files are replaced only by --rebuild, and a refused sandbox by neither", async (t) => {
    const value = fixture(t);
    writeFiles(value.root, { [pdfLibrary]: 'throw new Error("damaged");' });
    const unchanged = await install(value);
    assert.equal(unchanged.reason, "probe_failed");
    assert.equal(unchanged.reinstalled, false);
    const rebuilt = await install(value, { rebuild: true });
    assert.equal(rebuilt.ready, true, rebuilt.error);
    assert.equal((await install(value, { rebuild: true })).reinstalled, true, "a runtime that reads as ready can be damaged too");
    writeFileSync(chromePath(value.root), chromeScript({ launchError: "No usable sandbox!" }));
    for (const rebuild of [false, true]) {
      const refused = await install(value, { rebuild });
      assert.equal(refused.reason, "sandbox_refused");
      assert.equal(refused.reinstalled, false);
    }
    assert.equal(value.npmRuns().length, 2);
  });

  test("refuses an unsupported Node.js or a linked node_modules before it changes anything", async (t) => {
    const value = fixture(t, { runtime: false });
    const old = "data:text/javascript,Object.defineProperty(process.versions,'node',{value:'26.14.0'})";
    const { code, result } = await start(["--import", old, join(value.root, "scripts/setup_runtime.mjs"), "--install"]).done;
    assert.deepEqual([code, result.reason], [1, "unsupported_node"]);
    writeFiles(value.parent, { "foreign/keep": "" });
    symlinkSync(join(value.parent, "foreign"), join(value.root, "node_modules"));
    assert.match((await install(value)).error, /not a symlink/);
    assert.equal(existsSync(join(value.parent, "foreign/keep")), true);
    assert.equal(existsSync(join(value.root, lockFile)), false);
  });

  test("the previous runtime comes back when the new one cannot be moved into place", async (t) => {
    const { root } = fixture(t);
    const { swapRuntime } = await import(pathToFileURL(join(root, "scripts/runtime_install.mjs")));
    const staging = join(root, ".runtime-staging-empty1");
    mkdirSync(staging); // holds no new runtime, so the second rename fails
    assert.throws(() => swapRuntime(staging), /previous one is unchanged/);
    assert.equal(existsSync(chromePath(root)), true);
  });

  test("the recursive delete takes only a staging directory directly inside the package", async (t) => {
    const { root, parent } = fixture(t);
    const { removeStaging } = await import(pathToFileURL(join(root, "scripts/runtime_install.mjs")));
    writeFiles(parent, { ".runtime-staging-outside/keep": "", "skill/sub/.runtime-staging-deep/keep": "", "skill/.runtime-staging-own1/remove": "" });
    symlinkSync(join(parent, ".runtime-staging-outside"), join(root, ".runtime-staging-link"));
    for (const path of ["", ".", "/", root, join(root, "node_modules"), ".runtime-staging-own1", `${root}/.runtime-staging-link`, `${root}/.runtime-staging-link/`,
      `${root}/../.runtime-staging-outside`, join(parent, ".runtime-staging-outside"), join(root, "sub/.runtime-staging-deep")]) removeStaging(path);
    for (const path of [".runtime-staging-outside/keep", "skill/sub/.runtime-staging-deep/keep", "skill/.runtime-staging-own1/remove", "skill/node_modules"]) {
      assert.equal(existsSync(join(parent, path)), true, path);
    }
    removeStaging(join(root, ".runtime-staging-own1"));
    assert.equal(existsSync(join(root, ".runtime-staging-own1")), false);
  });
});

test("the command line explains itself, refuses other arguments and runs through a link", async (t) => {
  const { root, parent } = fixture(t);
  symlinkSync(join(root, "scripts/setup_runtime.mjs"), join(parent, "linked.mjs"));
  const help = await start([join(parent, "linked.mjs"), "--help"]).done;
  assert.equal(help.code, 0);
  for (const word of ["--check", "--install", "--rebuild", "runtime_missing", "sandbox_refused", "install_failed"]) assert.ok(help.stdout.includes(word), word);
  for (const args of [[], ["--apply"], ["--install", "--rebuild"]]) {
    const { code, result } = await start([join(parent, "linked.mjs"), ...args]).done;
    assert.deepEqual([code, result.reason], [1, "usage_error"]);
  }
});
