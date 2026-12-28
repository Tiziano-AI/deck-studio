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
const contents = (path) => { try { return readFileSync(path, "utf8"); } catch { return ""; } };
/** The complete lines: the writer may still be at work. */
const lines = (path) => contents(path).split("\n").slice(0, -1);
// The browser records its starts beside itself, so that the record moves with it.
const chromeStarts = (root) => lines(`${chromePath(root)}.log`);
const oneStart = ["--version", "--headless"];
const oldFile = "node_modules/cliui/old.js"; // tells the fixture's runtime from a new one
const oldFileAside = `${previousRuntime}/cliui/old.js`;
const waitFor = (file) => `while [ -d "$DECKS_TEST_PARENT" ] && [ ! -e "$DECKS_TEST_PARENT/${file}" ]; do /bin/sleep 0.05; done`;
/** `wait`: once started, run until the file "go" appears, or the one that DECKS_TEST_GO names. `hold`: before the version is printed, wait for the one that DECKS_TEST_HOLD names, if any. */
const chromeScript = ({ version = `Google Chrome for Testing ${browserVersion}`, versionError = "", versionExit = versionError ? 127 : 0, launchError = "", wait = false, hold = false } = {}) => `#!/bin/sh
echo "$1" >> "$0.log"
if [ "$1" = "--version" ]; then ${hold ? `[ -z "$DECKS_TEST_HOLD" ] || ${waitFor("$DECKS_TEST_HOLD")}; ` : ""}echo "${version}"; echo "${versionError}" >&2; exit ${versionExit}; fi
${wait ? waitFor("${DECKS_TEST_GO:-go}") : ""}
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
  if (runtime) {
    writeFiles(root, { ...runtimeFiles(lock), [oldFile]: "", [chromePath("")]: chromeScript(chrome) });
    chmodSync(chromePath(root), 0o755);
  }
  if (stray) writeFiles(root, { "node_modules/stray/marker": "" });
  const value = {
    parent, root, lock,
    npmRuns: () => lines(join(parent, "npm.log")).map((line) => JSON.parse(line)),
    downloads: () => lines(join(parent, "downloads.log")),
    signals: () => lines(join(parent, "signals.log")),
    /**
     * `changed`: other contents, or undefined for a file left out; `linked`: node_modules is a link to a directory elsewhere;
     * `hold`: wait for the file "go" before writing; `stubborn`: also ignore stop signals, as its child always does.
     */
    setNpm: ({ changed, ...options }) => writeFileSync(join(parent, "npm.json"), JSON.stringify({ files: { ...runtimeFiles(lock), [extraSkill]: "a dependency's skill", ...changed }, exitCode: 0, ...options })),
    setDownload: (options) => writeFileSync(join(parent, "download.json"), JSON.stringify({ script: options && !options.directory && chromeScript(options), mode: options.mode ?? 0o755, directory: options.directory })),
    leftovers: () => readdirSync(root).filter((name) => name.startsWith(".runtime-")),
  };
  value.setNpm(npm);
  value.setDownload(download);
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
if (child) child.stdout.once("data", log); else log();
const timer = setInterval(() => {
  if (config.hold && !fs.existsSync(join(__dirname, "go"))) return;
  clearInterval(timer);
  if (child) child.kill("SIGKILL");
  write();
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
/** `fault` runs before each such call of the command, with the same values. */
const before = (call, fault, module = "node:fs") => preload(`import fs from "node:fs"; import target from "${module}"; import { syncBuiltinESMExports } from "node:module";
const real = target.${call}; target.${call} = (...values) => { (${fault})(...values); return real(...values); }; syncBuiltinESMExports();`);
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
/** The check in place of a new runtime. */
const newBrowserStarts = ({ root }) => until(() => !existsSync(join(root, oldFile)) && chromeStarts(root).length === 2, "the new browser to start");
/** The fixture's runtime is in place and works, and no install left anything. */
async function assertOldRuntime(value) {
  assert.equal(existsSync(join(value.root, oldFile)), true, "the runtime is lost");
  assert.equal((await check(value)).ready, true);
  assert.deepEqual(value.leftovers(), []);
}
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

const broken = { launchError: "libgbm.so.1: cannot open" };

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
  test("names a directory that may be somebody's own without any instruction", async (t) => {
    const value = fixture(t, { runtime: false });
    const names = ["backup", "linked", "linkin"];
    writeFiles(staging(value, "backup"), { [`${previousRuntime}/keep`]: "" });
    writeFiles(value.parent, { [`elsewhere/${marker}`]: "" });
    symlinkSync(join(value.parent, "elsewhere"), staging(value, "linked"));
    writeFiles(staging(value, "linkin"), { [marker]: "" });
    symlinkSync(join(value.parent, "elsewhere"), join(staging(value, "linkin"), previousRuntime));
    const { reason, note } = await check(value);
    assert.equal(reason, "runtime_missing");
    for (const name of names) assert.ok(note.includes(`${staging(value, name)} is not recognised as a work directory`), note);
    assert.doesNotMatch(note, /\b(move|remove|removed|delete|deleted|put|back)\b/i);
  });

  test("lets a work directory go only after a new check, and says how to put a runtime back only where it can help", async (t) => {
    const value = fixture(t);
    writeFiles(staging(value, "partly"), { [marker]: "" });
    writeFiles(staging(value, "holder"), { [marker]: "", [`${previousRuntime}/keep`]: "" });
    for (const [options, reason, helps] of [[{}, undefined, false], [{ launchError: "No usable sandbox!" }, "sandbox_refused", false], [broken, "launch_failed", true]]) {
      writeFileSync(chromePath(value.root), chromeScript(options));
      const result = await check(value);
      assert.equal(result.reason, reason, result.error);
      assert.equal(result.note.split("It can be removed once no install is running and a new --check is ready.").length, 3, result.note);
      assert.equal(result.note.split("back by hand").length, helps ? 2 : 1, result.note);
      if (helps) assert.match(result.note, /ordinary way there is --install.* Without network or disk space/);
    }
  });

  test("keeps its result where the package cannot be listed", { skip: process.getuid?.() === 0 && "root lists everything" }, async (t) => {
    const value = fixture(t);
    chmodSync(value.root, 0o311);
    const { ready, note } = await check(value);
    chmodSync(value.root, 0o755); // so that the fixture can be removed
    assert.equal(ready, true);
    assert.match(note, /cannot be listed/);
  });

  test("a check speaks for one runtime, and only a refused sandbox outlasts a replacement", async (t) => {
    for (const [launchError, reason] of [["", "runtime_missing"], ["No usable sandbox!", "sandbox_refused"]]) {
      const value = fixture(t, { chrome: { wait: true, launchError } });
      const [live, other] = [join(value.root, "node_modules"), staging(value, "other")];
      const checking = startSetup(value, "--check");
      await until(() => chromeStarts(value.root).length === 2, "the browser to start");
      // What another install does, whose new runtime does not start.
      writeFiles(other, { [marker]: "" });
      cpSync(live, join(other, "node_modules"), { recursive: true });
      writeFileSync(chromePath(other), chromeScript(broken));
      renameSync(live, join(other, previousRuntime));
      renameSync(join(other, "node_modules"), live);
      writeFiles(value.parent, { go: "" });
      const { result } = await checking.done;
      assert.equal(result.reason, reason, result.error ?? result.note);
      if (!launchError) assert.match(result.error, /replaced during the check/);
      assert.equal(result.note.includes("back by hand"), !launchError, result.note);
    }
  });

  const write = (path, content) => ({ root }) => writeFiles(root, { [path]: content });
  const remove = (path) => ({ root }) => rmSync(join(root, path), { recursive: true });
  const link = (path) => ({ root, parent }) => { renameSync(join(root, path), join(parent, "elsewhere")); symlinkSync(join(parent, "elsewhere"), join(root, path)); };
  const chrome = (options) => ({ root }) => writeFileSync(chromePath(root), chromeScript(options));
  const zygoteHost = (message) => `[7:7:1228/101500.123456:FATAL:content/browser/zygote_host/zygote_host_impl_linux.cc:209] ${message}`;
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
    ["a browser that stops while starting", chrome(broken), "launch_failed", /libgbm/],
    ["a browser that lacks a library under a path like the sandbox's", chrome({ launchError: "/opt/sandbox/linux/libgbm.so.1: cannot open" }), "launch_failed", /libgbm/],
    ["a browser that cannot start another process", chrome({ launchError: zygoteHost("Check failed: process.IsValid(). Failed to launch zygote process") }), "launch_failed", /Failed to launch/],
    ["a sandbox refused, in Chromium's words", chrome({ launchError: zygoteHost("No usable sandbox!") }), "sandbox_refused", /No usable sandbox/],
    ["a sandbox refused to the browser's first child", chrome({ launchError: zygoteHost("Zygote process exited prematurely with exit code 133 (namespace sandbox)") }), "sandbox_refused", /Zygote/],
    ["a sandbox refused to a child that is still ending", chrome({ launchError: zygoteHost("Failed to receive hello message from zygote") }), "sandbox_refused", /zygote/],
    ["a sandbox refused, in a fatal message of its own source", chrome({ launchError: "[7:7:1228/101500.123456:FATAL:sandbox/linux/services/credentials.cc:131] Check failed: . : Permission denied (13)" }), "sandbox_refused", /Permission denied/],
    ["a sandbox refused before the version is printed", chrome({ versionError: zygoteHost("No usable sandbox!") }), "sandbox_refused", /No usable sandbox/],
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

  test("a runtime that a person puts in place during an install stays", async (t) => {
    // Not even for an instant is it moved: another command may be using it.
    const value = await heldInstall(t, { stray: true, preloads: before("renameSync", `(from) => { if (from.endsWith("/skill/node_modules")) throw new Error("moved another's runtime"); }`) });
    renameSync(join(value.root, "node_modules"), join(value.parent, "outdated"));
    writeFiles(value.root, { ...runtimeFiles(value.lock), [chromePath("")]: chromeScript(), [oldFile]: "" });
    chmodSync(chromePath(value.root), 0o755);
    value.go();
    const { result } = await value.holder.done;
    assert.deepEqual([result.ready, result.reinstalled], [true, false], result.error);
    await assertOldRuntime(value);
  });

  // Another install can come between any two steps. Its runtime is no reason to delete the old one, whether that one worked or not.
  for (const [label, options, call, when, reason, kept] of [
    ["before the old one is moved away", {}, "renameSync", "from === live", undefined, false],
    ["before the new one is moved in", { stray: true }, "renameSync", "to === live", "install_failed", true],
    ["after the new one was moved in", {}, "lstatSync", "from === live && fs.existsSync(live) && !fs.existsSync(old)", undefined, true],
  ]) {
    test(`a runtime put in place just ${label} stays, and so does the old one`, async (t) => {
      const value = fixture(t, options);
      const [live, theirs] = [join(value.root, "node_modules"), join(value.parent, "theirs")];
      cpSync(live, theirs, { recursive: true });
      writeFiles(theirs, { ".theirs": "" });
      const result = await rebuild(value, before(call, `(from, to) => {
        const live = ${JSON.stringify(live)}, old = ${JSON.stringify(join(value.root, oldFile))}, theirs = ${JSON.stringify(theirs)};
        if (globalThis.done || !(${when})) return;
        globalThis.done = true;
        if (fs.existsSync(live)) fs.renameSync(live, theirs + "-previous");
        fs.renameSync(theirs, live);
      }`));
      assert.deepEqual([result.reason, result.reinstalled ?? false], [reason, false], result.error);
      assert.equal(existsSync(join(live, ".theirs")), true, "another's runtime is lost");
      assert.deepEqual(value.leftovers().map((rest) => existsSync(join(value.root, rest, oldFileAside))), kept ? [true] : []);
      if (kept) assert.match(result.note, /holds a runtime that it moved aside/);
    });
  }

  test("an install leaves another's work directory alone, however old it is", async (t) => {
    const value = fixture(t);
    const other = join(value.root, ".runtime-staging-a1B2c3");
    writeFiles(other, { [marker]: "" });
    utimesSync(join(other, marker), 0, 0);
    // A laptop that slept in the middle of that install wakes up just now, and the install goes on.
    const result = await install(value, before("rmSync", `(path) => {
      if (path === ${JSON.stringify(other)}) fs.renameSync(${JSON.stringify(join(value.root, "node_modules"))}, path + "/${previousRuntime}");
    }`));
    assert.equal(existsSync(join(value.root, oldFile)), true, "the runtime is lost");
    assert.deepEqual([result.ready, result.reinstalled], [true, false], result.error);
    assert.deepEqual(value.leftovers(), [".runtime-staging-a1B2c3"]);
  });

  test("a runtime comes back even if the first check fell between the two renames of another install", async (t) => {
    const value = fixture(t, { download: broken });
    const [live, aside] = [join(value.root, "node_modules"), join(value.parent, "aside")].map((path) => JSON.stringify(path));
    const result = await install(value, [
      ...before("spawn", `() => { if (!globalThis.checked) globalThis.checked = true, fs.renameSync(${live}, ${aside}); }`, "node:child_process"),
      ...before("mkdtempSync", `() => fs.renameSync(${aside}, ${live})`),
    ]);
    await assertOldRuntime(value);
    assert.equal(result.reason, "install_failed", result.error);
  });

  test("a runtime that somebody repairs in place during an install comes back", async (t) => {
    const value = await heldInstall(t, { stray: true, download: broken });
    rmSync(join(value.root, "node_modules/stray"), { recursive: true });
    value.go();
    const { result } = await value.holder.done;
    await assertOldRuntime(value);
    assert.equal(result.reason, "install_failed", result.error);
  });

  /**
   * Two rebuilds overlap: a second one replaces the first one's new runtime, which does not start, with one that
   * works. It waits in its own check until it is interrupted, and then puts the first one's back.
   */
  async function secondRebuild(t, value) {
    value.setDownload({ wait: true });
    const second = startSetup(value, "--rebuild", preload(`process.env.DECKS_TEST_GO = "never";`));
    const interrupt = async () => { second.child.kill("SIGTERM"); await second.done; };
    t.after(interrupt);
    await until(() => contents(chromePath(value.root)) === chromeScript({ wait: true }) && chromeStarts(value.root).length === 2, "the second rebuild's browser to start");
    return interrupt;
  }

  test("the working runtime of another install, which can take it back, is no reason to delete the original", async (t) => {
    const value = fixture(t, { download: broken });
    const [old, swapped, look] = [join(value.root, oldFile), join(value.parent, "swapped"), join(value.parent, "look")];
    const first = startSetup(value, "--rebuild", before("spawn", `() => {
      if (fs.existsSync(${JSON.stringify(old)})) return;
      fs.writeFileSync(${JSON.stringify(swapped)}, "");
      while (!fs.existsSync(${JSON.stringify(look)})) Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 25);
    }`, "node:child_process"));
    await until(() => existsSync(swapped), "the first rebuild to come to its check in place");
    const interrupt = await secondRebuild(t, value);
    writeFiles(value.parent, { go: "", look: "" });
    const { result } = await first.done;
    await interrupt();
    const [rest] = value.leftovers();
    assert.equal(rest && existsSync(join(value.root, rest, oldFileAside)), true, "the original is lost");
    assert.deepEqual([result.reason, result.reinstalled], ["runtime_missing", false]);
    assert.ok(result.note.includes(rest), result.note);
    const { reason, note } = await check(value);
    assert.equal(reason, "launch_failed");
    assert.ok(note.includes(`then ${join(value.root, rest, previousRuntime)} to`), note);
  });

  test("a new runtime that leaves and returns during its check proves nothing, and the original comes back", async (t) => {
    const value = fixture(t, { download: { hold: true, ...broken } });
    const first = startSetup(value, "--rebuild", preload(`process.env.DECKS_TEST_HOLD = "replaced";`));
    await until(() => !existsSync(join(value.root, oldFile)) && chromeStarts(value.root).length === 1, "the first rebuild's browser to start");
    const interrupt = await secondRebuild(t, value);
    writeFiles(value.parent, { replaced: "" });
    await until(() => chromeStarts(value.root).length === 3, "the first check to start the second runtime's browser");
    await interrupt();
    writeFiles(value.parent, { go: "" });
    const { result } = await first.done;
    await assertOldRuntime(value);
    assert.deepEqual([result.reason, result.reinstalled], ["install_failed", false]);
    assert.match(result.error, /so the previous one is back \(runtime_missing: node_modules was replaced during the check\)/);
  });

  test("a deletion that fails halfway leaves the result as it is and a directory that is still recognised", { skip: process.getuid?.() === 0 && "root deletes everything" }, async (t) => {
    const value = fixture(t);
    writeFiles(value.root, { "node_modules/cliui/closed/file": "" });
    chmodSync(join(value.root, "node_modules/cliui/closed"), 0o555);
    const { result, stderr } = await startSetup(value, "--rebuild").done;
    const [rest] = value.leftovers();
    chmodSync(join(value.root, rest, "discarded/cliui/closed"), 0o755); // so that the fixture can be removed
    assert.deepEqual([result.ready, result.reinstalled], [true, true], result.error);
    assert.match(stderr, /was not removed/);
    assert.equal(existsSync(join(value.root, rest, previousRuntime)), false, "a half-deleted runtime is offered for putting back");
    assert.match(result.note, new RegExp(`${rest} is a work directory .* can be removed`));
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
      if (options.npm?.linked) assert.equal(existsSync(join(value.parent, "elsewhere", extraSkill)), true, "deleted through the link");
      await assertOldRuntime(value);
    });
  }

  // Node.js finds what the new runtime lacks in the old one beside it, until that one is gone.
  const borrows = { changed: { [pdfLibrary]: `require("cliui/old.js");\n${packageSources["pdf-lib"][1]["cjs/api.js"]}` } };
  for (const [label, options, error, reason = "install_failed"] of [
    ["borrowed a file from it", { npm: borrows }, /runtime_missing: .*cliui\/old\.js/],
    ["has a browser that does not start", { download: broken }, /launch_failed: .*libgbm/],
    ["has another browser version", { download: { version: "Google Chrome for Testing 160.0.8195.18" } }, /runtime_outdated: .*160\.0\.8195\.18/],
    ["is refused the sandbox", { download: { launchError: "No usable sandbox!" } }, /sandbox_refused: .*No usable sandbox/, "sandbox_refused"],
  ]) {
    test(`a runtime comes back when its replacement ${label}`, async (t) => {
      const value = fixture(t, options);
      const result = await rebuild(value);
      assert.deepEqual([result.reason, result.reinstalled], [reason, false], result.error);
      assert.match(result.error, /in place, so the previous one is back/);
      assert.match(result.error, error);
      assert.deepEqual(chromeStarts(value.root), oneStart, "no second start to put it back");
      await assertOldRuntime(value);
    });
  }

  test("a runtime comes back when the new one cannot be moved in", async (t) => {
    const value = fixture(t);
    const result = await rebuild(value, before("renameSync", `(from, to) => {
      if (!to.endsWith("/skill/node_modules") || globalThis.done) return;
      globalThis.done = true;
      throw new Error("no move");
    }`));
    assert.deepEqual([result.reason, result.error], ["install_failed", "no move"]);
    await assertOldRuntime(value);
  });

  test("an outdated runtime comes back too, and the next install tries again", async (t) => {
    const value = fixture(t, { stray: true, download: broken });
    const result = await install(value);
    assert.match(result.error, /in place, so the previous one is back \(launch_failed: .*libgbm/);
    assert.equal(existsSync(join(value.root, "node_modules/stray/marker")), true);
    value.setDownload({});
    assert.equal((await install(value)).ready, true);
    assert.deepEqual(value.leftovers(), []);
  });

  test("a new browser that this host cannot run starts once, in place, and later installs only say why", async (t) => {
    for (const [download, reason, afresh, later] of [
      [broken, "launch_failed", /--rebuild would not help/, /--rebuild replaces/],
      [{ launchError: "No usable sandbox!" }, "sandbox_refused", /host administrator/, /host administrator/],
    ]) {
      const value = fixture(t, { runtime: false, download });
      const first = await install(value);
      assert.deepEqual([first.reason, first.reinstalled], [reason, true], first.error);
      assert.match(first.next, afresh);
      assert.deepEqual(chromeStarts(value.root), oneStart);
      assert.deepEqual(value.leftovers(), []);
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
    ["before the old runtime is moved", {}, "renameSync", `(from) => from.endsWith("${place}")`, undefined, false],
    ["between the two moves", {}, "renameSync", `(from, to) => to.endsWith("${place}")`, "runtime_missing", true],
    ["before the old runtime goes back", { download: broken }, "renameSync", `(from) => from.endsWith("/${previousRuntime}")`, "runtime_missing", true],
    ["before the old runtime is given up", {}, "renameSync", `(from) => from.endsWith("/${previousRuntime}")`, undefined, true],
    ["during the cleanup", {}, "rmSync", '(path) => /staging-\\w+$/.test(path)', undefined, false],
  ]) {
    test(`a kill ${label} leaves a state that the check names and an install gets out of`, async (t) => {
      const value = fixture(t, options);
      const { signal } = await startSetup(value, "--rebuild", before(call, `(...paths) => { if ((${when})(...paths)) process.kill(process.pid, "SIGKILL"); }`)).done;
      assert.equal(signal, "SIGKILL");
      const [rest] = value.leftovers();
      const checked = await check(value);
      assert.equal(checked.reason, inPlace, checked.error);
      assert.ok(checked.note.includes(rest), checked.note);
      assert.equal(checked.note.includes("back by hand"), inPlace !== undefined, checked.note);
      if (holds) assert.equal(existsSync(join(value.root, rest, oldFileAside)), true);
      value.setDownload({});
      const result = await install(value);
      assert.deepEqual([result.ready, result.reinstalled], [true, inPlace !== undefined], result.error);
      assert.deepEqual(value.leftovers(), [rest], "an install removes only its own");
    });
  }

  test("a kill while npm runs leaves npm to end in its own directory, and the working runtime as it was", async (t) => {
    const value = await heldInstall(t, { mode: "--rebuild" });
    value.holder.child.kill("SIGKILL");
    assert.equal(running(value.npm), true);
    value.go();
    await until(() => !running(value.npm), "npm to end");
    const [rest] = value.leftovers();
    assert.equal(existsSync(join(value.root, rest, "node_modules/cliui")), true);
    const result = await install(value);
    assert.deepEqual([result.ready, result.reinstalled, value.leftovers()], [true, false, [rest]], result.error);
    assert.ok(result.note.includes(rest), result.note);
    assert.equal(existsSync(join(value.root, oldFile)), true);
  });

  test("a kill during the check in place leaves a runtime that does not start, and the note leads back to the one that worked", async (t) => {
    const value = fixture(t, { download: { wait: true, ...broken } });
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
    const rebuilding = startSetup(value, "--rebuild");
    await newBrowserStarts(value);
    rebuilding.child.kill("SIGTERM");
    const { code } = await rebuilding.done;
    assert.equal(code, 128 + constants.signals.SIGTERM);
    await assertOldRuntime(value);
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
