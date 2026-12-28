/**
 * Runtime setup as an agent runs it, on throwaway packages: the real command, scripts and manifest and
 * part of the real lockfile, with local stand-ins for the installed packages, npm and the browser download.
 */
import { describe, test as nodeTest } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import {
  chmodSync, copyFileSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync,
  realpathSync, renameSync, rmSync, symlinkSync, utimesSync, writeFileSync,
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
const nested = "node_modules/cliui/node_modules/string-width"; // a real transitive package in a nested place
const extraSkill = "node_modules/playwright-core/lib/SKILL.md";
const pdfLibrary = "node_modules/pdf-lib/cjs/api.js";
const marker = ".made-by-setup_runtime";
const previousRuntime = "previous_node_modules";
const limit = 60000; // for one command and for one test: a fault must fail, not hang
const test = (name, ...rest) => nodeTest(name, { timeout: limit, ...rest.at(-2) }, rest.at(-1));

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
const oldFile = "node_modules/cliui/old.js"; // tells a runtime that a test marks with it from a new one
const oldFileAside = `${previousRuntime}/cliui/old.js`;
/** `wait`: once started, run until the file "go" appears. */
const chromeScript = ({ version = `Google Chrome for Testing ${browserVersion}`, versionError = "", versionExit = versionError ? 127 : 0, launchError = "", wait = false } = {}) => `#!/bin/sh
echo "$1" >> "$0.log"
if [ "$1" = "--version" ]; then echo "${version}"; echo "${versionError}" >&2; exit ${versionExit}; fi
${wait ? 'while [ -d "$DECKS_TEST_PARENT" ] && [ ! -e "$DECKS_TEST_PARENT/\${DECKS_TEST_GO:-go}" ]; do /bin/sleep 0.05; done' : ""}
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
    leftovers: () => readdirSync(root).filter((name) => name.startsWith(".runtime-")),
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
/** The check in place of a runtime that replaces one with `oldFile`. */
const newBrowserStarts = ({ root }) => until(() => !existsSync(join(root, oldFile)) && existsSync(`${chromePath(root)}.log`) && chromeStarts(root).length === 2, "the new browser to start");
const running = (pid) => { try { process.kill(pid, 0); return true; } catch { return false; } };

/** An install whose npm is running and waits for the file "go"; later runs of npm do not wait. */
async function heldInstall(t, { npm, mode = "--install", preloads, ...options } = {}) {
  const value = fixture(t, { ...options, npm: { hold: true, ...npm } });
  const holder = startSetup(value, mode, preloads);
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

describe("--check", { concurrency: 4 }, () => {
  test("reports a complete runtime ready", async (t) => {
    const value = fixture(t);
    const result = await check(value);
    assert.equal(result.ready, true, result.error);
    assert.equal(result.chromium, chromePath(value.root));
    assert.equal(result.probes.sandbox, "on");
    assert.equal(result.versions["pdf-lib"], manifest.dependencies["pdf-lib"]);
    assert.equal(result.note, undefined);
    assert.deepEqual(chromeStarts(value.root), oneStart);
  });

  const staging = (value, name) => join(value.root, `.runtime-staging-${name}`);
  const instruction = /\b(move|remove|delete|put it back)\b/i;

  test("gives no instruction for a directory that may be somebody's own, and no install touches it", async (t) => {
    const value = fixture(t, { runtime: false });
    const names = ["backup", "linked", "linkin"];
    writeFiles(staging(value, "backup"), { [`${previousRuntime}/keep`]: "" });
    writeFiles(value.parent, { [`elsewhere/${marker}`]: "", [`elsewhere/${previousRuntime}/keep`]: "" });
    symlinkSync(join(value.parent, "elsewhere"), staging(value, "linked"));
    writeFiles(staging(value, "linkin"), { [marker]: "" });
    symlinkSync(join(value.parent, "elsewhere"), join(staging(value, "linkin"), previousRuntime));
    for (const name of names) if (name !== "backup") utimesSync(join(staging(value, name), marker), 0, 0);
    const { reason, note } = await check(value);
    assert.equal(reason, "runtime_missing");
    for (const name of names) assert.ok(note.includes(`${staging(value, name)} is not recognised as a work directory`), note);
    assert.doesNotMatch(note, instruction);
    assert.equal((await install(value)).ready, true);
    assert.deepEqual(value.leftovers().sort(), names.map((name) => `.runtime-staging-${name}`));
    assert.equal(existsSync(join(value.parent, "elsewhere", previousRuntime, "keep")), true);
  });

  test("never suggests to replace a runtime that works, only that a leftover can go", async (t) => {
    const value = fixture(t);
    writeFiles(staging(value, "holder"), { [marker]: "", [`${previousRuntime}/keep`]: "" });
    writeFiles(staging(value, "partly"), { [marker]: "" });
    const { ready, note } = await check(value);
    assert.equal(ready, true);
    for (const name of ["holder", "partly"]) assert.ok(note.includes(`${staging(value, name)} is left from an install that is running or did not finish. It can be removed once no install is running`), note);
    assert.doesNotMatch(note, /\bmove\b|put it back/);
    assert.equal(value.leftovers().length, 2);
  });

  test("says how to put a previous runtime back only where the check shows that it can help", async (t) => {
    const value = fixture(t);
    writeFiles(staging(value, "holder"), { [marker]: "", [`${previousRuntime}/keep`]: "" });
    const unknown = `${staging(value, "holder")} holds a previous runtime, from an install that is running or did not finish. Keep it until`;
    const usage = await run(value, "--apply");
    assert.ok(usage.note.startsWith(unknown), usage.note);
    for (const [options, reason, helps] of [[{ launchError: "No usable sandbox!" }, "sandbox_refused", false], [{ launchError: "libgbm" }, "launch_failed", true]]) {
      writeFileSync(chromePath(value.root), chromeScript(options));
      const result = await check(value);
      assert.equal(result.reason, reason, result.error);
      assert.equal(result.note.includes("put it back by hand"), helps, result.note);
      if (helps) assert.match(result.note, /ordinary way out is --install.* Without network or disk space/);
      else assert.ok(result.note.startsWith(unknown), result.note);
    }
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

describe("--install and --rebuild", { concurrency: 4 }, () => {
  test("installs a missing runtime, without npm's scripts and with one start of its browser", async (t) => {
    const value = fixture(t, { runtime: false });
    const result = await install(value);
    assert.deepEqual([result.ready, result.reinstalled, result.note], [true, true, undefined], result.error);
    const [{ argv, cwd }] = value.npmRuns();
    assert.deepEqual(argv, ["ci", "--prefix", cwd, "--ignore-scripts", "--omit=dev", "--no-audit", "--no-fund"]);
    assert.deepEqual(chromeStarts(value.root), oneStart);
    assert.equal(existsSync(join(value.root, extraSkill)), false, "a dependency's skill was left in place");
    assert.deepEqual(value.leftovers(), []);
    const again = await install(value);
    assert.deepEqual([again.ready, again.reinstalled], [true, false], again.error);
    assert.equal(value.npmRuns().length, 1);
  });

  test("of two installs at once, the later one keeps the runtime of the other", async (t) => {
    const value = await heldInstall(t, { runtime: false });
    const other = await install(value);
    assert.deepEqual([other.ready, other.reinstalled], [true, true], other.error);
    writeFiles(value.root, { [oldFile]: "" });
    value.go();
    const { result } = await value.holder.done;
    assert.deepEqual([result.ready, result.reinstalled], [true, false], result.error);
    assert.equal(existsSync(join(value.root, oldFile)), true);
    assert.deepEqual(value.leftovers(), []);
  });

  // Both see the working runtime. The second one comes to its own move while the first one's browser is starting.
  test("two rebuilds at once whose browsers do not start leave the working runtime in place", async (t) => {
    const value = await heldInstall(t, { mode: "--rebuild", download: { wait: true, launchError: "libgbm.so.1: cannot open" } });
    writeFiles(value.root, { [oldFile]: "" });
    const first = startSetup(value, "--rebuild", preload(`process.env.DECKS_TEST_GO = "first";`));
    await newBrowserStarts(value);
    value.go();
    const { result: second } = await value.holder.done;
    assert.deepEqual([second.reason, second.reinstalled], ["launch_failed", false], second.error);
    writeFiles(value.parent, { first: "" });
    const { result } = await first.done;
    assert.equal(result.reason, "install_failed", result.error);
    assert.match(result.error, /in place, so the previous one is back \(launch_failed: .*libgbm/);
    assert.equal(existsSync(join(value.root, oldFile)), true);
    assert.equal((await check(value)).ready, true);
    assert.deepEqual(value.leftovers(), []);
  });

  for (const [label, options, change] of [
    ["replaces an outdated one", { stray: true }, ({ root }) => renameSync(join(root, "node_modules"), join(root, "../mine"))],
    ["appears", { runtime: false }, () => {}],
  ]) {
    test(`a runtime that a person puts in place during an install stays when it ${label}`, async (t) => {
      // Not even for an instant: another command may be using it.
      const untouched = before("renameSync", `(from) => { if (from.endsWith("/skill/node_modules")) throw new Error("moved another's runtime"); }`);
      const value = await heldInstall(t, { ...options, preloads: untouched });
      change(value);
      writeFiles(value.root, { ...runtimeFiles(value.lock), [chromePath("")]: chromeScript(), [oldFile]: "" });
      chmodSync(chromePath(value.root), 0o755);
      value.go();
      const { result } = await value.holder.done;
      assert.deepEqual([result.ready, result.reinstalled], [true, false], result.error);
      assert.equal(existsSync(join(value.root, oldFile)), true);
      assert.deepEqual(value.leftovers(), []);
    });
  }

  // At the last instant before the rename that takes the old one away, and before the one that brings the new one.
  for (const [label, side, works] of [["old one is moved away", "from", true], ["new one is moved in", "to", false]]) {
    test(`a runtime put in place just before the ${label} stays, and none that worked is lost`, async (t) => {
      const value = fixture(t);
      if (works) cpSync(join(value.root, "node_modules"), join(value.parent, "theirs"), { recursive: true });
      writeFiles(value.root, { [oldFile]: "" });
      writeFiles(value.parent, { "theirs/.theirs": "" });
      const result = await rebuild(value, before("renameSync", `(from, to) => {
        if (globalThis.done || !${side}.endsWith("/skill/node_modules")) return;
        globalThis.done = true;
        if (${side} === from) fs.cpSync(from, ${JSON.stringify(join(value.parent, "old"))}, { recursive: true }), fs.rmSync(from, { recursive: true });
        fs.cpSync(${JSON.stringify(join(value.parent, "theirs"))}, ${side}, { recursive: true });
      }`));
      assert.deepEqual([result.ready, result.reinstalled], [works, false], result.error);
      assert.equal(existsSync(join(value.root, "node_modules/.theirs")), true);
      assert.equal(value.leftovers().length, works ? 0 : 1);
      if (!works) {
        assert.equal(existsSync(join(value.root, value.leftovers()[0], oldFileAside)), true);
        assert.match(result.note, /holds a previous runtime/);
      }
    });
  }

  test("a runtime put in place during the check in place stays, and the one that worked is kept", async (t) => {
    const value = fixture(t, { download: { wait: true, launchError: "libgbm.so.1: cannot open" } });
    writeFiles(value.root, { [oldFile]: "" });
    const rebuilding = startSetup(value, "--rebuild");
    await newBrowserStarts(value);
    renameSync(join(value.root, "node_modules"), join(value.parent, "replaced"));
    writeFiles(value.root, { "node_modules/.theirs": "" });
    writeFiles(value.parent, { go: "" });
    const { result } = await rebuilding.done;
    assert.equal(result.reason, "install_failed", result.error);
    assert.equal(existsSync(join(value.root, "node_modules/.theirs")), true);
    assert.equal(existsSync(join(value.root, value.leftovers()[0], oldFileAside)), true);
    assert.match(result.note, /holds a previous runtime/);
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
      writeFiles(value.root, { [oldFile]: "" });
      const result = await rebuild(value);
      assert.equal(result.reason, "install_failed", result.error);
      assert.match(result.error, /in place, so the previous one is back/);
      assert.match(result.error, error);
      assert.equal(existsSync(join(value.root, oldFile)), true);
      assert.deepEqual(chromeStarts(value.root), oneStart, "no second start to put it back");
      assert.deepEqual(value.leftovers(), []);
      assert.equal((await check(value)).ready, true);
    });
  }

  test("a refused sandbox is the result, even when the cleanup fails, and the new browser stays", { skip: process.getuid?.() === 0 && "root deletes everything" }, async (t) => {
    const value = fixture(t, { download: { launchError: "No usable sandbox!" } });
    writeFiles(value.root, { "node_modules/cliui/closed/file": "" });
    chmodSync(join(value.root, "node_modules/cliui/closed"), 0o555);
    const { result, stderr } = await startSetup(value, "--rebuild").done;
    assert.deepEqual([result.reason, result.reinstalled], ["sandbox_refused", true], result.error);
    assert.deepEqual(chromeStarts(value.root), oneStart);
    assert.match(stderr, /was not removed/);
    const [rest] = value.leftovers();
    assert.equal(existsSync(join(value.root, rest, previousRuntime)), false, "a half-deleted runtime is offered for putting back");
    assert.ok(result.note.includes(rest), result.note);
    chmodSync(join(value.root, rest, "discarded/cliui/closed"), 0o755); // so that the fixture can be removed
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
      assert.deepEqual(value.leftovers(), [], "an outdated runtime was kept");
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

  /**
   * Kills a rebuild of a working runtime outright, in the installer itself. Then the check tells what
   * is in place and names what was left, and an install ends with a working runtime.
   */
  const place = "/skill/node_modules";
  for (const [label, options, call, when, inPlace, holds] of [
    ["while npm runs", {}, "copyFileSync", '(from) => from.endsWith("package-lock.json")', undefined, false],
    ["before the old runtime is moved", {}, "renameSync", `(from) => from.endsWith("${place}")`, undefined, false],
    ["between the two moves", {}, "renameSync", `(from, to) => to.endsWith("${place}")`, "runtime_missing", true],
    ["before the old runtime goes back", { download: { launchError: "libgbm" } }, "renameSync", `(from) => from.endsWith("/${previousRuntime}")`, "runtime_missing", true],
    ["before the old runtime is given up", {}, "renameSync", `(from) => from.endsWith("/${previousRuntime}")`, undefined, true],
    ["during the cleanup", {}, "rmSync", '(path) => /staging-\\w+$/.test(path)', undefined, false],
  ]) {
    test(`a kill ${label} leaves a state that the check names and an install gets out of`, async (t) => {
      const value = fixture(t, options);
      writeFiles(value.root, { [oldFile]: "" });
      const { signal } = await startSetup(value, "--rebuild", before(call, `(...paths) => { if ((${when})(...paths)) process.kill(process.pid, "SIGKILL"); }`)).done;
      assert.equal(signal, "SIGKILL");
      const [rest] = value.leftovers();
      const checked = await check(value);
      assert.equal(checked.reason, inPlace, checked.error);
      assert.ok(checked.note.includes(rest), checked.note);
      assert.equal(checked.note.includes("put it back by hand"), inPlace !== undefined, checked.note);
      if (holds) assert.equal(existsSync(join(value.root, rest, oldFileAside)), true);
      writeFiles(value.parent, { "download.json": JSON.stringify({ script: chromeScript(), mode: 0o755 }) });
      const result = await install(value);
      assert.deepEqual([result.ready, result.reinstalled], [true, inPlace !== undefined], result.error);
      assert.deepEqual(value.leftovers(), [rest], "only an old one is removed");
    });
  }

  test("a kill during the check in place leaves a runtime that does not start, and the note leads back to the one that worked", async (t) => {
    const value = fixture(t, { download: { wait: true, launchError: "libgbm.so.1: cannot open" } });
    writeFiles(value.root, { [oldFile]: "" });
    const rebuilding = startSetup(value, "--rebuild");
    await newBrowserStarts(value);
    rebuilding.child.kill("SIGKILL");
    writeFiles(value.parent, { go: "" }); // the check outlives its installer
    await rebuilding.done;
    const { reason, note } = await check(value);
    assert.equal(reason, "launch_failed");
    const [, ...paths] = /move (\S+), if it is there, to (\S+), then (\S+) to (\S+), and run --check/.exec(note);
    renameSync(paths[0], paths[1]);
    renameSync(paths[2], paths[3]);
    const after = await check(value);
    assert.equal(after.ready, true, after.error);
    assert.equal(existsSync(join(value.root, oldFile)), true);
    assert.match(after.note, /can be removed once no install is running/);
  });

  test("SIGTERM during the check in place puts a working runtime back", async (t) => {
    const value = fixture(t, { download: { wait: true } });
    writeFiles(value.root, { [oldFile]: "" });
    const rebuilding = startSetup(value, "--rebuild");
    await newBrowserStarts(value);
    rebuilding.child.kill("SIGTERM");
    const { code } = await rebuilding.done;
    assert.equal(code, 128 + constants.signals.SIGTERM);
    assert.equal(existsSync(join(value.root, oldFile)), true);
    assert.deepEqual(value.leftovers(), []);
  });

  test("an install removes only old, marked leftovers that hold no runtime", async (t) => {
    const value = fixture(t);
    const { root, parent } = value;
    const at = (name) => join(root, `.runtime-staging-${name}`);
    writeFiles(parent, { [`elsewhere/${marker}`]: "", "elsewhere/keep": "" });
    writeFiles(at("oldone"), { [marker]: "", "node_modules/part": "" });
    writeFiles(at("recent"), { [marker]: "" });
    writeFiles(at("holder"), { [marker]: "", [`${previousRuntime}/keep`]: "" });
    writeFiles(at("backup"), { keep: "" });
    symlinkSync(join(parent, "elsewhere"), at("linked"));
    const hours = (count) => new Date(Date.now() - count * 3600 * 1000);
    for (const path of [at("oldone"), at("holder"), join(parent, "elsewhere")]) utimesSync(join(path, marker), hours(25), hours(25));
    utimesSync(join(at("recent"), marker), hours(23), hours(23));
    utimesSync(at("backup"), hours(25), hours(25));
    assert.equal((await install(value)).ready, true);
    assert.deepEqual(value.leftovers().sort(), ["backup", "holder", "linked", "recent"].map((name) => `.runtime-staging-${name}`));
    assert.equal(existsSync(join(at("holder"), previousRuntime, "keep")), true);
    assert.equal(existsSync(join(parent, "elsewhere/keep")), true);
  });

  test("a package that cannot be written asks for a copy that can", { skip: process.getuid?.() === 0 && "root writes everywhere" }, async (t) => {
    const value = fixture(t, { runtime: false });
    chmodSync(value.root, 0o555);
    const result = await install(value);
    chmodSync(value.root, 0o755); // so that the fixture can be removed
    assert.equal(result.reason, "install_failed");
    assert.match(result.error, /EACCES/);
    assert.match(result.next, /copy that you can write/);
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
    assert.deepEqual(value.npmRuns(), []);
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
