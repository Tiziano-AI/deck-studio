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
  realpathSync, renameSync, rmSync, symlinkSync, writeFileSync,
} from "node:fs";
import { constants, tmpdir } from "node:os";
import { delimiter, dirname, join, relative, resolve } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { browserVersion, qualifiedBrowserVersion, verifyBrowserMetadata } from "../skills/deck-studio/scripts/browser_contract.mjs";
import { requireSupportedNode } from "../skills/deck-studio/scripts/runtime_check.mjs";
import { npmEntry } from "../skills/deck-studio/scripts/runtime_install.mjs";

const skill = resolve(dirname(fileURLToPath(import.meta.url)), "../skills/deck-studio");
const manifest = JSON.parse(readFileSync(join(skill, "package.json"), "utf8"));
const nested = "node_modules/cliui/node_modules/string-width"; // a real transitive package in a nested place
const extraSkill = "node_modules/playwright-core/lib/SKILL.md";
const pdfLibrary = "node_modules/pdf-lib/cjs/api.js";
const aside = ".runtime-setup/previous_node_modules";
const toBuilt = String.raw`/\.runtime-setup\/[^/]+\/node_modules$/.test(to)`; // where a setup builds has a name of its own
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
  const { script } = JSON.parse(readFileSync(parent + "/download.json", "utf8"));
  appendFileSync(parent + "/downloads.log", path + "\\n");
  mkdirSync(dirname(path), { recursive: true });
  if (script) writeFileSync(path, script, { mode: 0o755 });
}\n`,
  }],
  playwright: [{ type: "module", main: "index.js" }, { "index.js": `import { spawnSync } from "node:child_process";
import "playwright-core";
export const chromium = { async launch({ executablePath, chromiumSandbox }) {
  // As the real one does, unless it is asked for the sandbox.
  const args = ["--headless", ...(chromiumSandbox ? [] : ["--no-sandbox"])];
  const run = spawnSync(executablePath, args, { encoding: "utf8" });
  if (run.status !== 0) throw new Error("browserType.launch: " + run.stderr);
  const page = { async setContent() {}, async screenshot() {}, async goto() {}, async close() {}, locator: () => ({ textContent: async () => [executablePath, ...args].join(" ") }) };
  const newPage = async () => { if (run.stdout) throw new Error("browser.newPage: " + run.stdout); return page; };
  return { newPage, async close() {} };
} };\n` }],
  "playwright-core": [{ main: "index.js" }, { "index.js": 'require("./lib/core.js");\n', "lib/core.js": "" }],
  "pdf-lib": [{ main: "index.js" }, {
    "index.js": 'module.exports = require("./cjs/api.js");\n',
    "cjs/api.js": "exports.PDFDocument = { create: async () => ({ addPage() {}, async save() {} }) };\n",
  }],
  jszip: [{ main: "index.js" }, { "index.js": "module.exports = class { file() { return this; } async generateAsync() {} };\n" }],
  fontverter: [{ main: "index.js" }, { "index.js": "exports.convert = async () => {};\n" }],
  harfbuzzjs: [{ type: "module", main: "index.mjs" }, { "index.mjs": "await null;\nexport class Font {}\n" }], // no require can load it
  "subset-font": [{ main: "index.js" }, { "index.js": "module.exports = async () => {};\n" }],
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
/** The complete lines, none without a file: the writer may still be at work. */
const lines = (path) => (existsSync(path) ? readFileSync(path, "utf8") : "").split("\n").slice(0, -1);
// The browser records its starts beside itself, so that the record moves with it.
const chromeStarts = (root) => lines(`${chromePath(root)}.log`);
const oneStart = ["--version", "--headless"];
const oldFile = "node_modules/cliui/old.js"; // tells the fixture's runtime from a new one
/** `pageError`: it starts, but can't open a page; `directly`: what it says when started without Playwright. `wait`: once started, run until the file "go" appears. */
const chromeScript = ({ version = `Google Chrome for Testing ${browserVersion}`, versionError = "", versionExit = versionError ? 127 : 0, launchError = "", pageError = "", directly = "", wait = false } = {}) => `#!/bin/sh
echo "$1" >> "$0.log"
if [ "$1" = "--version" ]; then echo "${version}"; echo "${versionError}" >&2; exit ${versionExit}; fi
if [ "$3" = "--dump-dom" ]; then echo "${directly}" >&2; exit 0; fi
${wait ? 'while [ -d "$DECKS_TEST_PARENT" ] && [ ! -e "$DECKS_TEST_PARENT/go" ]; do /bin/sleep 0.05; done' : ""}
printf %s "${pageError}"; echo "${launchError}" >&2; exit ${launchError ? 1 : 0}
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
     * `hold`: wait for the file "go" before writing; `stubborn`: also ignore stop signals, as its child always does;
     * `stalled`: wait for it in one piece of work, and notice nothing before all is written.
     */
    setNpm: ({ changed, ...options }) => writeFileSync(join(parent, "npm.json"), JSON.stringify({ files: { ...runtimeFiles(lock), [extraSkill]: "a dependency's skill", ...changed }, exitCode: 0, ...options })),
    setDownload: (options) => writeFileSync(join(parent, "download.json"), JSON.stringify({ script: options && chromeScript(options) })),
    go: () => writeFileSync(join(parent, "go"), ""),
    leftovers: () => readdirSync(root).filter((name) => name.startsWith(".runtime")),
  };
  value.setNpm(npm);
  value.setDownload(download);
  writeFileSync(join(parent, "npm-cli.cjs"), npmStandIn);
  for (const directory of ["path", "bin"]) mkdirSync(join(parent, directory));
  symlinkSync("../npm-cli.cjs", join(parent, "path/npm"));
  symlinkSync(process.execPath, join(parent, "bin/node"));
  return value;
}

const npmStandIn = `const fs = require("node:fs");
const { dirname, join } = require("node:path");
const { spawn } = require("node:child_process");
const cwd = process.cwd();
const config = JSON.parse(fs.readFileSync(join(__dirname, "npm.json"), "utf8"));
const child = config.hold && spawn(process.execPath, ["-e", 'process.on("SIGTERM", () => {}); process.on("SIGHUP", () => {}); process.on("SIGINT", () => {}); console.log("up"); setInterval(() => {}, 1000)'], { stdio: ["ignore", "pipe", "ignore"] });
if (config.stubborn) for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"]) process.on(signal, () => fs.appendFileSync(join(__dirname, "signals.log"), signal + "\\n"));
const going = () => fs.existsSync(join(__dirname, "go"));
function log() {
  fs.appendFileSync(join(__dirname, "npm.log"), JSON.stringify({ argv: process.argv.slice(2), cwd, pid: process.pid, child: child ? child.pid : null }) + "\\n");
  if (!config.stalled) return;
  while (!going()) Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 25);
  finish();
}
function finish() {
  if (child) child.kill("SIGKILL");
  write();
  process.exit(config.exitCode);
}
function write() {
  let root = process.argv[process.argv.indexOf("--prefix") + 1];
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
  if (config.hold && !going()) return;
  clearInterval(timer);
  finish();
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
/** The check of a new runtime in place. */
const newBrowserStarts = ({ root }) => until(() => !existsSync(join(root, oldFile)) && chromeStarts(root).length === 2, "the new browser to start");
/** The fixture's runtime is in place and works, and nothing is left of a setup. */
async function assertOldRuntime(value) {
  assert.equal(existsSync(join(value.root, oldFile)), true, "the runtime is lost");
  assert.equal((await check(value)).ready, true);
  assert.deepEqual(value.leftovers(), []);
}
/** Does to the letter what a result says about the work directory, for a reader who knows that no setup is running.
 *  `supply` gives the computer what the check says it lacks. */
async function follow(text, value, supply) {
  const [, proved, previous, old, from, to, directory] = /If none is running, run setup_runtime\.mjs --check\. If that says ready, delete (\S+)\. If it names something that this computer lacks, such as a system library or a supported Node\.js, repeat the check once that is there, or on a computer that has it\. Otherwise: if (\S+) exists, delete (\S+), if it is there, and move (\S+) to (\S+); then delete (\S+?)(?: and run setup again)?\.$/.exec(text);
  let { ready } = await check(value);
  if (!ready && supply) { supply(); ({ ready } = await check(value)); }
  if (ready) return rmSync(proved, { recursive: true });
  if (existsSync(previous)) {
    if (existsSync(old)) rmSync(old, { recursive: true });
    renameSync(from, to);
  }
  rmSync(directory, { recursive: true });
}
const running = (pid) => { try { process.kill(pid, 0); return true; } catch { return false; } };

/** An install whose npm is running and waits for the file "go"; later runs of npm do not wait. */
async function heldInstall(t, { npm, mode = "--install", ...options } = {}) {
  const value = fixture(t, { ...options, npm: { hold: true, ...npm } });
  const holder = startSetup(value, mode);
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
  return { ...value, holder, npm: pid, npmChild: child };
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
const refused = { launchError: "No usable sandbox!" };
// From Ubuntu 24.04, shortened: Playwright's report of a refusal, with Chromium's own inside it.
const ubuntuRefusal = `Target page, context or browser has been closed
Browser logs:
Chromium sandboxing failed!
================================
To avoid the sandboxing issue, do either of the following:
  - (preferred): Configure your environment to support sandboxing
  - (alternative): Launch Chromium without sandbox using 'chromiumSandbox: false' option
================================
Call log:
  - [pid=7][err] [7:7:1229/002515.699799:FATAL:content/browser/zygote_host/zygote_host_impl_linux.cc:145] No usable sandbox!
  - [pid=7][err] If you want to live dangerously and need an immediate workaround, you can try using --no-sandbox.
  - [pid=7][err] Received signal 6
  - [pid=7][err] #0 0x63fb93f38afa (chrome+0x5b59af9)`;

describe("--check", { concurrency: 4 }, () => {
  test("reports a complete runtime ready, and starts its browser wherever the package lies", async (t) => {
    const { root, parent } = fixture(t);
    const value = { parent, root: join(parent, ".runtime-setup") };
    renameSync(root, value.root);
    const result = await check(value);
    assert.equal(result.ready, true, result.error);
    assert.equal(result.chromium, chromePath(value.root));
    assert.equal(result.probes.sandbox, "on");
    assert.equal(result.versions["pdf-lib"], manifest.dependencies["pdf-lib"]);
    assert.equal(result.note, undefined);
    assert.deepEqual(chromeStarts(value.root), oneStart);
  });

  test("says that a setup directory is there, puts its way out before diagnosis, and sends nobody back into setup after a refused sandbox", async (t) => {
    for (const [chrome, reason, end, next] of [
      [{}, undefined, / and run setup again\.$/, /^undefined$/],
      [broken, "launch_failed", / and run setup again\.$/, /^If one is running, .* and run setup again\.$/],
      [refused, "sandbox_refused", /; then delete \S+\.runtime-setup\.$/, /^Stop for the host administrator/],
    ]) {
      const value = fixture(t, { chrome });
      writeFiles(value.root, { ".runtime-setup/pid": "" });
      const result = await check(value);
      assert.equal(result.reason, reason, result.error);
      assert.match(result.note, /or one was cut off: \S+\.runtime-setup \(its process is not known\)\. If one is running, here or on another computer that uses this folder, let it finish: /);
      assert.match(result.note, end);
      assert.match(String(result.next), next);
    }
  });

  test("repeats a refusal, but neither its crash dump nor the advice to switch the sandbox off", async (t) => {
    for (const chrome of [{ launchError: ubuntuRefusal }, { versionError: ubuntuRefusal }, { pageError: ubuntuRefusal }]) {
      const result = await check(fixture(t, { chrome }));
      assert.equal(result.reason, "sandbox_refused");
      assert.match(result.error, /administrator.*FATAL:.*No usable sandbox!$/);
      assert.doesNotMatch(result.error, /administrator.*administrator|no-sandbox|chromiumSandbox|dangerously|signal 6|0x63fb/);
    }
    const root = "Running as root without --no-sandbox is not supported. See https://crbug.com/638180.";
    for (const [chrome, said] of [
      [{ launchError: root }, /as an ordinary user\. See https:\/\/crbug\.com\/638180\.$/],
      [{ launchError: "No usable sandbox! You can try using --no-sandbox." }, /No usable sandbox!$/],
      [{ version: "No usable sandbox!", versionError: "If you want --no-sandbox" }, /No usable sandbox!$/],
    ]) {
      const result = await check(fixture(t, { chrome }));
      assert.equal(result.reason, "sandbox_refused");
      assert.match(result.error, said);
      assert.doesNotMatch(result.error, /no-sandbox/);
    }
  });

  test("speaks for one runtime, and only a refused sandbox outlasts a replacement", async (t) => {
    for (const [launchError, reason] of [["", "runtime_missing"], [refused.launchError, "sandbox_refused"]]) {
      const value = fixture(t, { chrome: { wait: true, launchError } });
      const [live, other] = [join(value.root, "node_modules"), join(value.parent, "other")];
      cpSync(live, other, { recursive: true });
      const checking = startSetup(value, "--check");
      await until(() => chromeStarts(value.root).length === 2, "the browser to start");
      renameSync(live, join(value.parent, "replaced"));
      renameSync(other, live);
      value.go();
      const { result } = await checking.done;
      assert.equal(result.reason, reason, result.error);
      if (!launchError) assert.match(result.error, /replaced during the check/);
    }
  });

  test("a check that began without a runtime says so, even if one is put in place meanwhile", async (t) => {
    const value = fixture(t);
    const [live, elsewhere] = [join(value.root, "node_modules"), join(value.parent, "elsewhere")];
    renameSync(live, elsewhere);
    const result = await run(value, "--check", before("readdirSync", `() => { if (!fs.existsSync(${JSON.stringify(live)})) fs.renameSync(${JSON.stringify(elsewhere)}, ${JSON.stringify(live)}); }`));
    assert.equal(result.reason, "runtime_missing", result.error);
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
    ["a package.json without a version", write("node_modules/cliui/package.json", '{"version":null}'), "runtime_outdated", /cliui \(no version/],
    ["an optional package without a version", write("node_modules/other-platform/package.json", "{}"), "runtime_outdated", /other-platform \(no version/],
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
    ["a link to nowhere where a package keeps its own", ({ root }) => symlinkSync("/nowhere", join(root, "node_modules/pdf-lib/node_modules")), "runtime_outdated", /pdf-lib\/node_modules$/],
    ["the browser absent", ({ root }) => rmSync(chromePath(root)), "runtime_missing", /is not installed/],
    ["a browser behind a link", ({ root }) => link(dirname(chromePath("")))({ root, parent: dirname(root) }), "package_invalid", /not behind a link/],
    ["a browser that is a directory", ({ root }) => { rmSync(chromePath(root)); mkdirSync(chromePath(root)); }, "launch_failed", /is not a file/],
    ["a browser that this user cannot run", ({ root }) => chmodSync(chromePath(root), 0o644), "launch_failed", /EACCES/],
    ["another browser version", chrome({ version: "Google Chrome for Testing 160.0.8195.18" }), "runtime_outdated", /found "Google Chrome for Testing 160\.0\.8195\.18"/],
    ["a browser that lacks a system library", chrome({ versionError: "libnss3.so: cannot open" }), "launch_failed", /exit 127.*libnss3/],
    ["a browser that stops while starting", chrome(broken), "launch_failed", /libgbm/],
    ["a browser that lacks a library under a path like the sandbox's", chrome({ launchError: "/opt/sandbox/linux/libgbm.so.1: cannot open" }), "launch_failed", /libgbm/],
    ["a browser whose first child lacks a library", chrome({ launchError: "Zygote process exited prematurely with exit code 127 (error while loading shared libraries: libgbm.so.1)" }), "launch_failed", /libgbm/],
    ["a browser that cannot start another process", chrome({ launchError: zygoteHost("Check failed: process.IsValid(). Failed to launch zygote process") }), "launch_failed", /Failed to launch/],
    ["a sandbox refused, in Chromium's words", chrome({ launchError: zygoteHost("No usable sandbox!") }), "sandbox_refused", /No usable sandbox/],
    ["a browser whose first child ends without a reason", chrome({ launchError: zygoteHost("Zygote process exited prematurely with exit code 137") }), "launch_failed", /exit code 137/],
    ["a sandbox refused inside another one on a Mac", chrome({ pageError: "browser.newPage: Target crashed ", directly: "sandbox initialization failed: Operation not permitted" }), "sandbox_refused", /itself runs inside a sandbox.*Operation not permitted$/],
    ["a browser that a sandbox around it stops on a Mac", chrome({ launchError: "[1:2:1229/101500.123456:FATAL:base/apple/mach_port_rendezvous_mac.cc:159] Check failed: kr == KERN_SUCCESS. bootstrap_check_in com.google.chrome.for.testing.MachPortRendezvousServer.1: Permission denied (1100)" }), "sandbox_refused", /itself runs inside a sandbox.*\(1100\)$/],
    ["a page that crashes for another reason", chrome({ pageError: "browser.newPage: Target crashed ", directly: "GPU process exited" }), "launch_failed", /Target crashed/],
    ["a sandbox refused, in a fatal message of its own source", chrome({ launchError: "[7:7:1228/101500.123456:FATAL:sandbox/linux/services/credentials.cc:131] Check failed: . : Permission denied (13)" }), "sandbox_refused", /Permission denied/],
    ["a sandbox refused before the version is printed", chrome({ versionError: zygoteHost("No usable sandbox!") }), "sandbox_refused", /No usable sandbox/],
    ["a sandbox refused on stdout, in place of the version", chrome({ version: refused.launchError }), "sandbox_refused", /No usable sandbox/],
    ["a sandbox refused on stderr, beside the version", chrome({ versionError: refused.launchError, versionExit: 0 }), "sandbox_refused", /No usable sandbox/],
    ["a sandbox refused, in Playwright's words", chrome({ launchError: "Chromium sandboxing failed!" }), "sandbox_refused", /sandboxing failed/],
    ["a launcher that no longer asks for the sandbox", ({ root }) => {
      const path = join(root, "scripts/browser_runtime.mjs");
      const source = readFileSync(path, "utf8");
      assert.ok(source.includes(", chromiumSandbox: true"));
      writeFileSync(path, source.replace(", chromiumSandbox: true", ""));
    }, "package_invalid", /with --no-sandbox/],
    ["a browser that doesn't show how it was started", ({ root }) => {
      const path = join(root, "node_modules/playwright/index.js");
      const source = readFileSync(path, "utf8"), shown = '[executablePath, ...args].join(" ")';
      assert.ok(source.includes(shown));
      writeFileSync(path, source.replace(shown, '""'));
    }, "package_invalid", /did not show the switches/],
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
    assert.deepEqual([result.ready, result.reinstalled, result.note], [true, true, undefined], result.error ?? result.note);
    const [{ argv, cwd }] = value.npmRuns();
    assert.deepEqual(argv, ["ci", "--prefix", cwd, "--ignore-scripts", "--omit=dev", "--no-audit", "--no-fund"]);
    assert.deepEqual(chromeStarts(value.root), oneStart);
    assert.equal(existsSync(join(value.root, extraSkill)), false, "a dependency's skill was left in place");
    assert.deepEqual(value.leftovers(), []);
    const again = await install(value);
    assert.deepEqual([again.ready, again.reinstalled], [true, false], again.error);
    assert.equal(value.npmRuns().length, 1);
  });

  test("installs from read-only scripts and leaves nothing behind", async (t) => {
    const value = fixture(t, { runtime: false });
    writeFiles(value.root, { "scripts/__pycache__/checker.pyc": "" });
    for (const name of ["scripts/__pycache__", "scripts"]) chmodSync(join(value.root, name), 0o555);
    const result = await install(value);
    for (const name of ["scripts", "scripts/__pycache__"]) chmodSync(join(value.root, name), 0o755); // so that the fixture can be removed
    assert.deepEqual([result.ready, result.note], [true, undefined], result.error ?? result.note);
    assert.deepEqual(value.leftovers(), []);
  });

  test("a second setup changes nothing while one runs, and says whose the directory is", async (t) => {
    const value = await heldInstall(t, { stray: true });
    for (const mode of ["--install", "--rebuild"]) {
      const { code, result } = await startSetup(value, mode).done;
      assert.deepEqual([code, result.reason], [1, "setup_running"], result.error);
      assert.ok(result.error.includes(`${join(value.root, ".runtime-setup")} (made by process ${value.holder.child.pid}; a process with that number runs on this computer now)`), result.error);
      assert.match(result.next, /^If one is running, .* let it finish: .* If none is running, run setup_runtime\.mjs --check\. /);
      assert.equal((await check(value)).note, `${result.error} ${result.next}`, "one text everywhere");
    }
    assert.equal(value.npmRuns().length, 1);
    value.go();
    const { result } = await value.holder.done;
    assert.deepEqual([result.ready, result.reinstalled, result.note], [true, true, undefined], result.error ?? result.note);
    assert.deepEqual(value.leftovers(), []);
  });

  test("an install that finds a runtime ready beside a setup says that only a later check counts", async (t) => {
    const value = fixture(t);
    writeFiles(value.root, { ".runtime-setup/pid": `${process.pid}`, [`${aside}/marker`]: "" });
    const { code, result } = await startSetup(value, "--install").done;
    assert.deepEqual([code, result.ready, result.reinstalled], [0, true, false], result.error);
    assert.match(result.note, /only a check after its end counts, because it can still replace this runtime\./);
    assert.deepEqual(value.npmRuns(), []);
  });

  test("a check doesn't call a runtime ready that another setup takes back during it", async (t) => {
    // The setup puts the earlier runtime back at the worst moment: whenever the check looks for the setup's directory.
    const value = fixture(t);
    writeFiles(value.root, { ".runtime-setup/pid": `${process.pid}`, [`${aside}/marker`]: "" });
    const [work, live, previous] = [".runtime-setup", "node_modules", aside].map((name) => JSON.stringify(join(value.root, name)));
    const result = await run(value, "--check", before("existsSync", `(path) => {
      if (path !== ${work} || globalThis.done) return;
      globalThis.done = true;
      fs.rmSync(${live}, { recursive: true });
      fs.renameSync(${previous}, ${live});
      fs.rmSync(${work}, { recursive: true });
    }`));
    assert.deepEqual([result.ready, result.reason], [false, "runtime_missing"], result.error);
    assert.match(result.error, /was replaced during the check/);
  });

  test("of two setups that both saw no runtime, the later one finds the other's and keeps it", async (t) => {
    const value = fixture(t, { runtime: false });
    const saw = join(value.parent, "saw");
    const later = startSetup(value, "--install", before("mkdirSync", `(path) => {
      if (!path.endsWith("/.runtime-setup")) return;
      fs.writeFileSync(${JSON.stringify(saw)}, "");
      while (!fs.existsSync(${JSON.stringify(join(value.parent, "go"))})) Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 25);
    }`));
    await until(() => existsSync(saw), "the later setup to have seen nothing");
    assert.equal((await install(value)).ready, true);
    value.go();
    const { result } = await later.done;
    assert.deepEqual([result.ready, result.reinstalled, result.note], [true, false, undefined], result.error ?? result.note);
    assert.equal(value.npmRuns().length, 1);
    assert.deepEqual(value.leftovers(), []);
  });

  for (const [signal, stubborn] of [["SIGINT", false], ["SIGHUP", false], ["SIGTERM", true]]) {
    test(`${signal} ends ${stubborn ? "even an npm that ignores it" : "npm and what npm started"}, and the old runtime stays`, async (t) => {
      const value = await heldInstall(t, { npm: { stubborn }, mode: "--rebuild" });
      value.holder.child.kill(signal);
      const { code, result } = await value.holder.done;
      assert.deepEqual([code, result.reason], [128 + constants.signals[signal], "install_failed"]);
      // It could have ended by itself: Playwright closes its browser when it is asked to stop, not when it is killed.
      if (stubborn) assert.deepEqual(value.signals(), [signal]);
      await until(() => !running(value.npm) && !running(value.npmChild), "npm and its child to end");
      await assertOldRuntime(value);
    });
  }

  for (const [label, options, error] of [
    ["npm failed", { npm: { exitCode: 3 } }, /npm ci failed \(exit 3\)/],
    ["lacks a file", { npm: { changed: { "node_modules/playwright-core/lib/core.js": undefined } } }, /was not installed \(runtime_missing: .*core\.js/],
    ["would come from changed metadata", { metadata: "changed" }, /download failed \(exit 1\)/],
    ["lacks the browser", { download: false }, /was not installed \(runtime_missing: .*Chrome for Testing/],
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
    ["is refused the sandbox", { download: refused }, /sandbox_refused: .*No usable sandbox/, "sandbox_refused"],
  ]) {
    test(`a runtime comes back when its replacement ${label}`, async (t) => {
      const value = fixture(t, options);
      const result = await rebuild(value);
      assert.deepEqual([result.reason, result.reinstalled], [reason, false], result.error);
      assert.match(result.error, /in place .*The previous runtime is back in place\.$/s);
      assert.match(result.error, error);
      await assertOldRuntime(value);
    });
  }

  const place = "/skill/node_modules";
  for (const [label, when] of [["the old one cannot be moved aside", `from.endsWith("${place}")`], ["the new one cannot be moved in", `to.endsWith("${place}")`]]) {
    test(`a runtime stays when ${label}`, async (t) => {
      const value = fixture(t);
      const result = await rebuild(value, before("renameSync", `(from, to) => { if (!globalThis.done && ${when}) { globalThis.done = true; throw new Error("no move"); } }`));
      assert.equal(result.reason, "install_failed");
      assert.match(result.error, /^no move/);
      await assertOldRuntime(value);
    });
  }

  for (const [label, when, newOne] of [
    ["the new runtime cannot be moved out of its place", toBuilt, /^node_modules$/],
    ["the old runtime cannot be moved into its place", `from.endsWith("${aside}")`, /^\.runtime-setup\/[^/]+\/node_modules$/],
  ]) {
    for (const download of [broken, refused]) {
      test(`where ${label}, the result names both and how to restore the old one${download === refused ? ", and stays a refusal" : ""}`, async (t) => {
        const value = fixture(t, { download });
        const result = await rebuild(value, before("renameSync", `(from, to) => { if (${when}) throw new Error("no move"); }`));
        assert.equal(result.reason, download === refused ? "sandbox_refused" : "install_failed");
        assert.ok(result.error.includes(download.launchError), result.error);
        const [, old, built] = /could not be moved back \(no move\)\. It lies in (\S+), and the new one in (\S+)\.$/.exec(result.error) ?? assert.fail(result.error);
        assert.equal(old, join(value.root, aside));
        assert.match(relative(value.root, built), newOne);
        assert.equal(existsSync(built), true, "the new runtime lies elsewhere");
        assert.equal(existsSync(join(value.root, aside, "cliui/old.js")), true, "the old runtime is lost");
        if (download === refused) assertNoSetupAgain(result);
        await follow(result.note ?? result.next, value);
        await assertOldRuntime(value);
      });
    }
  }
  /** After a refused sandbox, only the administrator is left. */
  function assertNoSetupAgain(result) {
    assert.match(result.next, /^Stop for the host administrator/);
    assert.doesNotMatch(JSON.stringify(result), /again|--install|--rebuild/);
  }

  test("a stop signal between the two moves brings the old runtime back", async (t) => {
    const value = fixture(t);
    const { code, result } = await startSetup(value, "--rebuild", before("renameSync", `(from, to) => { if (to.endsWith("${place}") && !globalThis.done) { globalThis.done = true; process.kill(process.pid, "SIGTERM"); } }`)).done;
    assert.deepEqual([code, result.reason], [128 + constants.signals.SIGTERM, "install_failed"], result.error);
    assert.match(result.error, /Interrupted by SIGTERM/);
    await assertOldRuntime(value);
  });

  test("a stop signal during the check in place brings the old runtime back", async (t) => {
    const value = fixture(t, { download: { wait: true } });
    const rebuilding = startSetup(value, "--rebuild");
    await newBrowserStarts(value);
    rebuilding.child.kill("SIGTERM");
    const { code, result } = await rebuilding.done;
    assert.deepEqual([code, result.reason], [128 + constants.signals.SIGTERM, "install_failed"], result.error);
    await assertOldRuntime(value);
  });

  for (const runtime of [true, false]) {
    test(`a refusal that is already printed outlasts a stop signal, ${runtime ? "and the old runtime comes back" : "and a runtime that replaced none stays"}`, async (t) => {
      const value = fixture(t, { runtime, download: refused });
      // The process of the check in place goes on after it has printed its result.
      const printed = join(value.parent, "printed");
      writeFileSync(join(value.root, "scripts/runtime_check.mjs"), `
if (existsSync(previousRuntime) === ${runtime} && existsSync(workDirectory) && existsSync(live)) {
  const print = console.log;
  console.log = (text) => { print(text); process.getBuiltinModule("node:fs").writeFileSync(${JSON.stringify(printed)}, ""); setInterval(() => {}, 1000); };
}\n`, { flag: "a" });
      const installing = startSetup(value, runtime ? "--rebuild" : "--install");
      await until(() => existsSync(printed), "the refusal to be printed");
      installing.child.kill("SIGTERM");
      const { result } = await installing.done;
      assert.deepEqual([result.reason, result.reinstalled], ["sandbox_refused", !runtime], result.error);
      assert.match(result.error, /No usable sandbox.*Interrupted by SIGTERM/s);
      assertNoSetupAgain(result);
      if (runtime) await assertOldRuntime(value);
      else assert.deepEqual([(await check(value)).reason, value.leftovers()], ["sandbox_refused", []]);
    });
  }

  test("an outdated runtime comes back too, and the next install tries again", async (t) => {
    const value = fixture(t, { stray: true, download: broken });
    const result = await install(value);
    assert.match(result.error, /launch_failed: .*libgbm.*The previous runtime is back/s);
    assert.equal(existsSync(join(value.root, "node_modules/stray/marker")), true);
    value.setDownload({});
    assert.equal((await install(value)).ready, true);
    assert.deepEqual(value.leftovers(), []);
  });

  test("a new browser that this host cannot run starts once, in place, and later installs only say why", async (t) => {
    for (const [download, reason, afresh, later] of [
      [broken, "launch_failed", /--rebuild would not help/, /--rebuild replaces/],
      [refused, "sandbox_refused", /host administrator/, /host administrator/],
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

  test("both modes install a runtime that is missing or outdated", async (t) => {
    for (const mode of ["--install", "--rebuild"]) for (const options of [{ runtime: false }, { stray: true }]) {
      const result = await run(fixture(t, options), mode);
      assert.deepEqual([result.ready, result.reinstalled], [true, true], result.error);
    }
  });

  test("--rebuild changes nothing where a new runtime cannot help", async (t) => {
    const linked = fixture(t), refusing = fixture(t, { chrome: refused });
    renameSync(join(linked.root, "node_modules/cliui"), join(linked.parent, "cliui"));
    symlinkSync(join(linked.parent, "cliui"), join(linked.root, "node_modules/cliui"));
    for (const [value, reason] of [[linked, "package_invalid"], [refusing, "sandbox_refused"]]) {
      const result = await rebuild(value);
      assert.deepEqual([result.reason, result.reinstalled], [reason, false], result.error);
      assert.deepEqual(value.npmRuns(), []);
    }
    assert.deepEqual(chromeStarts(refusing.root), oneStart);
  });

  /**
   * After a rebuild of a working runtime was killed outright: another setup is only told what to do. Doing
   * that to the letter leaves a working runtime, the old one unless the new one proves itself, and frees setup.
   */
  async function assertWayOut(value, kept = true) {
    const runs = value.npmRuns().length;
    const told = await install(value);
    assert.ok(told.ready || told.next, "a runtime that is not ready names the next step");
    await follow(told.ready ? told.note : told.next, value);
    assert.equal(value.npmRuns().length, runs, "a leftover did not stop the next setup");
    const checked = await check(value);
    assert.deepEqual([checked.ready, checked.note], [true, undefined], checked.error);
    assert.equal(existsSync(join(value.root, oldFile)), kept);
    value.setDownload({});
    const result = await rebuild(value);
    assert.deepEqual([result.ready, result.reinstalled, value.leftovers()], [true, true, []], result.error);
  }

  for (const [label, download, call, when, kept] of [
    ["before the directory names its process", {}, "writeFileSync", `(path) => path.endsWith("/.runtime-setup/pid")`],
    ["before the old runtime is moved aside", {}, "renameSync", `(from) => from.endsWith("${place}")`],
    ["between the two moves", {}, "renameSync", `(from, to) => to.endsWith("${place}")`],
    ["before the new runtime, which failed, is moved out", broken, "renameSync", `(from, to) => ${toBuilt}`],
    ["before the old runtime goes back", broken, "renameSync", `(from, to) => from.endsWith("${aside}") && to.endsWith("${place}")`],
    ["after the old runtime went back", broken, "rmSync", '(path) => path.endsWith("/.runtime-setup")'],
    ["after the new runtime proved itself", {}, "renameSync", `(from, to) => from.endsWith("${aside}") && !to.endsWith("${place}")`, false],
    ["while the old runtime is deleted", {}, "rmSync", `(path) => {
      if (!path.endsWith("/.runtime-setup")) return false;
      for (const name of fs.readdirSync(path)) fs.rmSync(path + "/" + name + "/playwright-core", { recursive: true, force: true });
      return true;
    }`, false],
  ]) {
    test(`a kill ${label} has a way out`, async (t) => {
      const value = fixture(t, { download });
      const { signal } = await startSetup(value, "--rebuild", before(call, `(...paths) => { if ((${when})(...paths)) process.kill(process.pid, "SIGKILL"); }`)).done;
      assert.equal(signal, "SIGKILL");
      assert.deepEqual(value.leftovers(), [".runtime-setup"]);
      await assertWayOut(value, kept);
    });
  }

  test("a new runtime that works stays when the computer lacked a library after the kill", async (t) => {
    const value = fixture(t);
    await startSetup(value, "--rebuild", before("renameSync", `(from, to) => { if (from.endsWith("${aside}") && !to.endsWith("${place}")) process.kill(process.pid, "SIGKILL"); }`)).done;
    const chrome = (options) => writeFileSync(chromePath(value.root), chromeScript(options));
    chrome(broken);
    const { reason, next } = await check(value);
    assert.equal(reason, "launch_failed");
    await follow(next, value, () => chrome({}));
    assert.equal((await check(value)).ready, true);
    assert.equal(existsSync(join(value.root, oldFile)), false, "the old runtime is back");
  });

  test("a kill while npm runs ends npm too, which writes nothing into the next setup, and has a way out", async (t) => {
    // It ignores stop signals and waits for the file "go", so nothing else ends it here.
    const value = await heldInstall(t, { mode: "--rebuild", npm: { stubborn: true } });
    value.holder.child.kill("SIGKILL");
    await until(() => !running(value.npm) && !running(value.npmChild), "npm and its child to end");
    assert.equal(readdirSync(join(value.root, ".runtime-setup"), { recursive: true }).some((path) => path.endsWith("node_modules")), false, "npm wrote after the kill");
    const { pid } = value.holder.child;
    assert.ok((await check(value)).note.includes(`(made by process ${pid}; no process with that number runs on this computer now)`));
    await assertWayOut(value);
  });

  test("an npm that hangs when its setup is killed writes nothing into the next setup's runtime", async (t) => {
    const late = "node_modules/cliui/late.js";
    const value = await heldInstall(t, { mode: "--rebuild", npm: { stalled: true, changed: { [late]: "" } } });
    value.holder.child.kill("SIGKILL");
    await until(() => value.holder.child.signalCode, "the setup to end");
    rmSync(join(value.root, ".runtime-setup"), { recursive: true });
    value.setNpm({ hold: true });
    const next = startSetup(value, "--rebuild");
    await until(() => value.npmRuns().length === 2, "the next npm to start");
    assert.equal(running(value.npm), true, "nothing is left to write");
    value.go();
    await until(() => !running(value.npm), "the first npm to end");
    const { result } = await next.done;
    assert.deepEqual([result.ready, result.reinstalled, value.leftovers()], [true, true, []], result.error ?? result.note);
    assert.equal(existsSync(join(value.root, late)), false, "the runtime holds a file of the killed setup");
  });

  for (const [label, download, reason] of [["does not start", broken, "launch_failed"], ["works", {}, undefined]]) {
    test(`a kill during the check in place has a way out, with a new runtime that ${label}`, async (t) => {
      const value = fixture(t, { download: { wait: true, ...download } });
      const rebuilding = startSetup(value, "--rebuild");
      await newBrowserStarts(value);
      rebuilding.child.kill("SIGKILL");
      value.go(); // the check outlives its installer
      await rebuilding.done;
      assert.equal((await check(value)).reason, reason);
      await assertWayOut(value, reason !== undefined);
    });
  }

  test("a deletion that fails halfway changes no result and says what is left", { skip: process.getuid?.() === 0 && "root deletes everything" }, async (t) => {
    const value = fixture(t);
    writeFiles(value.root, { "node_modules/cliui/closed/file": "" });
    chmodSync(join(value.root, "node_modules/cliui/closed"), 0o555);
    const result = await rebuild(value);
    chmodSync(join(value.root, ".runtime-setup/discarded/cliui/closed"), 0o755); // so that the fixture can be removed
    assert.deepEqual([result.ready, result.reinstalled], [true, true], result.error);
    assert.match(result.note, /\.runtime-setup could not be deleted \(.*\)\. Delete it/);
    assert.equal(existsSync(join(value.root, aside)), false, "a half-deleted runtime is offered for putting back");
  });

  test("a package that cannot be written stays usable with its runtime, and without one asks for a copy", { skip: process.getuid?.() === 0 && "root writes everywhere" }, async (t) => {
    for (const runtime of [true, false]) {
      const value = fixture(t, { runtime });
      chmodSync(value.root, 0o555);
      const result = await install(value);
      chmodSync(value.root, 0o755); // so that the fixture can be removed
      if (runtime) assert.deepEqual([result.ready, result.reinstalled], [true, false], result.error);
      else assert.match(`${result.reason}: ${result.error} ${result.next}`, /^install_failed: EACCES.* copy that you can write/);
    }
  });

  test("the browser download does not borrow the downloader of the runtime it replaces", async (t) => {
    const { root, parent } = fixture(t);
    const work = join(root, ".runtime-setup");
    mkdirSync(join(work, "scripts"), { recursive: true });
    for (const name of ["install_browser.mjs", "browser_contract.mjs"]) copyFileSync(join(root, "scripts", name), join(work, "scripts", name));
    const { code, stderr } = await start([join(work, "scripts/install_browser.mjs")], { ...process.env, DECKS_TEST_PARENT: parent }).done;
    assert.equal(code, 1);
    assert.match(stderr, /downloader lies outside this package/);
  });

  test("refuses an unsupported Node.js or a linked node_modules before it changes anything", async (t) => {
    const value = fixture(t, { runtime: false });
    const NODE_OPTIONS = "--import=data:text/javascript,Object.defineProperty(process.versions,'node',{value:'26.14.0'})";
    const { code, result } = await start([join(value.root, "scripts/setup_runtime.mjs"), "--install"], { ...process.env, NODE_OPTIONS }).done;
    assert.deepEqual([code, result.reason], [1, "unsupported_node"]);
    writeFiles(value.parent, { "foreign/keep": "" });
    symlinkSync(join(value.parent, "foreign"), join(value.root, "node_modules"));
    assert.match((await install(value)).error, /not a symlink/);
    assert.equal(existsSync(join(value.parent, "foreign/keep")), true);
    assert.deepEqual([value.npmRuns(), value.leftovers()], [[], []]);
  });
});

test("the command line explains itself, refuses other arguments and runs through a link", async (t) => {
  const { root, parent } = fixture(t);
  symlinkSync(join(root, "scripts/setup_runtime.mjs"), join(parent, "linked.mjs"));
  const help = await start([join(parent, "linked.mjs"), "--help"]).done;
  assert.equal(help.code, 0);
  for (const word of ["--check", "--install", "--rebuild", "runtime_missing", "sandbox_refused", "setup_running"]) assert.ok(help.stdout.includes(word), word);
  for (const args of [[], ["--apply"], ["--install", "--rebuild"]]) {
    const { code, result } = await start([join(parent, "linked.mjs"), ...args]).done;
    assert.deepEqual([code, result.reason], [1, "usage_error"]);
  }
  symlinkSync(root, join(parent, "linked"));
  const env = { ...process.env, DECKS_TEST_PARENT: parent };
  for (const [flags, path] of [[[], "linked.mjs"], [[], "linked/scripts/setup_runtime.mjs"], [["--preserve-symlinks", "--preserve-symlinks-main"], "linked/scripts/setup_runtime.mjs"]]) {
    const { result } = await start([...flags, join(parent, path), "--check"], env).done;
    assert.deepEqual([result.ready, result.package], [true, root], result.error);
  }
  rmSync(join(root, "scripts/browser_runtime.mjs"));
  const { result } = await start(["--preserve-symlinks", "--preserve-symlinks-main", join(parent, "linked/scripts/setup_runtime.mjs"), "--check"], env).done;
  assert.equal(result.reason, "package_invalid", result.error);
});
