/**
 * Runtime setup as an agent runs it, on throwaway packages: the real command, scripts and manifest and
 * part of the real lockfile, with local stand-ins for the installed packages, npm and the browser download.
 */
import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import {
  chmodSync, copyFileSync, cpSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, readdirSync,
  realpathSync, renameSync, rmSync, symlinkSync, writeFileSync,
} from "node:fs";
import { constants, tmpdir } from "node:os";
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
const marker = ".made-by-setup_runtime";
const inode = (path) => lstatSync(path, { bigint: true }).ino;
/** What an install writes into its own staging directory; the inodes of others make it a copy's. */
const mark = (path, { root = dirname(path), own = path } = {}) => writeFileSync(join(path, marker), `Made by setup_runtime.mjs in package inode ${inode(root)} as directory inode ${inode(own)}\n`);
const limit = 60000; // for one command and for one test: a fault must fail, not hang

// Like the real packages, entries load further files, as ES modules and as CommonJS.
const packageSources = {
  "@puppeteer/browsers": [{ type: "module", main: "main.js" }, {
    "main.js": 'export * from "./lib/browsers.js";\n',
    "lib/browsers.js": `import { appendFileSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
export const Browser = { CHROME: "chrome" };
export const computeExecutablePath = ({ browser, buildId, cacheDir }) => [cacheDir, browser, buildId, "chrome"].join("/");
export async function install(options) {
  const parent = process.env.DECKS_TEST_PARENT, path = computeExecutablePath(options);
  const { script, mode, directory } = JSON.parse(readFileSync(parent + "/download.json", "utf8"));
  appendFileSync(parent + "/downloads.log", path + "\\n");
  mkdirSync(directory ? path : dirname(path), { recursive: true });
  if (script) writeFileSync(path, script, { mode });
}\n`,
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
// Records its starts beside itself, so that the record moves with it.
const chromeStarts = (root) => readFileSync(`${chromePath(root)}.log`, "utf8").split("\n").slice(0, -1);
const oneStart = ["--version", "--headless"];
/** `wait`: once started, run until the file "go" appears. */
const chromeScript = ({ version = `Google Chrome for Testing ${browserVersion}`, versionError = "", versionExit = versionError ? 127 : 0, launchError = "", wait = false } = {}) => `#!/bin/sh
echo "$1" >> "$0.log"
if [ "$1" = "--version" ]; then echo "${version}"; echo "${versionError}" >&2; exit ${versionExit}; fi
${wait ? 'while [ -d "$DECKS_TEST_PARENT" ] && [ ! -e "$DECKS_TEST_PARENT/go" ]; do /bin/sleep 0.05; done' : ""}
echo "${launchError}" >&2; exit ${launchError ? 1 : 0}
`;

/**
 * A package with a complete runtime, unless `runtime` is false or a `stray` package outdates it.
 * Its download stand-in installs a browser that behaves as `download` says, or none for false; the
 * official metadata are replaced by a word. The npm stand-in is the one on PATH, and reads `npm` from
 * a file that a test can rewrite between runs.
 */
function fixture(t, { runtime = true, stray = false, chrome, download = chrome ?? {}, metadata = "offline", npm = {} } = {}) {
  const parent = realpathSync(mkdtempSync(join(tmpdir(), "decks-setup-test-")));
  t.after(() => rmSync(parent, { recursive: true, force: true }));
  const root = join(parent, "skill");
  const lock = JSON.parse(readFileSync(join(skill, "package-lock.json"), "utf8"));
  const kept = ["", nested, ...[...Object.keys(manifest.dependencies), "playwright-core", "cliui"].map((name) => `node_modules/${name}`)];
  lock.packages = Object.fromEntries(Object.entries(lock.packages).filter(([key]) => kept.includes(key)));
  lock.packages["node_modules/other-platform"] = { version: "1.0.0", optional: true };
  lock.packages["node_modules/development"] = { version: "1.0.0", dev: true };
  mkdirSync(join(root, "scripts"), { recursive: true });
  for (const name of ["setup_runtime", "runtime_check", "runtime_install", "install_browser", "browser_runtime", "browser_contract"]) {
    copyFileSync(join(skill, `scripts/${name}.mjs`), join(root, `scripts/${name}.mjs`));
  }
  writeFiles(root, { "package.json": JSON.stringify(manifest), "package-lock.json": JSON.stringify(lock) });
  const contract = readFileSync(join(root, "scripts/browser_contract.mjs"), "utf8");
  const offline = contract.replace(/(browserMetadata = )".*"/, `$1"data:,${metadata}"`).replace(/(browserMetadataSha256 = )".*"/, `$1"${createHash("sha256").update("offline").digest("hex")}"`);
  assert.equal(offline.split("\n").filter((line, index) => line !== contract.split("\n")[index]).length, 2);
  writeFiles(root, { "scripts/browser_contract.mjs": offline });
  writeFiles(parent, { "download.json": JSON.stringify({ script: download && !download.directory && chromeScript(download), mode: download.mode ?? 0o755, directory: download.directory }) });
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
    /**
     * `changed`: other contents, or undefined for a file left out; `linked`: node_modules is a link to a directory elsewhere;
     * `hold`: wait for the file "go" before writing, or for "written" after it; `stubborn`: also ignore stop signals, as its child always does.
     */
    setNpm: ({ changed, ...options }) => writeFileSync(join(parent, "npm.json"), JSON.stringify({ files: { ...runtimeFiles(lock), [extraSkill]: "a dependency's skill", ...changed }, exitCode: 0, ...options })),
    leftovers: () => readdirSync(root).filter((name) => name.startsWith(".runtime-") && !name.startsWith(lockFile)),
  };
  value.setNpm(npm);
  writeFileSync(join(parent, "npm-cli.cjs"), npmStandIn);
  for (const directory of ["path", "bin"]) mkdirSync(join(parent, directory));
  symlinkSync("../npm-cli.cjs", join(parent, "path/npm"));
  symlinkSync(process.execPath, join(parent, "bin/node"));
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
function write() {
  const prefix = process.argv.indexOf("--prefix");
  let root = prefix > 0 ? process.argv[prefix + 1] : cwd;
  if (prefix < 0) while (!fs.existsSync(join(root, "package.json")) && !fs.existsSync(join(root, "node_modules"))) root = dirname(root);
  fs.rmSync(join(root, "node_modules"), { recursive: true, force: true });
  if (config.linked) {
    fs.symlinkSync(join(__dirname, "elsewhere/node_modules"), join(root, "node_modules"));
    root = join(__dirname, "elsewhere");
  }
  for (const [path, content] of Object.entries(config.files)) {
    fs.mkdirSync(dirname(join(root, path)), { recursive: true });
    fs.writeFileSync(join(root, path), content);
  }
}
if (config.hold === "written") write();
if (child) child.stdout.once("data", log); else log();
const timer = setInterval(() => {
  if (config.hold && !fs.existsSync(join(__dirname, "go"))) return;
  clearInterval(timer);
  if (child) child.kill("SIGKILL");
  if (config.hold !== "written") write();
  process.exit(config.exitCode);
}, 25);
`;

function start(args, env = process.env) {
  const child = spawn(process.execPath, args, { env, timeout: limit, killSignal: "SIGKILL", stdio: ["ignore", "pipe", "pipe"] });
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
/** Runs first in the command's own process, not in those it starts. */
const preload = (source) => ["--import", `data:text/javascript,${encodeURIComponent(source)}`];
/** `fault` runs before each such call of the command, with the same paths. */
const before = (call, fault) => preload(`import fs from "node:fs"; import { syncBuiltinESMExports } from "node:module";
const real = fs.${call}; fs.${call} = (...values) => { (${fault})(...values); return real(...values); }; syncBuiltinESMExports();`);
const kill = 'process.kill(process.pid, "SIGKILL")';
const killAtRename = (side, end) => before("renameSync", `(from, to) => { if (${side}.endsWith("${end}")) ${kill}; }`);
const refuseRename = 'throw Object.assign(new Error("EACCES: refused, rename " + from), { code: "EACCES" })';
/** The command, on a Node.js that has no npm of its own beside it. */
const startSetup = ({ root, parent }, mode, preloads = []) => start([
  ...preload(`process.execPath = ${JSON.stringify(join(parent, "bin/node"))};`), ...preloads, join(root, "scripts/setup_runtime.mjs"), mode,
], { ...process.env, PATH: join(parent, "path"), DECKS_TEST_PARENT: parent });
const run = async (value, mode, preloads) => (await startSetup(value, mode, preloads).done).result;
const install = (value, preloads) => run(value, "--install", preloads);
const rebuild = (value, preloads) => run(value, "--rebuild", preloads);
const check = (value) => run(value, "--check");

async function until(probe, what) {
  for (const end = Date.now() + 30000; Date.now() < end; await sleep(25)) if (probe()) return;
  assert.fail(`timed out waiting for ${what}`);
}
const running = (pid) => { try { process.kill(pid, 0); return true; } catch { return false; } };

/** An install whose npm is running and waits for the file "go"; later runs of npm do not wait. */
async function heldInstall(t, { npm, ...options } = {}) {
  const value = fixture(t, { ...options, npm: { hold: true, ...npm } });
  const holder = startSetup(value, "--install");
  const held = [];
  t.after(async () => {
    holder.child.kill("SIGKILL");
    // Before waiting for the holder's output to close, which an npm that outlived it keeps open.
    for (const one of held) try { process.kill(one, "SIGKILL"); } catch { /* gone */ }
    await holder.done;
  });
  await until(() => value.npmRuns().length === 1 || holder.child.exitCode !== null, "npm to start");
  assert.equal(value.npmRuns().length, 1, `the install ended without npm: ${holder.stdout}`);
  const [{ pid, child }] = value.npmRuns();
  held.push(pid, child);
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

describe("--check", { concurrency: 4, timeout: limit }, () => {
  test("reports a complete runtime ready, and a leftover of a killed install only as a note", async (t) => {
    const value = fixture(t);
    const result = await check(value);
    assert.equal(result.ready, true, result.error);
    assert.equal(result.chromium, chromePath(value.root));
    assert.equal(result.probes.sandbox, "on");
    assert.equal(result.versions["pdf-lib"], manifest.dependencies["pdf-lib"]);
    assert.equal(result.note, undefined);
    assert.deepEqual(chromeStarts(value.root), oneStart);
    const [own, other] = [".runtime-staging-a1B2c3", ".runtime-staging-backup"].map((name) => join(value.root, name));
    for (const path of [own, other]) mkdirSync(path);
    mark(own);
    const noted = await check(value);
    assert.equal(noted.ready, true);
    assert.equal(noted.note, `An install is running or was killed; the next --install removes what it left: ${own}. Not made by an install of this package, so every install leaves it for you to decide: ${other}.`);
    assert.deepEqual(value.leftovers(), [".runtime-staging-a1B2c3", ".runtime-staging-backup"], "a check removes nothing");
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
    ["a browser that is a directory", ({ root }) => { rmSync(chromePath(root)); mkdirSync(chromePath(root)); }, "launch_failed", /is not a file/],
    ["a browser that this user cannot run", ({ root }) => chmodSync(chromePath(root), 0o644), "launch_failed", /EACCES/],
    ["another browser version", chrome({ version: "Google Chrome for Testing 160.0.8195.18" }), "runtime_outdated", /found "Google Chrome for Testing 160\.0\.8195\.18"/],
    ["a browser that lacks a system library", chrome({ versionError: "libnss3.so: cannot open" }), "launch_failed", /exit 127.*libnss3/],
    ["a browser that stops while starting", chrome({ launchError: "libgbm.so.1: cannot open" }), "launch_failed", /libgbm/],
    ["a sandbox refused, in Chromium's words", chrome({ launchError: "FATAL:credentials.cc No usable sandbox!" }), "sandbox_refused", /No usable sandbox/],
    ["a sandbox refused before the version is printed", chrome({ versionError: "FATAL:zygote_host_impl_linux.cc No usable sandbox!" }), "sandbox_refused", /No usable sandbox/],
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
      assert.doesNotMatch(result.error, /--(install|rebuild|check)\b/, "the next step is named once, in `next`");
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

describe("--install and --rebuild", { concurrency: 4, timeout: limit }, () => {
  test("several at once download one runtime and all end ready", async (t) => {
    const value = fixture(t, { runtime: false });
    const results = await Promise.all(Array.from({ length: 5 }, () => install(value)));
    for (const result of results) assert.deepEqual([result.ready, result.note], [true, undefined], result.error);
    assert.equal(results.filter(({ reinstalled }) => reinstalled).length, 1);
    assert.equal(value.npmRuns().length, 1);
    assert.equal(value.downloads().length, 1);
    assert.deepEqual(value.npmRuns()[0].argv, ["ci", "--prefix", value.npmRuns()[0].cwd, "--ignore-scripts", "--omit=dev", "--no-audit", "--no-fund"]);
    assert.equal(chromeStarts(value.root).length, 5 * oneStart.length, "one start for each command");
    assert.equal(existsSync(join(value.root, extraSkill)), false, "a dependency's skill was left in place");
    assert.deepEqual(value.leftovers(), []);
    assert.equal(readFileSync(join(value.root, lockFile), "utf8"), "", "the lock file ships empty, so it must stay so");
  });

  test("a waiting install takes over from one killed outright, and the orphaned npm cannot reach the new runtime", async (t) => {
    const value = await heldInstall(t, { runtime: false });
    const successor = startSetup(value, "--install");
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
    // What the orphan wrote again carries no marker, so it is only named.
    const [rest] = value.leftovers();
    const next = await install(value);
    assert.deepEqual([next.ready, next.reinstalled], [true, false], next.error);
    assert.ok(next.note.includes(rest), next.note);
  });

  test("a waiting install gives up at its limit or when interrupted, and leaves the running one alone", async (t) => {
    const value = await heldInstall(t, { runtime: false });
    // Only a call can shorten the wait.
    const { result: impatient } = await start(["--input-type=module", "-e", `const { installRuntime } = await import(${JSON.stringify(pathToFileURL(join(value.root, "scripts/runtime_install.mjs")).href)});
      await installRuntime({ waitMs: 100 }).catch(({ reason, message, next }) => console.log(JSON.stringify({ reason, message, next })));`]).done;
    assert.equal(impatient.reason, "install_failed");
    assert.match(impatient.message, /Another runtime install still holds /);
    assert.match(impatient.next, /once that install has finished/);
    const waiting = startSetup(value, "--install");
    await until(() => waiting.stderr.includes("Waiting for"), "the third install to wait");
    waiting.child.kill("SIGINT");
    assert.equal((await waiting.done).code, 128 + constants.signals.SIGINT);
    value.go();
    const { result } = await value.holder.done;
    assert.equal(result.ready, true, result.error);
    assert.equal(value.npmRuns().length, 1);
  });

  test("a lock that cannot be taken for another reason is reported at once", async (t) => {
    for (const [breakLock, error] of [
      [(path) => mkdirSync(path), /must be a file of this package/],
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

  test("a lock that is a link is refused before anything is opened through it", async (t) => {
    const value = fixture(t);
    writeFiles(value.parent, { "elsewhere/other": "", "elsewhere/other-journal": "keep" });
    for (const target of ["other", "absent"]) {
      symlinkSync(join(value.parent, "elsewhere", target), join(value.root, lockFile));
      const result = await install(value);
      assert.equal(result.reason, "install_failed");
      assert.match(result.error, /not a link/);
      rmSync(join(value.root, lockFile));
    }
    assert.deepEqual(readdirSync(join(value.parent, "elsewhere")), ["other", "other-journal"]);
  });

  for (const [signal, stubborn] of [["SIGINT", false], ["SIGHUP", false], ["SIGTERM", true]]) {
    test(`${signal} ends ${stubborn ? "even an npm that ignores it" : "npm and what npm started"}, and the old runtime stays`, async (t) => {
      const value = await heldInstall(t, { npm: { stubborn }, stray: true });
      value.holder.child.kill(signal);
      const { code, result } = await value.holder.done;
      assert.equal(result.reason, "install_failed");
      assert.equal(code, 128 + constants.signals[signal]);
      // It could have ended by itself: a check closes its browser when it is asked to stop, not when it is killed.
      if (stubborn) assert.deepEqual(value.signals(), [signal]);
      await until(() => !running(value.npm) && !running(value.npmChild), "npm and its child to end");
      assert.deepEqual(value.leftovers(), []);
      assert.equal(existsSync(join(value.root, "node_modules/stray/marker")), true);
      const next = await install(value);
      assert.equal(next.ready, true, next.error);
    });
  }

  for (const what of ["a copy of the package", "a copy of the staging directory", "a link to the staging directory"]) {
    test(`changes nothing once ${what} lies in its place`, async (t) => {
      const value = await heldInstall(t, { stray: true, npm: { hold: "written" } });
      const [{ cwd: staging }] = value.npmRuns();
      const removed = join(value.parent, "removed");
      const place = what === "a copy of the package" ? value.root : staging;
      renameSync(place, removed);
      if (what.startsWith("a link")) symlinkSync(removed, place); else cpSync(removed, place, { recursive: true });
      value.go();
      const { result } = await value.holder.done;
      assert.equal(result.reason, "install_failed");
      assert.match(result.error, /was replaced meanwhile/);
      assert.match(result.next, /Run --check/);
      assert.equal(existsSync(join(staging, extraSkill)), true, "pruned in the replacement");
      assert.equal(existsSync(join(staging, marker)), true);
      assert.equal(existsSync(join(value.root, "node_modules/stray/marker")), true);
      assert.deepEqual(value.downloads(), []);
    });
  }

  test("a cleanup stops once a copy lies in the place of its directory, and keeps what came late", async (t) => {
    const value = fixture(t);
    const replaced = await rebuild(value, before("rmSync", `(path) => {
      const own = /^.*staging-\\w+(?=.[^/]+$)/.exec(path)?.[0];
      if (!own || globalThis.replaced) return;
      globalThis.replaced = true;
      fs.renameSync(own, ${JSON.stringify(join(value.parent, "removed"))});
      fs.cpSync(${JSON.stringify(join(value.parent, "removed"))}, own, { recursive: true });
    }`));
    assert.equal(replaced.ready, true, replaced.error);
    const [copy] = value.leftovers();
    assert.equal(readdirSync(join(value.root, copy)).length, 4, "only the deletion that was already under way");
    const late = await rebuild(value, before("rmdirSync", '(path) => fs.writeFileSync(path + "/late", "")'));
    assert.equal(late.ready, true, late.error);
    assert.deepEqual(value.leftovers().filter((name) => name !== copy).map((name) => readdirSync(join(value.root, name))), [["late"]]);
  });

  for (const [label, options, error] of [
    ["npm failed", { npm: { exitCode: 3 } }, /npm ci failed \(exit 3\)/],
    ["lacks a file", { npm: { changed: { "node_modules/playwright-core/lib/core.js": undefined } } }, /was not installed \(runtime_missing: .*core\.js/],
    ["has a broken library", { npm: { changed: { [pdfLibrary]: 'throw new Error("broken");' } } }, /was not installed \(probe_failed: pdf-lib .*broken/],
    ["would come from changed metadata", { metadata: "changed" }, /download failed \(exit 1\)/],
    ["lacks the browser", { download: false }, /was not installed \(runtime_missing: .*Chrome for Testing/],
    ["has a directory for a browser", { download: { directory: true } }, /was not installed \(launch_failed: .*is not a file/],
    ["has a browser that cannot be run", { download: { mode: 0o644 } }, /was not installed \(launch_failed: .*EACCES/],
    ["is a link", { npm: { linked: true } }, /not a symlink/],
  ]) {
    test(`a new runtime that ${label} is not installed, and the working one stays`, async (t) => {
      const value = fixture(t, options);
      const result = await rebuild(value);
      assert.equal(result.reason, "install_failed", result.error);
      assert.match(result.error, error);
      assert.deepEqual(value.leftovers(), []);
      if (options.npm?.linked) assert.equal(existsSync(join(value.parent, "elsewhere", extraSkill)), true, "deleted through the link");
      assert.equal((await check(value)).ready, true);
    });
  }

  // Node.js finds what the new runtime lacks in the old one beside it, until that one is gone.
  const borrows = { changed: { [pdfLibrary]: `require("cliui/old.js");\n${packageSources["pdf-lib"][1]["cjs/api.js"]}` } };
  for (const [label, options, error] of [
    ["borrowed a file from it", { npm: borrows }, /runtime_missing: .*cliui\/old\.js/],
    ["has a browser that does not start", { download: { launchError: "libgbm.so.1: cannot open" } }, /launch_failed: .*libgbm/],
    ["has another browser version", { download: { version: "Google Chrome for Testing 160.0.8195.18" } }, /runtime_outdated: .*160\.0\.8195\.18/],
  ]) {
    test(`a ready runtime comes back when its replacement ${label}`, async (t) => {
      const value = fixture(t, options);
      writeFiles(value.root, { "node_modules/cliui/old.js": "" });
      const result = await rebuild(value);
      assert.equal(result.reason, "install_failed", result.error);
      assert.match(result.error, /in place, so the previous one is back/);
      assert.match(result.error, error);
      assert.equal(existsSync(join(value.root, "node_modules/cliui/old.js")), true);
      assert.deepEqual(chromeStarts(value.root), oneStart, "no second start to put it back");
      assert.deepEqual(value.leftovers(), []);
      assert.equal((await check(value)).ready, true);
    });
  }

  test("a new browser whose sandbox is refused stays, as the previous one would be refused too", async (t) => {
    const value = fixture(t, { download: { launchError: "No usable sandbox!" } });
    const result = await rebuild(value);
    assert.deepEqual([result.reason, result.reinstalled], ["sandbox_refused", true], result.error);
    assert.deepEqual(chromeStarts(value.root), oneStart);
    assert.deepEqual(value.leftovers(), []);
  });

  test("a new browser that this host cannot run starts once, in place, and later installs only say why", async (t) => {
    const [broken, refused] = ["libgbm.so.1: cannot open", "No usable sandbox!"].map((launchError) => ({ launchError }));
    for (const [options, reason, afresh, later] of [
      [{ runtime: false, download: broken }, "launch_failed", /--rebuild would not help/, /--rebuild replaces/],
      [{ stray: true, download: broken }, "launch_failed", /--rebuild would not help/, /--rebuild replaces/],
      [{ runtime: false, download: refused }, "sandbox_refused", /host administrator/, /host administrator/],
    ]) {
      const value = fixture(t, options);
      const first = await install(value);
      assert.deepEqual([first.reason, first.reinstalled], [reason, true], first.error);
      assert.match(first.next, afresh);
      assert.deepEqual(chromeStarts(value.root), oneStart);
      const second = await install(value);
      assert.deepEqual([second.reason, second.reinstalled], [reason, false], second.error);
      assert.match(second.next, later);
      assert.equal(value.downloads().length, 1);
    }
  });

  test("a new browser of another version is an install that failed, never a reason for the next one", async (t) => {
    const result = await install(fixture(t, { runtime: false, download: { version: "Google Chrome for Testing 160.0.8195.18" } }));
    assert.equal(result.reason, "install_failed");
    assert.match(result.error, /failed its check in place \(runtime_outdated: .*160\.0\.8195\.18/);
  });

  test("--rebuild replaces a runtime that is ready or fails to run, which --install leaves alone", async (t) => {
    const value = fixture(t);
    for (const [damage, reason] of [
      [() => {}, undefined],
      [() => writeFiles(value.root, { [pdfLibrary]: 'throw new Error("damaged");' }), "probe_failed"],
      [() => writeFileSync(chromePath(value.root), chromeScript({ launchError: "damaged" })), "launch_failed"],
    ]) {
      damage();
      const unchanged = await install(value);
      assert.deepEqual([unchanged.reason, unchanged.reinstalled], [reason, false], unchanged.error);
      const rebuilt = await rebuild(value);
      assert.deepEqual([rebuilt.ready, rebuilt.reinstalled], [true, true], rebuilt.error);
      assert.deepEqual(chromeStarts(value.root), oneStart);
    }
    assert.equal(value.npmRuns().length, 3);
  });

  test("--rebuild also installs a runtime that is missing or outdated", async (t) => {
    for (const options of [{ runtime: false }, { stray: true }]) {
      const result = await rebuild(fixture(t, options));
      assert.deepEqual([result.ready, result.reinstalled], [true, true], result.error);
    }
  });

  test("--rebuild changes nothing where a new runtime cannot help", async (t) => {
    const refusal = "No usable sandbox!";
    const chrome = (options) => ({ root }) => writeFileSync(chromePath(root), chromeScript(options));
    for (const [damage, reason, starts] of [
      [chrome({ launchError: refusal }), "sandbox_refused", oneStart],
      [chrome({ versionError: refusal }), "sandbox_refused", ["--version"]],
      [chrome({ versionError: refusal, versionExit: 0 }), "sandbox_refused", ["--version"]],
      [chrome({ version: refusal, versionExit: 1 }), "sandbox_refused", ["--version"]],
      [chrome({ version: refusal }), "sandbox_refused", ["--version"]],
      [({ root, parent }) => { renameSync(join(root, "node_modules/cliui"), join(parent, "cliui")); symlinkSync(join(parent, "cliui"), join(root, "node_modules/cliui")); }, "package_invalid"],
    ]) {
      const value = fixture(t);
      damage(value);
      const result = await rebuild(value);
      assert.deepEqual([result.reason, result.reinstalled], [reason, false], result.error);
      if (starts) assert.deepEqual(chromeStarts(value.root), starts);
      assert.deepEqual(value.npmRuns(), []);
    }
  });

  /** With no new runtime to be had, the next install finds the old one. */
  async function assertOldRuntimeBack(value) {
    value.setNpm({ exitCode: 3 });
    const result = await install(value);
    assert.deepEqual([result.ready, result.reinstalled], [true, false], result.error);
    assert.equal(existsSync(join(value.root, "node_modules/cliui/old.js")), true);
    assert.equal(value.npmRuns().length, 1);
    assert.deepEqual(value.leftovers(), []);
  }
  for (const [label, options, fault] of [
    ["before the new one took its place", {}, killAtRename("to", "/skill/node_modules")],
    ["while it was being put back", { download: { launchError: "broken" } }, killAtRename("from", "/previous_node_modules")],
  ]) {
    test(`a ready runtime comes back after an install was killed ${label}`, async (t) => {
      const value = fixture(t, options);
      writeFiles(value.root, { "node_modules/cliui/old.js": "" });
      assert.equal((await startSetup(value, "--rebuild", fault).done).signal, "SIGKILL");
      assert.equal((await check(value)).reason, "runtime_missing");
      await assertOldRuntimeBack(value);
    });
  }
  for (const signal of ["SIGKILL", "SIGTERM"]) {
    test(`a ready runtime comes back after ${signal} while its replacement was being checked in place`, async (t) => {
      const value = fixture(t, { download: { wait: true } });
      writeFiles(value.root, { "node_modules/cliui/old.js": "" });
      const rebuilding = startSetup(value, "--rebuild");
      await until(() => value.downloads().length === 1 && !existsSync(join(value.root, "node_modules/cliui/old.js"))
        && existsSync(`${chromePath(value.root)}.log`) && chromeStarts(value.root).length === 2, "the new browser to start");
      rebuilding.child.kill(signal);
      writeFiles(value.parent, { go: "" }); // the check outlives an installer that is killed outright
      const { code } = await rebuilding.done;
      assert.equal(code, signal === "SIGTERM" ? 128 + constants.signals.SIGTERM : null);
      await assertOldRuntimeBack(value);
    });
  }

  test("a deletion that failed leaves nothing that a later recovery could take for a runtime", { skip: process.getuid?.() === 0 && "root deletes everything" }, async (t) => {
    const value = fixture(t, { stray: true });
    writeFiles(value.root, { "node_modules/stray/closed/file": "" });
    chmodSync(join(value.root, "node_modules/stray/closed"), 0o555);
    assert.equal((await install(value)).ready, true);
    const [rest] = value.leftovers();
    assert.deepEqual(readdirSync(join(value.root, rest)).filter((name) => name.includes("node_modules")), ["node_modules"]);
    writeFiles(value.root, { "node_modules/cliui/old.js": "" });
    assert.equal((await startSetup(value, "--rebuild", killAtRename("to", "/skill/node_modules")).done).signal, "SIGKILL");
    assert.equal(value.leftovers().length, 2);
    chmodSync(join(value.root, rest, "node_modules/stray/closed"), 0o755);
    value.setNpm({ exitCode: 3 });
    const result = await install(value);
    assert.deepEqual([result.ready, result.reinstalled], [true, false], result.error);
    assert.equal(existsSync(join(value.root, "node_modules/cliui/old.js")), true);
    assert.deepEqual(value.leftovers(), []);
  });

  test("a runtime that somebody else put in place after a killed install stays", async (t) => {
    const value = fixture(t);
    assert.equal((await startSetup(value, "--rebuild", killAtRename("to", "/skill/node_modules")).done).signal, "SIGKILL");
    cpSync(join(value.root, value.leftovers()[0], "node_modules"), join(value.root, "node_modules"), { recursive: true });
    writeFiles(value.root, { "node_modules/cliui/theirs.js": "" });
    const result = await install(value);
    assert.deepEqual([result.ready, result.reinstalled], [true, false], result.error);
    assert.equal(existsSync(join(value.root, "node_modules/cliui/theirs.js")), true);
    assert.deepEqual(value.leftovers(), []);
  });

  test("a link in the place of a previous runtime is not put back", async (t) => {
    const value = fixture(t, { runtime: false });
    const staging = join(value.root, ".runtime-staging-a1B2c3");
    writeFiles(value.parent, { "elsewhere/keep": "" });
    mkdirSync(staging);
    symlinkSync(join(value.parent, "elsewhere"), join(staging, "previous_node_modules"));
    mark(staging);
    const result = await install(value);
    assert.deepEqual([result.ready, result.reinstalled], [true, true], result.error);
    assert.equal(existsSync(join(value.parent, "elsewhere/keep")), true);
    assert.deepEqual(value.leftovers(), []);
  });

  test("what is left of an interrupted deletion is still known as an install's, and the next one removes it", async (t) => {
    const value = fixture(t);
    const killed = await startSetup(value, "--rebuild", before("rmSync", `(path) => { if (path.endsWith("${marker}")) ${kill}; }`)).done;
    assert.equal(killed.signal, "SIGKILL");
    const [rest] = value.leftovers();
    assert.deepEqual(readdirSync(join(value.root, rest)), [marker]);
    const next = await install(value);
    assert.deepEqual([next.ready, next.reinstalled], [true, false], next.error);
    assert.deepEqual(value.leftovers(), []);
  });

  for (const [label, options, mode, reinstalled] of [
    ["--install on a working runtime", {}, "--install", false],
    ["--install on a missing one", { runtime: false }, "--install", true],
    ["--rebuild", {}, "--rebuild", true],
  ]) {
    test(`${label} leaves alone what no install made, whatever its name`, async (t) => {
      const value = fixture(t, options);
      const { root, parent } = value;
      writeFiles(parent, { [`elsewhere/${marker}`]: "", "elsewhere/keep": "" });
      writeFiles(root, { ".runtime-staging-backup/keep": "", ".runtime-staging-copied/previous_node_modules/keep": "", ".runtime-staging-moved/previous_node_modules/keep": "", [`.runtime-staging-empty/${marker}`]: "", ".runtime-staging-forged/keep": "", ".runtime-staging-closed/keep": "" });
      mark(join(root, ".runtime-staging-copied"), { own: join(root, ".runtime-staging-backup") });
      mark(join(root, ".runtime-staging-moved"), { root: parent });
      mark(join(root, ".runtime-staging-forged"));
      renameSync(join(root, ".runtime-staging-forged", marker), join(parent, "elsewhere", marker));
      symlinkSync(join(parent, "elsewhere"), join(root, ".runtime-staging-linked"));
      symlinkSync(join(parent, "elsewhere", marker), join(root, ".runtime-staging-forged", marker));
      chmodSync(join(root, ".runtime-staging-closed"), 0o000);
      const names = ["backup", "closed", "copied", "empty", "forged", "linked", "moved"].map((name) => `.runtime-staging-${name}`);
      const result = await run(value, mode);
      chmodSync(join(root, ".runtime-staging-closed"), 0o755); // so that the fixture can be removed
      assert.deepEqual([result.ready, result.reinstalled], [true, reinstalled], result.error);
      assert.deepEqual(value.leftovers().sort(), names);
      for (const path of ["backup/keep", "closed/keep", "copied/previous_node_modules/keep", "moved/previous_node_modules/keep", `empty/${marker}`, "forged/keep", "linked/keep"]) assert.equal(existsSync(join(root, `.runtime-staging-${path}`)), true, path);
      for (const name of names) assert.ok(result.note.includes(name), result.note);
    });
  }

  test("a runtime moved aside comes back when the new one cannot take its place, or is kept for the next install", async (t) => {
    const value = fixture(t);
    const once = await rebuild(value, before("renameSync", `(from) => { if (/staging-\\w+.node_modules$/.test(from)) ${refuseRename}; }`));
    assert.equal(once.reason, "install_failed");
    assert.match(once.error, /refused, rename/);
    assert.deepEqual(value.leftovers(), []);
    assert.equal((await check(value)).ready, true);
    const both = await rebuild(value, before("renameSync", `(from, to) => { if (to.endsWith("/skill/node_modules")) ${refuseRename}; }`));
    assert.equal(both.reason, "install_failed");
    const [kept] = value.leftovers();
    assert.ok(both.error.includes(`kept in ${join(value.root, kept)}`), both.error);
    assert.equal(existsSync(join(value.root, kept, "previous_node_modules/pdf-lib")), true);
    const next = await install(value);
    assert.deepEqual([next.ready, next.reinstalled], [true, false], next.error);
    assert.deepEqual(value.leftovers(), []);
  });

  test("a package that cannot be written asks for a copy that can", { skip: process.getuid?.() === 0 && "root writes everywhere" }, async (t) => {
    for (const shipped of [true, false]) {
      const value = fixture(t, { runtime: false });
      if (shipped) writeFiles(value.root, { [lockFile]: "" });
      chmodSync(value.root, 0o555);
      const result = await install(value);
      chmodSync(value.root, 0o755); // so that the fixture can be removed
      assert.equal(result.reason, "install_failed");
      assert.match(result.error, /EACCES/);
      assert.match(result.next, /copy that you can write/);
    }
  });

  test("the browser download does not borrow the downloader of the runtime it replaces", async (t) => {
    const { root, parent } = fixture(t);
    const staging = join(root, ".runtime-staging-a1B2c3");
    mkdirSync(join(staging, "scripts"), { recursive: true });
    for (const name of ["install_browser.mjs", "browser_contract.mjs"]) copyFileSync(join(root, "scripts", name), join(staging, "scripts", name));
    const { code, stderr } = await start([join(staging, "scripts/install_browser.mjs")], { ...process.env, DECKS_TEST_PARENT: parent }).done;
    assert.equal(code, 1);
    assert.match(stderr, /downloader lies outside this package/);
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

  test("the recursive delete takes only a marked staging directory directly inside the package", async (t) => {
    const { root, parent } = fixture(t);
    const { clearStaging } = await import(pathToFileURL(join(root, "scripts/runtime_install.mjs")));
    const marked = [".runtime-staging-a1B2c3", "skill", "skill/sub/.runtime-staging-a1B2c3", "skill/.runtime-staging-d4E5f6"].map((path) => join(parent, path));
    for (const path of marked) { mkdirSync(path, { recursive: true }); mark(path); }
    symlinkSync(marked[0], join(root, ".runtime-staging-linked"));
    for (const path of ["", ".", "/", ".runtime-staging-d4E5f6", join(root, "node_modules"), `${root}/.runtime-staging-linked`, `${root}/.runtime-staging-linked/`, `${root}/../.runtime-staging-a1B2c3`,
      ...marked.slice(0, -1)]) assert.throws(() => clearStaging(path), /No install made this directory/, path);
    for (const path of marked) assert.equal(existsSync(join(path, marker)), true, path);
    clearStaging(join(root, ".runtime-staging-d4E5f6"));
    assert.equal(existsSync(join(root, ".runtime-staging-d4E5f6")), false);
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
