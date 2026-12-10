/** Isolated setup effects and native package boundaries; no live skills touched. */
import test from "node:test";
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import {
  chmodSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, readlinkSync, realpathSync,
  renameSync, rmSync, symlinkSync, writeFileSync,
} from "node:fs";
import { hostname, tmpdir } from "node:os";
import { basename, delimiter, dirname, join, resolve } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import {
  acquireInstallLock, bundledSkillFiles, checkRuntime, installRuntime, npmEntry, packageConfiguration,
  pruneBundledSkillFiles, releaseInstallLock, removeWorkDirectory, requireSupportedNode, swapRuntime,
} from "../skills/deck-studio/scripts/setup_runtime.mjs";
import { browserVersion, qualifiedBrowserVersion, verifyBrowserMetadata } from "../skills/deck-studio/scripts/browser_contract.mjs";

const repo = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const scripts = join(repo, "skills/deck-studio/scripts");
const setup = join(scripts, "setup_runtime.mjs");
const npmArgs = ["ci", "--ignore-scripts", "--omit=dev", "--workspaces=false", "--no-audit", "--no-fund"];
const dependencySkillPath = "node_modules/playwright-core/lib/tools/trace/SKILL.md";

// Stand-ins for the upstream packages, so the real setup scripts run against a
// constructed package without the prepared runtime or a download. Like the real
// packages, their entries load further files, as ES modules and CommonJS.
const fakeSources = {
  "@puppeteer/browsers": [{ type: "module", main: "main.js" }, {
    "main.js": `export { Browser, computeExecutablePath } from "./lib/browsers.js";\n`,
    "lib/browsers.js": `import { join } from "node:path";
export const Browser = { CHROME: "chrome" };
export const computeExecutablePath = ({ cacheDir, buildId }) => join(cacheDir, "chrome", buildId, "chrome");
`,
  }],
  playwright: [{ type: "module", main: "index.js" }, { "index.js": `import { spawnSync } from "node:child_process";
import "playwright-core";
// Starts the executable: its stderr becomes the launch error, its stdout a screenshot error.
export const chromium = { async launch({ executablePath }) {
  const run = spawnSync(executablePath, ["--headless"], { encoding: "utf8" });
  if (run.status !== 0) throw new Error("browserType.launch: Target page, context or browser has been closed\\nBrowser logs:\\n" + run.stderr);
  return {
    async newPage() { return { async setContent() {}, async screenshot() { if (run.stdout) throw new Error("page.screenshot: " + run.stdout); return Buffer.alloc(1); } }; },
    async close() {},
  };
} };
` }],
  "playwright-core": [{ main: "index.js" }, { "index.js": "module.exports = require('./lib/coreBundle.js');\n", "lib/coreBundle.js": "module.exports = {};\n" }],
  "pdf-lib": [{ main: "index.js" }, {
    "index.js": "exports.PDFDocument = require('./cjs/api/PDFDocument.js');\n",
    "cjs/api/PDFDocument.js": "module.exports = { async create() { return { addPage() {}, async save() { return new Uint8Array(1); } }; } };\n",
  }],
  pptxgenjs: [{ main: "index.js" }, { "index.js": "module.exports = class { addSlide() { return { addText() {} }; } async write() { return Buffer.alloc(1); } };\n" }],
};

function runtimeFiles(lock) {
  // Entries npm itself writes beside the packages, which are not packages.
  const files = { "node_modules/.package-lock.json": "{}", "node_modules/.bin/pptxgenjs": "", "node_modules/cliui/node_modules/.bin/string-width": "" };
  for (const [key, entry] of Object.entries(lock.packages)) {
    // As npm ci --omit=dev on a host that fsevents does not support.
    if (!key || entry.dev || key === "node_modules/fsevents") continue;
    const name = key.split("node_modules/").at(-1);
    const [fields = {}, sources = {}] = fakeSources[name] ?? [];
    files[`${key}/package.json`] = JSON.stringify({ name, version: entry.version, ...fields });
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

function chromeScript({ version = `Google Chrome for Testing ${browserVersion}`, versionCode = 0, versionError = "", launchError = "", screenshotError = "" } = {}) {
  const quote = (text) => `'${text.replaceAll("'", "'\\''")}'`;
  return `#!/bin/sh
if [ "$1" = "--version" ]; then
  printf '%s\\n' ${quote(version)}
  printf '%s' ${quote(versionError)} >&2
  exit ${versionCode}
fi
printf '%s' ${quote(launchError)} >&2
printf '%s' ${quote(screenshotError)}
exit ${launchError ? 1 : 0}
`;
}

const chromePath = (root) => join(root, "node_modules/playwright-core/.local-browsers/chrome", browserVersion, "chrome");

function writeChrome(root, options) {
  mkdirSync(dirname(chromePath(root)), { recursive: true });
  writeFileSync(chromePath(root), chromeScript(options), { mode: 0o755 });
}

/** A Deck Studio package with the real setup scripts and no runtime. */
function fixture(t) {
  const parent = mkdtempSync(join(tmpdir(), "decks-setup-test-"));
  t.after(() => rmSync(parent, { recursive: true, force: true }));
  const root = join(parent, "skill");
  mkdirSync(join(root, "scripts"), { recursive: true });
  const dependencies = { "@puppeteer/browsers": "3.3.2", "pdf-lib": "1.17.1", playwright: "1.65.2", pptxgenjs: "4.0.1" };
  const manifest = { name: "@tiziano-ai/deck-studio", version: "0.1.0", dependencies };
  const lock = { name: manifest.name, version: manifest.version, lockfileVersion: 3, packages: {
    "": manifest,
    "node_modules/@puppeteer/browsers": { version: "3.3.2" },
    "node_modules/cliui": { version: "9.0.1" },
    "node_modules/cliui/node_modules/string-width": { version: "7.2.0" },
    "node_modules/fsevents": { version: "2.3.3", optional: true },
    "node_modules/left-pad": { version: "1.3.0", dev: true },
    "node_modules/yauzl": { version: "3.4.0", devOptional: true },
    "node_modules/pdf-lib": { version: "1.17.1" },
    "node_modules/playwright": { version: "1.65.2" },
    "node_modules/playwright-core": { version: "1.65.2" },
    "node_modules/pptxgenjs": { version: "4.0.1" },
  } };
  writeFileSync(join(root, "package.json"), JSON.stringify(manifest));
  writeFileSync(join(root, "package-lock.json"), JSON.stringify(lock));
  writeFileSync(join(root, "SKILL.md"), "source skill");
  for (const name of ["setup_runtime.mjs", "browser_runtime.mjs", "browser_contract.mjs", "install_browser.mjs"]) {
    copyFileSync(join(scripts, name), join(root, "scripts", name));
  }
  return { root, parent, manifest, lock };
}

/** The same package with a complete runtime that passes --check. */
function prepared(t, chrome) {
  const value = fixture(t);
  writeFiles(value.root, runtimeFiles(value.lock));
  writeChrome(value.root, chrome);
  return value;
}

function dependencySkill(root) {
  const dir = join(root, dirname(dependencySkillPath));
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(root, dependencySkillPath), "dependency instructions");
  writeFileSync(join(dir, "index.js"), "runtime code");
  return dir;
}

const setVersion = (root, key, version) => writeFileSync(join(root, key, "package.json"), JSON.stringify({ name: basename(key), version }));
const workEntries = (root) => readdirSync(root).filter((name) => name.startsWith(".runtime-")).sort();

/** A Node.js process; with `killMs`, one that has not finished by then is killed, so a spin fails instead of hanging. */
function start(args, killMs) {
  const child = spawn(process.execPath, args, { stdio: ["ignore", "pipe", "pipe"] });
  let stdout = "";
  let stderr = "";
  child.stdout.on("data", (chunk) => { stdout += chunk; });
  child.stderr.on("data", (chunk) => { stderr += chunk; });
  const timer = killMs && setTimeout(() => child.kill("SIGKILL"), killMs);
  const done = new Promise((resolveDone) => child.on("close", (code, signal) => { clearTimeout(timer); resolveDone({ code, signal, stdout, stderr }); }));
  return { child, done };
}
const run = (args, killMs) => start(args, killMs).done;

async function parsed(promise) {
  const { code, stdout, stderr } = await promise;
  try {
    return { code, stderr, result: JSON.parse(stdout) };
  } catch {
    return assert.fail(`no JSON result (exit ${code}): ${stdout}${stderr}`);
  }
}

const check = (root, nodeOptions = []) => parsed(run([...nodeOptions, join(root, "scripts/setup_runtime.mjs"), "--check"]));

/**
 * Local stand-ins for npm and the browser download, plus a driver process that
 * calls the real installRuntime with them; nothing reaches a registry or network.
 */
function tools(parent, lock, {
  delayMs = 0, exitCode = 0, signal = null, hold = false, trap = false, browserHold = false, linger = false, chrome, chromeMode = 0o755, omit = [], replace = {},
} = {}) {
  const dir = mkdtempSync(join(parent, "tools-"));
  const paths = { npmLog: join(dir, "npm.log"), browserLog: join(dir, "browser.log"), pids: join(dir, "pids.json"), signals: join(dir, "signals.log") };
  const files = { ...runtimeFiles(lock), [dependencySkillPath]: "dependency instructions", ...replace };
  for (const path of omit) delete files[path];
  // A grandchild that logs and survives SIGTERM: only SIGKILL stops it.
  const grandchild = `const { appendFileSync, renameSync, writeFileSync } = require("node:fs");
const [pids, parentRole, signals] = process.argv.slice(1);
process.on("SIGTERM", () => appendFileSync(signals, "grandchild\\n"));
// Complete once it appears.
writeFileSync(pids + ".part", JSON.stringify({ grandchild: process.pid, [parentRole]: process.ppid }));
renameSync(pids + ".part", pids);
setInterval(() => {}, 1000);`;
  // npm that, as configured, exits, kills itself with a signal, or holds with a grandchild; with
  // `trap` it also logs and survives SIGTERM.
  writeFileSync(join(dir, "npm-cli.cjs"), `const { appendFileSync, mkdirSync, writeFileSync } = require("node:fs");
const { spawn } = require("node:child_process");
const { dirname, join } = require("node:path");
const config = ${JSON.stringify({ files, delayMs, exitCode, signal, hold, trap, ...paths })};
appendFileSync(config.npmLog, JSON.stringify({ argv: process.argv.slice(2), cwd: process.cwd(), execPath: process.execPath,
  path: process.env.PATH, browsersPath: process.env.PLAYWRIGHT_BROWSERS_PATH }) + "\\n");
if (config.trap) process.on("SIGTERM", () => appendFileSync(config.signals, "npm\\n"));
for (const [path, content] of Object.entries(config.files)) {
  mkdirSync(dirname(join(process.cwd(), path)), { recursive: true });
  writeFileSync(join(process.cwd(), path), content);
}
if (config.signal) {
  process.kill(process.pid, config.signal);
} else if (config.hold) {
  spawn(process.execPath, ["-e", ${JSON.stringify(grandchild)}, config.pids, "npm", config.signals], { stdio: "ignore" });
  setInterval(() => {}, 1000);
} else {
  setTimeout(() => process.exit(config.exitCode), config.delayMs);
}
`);
  // The download, which exits at once on SIGTERM. With `browserHold` it holds; with `linger` it
  // finishes; either way it leaves a SIGTERM-surviving child that shares its output.
  writeFileSync(join(dir, "install_browser.mjs"), `import { appendFileSync, existsSync, mkdirSync, writeFileSync } from "node:fs";
import { spawn } from "node:child_process";
import { dirname, join } from "node:path";
const config = ${JSON.stringify({ browserHold, linger, ...paths })};
const [target] = process.argv.slice(2);
appendFileSync(config.browserLog, target + "\\n");
const executable = join(target, "node_modules/playwright-core/.local-browsers/chrome", ${JSON.stringify(browserVersion)}, "chrome");
mkdirSync(dirname(executable), { recursive: true });
writeFileSync(executable, ${JSON.stringify(chromeScript(chrome))}, { mode: ${chromeMode} });
if (config.browserHold || config.linger) {
  // Unreferenced, so the download can exit while it lives.
  spawn(process.execPath, ["-e", ${JSON.stringify(grandchild)}, config.pids, "browser", config.signals], { stdio: "inherit" }).unref();
  while (!existsSync(config.pids)) Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 10);
}
if (config.browserHold) setInterval(() => {}, 1000);
else console.log(JSON.stringify({ executable }));
`);
  writeFileSync(join(dir, "driver.mjs"), `import { pathToFileURL } from "node:url";
const [setup, root, npmCli, browserInstaller] = process.argv.slice(2);
const { installRuntime } = await import(pathToFileURL(setup));
try {
  const result = await installRuntime(root, { npmCli, browserInstaller });
  console.log(JSON.stringify(result));
  if (!result.ready) process.exitCode = 1;
} catch (error) {
  console.log(JSON.stringify({ ready: false, reason: error.reason, error: error.message, signal: error.signal }));
  process.exitCode = 1;
}
`);
  const options = { npmCli: join(dir, "npm-cli.cjs"), browserInstaller: join(dir, "install_browser.mjs") };
  return {
    ...paths, options,
    args: (root) => [join(dir, "driver.mjs"), setup, root, options.npmCli, options.browserInstaller],
    npmRuns: () => (existsSync(paths.npmLog) ? readFileSync(paths.npmLog, "utf8").trim().split("\n").map((line) => JSON.parse(line)) : []),
    // Which stand-ins have received SIGTERM.
    signalled: () => (existsSync(paths.signals) ? readFileSync(paths.signals, "utf8").trim().split("\n").sort() : []),
  };
}

const install = (tool, root) => parsed(run(tool.args(root)));
const deadPid = () => spawnSync(process.execPath, ["-e", ""]).pid;
// Linux names this process's PID namespace; elsewhere there is none to record.
const ownNamespace = (() => { try { return readlinkSync("/proc/self/ns/pid"); } catch { return null; } })();
// This boot's identity as the host reports it: Linux's boot_id, macOS's kern.bootsessionuuid.
const ownBoot = (() => {
  try {
    if (process.platform === "linux") return readFileSync("/proc/sys/kernel/random/boot_id", "utf8").trim() || null;
    if (process.platform === "darwin") return spawnSync("/usr/sbin/sysctl", ["-n", "kern.bootsessionuuid"], { encoding: "utf8" }).stdout.trim() || null;
  } catch {
    // None readable.
  }
  return null;
})();
const otherBoot = "00000000-0000-4000-8000-000000000000";

/** A process that stays alive until the test ends; nothing ever signals it otherwise. */
function liveProcess(t) {
  const child = spawn(process.execPath, ["-e", "setInterval(() => {}, 1000)"], { stdio: "ignore" });
  t.after(() => child.kill("SIGKILL"));
  return child.pid;
}

/** A lock held under `record`, which defaults to this host's PID namespace and boot. */
function holdLock(root, record, name = `owner-${record.token}.json`) {
  const path = join(root, ".runtime-install.lock");
  mkdirSync(path);
  writeFileSync(join(path, name), typeof record === "string" ? record : JSON.stringify({ pidNamespace: ownNamespace, boot: ownBoot, ...record }));
  return path;
}

const lockBody = `import { readFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
// The module is not argv[1], which would make it run as the CLI.
const [root, waitMs, setup] = process.argv.slice(1);
const { acquireInstallLock, releaseInstallLock } = await import(pathToFileURL(setup));
try {
  const held = await acquireInstallLock(root, {}, Number(waitMs));
  const record = JSON.parse(readFileSync(join(held.path, "owner-" + held.token + ".json"), "utf8"));
  releaseInstallLock(held);
  console.log(JSON.stringify({ held, record, log: globalThis.fsLog }));
} catch (error) {
  console.log(JSON.stringify({ error: error.message, code: error.code, log: globalThis.fsLog }));
}`;

/**
 * acquireInstallLock in its own process, after `patch` makes node:fs, node:child_process or
 * process.kill there behave as a host or a racing install would. It must report within 10 s of its wait.
 */
function lockProcess(realRoot, patch, waitMs = 300) {
  const preload = `import fs from "node:fs";
import childProcess from "node:child_process";
import { syncBuiltinESMExports } from "node:module";
const fsLog = globalThis.fsLog = [];
${patch}
syncBuiltinESMExports();`;
  const args = ["--import", `data:text/javascript,${encodeURIComponent(preload)}`, "--input-type=module", "-e", lockBody, "--", realRoot, String(waitMs), setup];
  return parsed(run(args, waitMs + 10000));
}

// Logs every process.kill call, signal 0 included.
const killLog = `const kill = process.kill;
process.kill = function (pid, signal) { fsLog.push(["kill", pid, signal]); return kill.call(this, pid, signal); };`;

async function waitFor(probe, ms = 15000) {
  const end = Date.now() + ms;
  for (;;) {
    try {
      const value = probe();
      if (value) return value;
    } catch {
      // Not there yet.
    }
    if (Date.now() > end) assert.fail("timed out waiting");
    await sleep(25);
  }
}

async function gone(pid, ms = 5000) {
  const end = Date.now() + ms;
  for (;;) {
    try { process.kill(pid, 0); } catch (error) { if (error.code === "ESRCH") return true; throw error; }
    if (Date.now() > end) return false;
    await sleep(25);
  }
}

test("the security runtime floor is specific to each supported release line", () => {
  for (const version of ["20.20.2", "22.24.0", "24.22.3", "24.23.0", "24.24.0-rc.1", "25.0.0", "26.0.0", "26.13.1", "26.14.0", "26.15.0-rc.1", "27.0.0"]) {
    assert.throws(() => requireSupportedNode(version), { reason: "unsupported_node", message: /Node.js >=24\.24\.0 <25 or >=26\.15\.0 <27 is required/ });
  }
  for (const version of ["24.24.0", "24.24.1", "24.25.0", "26.15.0", "26.15.1", "26.16.0"]) {
    // Security admission is not an exact patch pin or producer qualification.
    assert.doesNotThrow(() => requireSupportedNode(version));
  }
});

test("browser admission requires the exact reviewed CfT version, not a substring", () => {
  assert.equal(qualifiedBrowserVersion(`Google Chrome for Testing ${browserVersion}\n`), true);
  for (const version of ["159.0.8154.59", "160.0.8195.1", "160.0.8195.190", "160.0.8195.18"]) {
    assert.equal(qualifiedBrowserVersion(`Google Chrome for Testing ${version}`), false);
  }
  assert.equal(qualifiedBrowserVersion(`Google Chrome ${browserVersion}`), false);
});

test("explicit browser acquisition refuses unavailable or changed official metadata", async () => {
  await assert.rejects(verifyBrowserMetadata(async () => new Response("not found", { status: 404 })), /BROWSER_METADATA_UNAVAILABLE/);
  await assert.rejects(verifyBrowserMetadata(async (url, options) => {
    assert.match(url, /\/160\.0\.8195\.19\.json$/);
    assert.equal(options.redirect, "error");
    return new Response(JSON.stringify({ version: browserVersion, downloads: { chrome: [] } }));
  }), /BROWSER_METADATA_CHANGED/);
  // The digest is taken over the bytes as served, never a text decoding of them.
  const raw = { ok: true, arrayBuffer: async () => new TextEncoder().encode("﻿{}").buffer };
  await assert.rejects(verifyBrowserMetadata(async () => raw), /BROWSER_METADATA_CHANGED/);
});

test("check reports ready with all three probes for a complete package", async (t) => {
  const { root } = prepared(t);
  const { code, result } = await check(root);
  assert.equal(code, 0);
  assert.equal(result.ready, true);
  assert.equal(result.package, realpathSync(root));
  assert.equal(result.chromium, realpathSync(chromePath(root)));
  assert.deepEqual(result.probes, { chromium: "rendered", pdf: "created", nativePptx: "created" });
  assert.deepEqual(result.versions, { "@puppeteer/browsers": "3.3.2", "pdf-lib": "1.17.1", playwright: "1.65.2", pptxgenjs: "4.0.1", "playwright-core": "1.65.2" });
  // The fixture's optional package is absent and its dev-and-optional one installed; either may be the other way.
  assert.equal(existsSync(join(root, "node_modules/fsevents")), false);
  rmSync(join(root, "node_modules/yauzl"), { recursive: true });
  assert.equal((await check(root)).result.ready, true, "a package that is both a dev and an optional dependency may be absent");
});

test("check names each failure's reason from a constructed package state", async (t) => {
  const sandboxForms = [
    "Chromium sandboxing failed!\n================================\nTo avoid the sandboxing issue, do either of the following:",
    "[1209/101010.000:FATAL:credentials.cc(131)] No usable sandbox! You are probably running on Ubuntu 23.10+",
    "The setuid sandbox is not running as root. Common causes: see crbug.com/357670",
    "Received signal 11: see crbug.com/638180",
    "Failed to move to new namespace: PID namespaces supported, Network namespace supported, but failed: errno = Operation not permitted",
    "[FATAL:../../sandbox/linux/services/credentials.cc(131)] Check failed: . : Permission denied (13)",
    "[FATAL:zygote_host_impl_linux.cc(207)] Check failed: ReceiveFixedMessage(fds[0], kZygoteBootMessage)",
    "[FATAL:setuid_sandbox_host.cc(163)] The SUID sandbox helper binary was found, but is not configured correctly.",
    "[ERROR:namespace_sandbox.cc(345)] clone() failed: Operation not permitted",
  ];
  const stringWidth = "node_modules/cliui/node_modules/string-width";
  const cases = [
    ["no node_modules", ({ root }) => rmSync(join(root, "node_modules"), { recursive: true }), "runtime_missing", /no node_modules/],
    ["a locked transitive package absent", ({ root }) => rmSync(join(root, stringWidth), { recursive: true }), "runtime_missing", /not installed: node_modules\/cliui\/node_modules\/string-width$/],
    ["a transitive package at another version", ({ root }) => setVersion(root, stringWidth, "7.1.0"), "runtime_outdated", /string-width \(7\.1\.0, locked 7\.2\.0\)/],
    // Damage an interrupted extraction leaves, which only a reinstall repairs.
    ["a dependency package.json cut short", ({ root }) => writeFileSync(join(root, "node_modules/cliui/package.json"), '{"name": "cliui", "vers'),
      "runtime_outdated", /node_modules\/cliui \(malformed package\.json, locked 9\.0\.1\)/],
    ["a dependency directory left without its package.json", ({ root }) => rmSync(join(root, "node_modules/cliui/package.json")),
      "runtime_outdated", /node_modules\/cliui \(no package\.json, locked 9\.0\.1\)/],
    ["a CommonJS file behind the browser launcher absent", ({ root }) => rmSync(join(root, "node_modules/playwright-core/lib/coreBundle.js")),
      "runtime_missing", /Cannot find module '\.\/lib\/coreBundle\.js'/],
    ["an ES module behind the browser launcher absent", ({ root }) => rmSync(join(root, "node_modules/@puppeteer/browsers/lib/browsers.js")),
      "runtime_missing", /Cannot find module '.*@puppeteer\/browsers\/lib\/browsers\.js'/],
    ["a file a probe library loads absent", ({ root }) => rmSync(join(root, "node_modules/pdf-lib/cjs/api/PDFDocument.js")),
      "runtime_missing", /PDF probe failed: Cannot find module '\.\/cjs\/api\/PDFDocument\.js'/],
    ["a package a dependency imports absent", ({ root }) => writeFileSync(join(root, "node_modules/playwright/index.js"), 'import "absent-helper";\n'),
      "runtime_missing", /Cannot find package 'absent-helper'/],
    // The package's own source is not something a reinstall restores.
    ["the package's own browser launcher absent", ({ root }) => rmSync(join(root, "scripts/browser_runtime.mjs")),
      "package_invalid", /Cannot find module '.*scripts\/browser_runtime\.mjs'/],
    // require("playwright") would load a stale nested copy that the lockfile does not name.
    ["a nested package the lockfile does not name", ({ root }) => writeFiles(root, { "node_modules/playwright/node_modules/playwright-core/package.json": '{"version": "1.60.0"}' }),
      "runtime_outdated", /not in the lockfile: node_modules\/playwright\/node_modules\/playwright-core$/],
    ["a top-level package the lockfile does not name", ({ root }) => writeFiles(root, { "node_modules/stray/index.js": "" }),
      "runtime_outdated", /not in the lockfile: node_modules\/stray$/],
    ["a scoped package the lockfile does not name", ({ root }) => writeFiles(root, { "node_modules/@puppeteer/stray/index.js": "" }),
      "runtime_outdated", /not in the lockfile: node_modules\/@puppeteer\/stray$/],
    ["a development package that an install omits", ({ root }) => writeFiles(root, { "node_modules/left-pad/package.json": '{"version": "1.3.0"}' }),
      "runtime_outdated", /not in the lockfile: node_modules\/left-pad$/],
    ["an optional package left without its package.json", ({ root }) => writeFiles(root, { "node_modules/fsevents/fsevents.js": "" }),
      "runtime_outdated", /node_modules\/fsevents \(no package\.json, locked 2\.3\.3\)/],
    ["a package that is both a dev and an optional dependency at another version", ({ root }) => setVersion(root, "node_modules/yauzl", "3.0.0"),
      "runtime_outdated", /yauzl \(3\.0\.0, locked 3\.4\.0\)/],
    ["a nested node_modules that is a link", ({ root, parent }) => {
      mkdirSync(join(parent, "linked-modules"));
      symlinkSync(join(parent, "linked-modules"), join(root, "node_modules/pdf-lib/node_modules"), "dir");
    }, "runtime_outdated", /not in the lockfile: node_modules\/pdf-lib\/node_modules$/],
    ["a leftover dependency SKILL.md", ({ root }) => dependencySkill(root), "runtime_outdated", /SKILL\.md files .*\(1 found\)/],
    ["the browser executable absent", ({ root }) => rmSync(chromePath(root)), "runtime_missing", /Chrome for Testing 160\.0\.8195\.19 is not installed/],
    ["another browser version", ({ root }) => writeChrome(root, { version: "Google Chrome for Testing 160.0.8195.18" }), "runtime_outdated", /found "Google Chrome for Testing 160\.0\.8195\.18"/],
    ["browser --version exiting non-zero", ({ root }) => writeChrome(root, { versionCode: 127, versionError: "chrome: error while loading shared libraries: libnss3.so" }),
      "launch_failed", /did not run \(exit 127\): chrome: error while loading shared libraries: libnss3\.so/],
    ["a launch failure that is not the sandbox", ({ root }) => writeChrome(root, { launchError: "error while loading shared libraries: libgbm.so.1" }), "launch_failed", /libgbm\.so\.1/],
    ["a symlinked node_modules", ({ root, parent }) => {
      renameSync(join(root, "node_modules"), join(parent, "elsewhere"));
      symlinkSync(join(parent, "elsewhere"), join(root, "node_modules"), "dir");
    }, "package_invalid", /not a symlink/],
    ["a symlinked dependency", ({ root, parent }) => {
      renameSync(join(root, "node_modules/cliui"), join(parent, "cliui"));
      symlinkSync(join(parent, "cliui"), join(root, "node_modules/cliui"), "dir");
    }, "package_invalid", /not a symlink: node_modules\/cliui$/],
    ["manifest and lock disagreeing", ({ root, lock }) => {
      lock.packages[""].version = "0.2.0";
      writeFileSync(join(root, "package-lock.json"), JSON.stringify(lock));
    }, "package_invalid", /disagree/],
    ["a PDF probe that throws", ({ root }) => writeFileSync(join(root, "node_modules/pdf-lib/index.js"), "exports.PDFDocument = { async create() { throw new Error('pdf library broken'); } };\n"),
      "probe_failed", /PDF probe failed: pdf library broken/],
    ["a PowerPoint probe that throws", ({ root }) => writeFileSync(join(root, "node_modules/pptxgenjs/index.js"), "module.exports = class { constructor() { throw new Error('pptx library broken'); } };\n"),
      "probe_failed", /PowerPoint probe failed: pptx library broken/],
    ...sandboxForms.map((form) => [`a launch refused with ${form.slice(0, 40)}`, ({ root }) => writeChrome(root, { launchError: form }), "sandbox_refused", form]),
    ["a screenshot refused by the sandbox", ({ root }) => writeChrome(root, { screenshotError: "[FATAL:zygote_host_impl_linux.cc(201)] Check failed" }),
      "sandbox_refused", /could not render the probe: page\.screenshot: \[FATAL:zygote_host_impl_linux\.cc/],
  ];
  const outcomes = await Promise.all(cases.map(async ([label, mutate, reason, error]) => {
    const value = prepared(t);
    mutate(value);
    return { label, reason, error, ...await check(value.root) };
  }));
  for (const { label, reason, error, code, result } of outcomes) {
    assert.equal(code, 1, label);
    assert.equal(result.ready, false, label);
    assert.equal(result.reason, reason, `${label}: ${result.error}`);
    if (typeof error === "string") assert.ok(result.error.includes(error), `${label}: ${result.error}`);
    else assert.match(result.error, error, label);
    assert.equal(typeof result.next, "string", label);
  }
});

test("an unsupported Node.js is reported before the package is read", async (t) => {
  const { root } = prepared(t);
  writeFileSync(join(root, "package.json"), "{ not json");
  const older = await check(root, ["--import", "data:text/javascript,Object.defineProperty(process.versions,'node',{value:'26.14.0'})"]);
  assert.equal(older.result.reason, "unsupported_node");
  assert.match(older.result.error, /found 26\.14\.0/);
  // The same unreadable package on a supported Node.js is a package failure.
  assert.equal((await check(root)).result.reason, "package_invalid");
});

test("an unreadable dependency is a host failure, never a missing runtime", { skip: process.getuid?.() === 0 && "root reads everything" }, async (t) => {
  const { root } = prepared(t);
  const dir = join(root, "node_modules/cliui");
  chmodSync(dir, 0o000);
  try {
    const { result } = await check(root);
    assert.equal(result.reason, "package_invalid");
    assert.match(result.error, /EACCES/);
  } finally {
    chmodSync(dir, 0o755);
  }
});

test("check never borrows hoisted dependencies from a parent tree", async (t) => {
  const { root, parent, lock } = fixture(t);
  writeFiles(parent, runtimeFiles(lock));
  await assert.rejects(checkRuntime(root), { reason: "runtime_missing" });
  assert.equal(existsSync(join(root, "node_modules")), false);
});

test("an unpatched newer-major fixture refuses install before any effect", async (t) => {
  const { root, parent, lock } = fixture(t);
  const tool = tools(parent, lock);
  const descriptor = Object.getOwnPropertyDescriptor(process.versions, "node");
  try {
    // Exercise the real setup gate on this executable, not an installed old Node.
    Object.defineProperty(process.versions, "node", { ...descriptor, value: "26.14.0" });
    await assert.rejects(installRuntime(root, tool.options), { reason: "unsupported_node", message: /found 26\.14\.0/ });
  } finally {
    Object.defineProperty(process.versions, "node", descriptor);
  }
  assert.deepEqual(tool.npmRuns(), []);
  assert.deepEqual(workEntries(root), []);
  assert.equal(existsSync(join(root, "node_modules")), false);
});

test("configuration requires a matching package lock before any install effect", async (t) => {
  const { root, parent, lock } = fixture(t);
  const tool = tools(parent, lock);
  lock.packages["node_modules/playwright"].version = "0.0.0";
  writeFileSync(join(root, "package-lock.json"), JSON.stringify(lock));
  await assert.rejects(installRuntime(root, tool.options), { reason: "package_invalid", message: /exact matching lock/ });
  for (const name of ["package-lock.json", "package.json"]) {
    writeFileSync(join(root, name), "null");
    await assert.rejects(installRuntime(root, tool.options), { reason: "package_invalid" }, `${name} holding null`);
  }
  assert.deepEqual(tool.npmRuns(), []);
  assert.deepEqual(workEntries(root), []);
});

test("manifest and lock dependency order is immaterial, version drift is not", (t) => {
  const { root, lock } = fixture(t);
  lock.packages[""].dependencies = Object.fromEntries(Object.entries(lock.packages[""].dependencies).reverse());
  writeFileSync(join(root, "package-lock.json"), JSON.stringify(lock));
  assert.equal(packageConfiguration(root).manifest.version, "0.1.0");
  lock.packages[""].version = "0.2.0";
  writeFileSync(join(root, "package-lock.json"), JSON.stringify(lock));
  assert.throws(() => packageConfiguration(root), /disagree/);
});

test("setup rejects a linked runtime root without touching its foreign owner", async (t) => {
  const { root, parent, lock } = fixture(t);
  const tool = tools(parent, lock);
  const foreign = join(parent, "foreign");
  mkdirSync(foreign);
  writeFileSync(join(foreign, "keep"), "foreign");
  symlinkSync(foreign, join(root, "node_modules"), "dir");
  await assert.rejects(installRuntime(root, tool.options), /not a symlink/);
  assert.equal(readFileSync(join(foreign, "keep"), "utf8"), "foreign");
  assert.deepEqual(tool.npmRuns(), []);
});

test("install prepares an outdated tree beside the old one with this Node.js's npm, then swaps it in", async (t) => {
  const { root, parent, lock } = prepared(t);
  setVersion(root, "node_modules/cliui/node_modules/string-width", "7.1.0");
  writeFileSync(join(root, "node_modules/old-tree-marker"), "old");
  const tool = tools(parent, lock);
  const { code, result } = await install(tool, root);
  assert.equal(code, 0);
  assert.equal(result.ready, true, result.error);
  assert.equal(result.reinstalled, true);
  assert.deepEqual(result.pruned_bundled_skill_files, [dependencySkillPath]);
  const runs = tool.npmRuns();
  assert.equal(runs.length, 1);
  const [npm] = runs;
  assert.deepEqual(npm.argv, npmArgs);
  assert.match(basename(npm.cwd), /^\.runtime-staging-[A-Za-z0-9_-]+$/);
  assert.equal(dirname(npm.cwd), realpathSync(root));
  assert.equal(npm.execPath, process.execPath);
  assert.equal(npm.path.split(delimiter)[0], dirname(process.execPath));
  assert.equal(npm.browsersPath, "0");
  assert.deepEqual(readFileSync(tool.browserLog, "utf8").trim().split("\n"), [npm.cwd]);
  assert.equal(JSON.parse(readFileSync(join(root, "node_modules/cliui/node_modules/string-width/package.json"), "utf8")).version, "7.2.0");
  assert.equal(existsSync(join(root, "node_modules/old-tree-marker")), false);
  assert.deepEqual(bundledSkillFiles(root), []);
  assert.deepEqual(workEntries(root), []);
});

test("install returns a package whose own source is invalid unchanged instead of reinstalling", async (t) => {
  const { root, parent, lock } = prepared(t);
  rmSync(join(root, "scripts/browser_runtime.mjs"));
  const tool = tools(parent, lock);
  const { code, result } = await install(tool, root);
  assert.equal(code, 1);
  assert.equal(result.reason, "package_invalid");
  assert.equal(result.reinstalled, false);
  assert.deepEqual(tool.npmRuns(), []);
  assert.deepEqual(workEntries(root), []);
});

test("install returns a sandbox refusal unchanged instead of reinstalling", async (t) => {
  const { root, parent, lock } = prepared(t, { launchError: "No usable sandbox!" });
  const tool = tools(parent, lock);
  const { code, result } = await install(tool, root);
  assert.equal(code, 1);
  assert.equal(result.reason, "sandbox_refused");
  assert.equal(result.reinstalled, false);
  assert.deepEqual(tool.npmRuns(), []);
  assert.deepEqual(workEntries(root), []);
});

test("an explicit install replaces a runtime whose probe fails", async (t) => {
  const { root, parent, lock } = prepared(t);
  writeFileSync(join(root, "node_modules/pdf-lib/cjs/api/PDFDocument.js"), "module.exports = { async create() { throw new Error('damaged'); } };\n");
  assert.equal((await check(root)).result.reason, "probe_failed");
  const tool = tools(parent, lock);
  const { code, result } = await install(tool, root);
  assert.equal(code, 0);
  assert.equal(result.ready, true, result.error);
  assert.equal(result.reinstalled, true);
  assert.equal(tool.npmRuns().length, 1);
});

test("an install whose new browser cannot run here keeps the runtime and reports why", async (t) => {
  for (const [label, chrome, chromeMode, error] of [
    ["missing system libraries", { versionCode: 127, versionError: "chrome: error while loading shared libraries: libnss3.so" }, 0o755,
      /did not run \(exit 127\): chrome: error while loading shared libraries: libnss3\.so/],
    ["a browser file that cannot execute", {}, 0o644, /did not run \(.*EACCES/],
  ]) {
    const { root, parent, lock } = fixture(t);
    const tool = tools(parent, lock, { chrome, chromeMode });
    const { code, result } = await install(tool, root);
    assert.equal(code, 1, label);
    assert.equal(result.reason, "launch_failed", `${label}: ${result.error}`);
    assert.match(result.error, error, label);
    assert.equal(result.reinstalled, true, label);
    // Later checks name the same cause instead of a missing runtime that prompts another download.
    assert.equal((await check(root)).result.reason, "launch_failed", label);
    assert.deepEqual(workEntries(root), [], label);
  }
  // A download of another browser version is an install failure and never swapped in.
  const { root, parent, lock } = fixture(t);
  const { code, result } = await install(tools(parent, lock, { chrome: { version: "Google Chrome for Testing 160.0.8195.18" } }), root);
  assert.equal(code, 1);
  assert.equal(result.reason, "install_failed");
  assert.match(result.error, /reports "Google Chrome for Testing 160\.0\.8195\.18".*expected 160\.0\.8195\.19/);
  assert.equal(existsSync(join(root, "node_modules")), false);
  assert.deepEqual(workEntries(root), []);
});

test("a runtime still missing after a reinstall ends the install instead of asking for another", async (t) => {
  const { root, parent, lock } = fixture(t);
  // The new tree lacks a file a locked package loads, which only the full check notices.
  const tool = tools(parent, lock, { omit: ["node_modules/playwright-core/lib/coreBundle.js"] });
  const { code, result } = await install(tool, root);
  assert.equal(code, 1);
  assert.equal(result.reason, "install_failed");
  assert.match(result.error, /still fails its check \(runtime_missing: .*Cannot find module '\.\/lib\/coreBundle\.js'/);
  assert.equal(result.reinstalled, true);
  assert.equal(tool.npmRuns().length, 1);
  assert.deepEqual(workEntries(root), []);
});

test("a second concurrent install waits for the lock and reuses the first one's runtime", async (t) => {
  const { root, parent, lock } = fixture(t);
  const tool = tools(parent, lock, { delayMs: 1500 });
  const outcomes = await Promise.all([install(tool, root), install(tool, root)]);
  assert.equal(tool.npmRuns().length, 1);
  for (const { code, result } of outcomes) {
    assert.equal(code, 0);
    assert.equal(result.ready, true, result.error);
  }
  const waiter = outcomes.find(({ stderr }) => /Waiting for another runtime install/.test(stderr));
  assert.ok(waiter, "neither install waited for the lock");
  assert.equal(waiter.result.reinstalled, false);
  assert.deepEqual(outcomes.map(({ result }) => result.reinstalled).sort(), [false, true]);
  assert.deepEqual(workEntries(root), []);
});

test("installs that waited for another one do not repeat a reinstall that cannot help", async (t) => {
  const { root, parent, lock } = fixture(t);
  // Every agent saw a missing runtime; the host cannot launch the browser that arrives.
  const tool = tools(parent, lock, { delayMs: 1500, chrome: { launchError: "error while loading shared libraries: libgbm.so.1" } });
  const outcomes = await Promise.all([install(tool, root), install(tool, root), install(tool, root)]);
  assert.equal(tool.npmRuns().length, 1);
  for (const { code, result } of outcomes) {
    assert.equal(code, 1);
    assert.equal(result.reason, "launch_failed", result.error);
    assert.match(result.error, /libgbm\.so\.1/);
  }
  assert.deepEqual(outcomes.map(({ result }) => result.reinstalled).sort(), [false, false, true]);
  assert.deepEqual(workEntries(root), []);
  // With no install to wait for, an explicit --install still replaces the runtime.
  const again = await install(tool, root);
  assert.equal(again.result.reason, "launch_failed");
  assert.equal(again.result.reinstalled, true);
  assert.equal(tool.npmRuns().length, 2);
});

test("the install lock takes over a dead holder on this host and never a live or unverifiable one", async (t) => {
  const realRoot = realpathSync(fixture(t).root);
  const lockPath = join(realRoot, ".runtime-install.lock");
  const live = liveProcess(t);
  const now = new Date().toISOString();
  const renamed = `${hostname()}-renamed`;
  for (const [label, record] of [
    ["a pid that is gone", { pid: deadPid(), hostname: hostname(), startedAt: now, token: "dead01" }],
    // A restarted container can give this process the pid its crashed predecessor recorded.
    ["this process's own pid without its token", { pid: process.pid, hostname: hostname(), startedAt: now, token: "5e1f" }],
    // This boot's identity names this host even after its hostname changed.
    ["a gone pid recorded in this boot under another hostname", { pid: deadPid(), hostname: renamed, startedAt: now, token: "4e4a" }],
    // With no boot identity on one side, the pid alone decides.
    ["a gone pid with no boot identity recorded", { pid: deadPid(), hostname: hostname(), boot: null, startedAt: now, token: "0b00" }],
    // After a reboot the recorded pid can belong to an unrelated live process.
    ...(ownBoot ? [["a live pid recorded in an earlier boot of this host", { pid: live, hostname: hostname(), boot: otherBoot, startedAt: now, token: "b007" }]] : []),
  ]) {
    holdLock(realRoot, record);
    const held = await acquireInstallLock(realRoot, {}, 300);
    assert.equal(held.waited, false, label);
    assert.deepEqual(readdirSync(lockPath), [`owner-${held.token}.json`], label);
    const owner = JSON.parse(readFileSync(join(lockPath, `owner-${held.token}.json`), "utf8"));
    assert.deepEqual([owner.pid, owner.hostname, owner.pidNamespace, owner.boot], [process.pid, hostname(), ownNamespace, ownBoot], label);
    assert.equal(new Date(owner.startedAt).toISOString(), owner.startedAt, label);
    releaseInstallLock(held);
    assert.equal(existsSync(lockPath), false, label);
  }
  assert.doesNotThrow(() => process.kill(live, 0), "an unrelated live process was signalled");

  // This process's own lock, held under a token it knows, is alive.
  const own = await acquireInstallLock(realRoot, {}, 300);
  await assert.rejects(acquireInstallLock(realRoot, {}, 300), /still held by pid \d+ on this host/);
  releaseInstallLock(own);
  const recovery = /; if no runtime install is running, remove .*\/\.runtime-install\.lock and rerun --install/;
  for (const [label, record, pattern] of [
    ["a live holder on this host", { pid: live, hostname: hostname(), startedAt: now, token: "a11ce" }, /still held by pid \d+ on this host, started 20/],
    // A wall clock stepped forward makes a live holder's start look older than this boot; no clock decides.
    ["a live holder whose start reads as before this boot", { pid: live, hostname: hostname(), startedAt: "2000-01-01T00:00:00.000Z", token: "c10c" },
      /still held by pid \d+ on this host, started 2000/],
    ["a live holder in this boot under another hostname", { pid: live, hostname: renamed, startedAt: now, token: "4e4b" }, /still held by pid \d+ on this host/],
    ["a live holder with no boot identity recorded", { pid: live, hostname: hostname(), boot: null, startedAt: now, token: "0b01" }, /still held by pid \d+ on this host/],
    ["a holder on another host", { pid: deadPid(), hostname: `${hostname()}-elsewhere`, boot: otherBoot, startedAt: now, token: "0e1" }, /-elsewhere, which this process cannot check/],
    ["a holder on another host that recorded no boot identity", { pid: deadPid(), hostname: `${hostname()}-elsewhere`, boot: null, startedAt: now, token: "0e2" },
      /-elsewhere, which this process cannot check/],
    // A container sharing this package and hostname: its pids mean nothing here.
    ["a holder in another PID namespace", { pid: deadPid(), hostname: hostname(), pidNamespace: "pid:[1]", startedAt: now, token: "c0de" },
      /in another PID namespace \(pid:\[1\]\), which this process cannot check/],
    ["an unreadable owner record", "{ not json", /an unreadable owner record, which this process cannot check/],
  ]) {
    holdLock(realRoot, record, typeof record === "string" ? "owner-abc.json" : undefined);
    const before = readdirSync(lockPath);
    const error = await acquireInstallLock(realRoot, {}, 300).then(() => assert.fail(`${label} was taken`), (reason) => reason);
    assert.match(error.message, pattern, label);
    assert.match(error.message, recovery, label);
    assert.deepEqual(readdirSync(lockPath), before, label);
    assert.deepEqual(workEntries(realRoot), [".runtime-install.lock"], label);
    rmSync(lockPath, { recursive: true });
  }
  // An empty lock directory (a release interrupted between its two steps) is free.
  mkdirSync(lockPath);
  releaseInstallLock(await acquireInstallLock(realRoot, {}, 300));
  assert.deepEqual(workEntries(realRoot), []);
});

const reclaimer = `import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { pathToFileURL } from "node:url";
const [root, startAt, setup] = process.argv.slice(1);
const { acquireInstallLock, releaseInstallLock } = await import(pathToFileURL(setup));
await sleep(Number(startAt) - Date.now());
const held = await acquireInstallLock(root, {}, 30000);
const start = Date.now();
const seen = [];
for (let sample = 0; sample < 5; sample++) {
  let names;
  let record = {};
  try {
    names = readdirSync(held.path);
    record = JSON.parse(readFileSync(join(held.path, names[0]), "utf8"));
  } catch (error) {
    names ??= [error.code];
  }
  seen.push({ names, pid: record.pid, token: record.token });
  await sleep(30);
}
const end = Date.now();
releaseInstallLock(held);
console.log(JSON.stringify({ pid: process.pid, token: held.token, start, end, seen }));`;

test("reclaimers in separate processes hold the install lock one at a time", async (t) => {
  const realRoot = realpathSync(fixture(t).root);
  const lockPath = holdLock(realRoot, { pid: deadPid(), hostname: hostname(), startedAt: new Date().toISOString(), token: "dead02" });
  // Each process acquires at the same moment, holds briefly and releases.
  const startAt = Date.now() + 1000;
  const runs = await Promise.all(Array.from({ length: 4 }, () => run(["--input-type=module", "-e", reclaimer, "--", realRoot, String(startAt), setup])));
  const holds = [];
  for (const outcome of runs) {
    const { code, result } = await parsed(Promise.resolve(outcome));
    assert.equal(code, 0);
    holds.push(result);
  }
  holds.sort((left, right) => left.start - right.start);
  assert.equal(new Set(holds.map(({ token }) => token)).size, holds.length);
  for (const [index, hold] of holds.entries()) {
    // While held, the lock holds this holder's record and nothing else.
    for (const seen of hold.seen) assert.deepEqual(seen, { names: [`owner-${hold.token}.json`], pid: hold.pid, token: hold.token });
    if (index) assert.ok(holds[index - 1].end <= hold.start, `hold ${index} began before hold ${index - 1} ended`);
  }
  assert.equal(existsSync(lockPath), false);
  assert.deepEqual(workEntries(realRoot), []);
});

test("a lock attempt whose directory another install's sweep removed is lost, not failed", async (t) => {
  const realRoot = realpathSync(fixture(t).root);
  // The sweep removes the attempt's directory as its owner file is created; macOS then reports EINVAL.
  const { result } = await lockProcess(realRoot, `let swept = false;
for (const name of ["openSync", "writeFileSync"]) {
  const original = fs[name];
  fs[name] = function (path, ...rest) {
    if (!swept && /\\/\\.runtime-lock-prep-[^/]+\\/owner-/.test(String(path))) {
      swept = true;
      fs.rmSync(String(path).replace(/\\/[^/]+$/, ""), { recursive: true });
      throw Object.assign(new Error("EINVAL: invalid argument, open"), { code: "EINVAL", syscall: "open" });
    }
    return original.call(this, path, ...rest);
  };
}`);
  assert.equal(result.held?.waited, false, result.error);
  assert.deepEqual(workEntries(realRoot), []);
});

test("an attempt whose record a sweep removed just before the lock fell free holds nothing", async (t) => {
  const realRoot = realpathSync(fixture(t).root);
  // The holder's sweep unlinks this attempt's record and stops short of removing its directory; the
  // lock is free, so the rename installs an empty lock directory, which any later attempt can replace.
  const { result } = await lockProcess(realRoot, `const { readdirSync, renameSync, unlinkSync } = fs;
let swept = false;
fs.renameSync = function (from, to) {
  fsLog.push(["rename", String(from), String(to)]);
  if (!swept && /\\/\\.runtime-lock-prep-[^/]+$/.test(String(from))) {
    swept = true;
    for (const name of readdirSync(String(from))) unlinkSync(String(from) + "/" + name);
  }
  return renameSync.call(this, from, to);
};`);
  assert.ok(result.held, result.error);
  assert.equal(result.record.token, result.held.token);
  assert.equal(result.log.filter(([call]) => call === "rename").length, 2, "the emptied attempt was not retried");
  assert.deepEqual(workEntries(realRoot), []);
});

test("an owner record unlike the ones this code writes is unknown, never dead and never an error", async (t) => {
  const realRoot = realpathSync(fixture(t).root);
  const lockPath = join(realRoot, ".runtime-install.lock");
  const live = liveProcess(t);
  const valid = { pid: deadPid(), hostname: hostname(), pidNamespace: ownNamespace, boot: ownBoot, startedAt: new Date().toISOString(), token: "abc" };
  const without = (key) => Object.fromEntries(Object.entries(valid).filter(([name]) => name !== key));
  for (const [label, record, name = "owner-abc.json"] of [
    ["a start time that is not a date string, with a live pid", { ...valid, pid: live, startedAt: 0 }],
    ["a pid beyond the pid range", { ...valid, pid: 2147483648 }],
    ["a pid of zero", { ...valid, pid: 0 }],
    ["a fractional pid", { ...valid, pid: 1.5 }],
    ["a pid written as text", { ...valid, pid: String(valid.pid) }],
    ["a numeric token", { ...valid, token: 123 }, "owner-123.json"],
    ["a token of another file", { ...valid, token: "def" }],
    ["a hostname that is not text", { ...valid, hostname: 7 }],
    ["an empty hostname", { ...valid, hostname: "" }],
    // Empty text would read as "no identity" and let a live holder on this host be judged dead.
    ["an empty boot identity, with a live pid", { ...valid, pid: live, boot: "" }],
    ["an empty PID namespace, with a live pid", { ...valid, pid: live, pidNamespace: " " }],
    ["a start time in another date form", { ...valid, startedAt: "2026-12-09T00:00:00Z" }],
    ["a PID namespace that is not text", { ...valid, pidNamespace: 4026531836 }],
    ["no PID namespace field", without("pidNamespace")],
    ["a boot identity that is not text", { ...valid, boot: 1 }],
    ["no boot identity field", without("boot")],
    ["a field this code never writes", { ...valid, extra: true }],
    ["a list", [valid]],
    ["null", null],
  ]) {
    mkdirSync(lockPath);
    writeFileSync(join(lockPath, name), JSON.stringify(record));
    const error = await acquireInstallLock(realRoot, {}, 0).then(() => assert.fail(`${label} was taken`), (reason) => reason);
    assert.match(error.message, /is still held by an unreadable owner record, which this process cannot check/, `${label}: ${error.message}`);
    assert.deepEqual(readdirSync(lockPath), [name], label);
    rmSync(lockPath, { recursive: true });
  }
  assert.doesNotThrow(() => process.kill(live, 0));
});

test("an owner entry that is not a regular file is unknown, and no lock wait spins", async (t) => {
  const { root, parent } = fixture(t);
  const realRoot = realpathSync(root);
  const lockPath = join(realRoot, ".runtime-install.lock");
  const record = join(parent, "record.json");
  writeFileSync(record, JSON.stringify({ pid: deadPid(), hostname: hostname(), pidNamespace: ownNamespace, boot: ownBoot, startedAt: new Date().toISOString(), token: "abc" }));
  for (const [label, target] of [["a dangling link", join(parent, "nowhere")], ["a link to a dead holder's record", record]]) {
    mkdirSync(lockPath);
    symlinkSync(target, join(lockPath, "owner-abc.json"));
    const { result } = await lockProcess(realRoot, "");
    assert.match(result.error ?? "taken", /an unreadable owner record, which this process cannot check/, label);
    assert.deepEqual(readdirSync(lockPath), ["owner-abc.json"], label);
    rmSync(lockPath, { recursive: true });
  }
  // A lock that keeps reading free while every rename into place fails ends at the deadline.
  const { result } = await lockProcess(realRoot, `const { renameSync } = fs;
fs.renameSync = function (from, to) {
  fsLog.push(["rename", String(from), String(to)]);
  if (String(to).endsWith("/.runtime-install.lock")) throw Object.assign(new Error("ENOTEMPTY: directory not empty, rename"), { code: "ENOTEMPTY" });
  return renameSync.call(this, from, to);
};`);
  assert.match(result.error ?? "taken", /\.runtime-install\.lock could not be taken before the wait ended; if no runtime install is running, remove/);
  assert.ok(result.log.length <= 6, `${result.log.length} attempts within a 300 ms wait`);
  assert.deepEqual(workEntries(realRoot), []);
});

test("the lock wait ends on time when the wall clock stands still", async (t) => {
  const realRoot = realpathSync(fixture(t).root);
  const lockPath = holdLock(realRoot, { pid: liveProcess(t), hostname: hostname(), startedAt: new Date().toISOString(), token: "c1c1" });
  // A wall clock stepped back, or stopped, must not stretch the wait.
  const { result } = await lockProcess(realRoot, "Date.now = () => 0;");
  assert.match(result.error ?? "taken", /still held by pid \d+ on this host/);
  assert.deepEqual(readdirSync(lockPath), ["owner-c1c1.json"]);
});

test("a lock recorded in an earlier boot of this host is taken without signalling its pid",{ skip: !ownBoot && "no boot identity on this platform" }, async (t) => {
  const realRoot = realpathSync(fixture(t).root);
  const live = liveProcess(t);
  holdLock(realRoot, { pid: live, hostname: hostname(), boot: otherBoot, startedAt: new Date().toISOString(), token: "b008" });
  const { result } = await lockProcess(realRoot, killLog);
  assert.equal(result.held?.waited, false, result.error);
  assert.deepEqual(result.log.filter(([call, pid]) => call === "kill" && pid === live), []);
});

test("with no boot identity of its own, a process judges a lock from this host by its pid", async (t) => {
  const realRoot = realpathSync(fixture(t).root);
  const noBoot = `const { spawnSync } = childProcess;
const { readFileSync } = fs;
childProcess.spawnSync = function (command, ...rest) { return command === "/usr/sbin/sysctl" ? { status: 1, stdout: "", stderr: "" } : spawnSync.call(this, command, ...rest); };
fs.readFileSync = function (path, ...rest) {
  if (path === "/proc/sys/kernel/random/boot_id") throw Object.assign(new Error("ENOENT: no such file or directory"), { code: "ENOENT" });
  return readFileSync.call(this, path, ...rest);
};`;
  const now = new Date().toISOString();
  holdLock(realRoot, { pid: deadPid(), hostname: hostname(), boot: otherBoot, startedAt: now, token: "0b02" });
  const taken = await lockProcess(realRoot, noBoot);
  assert.equal(taken.result.held?.waited, false, taken.result.error);
  assert.equal(taken.result.record.boot, null);
  const lockPath = holdLock(realRoot, { pid: liveProcess(t), hostname: hostname(), boot: otherBoot, startedAt: now, token: "0b03" });
  const held = await lockProcess(realRoot, noBoot);
  assert.match(held.result.error ?? "taken", /still held by pid \d+ on this host/);
  assert.deepEqual(readdirSync(lockPath), ["owner-0b03.json"]);
});

test("on Linux a holder in another or an unrecorded PID namespace is never judged dead", async (t) => {
  const realRoot = realpathSync(fixture(t).root);
  const linux = `const readlink = fs.readlinkSync;
fs.readlinkSync = function (path, ...rest) { return path === "/proc/self/ns/pid" ? "pid:[4026532001]" : readlink.call(this, path, ...rest); };`;
  // A gone pid of this host and boot: dead, were it in this namespace.
  const base = { pid: deadPid(), hostname: hostname(), startedAt: new Date().toISOString(), token: "fade" };
  for (const [label, pidNamespace, pattern] of [
    // Written where there is no namespace to record (a record without the field is unreadable).
    ["an unrecorded namespace", null, /in another PID namespace \(unrecorded\), which this process cannot check/],
    ["another namespace", "pid:[4026532002]", /in another PID namespace \(pid:\[4026532002\]\), which this process cannot check/],
  ]) {
    const lockPath = holdLock(realRoot, { ...base, pidNamespace });
    const { result } = await lockProcess(realRoot, linux);
    assert.match(result.error ?? "taken", pattern, label);
    assert.deepEqual(readdirSync(lockPath), ["owner-fade.json"], label);
    rmSync(lockPath, { recursive: true });
  }
  holdLock(realRoot, { ...base, pidNamespace: "pid:[4026532001]" });
  const { result } = await lockProcess(realRoot, linux);
  assert.equal(result.held?.waited, false, result.error);
  assert.equal(result.record.pidNamespace, "pid:[4026532001]");
});

test("the owner record reaches the disk before the lock directory appears", async (t) => {
  const realRoot = realpathSync(fixture(t).root);
  const { result } = await lockProcess(realRoot, `const { openSync, fsyncSync, renameSync } = fs;
const opened = new Map();
fs.openSync = function (path, ...rest) { const fd = openSync.call(this, path, ...rest); opened.set(fd, String(path)); return fd; };
fs.fsyncSync = function (fd) { fsLog.push(["fsync", opened.get(fd)]); return fsyncSync.call(this, fd); };
fs.renameSync = function (from, to) { fsLog.push(["rename", String(from), String(to)]); return renameSync.call(this, from, to); };`);
  assert.ok(result.held, result.error);
  const synced = result.log.findIndex(([call, path]) => call === "fsync" && basename(path ?? "") === `owner-${result.held.token}.json`);
  const renamed = result.log.findIndex(([call, , to]) => call === "rename" && to === join(realRoot, ".runtime-install.lock"));
  assert.ok(synced >= 0, "the owner record was never flushed");
  assert.ok(synced < renamed, "the owner record was flushed after the lock appeared");
  assert.equal(dirname(result.log[synced][1]), result.log[renamed][1]);
});

test("check reports a leftover install work directory unless an install holds the lock", async (t) => {
  const { root, parent, lock } = prepared(t);
  // A crash after the swap leaves the previous tree, its dependency SKILL.md files included.
  writeFiles(root, { [`.runtime-staging-crash3/previous_${dependencySkillPath}`]: "dependency instructions" });
  const leftover = await check(root);
  assert.equal(leftover.code, 1);
  assert.equal(leftover.result.reason, "runtime_outdated");
  assert.match(leftover.result.error, /leftover install work directory must be removed by --install: .*\/\.runtime-staging-crash3/);
  // A holder that died is not an install in progress.
  const lockPath = holdLock(root, { pid: deadPid(), hostname: hostname(), startedAt: new Date().toISOString(), token: "dead03" });
  assert.equal((await check(root)).result.reason, "runtime_outdated");
  rmSync(lockPath, { recursive: true });
  // While a live install holds the lock, the staging directory is its work in progress.
  holdLock(root, { pid: liveProcess(t), hostname: hostname(), startedAt: new Date().toISOString(), token: "a11ce" });
  const during = await check(root);
  assert.equal(during.code, 0, during.result.error);
  rmSync(lockPath, { recursive: true });
  const { code, result } = await install(tools(parent, lock), root);
  assert.equal(code, 0);
  assert.equal(result.ready, true, result.error);
  assert.equal(result.reinstalled, false);
  assert.deepEqual(workEntries(root), []);
});

test("an install after a crash between the two renames sweeps the old tree and installs", async (t) => {
  const { root, parent, lock } = fixture(t);
  writeFiles(join(root, ".runtime-staging-crash1"), { "previous_node_modules/marker": "old tree", "node_modules/marker": "new tree, never moved" });
  mkdirSync(join(root, ".runtime-lock-prep-crash2"));
  holdLock(root, { pid: deadPid(), hostname: hostname(), startedAt: "2026-12-09T00:00:00.000Z", token: "c0ffee" });
  const tool = tools(parent, lock);
  const { code, result } = await install(tool, root);
  assert.equal(code, 0);
  assert.equal(result.ready, true, result.error);
  assert.equal(result.reinstalled, true);
  assert.equal(tool.npmRuns().length, 1);
  assert.deepEqual(workEntries(root), []);
});

test("a failed second rename restores the previous runtime", (t) => {
  const realRoot = realpathSync(fixture(t).root);
  writeFiles(realRoot, { "node_modules/marker": "previous" });
  // The staging directory holds no new tree, so moving it into place fails.
  const staging = mkdtempSync(join(realRoot, ".runtime-staging-"));
  assert.throws(() => swapRuntime(realRoot, staging), /previous runtime is unchanged/);
  assert.equal(readFileSync(join(realRoot, "node_modules/marker"), "utf8"), "previous");
  assert.deepEqual(readdirSync(staging), []);
});

test("a failing npm step leaves the current runtime and no staging directory or lock", async (t) => {
  const { root, parent, lock } = prepared(t);
  setVersion(root, "node_modules/cliui/node_modules/string-width", "7.1.0");
  writeFileSync(join(root, "node_modules/current-marker"), "current");
  const tool = tools(parent, lock, { exitCode: 3 });
  const { code, result } = await install(tool, root);
  assert.equal(code, 1);
  assert.equal(result.reason, "install_failed");
  // The step's own exit status, not one of the process that supervises it.
  assert.match(result.error, /npm ci failed \(exit 3\)/);
  assert.equal(tool.npmRuns().length, 1);
  assert.equal(existsSync(tool.browserLog), false);
  assert.deepEqual(workEntries(root), []);
  assert.equal(readFileSync(join(root, "node_modules/current-marker"), "utf8"), "current");
});

/** An install held inside a step (npm by default) whose child survives SIGTERM, with the step's and that child's pids. */
async function heldInstall(t, options = { hold: true }) {
  const value = fixture(t);
  const tool = tools(value.parent, value.lock, options);
  const { child, done } = start(tool.args(value.root));
  const pids = await waitFor(() => JSON.parse(readFileSync(tool.pids, "utf8")));
  t.after(() => { for (const pid of Object.values(pids)) try { process.kill(pid, "SIGKILL"); } catch { /* gone */ } });
  return { ...value, tool, child, done, pids };
}

// A terminal or SSH hangup sends SIGHUP.
for (const signal of ["SIGTERM", "SIGHUP"]) {
  test(`${signal} during npm stops its whole process group and removes staging and the lock`, async (t) => {
    const { root, child, done, pids } = await heldInstall(t);
    child.kill(signal);
    const { result } = await parsed(done);
    assert.equal(result.reason, "install_failed");
    assert.equal(result.signal, signal);
    assert.match(result.error, new RegExp(`Interrupted by ${signal}`));
    assert.equal(await gone(pids.npm), true, "npm survived");
    assert.equal(await gone(pids.grandchild), true, "npm's SIGTERM-ignoring child survived");
    assert.deepEqual(workEntries(root), []);
    assert.equal(existsSync(join(root, "node_modules")), false);
  });
}

test("npm's process group dies with an installer killed outright, and the next install sweeps what it left", async (t) => {
  const { root, parent, lock, child, done, pids } = await heldInstall(t);
  child.kill("SIGKILL");
  assert.equal((await done).signal, "SIGKILL");
  assert.equal(await gone(pids.npm), true, "npm outlived its installer");
  assert.equal(await gone(pids.grandchild), true, "npm's child outlived its installer");
  const { code, result } = await install(tools(parent, lock), root);
  assert.equal(code, 0);
  assert.equal(result.ready, true, result.error);
  assert.deepEqual(workEntries(root), []);
});

test("an installer killed outright during its stop grace period still takes npm's whole process group with it", async (t) => {
  // npm and its child both survive SIGTERM.
  const { child, done, pids, tool } = await heldInstall(t, { hold: true, trap: true });
  child.kill("SIGTERM");
  // While the installer lives, the stop reaches both as SIGTERM first.
  await waitFor(() => tool.signalled().length === 2);
  assert.deepEqual(tool.signalled(), ["grandchild", "npm"]);
  child.kill("SIGKILL");
  assert.equal((await done).signal, "SIGKILL");
  assert.equal(await gone(pids.npm, 2000), true, "npm outlived its installer");
  assert.equal(await gone(pids.grandchild, 2000), true, "npm's child outlived its installer");
});

test("an installer killed outright after a stopped download still takes the download's child with it", async (t) => {
  // The download exits at once on SIGTERM; its child, which shares its output, survives SIGTERM.
  const { child, done, pids } = await heldInstall(t, { browserHold: true });
  child.kill("SIGTERM");
  assert.equal(await gone(pids.browser), true, "the download survived SIGTERM");
  child.kill("SIGKILL");
  await done;
  assert.equal(await gone(pids.grandchild, 2000), true, "the download's child outlived its installer");
});

test("an installer killed outright during a runtime check takes the browser that check started with it", async (t) => {
  const { root, parent, lock } = prepared(t);
  const pids = join(parent, "browser.json");
  // As Playwright does, the launcher starts the browser in a process group of its own, closes it on
  // SIGTERM and kills it when its process exits; a SIGKILL of the check leaves it running.
  writeFileSync(join(root, "node_modules/playwright/index.js"), `import { spawn } from "node:child_process";
import { renameSync, writeFileSync } from "node:fs";
export const chromium = { launch() {
  const browser = spawn(process.execPath, ["-e", "setInterval(() => {}, 1000)"], { detached: true, stdio: "ignore" });
  const close = () => { try { process.kill(-browser.pid, "SIGKILL"); } catch {} };
  process.on("exit", close);
  writeFileSync(${JSON.stringify(`${pids}.part`)}, JSON.stringify({ browser: browser.pid }));
  renameSync(${JSON.stringify(`${pids}.part`)}, ${JSON.stringify(pids)});
  return new Promise((resolveLaunch, reject) => process.on("SIGTERM", () => { close(); reject(new Error("browser has been closed")); }));
} };
`);
  const { child, done } = start(tools(parent, lock).args(root));
  const { browser } = await waitFor(() => JSON.parse(readFileSync(pids, "utf8")));
  t.after(() => { try { process.kill(-browser, "SIGKILL"); } catch { /* gone */ } });
  child.kill("SIGKILL");
  assert.equal((await done).signal, "SIGKILL");
  assert.equal(await gone(browser, 2000), true, "the check's browser outlived its installer");
});

test("a step that exits leaving a child behind has that child stopped, and the install goes on", { timeout: 30000 }, async (t) => {
  const { root, parent, lock } = fixture(t);
  const tool = tools(parent, lock, { linger: true });
  t.after(() => { try { process.kill(JSON.parse(readFileSync(tool.pids, "utf8")).grandchild, "SIGKILL"); } catch { /* gone */ } });
  const { code, result } = await install(tool, root);
  assert.equal(code, 0);
  assert.equal(result.ready, true, result.error);
  assert.equal(await gone(JSON.parse(readFileSync(tool.pids, "utf8")).grandchild, 2000), true, "the download's child outlived its step");
  assert.deepEqual(workEntries(root), []);
});

test("a step killed by a signal reports that signal", async (t) => {
  const { root, parent, lock } = fixture(t);
  const { result } = await install(tools(parent, lock, { signal: "SIGTERM" }), root);
  assert.equal(result.reason, "install_failed");
  assert.match(result.error, /npm ci failed \(signal SIGTERM\)/);
  assert.equal(result.signal, undefined, "the installer itself was not stopped");
  assert.deepEqual(workEntries(root), []);
  // The check of the new runtime dies as its browser starts, as a crash or the OOM killer would end it.
  const crash = { "node_modules/playwright/index.js": 'export const chromium = { async launch() { process.kill(process.pid, "SIGKILL"); } };\n' };
  const checked = await install(tools(parent, lock, { replace: crash }), root);
  assert.equal(checked.result.reason, "install_failed");
  assert.match(checked.result.error, /The runtime check reported no result \(signal SIGKILL\)/);
  assert.equal(checked.result.reinstalled, true);
});

test("the guarded delete removes only a real work directory directly inside the real package root", (t) => {
  const { parent, root } = fixture(t);
  const realRoot = realpathSync(root);
  const target = join(realRoot, ".runtime-staging-abc123");
  mkdirSync(join(target, "node_modules"), { recursive: true });
  const outside = join(realpathSync(parent), "outside");
  mkdirSync(outside);
  writeFileSync(join(outside, "keep"), "foreign");
  symlinkSync(outside, join(realRoot, ".runtime-staging-link"), "dir");
  mkdirSync(join(realRoot, "sub/.runtime-staging-deep"), { recursive: true });
  mkdirSync(join(realpathSync(parent), ".runtime-staging-sibling"));
  symlinkSync(realRoot, join(parent, "root-link"), "dir");
  for (const input of [
    "", undefined, ".runtime-staging-abc123", `${target}/`, join(realRoot, ".runtime-staging-link"),
    join(realRoot, "sub/.runtime-staging-deep"), `${realRoot}/sub/../.runtime-staging-abc123`, realRoot, "/",
    join(realpathSync(parent), ".runtime-staging-sibling"), `${realRoot}/../${basename(realRoot)}/.runtime-staging-abc123`,
    join(realRoot, ".runtime-install.lock"), join(realRoot, "node_modules"),
  ]) {
    assert.throws(() => removeWorkDirectory(realRoot, input), /Refusing to delete/, String(input));
  }
  // A root reached through a symlink is not the real package root.
  assert.throws(() => removeWorkDirectory(join(parent, "root-link"), join(parent, "root-link", ".runtime-staging-abc123")), /Refusing to delete/);
  assert.equal(readFileSync(join(outside, "keep"), "utf8"), "foreign");
  for (const path of [target, join(realRoot, "sub/.runtime-staging-deep"), join(realpathSync(parent), ".runtime-staging-sibling")]) {
    assert.equal(existsSync(path), true, path);
  }
  removeWorkDirectory(realRoot, target);
  assert.equal(existsSync(target), false);
});

test("npm's JavaScript entry is found beside, under or on PATH from the admitted Node.js", (t) => {
  const base = realpathSync(mkdtempSync(join(tmpdir(), "decks-npm-layout-")));
  t.after(() => rmSync(base, { recursive: true, force: true }));
  const make = (path, content = "") => { mkdirSync(dirname(join(base, path)), { recursive: true }); writeFileSync(join(base, path), content); return join(base, path); };
  const link = (target, path) => { mkdirSync(dirname(join(base, path)), { recursive: true }); symlinkSync(target, join(base, path)); };

  // Official tarballs, nvm, fnm, Docker images and Homebrew's Cellar: bin/npm links into lib.
  const official = make("official/lib/node_modules/npm/bin/npm-cli.js");
  link("../lib/node_modules/npm/bin/npm-cli.js", "official/bin/npm");
  assert.equal(npmEntry(make("official/bin/node"), ""), official);
  // Debian packages: /usr/bin/npm links into /usr/share/nodejs.
  const debian = make("debian/usr/share/nodejs/npm/bin/npm-cli.js");
  link("../share/nodejs/npm/bin/npm-cli.js", "debian/usr/bin/npm");
  assert.equal(npmEntry(make("debian/usr/bin/node"), ""), debian);
  // A shell shim beside node: fall back to the bundled lib copy.
  const lib = make("shim/lib/node_modules/npm/bin/npm-cli.js");
  make("shim/bin/npm", "#!/bin/sh\nexec npm-cli \"$@\"\n");
  assert.equal(npmEntry(make("shim/bin/node"), ""), lib);
  // Nothing beside node: the first npm on PATH, skipping relative entries.
  const onPath = make("other/pkg/npm/bin/npm-cli.js");
  link("../pkg/npm/bin/npm-cli.js", "other/bin/npm");
  const lone = make("lone/bin/node");
  assert.equal(npmEntry(lone, ["relative/bin", join(base, "empty"), join(base, "other/bin")].join(delimiter)), onPath);
  // A PATH directory this user cannot search is passed over, as a PATH lookup does.
  if (process.getuid?.() !== 0) {
    const sealed = join(base, "sealed");
    mkdirSync(sealed);
    chmodSync(sealed, 0o000);
    try {
      assert.equal(npmEntry(lone, [sealed, join(base, "other/bin")].join(delimiter)), onPath);
    } finally {
      chmodSync(sealed, 0o755);
    }
  }
  // The first npm on PATH is a shim: no later npm is tried.
  make("wrapper/bin/npm", "#!/bin/sh\n");
  assert.throws(() => npmEntry(lone, [join(base, "wrapper/bin"), join(base, "other/bin")].join(delimiter)),
    (error) => [join(base, "lone/bin/npm"), join(base, "lone/lib/node_modules/npm/bin/npm-cli.js"), join(base, "wrapper/bin/npm")].every((place) => error.message.includes(place)));
  assert.throws(() => npmEntry(lone, ""), /first npm on PATH \(none\)/);
});

test("browser acquisition refuses a downloader resolved outside its target package", (t) => {
  const { parent } = fixture(t);
  // Node would resolve upward from a target without its own copy.
  writeFiles(parent, { "node_modules/@puppeteer/browsers/package.json": JSON.stringify({ name: "@puppeteer/browsers", version: "3.3.2", type: "module", main: "main.js" }),
    "node_modules/@puppeteer/browsers/main.js": "throw new Error('outside downloader loaded');\n", "target/package.json": "{}" });
  const outside = spawnSync(process.execPath, [join(scripts, "install_browser.mjs"), join(parent, "target")], { encoding: "utf8" });
  assert.equal(outside.status, 1);
  assert.match(outside.stderr, /@puppeteer\/browsers resolved outside .*target\/node_modules/);
  const relative = spawnSync(process.execPath, [join(scripts, "install_browser.mjs"), "target"], { cwd: parent, encoding: "utf8" });
  assert.equal(relative.status, 1);
  assert.match(relative.stderr, /Usage: node install_browser\.mjs \/absolute/);
});

test("browser acquisition refuses, before any download, a browser directory reached through a link or already present", (t) => {
  const real = realpathSync(fixture(t).parent);
  const network = join(real, "network.log");
  // Records every fetch and answers it as unavailable, so nothing is downloaded.
  const offline = `data:text/javascript,${encodeURIComponent(`import { appendFileSync } from "node:fs";
globalThis.fetch = async (url) => { appendFileSync(${JSON.stringify(network)}, url + "\\n"); return new Response("", { status: 404 }); };`)}`;
  const downloader = {
    "package.json": "{}",
    "node_modules/@puppeteer/browsers/package.json": JSON.stringify({ name: "@puppeteer/browsers", version: "3.3.2", type: "module", main: "main.js" }),
    "node_modules/@puppeteer/browsers/main.js": `import { mkdirSync, writeFileSync } from "node:fs";
export const Browser = { CHROME: "chrome" };
export async function install({ cacheDir }) { mkdirSync(cacheDir, { recursive: true }); writeFileSync(cacheDir + "/downloaded", ""); return { executablePath: cacheDir + "/chrome" }; }
`,
  };
  const outside = (name) => { mkdirSync(join(real, "outside", name), { recursive: true }); return join(real, "outside", name); };
  const linked = (path) => new RegExp(`Refusing to download Chrome for Testing through .*/node_modules/${path}: it is a link or not a directory`);
  const present = /Refusing to download Chrome for Testing into .*\/node_modules\/playwright-core\/\.local-browsers: it already exists/;
  const cases = [
    ["a linked playwright-core", (target) => symlinkSync(outside("core"), join(target, "node_modules/playwright-core"), "dir"), linked("playwright-core")],
    ["a linked browser directory", (target) => {
      mkdirSync(join(target, "node_modules/playwright-core"));
      symlinkSync(outside("browsers"), join(target, "node_modules/playwright-core/.local-browsers"), "dir");
    }, present],
    ["a dangling browser directory link", (target) => {
      mkdirSync(join(target, "node_modules/playwright-core"));
      symlinkSync(join(real, "outside/absent"), join(target, "node_modules/playwright-core/.local-browsers"), "dir");
    }, present],
    // The downloader stages, unpacks and finds archives in .local-browsers/chrome, and reuses what it finds there.
    ["a link below the browser directory", (target) => {
      mkdirSync(join(target, "node_modules/playwright-core/.local-browsers"), { recursive: true });
      symlinkSync(outside("chrome"), join(target, "node_modules/playwright-core/.local-browsers/chrome"), "dir");
    }, present],
    ["a browser directory already present", (target) => mkdirSync(join(target, "node_modules/playwright-core/.local-browsers"), { recursive: true }), present],
    ["a linked node_modules", (target) => {
      renameSync(join(target, "node_modules"), outside("modules/node_modules"));
      mkdirSync(join(real, "outside/modules/node_modules/playwright-core"));
      symlinkSync(join(real, "outside/modules/node_modules"), join(target, "node_modules"), "dir");
    }, /@puppeteer\/browsers resolved outside/],
  ];
  for (const [index, [label, arrange, refusal]] of cases.entries()) {
    const target = join(real, `target-${index}`);
    writeFiles(target, downloader);
    arrange(target);
    const outcome = spawnSync(process.execPath, ["--import", offline, join(scripts, "install_browser.mjs"), target], { encoding: "utf8" });
    assert.equal(outcome.status, 1, label);
    assert.match(outcome.stderr, refusal, label);
    assert.equal(existsSync(network), false, `${label}: fetched before refusing`);
    rmSync(join(real, "outside"), { recursive: true, force: true });
  }
  // The target's own directories, before the download creates the browser directory, reach the (refused) metadata fetch.
  const target = join(real, "own");
  writeFiles(target, downloader);
  mkdirSync(join(target, "node_modules/playwright-core"), { recursive: true });
  const outcome = spawnSync(process.execPath, ["--import", offline, join(scripts, "install_browser.mjs"), target], { encoding: "utf8" });
  assert.match(outcome.stderr, /BROWSER_METADATA_UNAVAILABLE/, outcome.stderr);
  assert.equal(readFileSync(network, "utf8").trim().split("\n").length, 1);
});

test("pruning preserves runtime code, the real skill and linked foreign trees", (t) => {
  const { root, parent } = fixture(t);
  const dir = dependencySkill(root);
  const foreign = join(parent, "foreign");
  mkdirSync(foreign);
  writeFileSync(join(foreign, "SKILL.md"), "foreign skill");
  symlinkSync(foreign, join(root, "node_modules/foreign"), "dir");
  assert.equal(pruneBundledSkillFiles(root).length, 1);
  assert.equal(readFileSync(join(dir, "index.js"), "utf8"), "runtime code");
  assert.equal(readFileSync(join(root, "SKILL.md"), "utf8"), "source skill");
  assert.equal(readFileSync(join(foreign, "SKILL.md"), "utf8"), "foreign skill");
});

test("CLI help states the check-first install and invalid modes cannot install", () => {
  const help = spawnSync(process.execPath, [setup, "--help"], { cwd: tmpdir(), encoding: "utf8" });
  assert.equal(help.status, 0);
  assert.match(help.stdout, /Does not install skills/);
  assert.match(help.stdout, /is reinstalled only when that check fails for another reason/);
  assert.match(help.stdout, /this Node\.js runs its own npm or,\s+failing that, the first npm on PATH/);
  for (const reason of ["runtime_missing", "runtime_outdated", "sandbox_refused", "unsupported_node", "package_invalid", "launch_failed", "probe_failed", "install_failed"]) {
    assert.ok(help.stdout.includes(reason), reason);
  }
  const invalid = spawnSync(process.execPath, [setup, "--apply"], { cwd: tmpdir(), encoding: "utf8" });
  assert.equal(invalid.status, 1);
  const result = JSON.parse(invalid.stdout);
  assert.equal(result.ready, false);
  assert.equal(result.reason, "usage_error");
  assert.match(result.error, /exactly one/);
});

test("CLI invoked through a symlink still runs instead of silently succeeding", (t) => {
  const { parent } = fixture(t);
  const link = join(parent, "setup.mjs");
  symlinkSync(setup, link);
  for (const options of [[], ["--preserve-symlinks-main"]]) {
    const help = spawnSync(process.execPath, [...options, link, "--help"], { cwd: tmpdir(), encoding: "utf8" });
    assert.equal(help.status, 0);
    assert.match(help.stdout, /Usage: node setup_runtime.mjs/);
  }
});

test("portable and Claude packages expose the same identity and no automatic hooks or MCP", () => {
  const portable = JSON.parse(readFileSync(join(repo, "plugin.json"), "utf8"));
  const claude = JSON.parse(readFileSync(join(repo, ".claude-plugin/plugin.json"), "utf8"));
  const manifest = JSON.parse(readFileSync(join(repo, "package.json"), "utf8"));
  assert.equal(portable.name, "deck-studio");
  assert.equal(portable.version, manifest.version);
  for (const key of ["name", "version", "description", "author", "repository", "license", "keywords"]) assert.deepEqual(claude[key], portable[key]);
  assert.equal(portable.$schema, "https://agent-plugins.org/schemas/1.0.0/plugin.schema.json");
  assert.equal(portable.license, "MIT");
  assert.equal(portable.skills, undefined);
  assert.equal(portable.hooks, undefined);
  assert.equal(portable.mcpServers, undefined);
  assert.equal(claude.hooks, undefined);
  assert.equal(claude.mcpServers, undefined);
  assert.equal(existsSync(join(repo, "skills/deck-studio/SKILL.md")), true);
});
