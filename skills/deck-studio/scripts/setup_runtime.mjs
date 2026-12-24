#!/usr/bin/env node
/** Check this skill's package-local runtime, and reinstall it only when a full check fails. */
import { spawn, spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import {
  closeSync, copyFileSync, existsSync, fsyncSync, lstatSync, mkdtempSync, openSync, readFileSync, readdirSync, readlinkSync,
  realpathSync, renameSync, rmSync, rmdirSync, statSync, unlinkSync, writeSync,
} from "node:fs";
import { createRequire } from "node:module";
import { hostname, constants as osConstants } from "node:os";
import { basename, delimiter, dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { fileURLToPath, pathToFileURL } from "node:url";

const scriptPath = realpathSync(fileURLToPath(import.meta.url));
const { browserStartTimeout, browserVersion, qualifiedBrowserVersion } = await import(pathToFileURL(join(dirname(scriptPath), "browser_contract.mjs")));
const skillRoot = resolve(dirname(scriptPath), "..");
const npmArgs = ["ci", "--ignore-scripts", "--omit=dev", "--workspaces=false", "--no-audit", "--no-fund"];
const lockName = ".runtime-install.lock";
const workName = /^\.runtime-(staging|lock-prep)-[A-Za-z0-9_-]+$/;
const lockWaitMs = 15 * 60 * 1000;
const pollMs = 500;
const nextSteps = {
  unsupported_node: "Stop: run setup with Node.js 24.x (24.24.0 or later) or 26.x (26.15.1 or later).",
  package_invalid: "Stop for diagnosis of the reported package error.",
  runtime_missing: "Run setup_runtime.mjs --install; it downloads the locked packages and Chrome for Testing into this package.",
  runtime_outdated: "Run setup_runtime.mjs --install; it downloads the locked packages and Chrome for Testing into this package.",
  sandbox_refused: "Stop for the host administrator: the operating system refused Chromium's sandbox. Do not retry through another launcher, privilege or sandbox setting.",
  launch_failed: "Stop for diagnosis: Chrome for Testing is present but did not run; the error carries its output, or the operating system's refusal to start it.",
  probe_failed: "Stop for diagnosis: a PDF or PowerPoint library failed its in-memory probe.",
  install_failed: "Stop for diagnosis: correct the reported error, then rerun --install.",
  usage_error: "Run --help for the available modes.",
};

const failure = (reason, message) => Object.assign(new Error(message), { reason });
const failureResult = (root, reason, message) => ({ ready: false, package: root, reason, error: message, next: nextSteps[reason] });
// Results that send an agent to --install; after a reinstall they would loop.
const reinstallReasons = ["runtime_missing", "runtime_outdated"];
// The tokens of the install locks this process holds.
const heldTokens = new Set();
// Linux names each PID namespace; a pid recorded in another one means nothing here.
const pidNamespace = (() => { try { return readlinkSync("/proc/self/ns/pid"); } catch { return null; } })();
let bootId;

/**
 * This boot's identity, which changes whenever the host starts: Linux's boot_id or macOS's
 * kern.bootsessionuuid (read without a shell), otherwise null. Read once, when first needed.
 */
function bootIdentity() {
  if (bootId !== undefined) return bootId;
  bootId = null;
  try {
    if (process.platform === "linux") bootId = readFileSync("/proc/sys/kernel/random/boot_id", "utf8").trim() || null;
    if (process.platform === "darwin") {
      const sysctl = spawnSync("/usr/sbin/sysctl", ["-n", "kern.bootsessionuuid"], { encoding: "utf8", timeout: 5000 });
      if (sysctl.status === 0) bootId = sysctl.stdout.trim() || null;
    }
  } catch {
    // None readable.
  }
  return bootId;
}

function inside(root, path) {
  const value = relative(root, path);
  return value !== ".." && !value.startsWith(`..${sep}`) && !isAbsolute(value);
}

function absent(path) {
  try { lstatSync(path); return false; } catch (error) { return error.code === "ENOENT"; }
}

/**
 * The reason for a module that cannot be found, or null for any other error. A
 * locked package, or a file inside node_modules, is runtime that a reinstall
 * restores; a file of this package's own source is not.
 */
function missingModuleReason(realRoot, error) {
  if (!["MODULE_NOT_FOUND", "ERR_MODULE_NOT_FOUND"].includes(error?.code)) return null;
  const specifier = /Cannot find (?:module|package) '([^']+)'/.exec(error.message)?.[1] ?? "";
  // An ES module error names the missing file's URL; CommonJS names the request and the file that made it.
  const path = String(error.url).startsWith("file:") ? fileURLToPath(String(error.url))
    : /^[./]/.test(specifier) ? resolve(dirname(error.requireStack?.[0] ?? ""), specifier) : null;
  return path === null || inside(join(realRoot, "node_modules"), path) ? "runtime_missing" : "package_invalid";
}

export function requireSupportedNode(version = process.versions.node) {
  const parts = /^(\d+)\.(\d+)\.(\d+)$/.exec(version)?.slice(1).map(Number);
  // Security fixes have a separate floor on each supported release line.
  // A numerically newer major (for example 26.0.0) can still be vulnerable.
  const floor = parts && { 24: [24, 0], 26: [15, 1] }[parts[0]];
  if (!floor || parts[1] < floor[0] || (parts[1] === floor[0] && parts[2] < floor[1])) {
    throw failure("unsupported_node", `Node.js >=24.24.0 <25 or >=26.15.1 <27 is required (found ${version})`);
  }
}

export function packageConfiguration(root) {
  let manifest, lock;
  try {
    manifest = JSON.parse(readFileSync(join(root, "package.json"), "utf8"));
    lock = JSON.parse(readFileSync(join(root, "package-lock.json"), "utf8"));
  } catch (error) {
    throw failure("package_invalid", `Cannot read package.json and package-lock.json: ${error.message}`);
  }
  const locked = lock?.packages?.[""];
  if (manifest?.name !== "@tiziano-ai/deck-studio" || !existsSync(join(root, "SKILL.md"))) {
    throw failure("package_invalid", "Not a Deck Studio skill package");
  }
  const dependencies = (value) => JSON.stringify(Object.entries(value ?? {}).sort(([left], [right]) => left.localeCompare(right)));
  if (!locked || locked.name !== manifest.name || locked.version !== manifest.version ||
      dependencies(locked.dependencies) !== dependencies(manifest.dependencies)) {
    throw failure("package_invalid", "package.json and package-lock.json disagree; restore the package's matching lockfile");
  }
  for (const [name, version] of Object.entries(manifest.dependencies ?? {})) {
    if (!/^\d+\.\d+\.\d+(?:-[\w.-]+)?$/.test(version) || lock.packages[`node_modules/${name}`]?.version !== version) {
      throw failure("package_invalid", `Dependency must have an exact matching lock: ${name}`);
    }
  }
  let entry;
  try { entry = lstatSync(join(root, "node_modules")); } catch (error) {
    if (error.code !== "ENOENT") throw failure("package_invalid", `Cannot inspect node_modules: ${error.message}`);
  }
  if (entry && (!entry.isDirectory() || entry.isSymbolicLink())) {
    throw failure("package_invalid", "node_modules must be a package-owned directory, not a symlink or file");
  }
  return { manifest, lock };
}

/**
 * The first entry at a package position (node_modules/<name>, node_modules/@scope/<name>, and
 * the same inside each package's own node_modules) that is not a non-dev lockfile package, or
 * null. Only those positions are read. A dot name (.bin, .package-lock.json) is npm's own and
 * never a package; the browser directory lies inside playwright-core, at no package position.
 */
function unlistedPackage(root, lock) {
  const listed = new Set(Object.entries(lock.packages).filter(([key, entry]) => key.startsWith("node_modules/") && !entry.dev).map(([key]) => key));
  const realDirectory = (key) => { const entry = lstatSync(join(root, key)); return entry.isDirectory() && !entry.isSymbolicLink(); };
  const entries = (key) => readdirSync(join(root, key)).filter((name) => !name.startsWith(".")).sort().map((name) => `${key}/${name}`);
  function visit(modules) {
    for (const key of entries(modules)) {
      for (const position of basename(key).startsWith("@") && realDirectory(key) ? entries(key) : [key]) {
        if (!listed.has(position)) return position;
        const nested = `${position}/node_modules`;
        if (absent(join(root, nested))) continue;
        // npm writes a package's own node_modules as a directory; a link could lead anywhere.
        const found = realDirectory(nested) ? visit(nested) : nested;
        if (found) return found;
      }
    }
    return null;
  }
  return visit("node_modules");
}

// Every installed lockfile entry, transitive ones included, at its locked version, and no other package where npm places them.
function verifyLockedPackages(root, lock) {
  const modules = join(root, "node_modules");
  let realModules, missing, outdated;
  try { realModules = realpathSync(modules); } catch (error) {
    if (error.code === "ENOENT") throw failure("runtime_missing", "This package has no node_modules");
    throw failure("package_invalid", `Cannot inspect node_modules: ${error.message}`);
  }
  for (const [key, entry] of Object.entries(lock.packages)) {
    // npm ci --omit=dev leaves out dev entries only. It installs an optional entry, and one that is both
    // a dev and an optional dependency (devOptional), unless the package is for another platform.
    if (!key.startsWith("node_modules/") || entry.dev) continue;
    const path = join(root, key);
    if (!inside(modules, path)) throw failure("package_invalid", `Lockfile entry outside node_modules: ${key}`);
    try {
      const stat = lstatSync(path);
      if (stat.isSymbolicLink() || !stat.isDirectory() || !inside(realModules, realpathSync(path))) {
        throw failure("package_invalid", `Locked package must be a package-local directory, not a symlink: ${key}`);
      }
      let actual;
      try { actual = JSON.parse(readFileSync(join(path, "package.json"), "utf8"))?.version; } catch (error) {
        // An interrupted extraction can cut a manifest short or leave none; npm ci rewrites it. Any other read error is the host's.
        if (error instanceof SyntaxError) actual = "malformed package.json";
        else if (error.code === "ENOENT") actual = "no package.json";
        else throw error;
      }
      if (actual !== entry.version) outdated ??= `${key} (${actual}, locked ${entry.version})`;
    } catch (error) {
      if (error.reason) throw error;
      if (error.code !== "ENOENT") throw failure("package_invalid", `${key}: ${error.message}`);
      if (!entry.optional && !entry.devOptional) missing ??= key;
    }
  }
  if (missing) throw failure("runtime_missing", `Locked package is not installed: ${missing}`);
  if (outdated) throw failure("runtime_outdated", `Installed package differs from the lockfile: ${outdated}`);
  let unlisted;
  try { unlisted = unlistedPackage(root, lock); } catch (error) { throw failure("package_invalid", `Cannot inspect node_modules: ${error.message}`); }
  // A require can reach it, ahead of any locked copy it shadows.
  if (unlisted) throw failure("runtime_outdated", `Installed package is not in the lockfile: ${unlisted}`);
}

export function bundledSkillFiles(root) {
  const modules = join(root, "node_modules");
  if (!existsSync(modules)) return [];
  if (lstatSync(modules).isSymbolicLink()) throw new Error("Refusing a symlinked node_modules directory");
  const files = [];
  function visit(directory) {
    for (const entry of readdirSync(directory, { withFileTypes: true })) {
      const path = join(directory, entry.name);
      // Do not traverse dependency links into somebody else's package tree.
      if (entry.isDirectory()) visit(path);
      else if (entry.name === "SKILL.md") files.push(relative(root, path));
    }
  }
  visit(modules);
  return files.sort();
}

export function pruneBundledSkillFiles(root) {
  const files = bundledSkillFiles(root);
  for (const path of files) unlinkSync(join(root, path));
  return files;
}

async function renderProbe(realRoot) {
  try {
    const launcher = await import(pathToFileURL(join(realRoot, "scripts", "browser_runtime.mjs")));
    const executable = launcher.browserExecutable();
    if (!inside(join(realRoot, "node_modules", "playwright-core", ".local-browsers"), executable)) {
      throw failure("package_invalid", "Chromium is not package-local");
    }
    const browser = await launcher.launchBrowser();
    try {
      const page = await browser.newPage({ viewport: { width: 320, height: 180 } });
      await page.setContent("<!doctype html><title>Deck Studio runtime check</title><p>Ready</p>");
      await page.screenshot();
    } catch (error) {
      await browser.close().catch(() => {});
      throw failure(launcher.sandboxRefused(error.message) ? "sandbox_refused" : "launch_failed", `Chromium could not render the probe: ${error.message}`);
    }
    await browser.close();
    return executable;
  } catch (error) {
    throw Object.assign(error, { reason: missingModuleReason(realRoot, error) ?? error.reason ?? "launch_failed" });
  }
}

// Install work directories that outlived their install: a crash left them, holding the previous tree.
function leftoverStaging(realRoot) {
  const staging = () => readdirSync(realRoot).filter((name) => workName.exec(name)?.[1] === "staging");
  const before = staging();
  if (!before.length || ["alive", "unknown"].includes(lockHolder(join(realRoot, lockName)).state)) return [];
  // Present both before and after the lock was seen free, so not the work of an install finishing meanwhile.
  return staging().filter((name) => before.includes(name));
}

export async function checkRuntime(root) {
  requireSupportedNode();
  const { manifest, lock } = packageConfiguration(root);
  const realRoot = realpathSync(root);
  verifyLockedPackages(realRoot, lock);
  let bundled;
  try { bundled = bundledSkillFiles(realRoot); } catch (error) { throw failure("package_invalid", error.message); }
  if (bundled.length) throw failure("runtime_outdated", `Dependency SKILL.md files would be discovered as extra skills (${bundled.length} found)`);
  const leftovers = leftoverStaging(realRoot).map((name) => join(realRoot, name));
  if (leftovers.length) throw failure("runtime_outdated", `A leftover install work directory must be removed by --install: ${leftovers.join(", ")}`);
  const require = createRequire(join(realRoot, "package.json"));
  const versions = {};
  for (const name of [...Object.keys(manifest.dependencies), "playwright-core"]) {
    // Some upstream packages deliberately do not export package.json; verify
    // that the entry Node actually resolves belongs to the locked package.
    let entry;
    try { entry = realpathSync(require.resolve(name)); } catch (error) {
      throw failure(["MODULE_NOT_FOUND", "ENOENT"].includes(error.code) ? "runtime_missing" : "package_invalid", `Cannot resolve ${name}: ${error.message}`);
    }
    if (!inside(realpathSync(join(realRoot, "node_modules", name)), entry)) throw failure("package_invalid", `Dependency is not package-local: ${name}`);
    versions[name] = lock.packages[`node_modules/${name}`]?.version;
  }
  const executable = await renderProbe(realRoot);
  try {
    const { PDFDocument } = require("pdf-lib");
    const pdf = await PDFDocument.create();
    pdf.addPage([1920, 1080]);
    await pdf.save();
  } catch (error) {
    throw failure(missingModuleReason(realRoot, error) ?? "probe_failed", `PDF probe failed: ${error.message}`);
  }
  try {
    const PptxGenJS = require("pptxgenjs");
    const native = new PptxGenJS();
    native.addSlide().addText("Deck Studio runtime check", { x: 1, y: 1, w: 8, h: 1 });
    await native.write({ outputType: "nodebuffer" });
  } catch (error) {
    throw failure(missingModuleReason(realRoot, error) ?? "probe_failed", `PowerPoint probe failed: ${error.message}`);
  }
  return { ready: true, package: realRoot, versions, chromium: executable,
    probes: { chromium: "rendered", pdf: "created", nativePptx: "created" } };
}

/**
 * npm's JavaScript entry: this Node.js's own npm or, failing that, the first npm on PATH.
 * Either way the Node.js that setup admitted runs it, not the interpreter npm's launcher names.
 */
export function npmEntry(execPath = process.execPath, searchPath = process.env.PATH ?? "") {
  const script = (path) => /\.[cm]?js$/.test(path) && statSync(path).isFile();
  const real = (path, absentCodes = ["ENOENT", "ENOTDIR"]) => {
    try { return realpathSync(path); } catch (error) { if (absentCodes.includes(error.code)) return null; throw error; }
  };
  const bin = dirname(execPath);
  const beside = real(join(bin, "npm"));
  if (beside && script(beside)) return beside;
  const libPath = join(bin, "..", "lib", "node_modules", "npm", "bin", "npm-cli.js");
  const lib = real(libPath);
  if (lib && script(lib)) return lib;
  let first = null;
  for (const directory of searchPath.split(delimiter)) {
    // A relative PATH entry names the current directory, not an installation.
    if (!isAbsolute(directory)) continue;
    // As a PATH lookup does, pass over a directory this user cannot search.
    const found = real(join(directory, "npm"), ["ENOENT", "ENOTDIR", "EACCES", "EPERM", "ELOOP"]);
    if (found && statSync(found).isFile()) { first = found; break; }
  }
  if (first && script(first)) return first;
  throw new Error(`Cannot find npm's JavaScript entry for ${execPath}: searched ${join(bin, "npm")}, ${libPath} and the first npm on PATH (${first ?? "none"}); install npm with this Node.js`);
}

/** The only recursive delete: a setup work directory directly inside the real package root. */
export function removeWorkDirectory(realRoot, target) {
  const name = typeof target === "string" ? basename(target) : "";
  if (!isAbsolute(realRoot) || realpathSync(realRoot) !== realRoot || !workName.test(name) || target !== join(realRoot, name)) {
    throw new Error(`Refusing to delete ${JSON.stringify(target)}: not a setup work directory of ${realRoot}`);
  }
  const entry = lstatSync(target);
  if (!entry.isDirectory() || entry.isSymbolicLink()) throw new Error(`Refusing to delete ${target}: not a real directory`);
  rmSync(target, { recursive: true, force: false });
}

// Another install's sweep may remove the directory meanwhile; once it is gone, any error is moot.
function discard(realRoot, target) {
  try { removeWorkDirectory(realRoot, target); } catch (error) { if (!absent(target)) throw error; }
}

// An owner record has exactly the fields acquireInstallLock writes.
const recordFields = JSON.stringify(["boot", "hostname", "pid", "pidNamespace", "startedAt", "token"]);
const textOrNull = (value) => value === null || (typeof value === "string" && value.trim() !== "");

function ownerRecord(record, name) {
  return record !== null && typeof record === "object" && !Array.isArray(record) &&
    JSON.stringify(Object.keys(record).sort()) === recordFields &&
    typeof record.token === "string" && name === `owner-${record.token}.json` &&
    // A pid_t: a positive 32-bit integer on every supported platform.
    Number.isInteger(record.pid) && record.pid > 0 && record.pid <= 0x7fffffff &&
    typeof record.hostname === "string" && record.hostname !== "" && typeof record.startedAt === "string" &&
    !Number.isNaN(Date.parse(record.startedAt)) && new Date(record.startedAt).toISOString() === record.startedAt &&
    textOrNull(record.pidNamespace) && textOrNull(record.boot);
}

/**
 * The install lock's state: free, held by a live or a dead holder, or unknown to this process.
 * A boot identity names one host in one boot, so a record of this boot is from this host
 * whatever the hostname now says; otherwise the hostname names the host. A record of this
 * host from an earlier boot has a dead holder. What remains is judged by the recorded pid,
 * in the PID namespace it was recorded in.
 */
function lockHolder(path) {
  let names;
  try { names = readdirSync(path); } catch (error) { if (error.code === "ENOENT") return { state: "free" }; throw error; }
  if (!names.length) return { state: "free" };
  const unreadable = { state: "unknown", who: "an unreadable owner record" };
  if (names.length !== 1 || !/^owner-[0-9a-f]+\.json$/.test(names[0])) return unreadable;
  let record;
  try {
    // Only a regular file is a record; a link, even to one, is not.
    if (!lstatSync(join(path, names[0])).isFile()) return unreadable;
    record = JSON.parse(readFileSync(join(path, names[0]), "utf8"));
  } catch (error) {
    // Gone since the directory was read: released or taken over.
    return error.code === "ENOENT" ? { state: "free" } : unreadable;
  }
  if (!ownerRecord(record, names[0])) return unreadable;
  const { pid, hostname: host, pidNamespace: namespace, boot, startedAt, token } = record;
  const dead = { state: "dead", file: names[0] };
  const thisBoot = bootIdentity();
  if (boot === null || thisBoot === null || boot !== thisBoot) {
    if (host !== hostname()) return { state: "unknown", who: `pid ${pid} on ${host}` };
    if (boot !== null && thisBoot !== null) return dead;
  }
  if (namespace !== pidNamespace) {
    return { state: "unknown", who: `pid ${pid} on ${host} in another PID namespace (${namespace ?? "unrecorded"})` };
  }
  const alive = { state: "alive", who: `pid ${pid} on this host, started ${startedAt}` };
  // This process's own pid under a token it does not hold names a pid since reused.
  if (pid === process.pid) return heldTokens.has(token) ? alive : dead;
  try { process.kill(pid, 0); } catch (error) {
    if (error.code === "ESRCH") return dead;
    if (error.code !== "EPERM") throw error;
  }
  return alive;
}

// Whether the lock directory holds exactly this one record.
function holdsOnly(path, name) {
  let names;
  try { names = readdirSync(path); } catch (error) { if (error.code === "ENOENT") return false; throw error; }
  return names.length === 1 && names[0] === name;
}

function interrupted(scope) {
  if (scope.signal) throw Object.assign(failure("install_failed", `Interrupted by ${scope.signal}`), { signal: scope.signal });
}

/**
 * Directory-rename lock. A process holds it while the lock directory contains exactly its own
 * owner record, which reaches the disk before the directory is renamed into place. An empty
 * lock directory is free: a release stopped between its two steps leaves one, and so does an
 * attempt whose record another install's sweep removed just before the rename. `waited` says
 * the lock came from another install that released it, rather than one that died holding it.
 */
export async function acquireInstallLock(realRoot, scope = {}, waitMs = lockWaitMs) {
  const path = join(realRoot, lockName);
  const token = randomBytes(12).toString("hex");
  const name = `owner-${token}.json`;
  const owner = JSON.stringify({ pid: process.pid, hostname: hostname(), pidNamespace, boot: bootIdentity(), startedAt: new Date().toISOString(), token });
  // A monotonic clock: a wall clock stepped back or forward neither stretches nor cuts the wait.
  const deadline = performance.now() + waitMs;
  let announced = false;
  let waited = false;
  let hurried = false;
  for (;;) {
    interrupted(scope);
    const prep = mkdtempSync(join(realRoot, ".runtime-lock-prep-"));
    let renamed = false;
    try {
      const fd = openSync(join(prep, name), "wx");
      try { writeSync(fd, owner); fsyncSync(fd); } finally { closeSync(fd); }
      renameSync(prep, path);
      renamed = true;
    } catch (error) {
      // The holder's sweep can remove this attempt's directory at any step; the attempt
      // is then lost, whatever the error (macOS reports EINVAL for a file created in it).
      if (!absent(prep)) {
        discard(realRoot, prep);
        if (!["ENOTEMPTY", "EEXIST"].includes(error.code)) throw error;
      }
    }
    if (renamed) {
      if (holdsOnly(path, name)) {
        heldTokens.add(token);
        return { path, token, waited };
      }
      // A sweep emptied this attempt first: free the lock again, unless another attempt has since filled it.
      try { rmdirSync(path); } catch (error) { if (!["ENOENT", "ENOTEMPTY", "EEXIST"].includes(error.code)) throw error; }
    }
    const holder = lockHolder(path);
    if (holder.state === "dead") {
      // A slower reclaimer finds this exact file gone and cannot touch the winner's.
      try { unlinkSync(join(path, holder.file)); } catch (error) { if (error.code !== "ENOENT") throw error; }
      waited = false;
    } else if (holder.state !== "free") {
      waited = true;
    }
    // Retry at once after a takeover or a release, but never twice in a row: a lock that keeps
    // reading free while it cannot be taken polls until the deadline instead of spinning.
    hurried = !hurried && ["dead", "free"].includes(holder.state);
    if (hurried) continue;
    if (performance.now() >= deadline) {
      const state = holder.state === "alive" ? `is still held by ${holder.who}`
        : holder.state === "unknown" ? `is still held by ${holder.who}, which this process cannot check`
          : "could not be taken before the wait ended";
      throw new Error(`${path} ${state}; if no runtime install is running, remove ${path} and rerun --install, otherwise rerun --install after it finishes`);
    }
    if (!announced && holder.who) {
      process.stderr.write(`Waiting for another runtime install to release ${path} (${holder.who}).\n`);
      announced = true;
    }
    await sleep(pollMs);
  }
}

export function releaseInstallLock({ path, token }) {
  heldTokens.delete(token);
  try { unlinkSync(join(path, `owner-${token}.json`)); } catch (error) { if (error.code !== "ENOENT") throw error; }
  try { rmdirSync(path); } catch (error) { if (!["ENOENT", "ENOTEMPTY", "EEXIST"].includes(error.code)) throw error; }
}

function sweepWorkDirectories(realRoot) {
  for (const name of readdirSync(realRoot)) {
    if (!workName.test(name)) continue;
    const path = join(realRoot, name);
    try { removeWorkDirectory(realRoot, path); } catch (error) {
      // Gone meanwhile: a waiting install's lock attempt, removed by that install.
      if (absent(path)) continue;
      if (!["ENOTEMPTY", "EBUSY"].includes(error.code)) throw error;
      process.stderr.write(`Warning: ${path} was not removed (${error.code}); a later install removes it.\n`);
    }
  }
}

const stopSignals = ["SIGINT", "SIGTERM", "SIGHUP"];

/**
 * SIGINT, SIGTERM and SIGHUP stop the running step: its watchdog passes SIGTERM to the step's
 * process group, and if the step has not ended 5 s later, closing the watchdog's stdin has it
 * SIGKILL the group. The install then cleans up and fails.
 */
function signalScope() {
  const scope = { signal: null, child: null, timer: null };
  const stop = (signal) => {
    scope.signal ??= signal;
    const { child } = scope;
    if (!child || scope.timer) return;
    child.kill("SIGTERM");
    scope.timer = setTimeout(() => child.stdin.destroy(), 5000);
  };
  for (const signal of stopSignals) process.on(signal, stop);
  scope.close = () => { for (const signal of stopSignals) process.off(signal, stop); };
  return scope;
}

// Each step runs under this watchdog, in a session of its own, and leads a process group of
// its own. The watchdog outlives the step and its installer never kills it: it turns a stop
// signal into SIGTERM for the step's group. The end of its stdin comes however the installer
// ends (SIGKILL included) or when the installer stops waiting; it sends that SIGTERM unless
// one was sent already, and SIGKILL for the group 1 s after the first SIGTERM. That second
// lets a step stop what it started outside its group: a check's Playwright starts the browser
// in a group of its own and closes it on SIGTERM. So no npm, download or check's browser
// outlives the install that started it. Once the step exits, the watchdog SIGKILLs what the
// step left in its group and exits as the step did.
const watchdog = `const { spawn } = process.getBuiltinModule("node:child_process");
const stops = ["SIGINT", "SIGTERM", "SIGHUP"];
let stopped = null;
let kill = null;
const group = (signal) => { try { process.kill(-child.pid, signal); } catch {} };
const stop = () => { stopped ??= performance.now(); group("SIGTERM"); };
// Trapped before the step starts, so no stop signal can end the watchdog and leave the step running.
for (const signal of stops) process.on(signal, stop);
const child = spawn(process.execPath, process.argv.slice(1), { detached: true, stdio: ["ignore", "inherit", "inherit"] });
const orphaned = () => {
  if (stopped === null) stop();
  kill ??= setTimeout(() => { group("SIGKILL"); process.exit(1); }, Math.max(0, stopped + 1000 - performance.now()));
};
process.stdin.on("end", orphaned).on("error", orphaned).resume();
child.on("error", (error) => { console.error(error.message); process.exit(1); });
child.on("exit", (code, signal) => {
  clearTimeout(kill);
  group("SIGKILL");
  process.stdin.off("end", orphaned).off("error", orphaned).destroy();
  for (const name of stops) process.off(name, stop);
  process.exitCode = code ?? 1;
  if (signal) process.kill(process.pid, signal);
});`;

function runNode(scope, args, cwd, echo = false) {
  interrupted(scope);
  return new Promise((resolvePromise, reject) => {
    const env = { ...process.env, PATH: [dirname(process.execPath), process.env.PATH].filter(Boolean).join(delimiter), PLAYWRIGHT_BROWSERS_PATH: "0" };
    const child = spawn(process.execPath, ["-e", watchdog, "--", ...args], { cwd, env, detached: true, stdio: ["pipe", "pipe", "pipe"] });
    child.stdin.on("error", () => {}); // The watchdog may already have exited.
    scope.child = child;
    let stdout = "";
    let settled = false;
    const settle = (error, value) => {
      if (settled) return;
      settled = true;
      scope.child = null;
      child.stdin.destroy();
      clearTimeout(scope.timer);
      scope.timer = null;
      try { interrupted(scope); } catch (stop) { reject(stop); return; }
      if (error) reject(error); else resolvePromise(value);
    };
    child.stdout.setEncoding("utf8").on("data", (chunk) => { stdout += chunk; if (echo) process.stderr.write(chunk); });
    child.stderr.on("data", (chunk) => process.stderr.write(chunk));
    child.once("error", (error) => settle(failure("install_failed", `Cannot start ${args[0]}: ${error.message}`)));
    child.once("close", (code, signal) => settle(null, { code, signal, stdout }));
  });
}

async function runStep(scope, args, cwd, label, echo) {
  const { code, signal, stdout } = await runNode(scope, args, cwd, echo);
  if (code !== 0) throw failure("install_failed", `${label} failed (${signal ? `signal ${signal}` : `exit ${code}`})`);
  return stdout;
}

/** A fresh process, so nothing cached from an older tree is reused. */
async function freshCheck(realRoot, scope) {
  const { code, signal, stdout } = await runNode(scope, [join(realRoot, "scripts", "setup_runtime.mjs"), "--check"], realRoot);
  try {
    const result = JSON.parse(stdout);
    if (result.ready === (code === 0)) return result;
  } catch {
    // Reported below.
  }
  return failureResult(realRoot, "install_failed", `The runtime check reported no result (${signal ? `signal ${signal}` : `exit ${code}`})`);
}

function verifyStaging(staging, lock, installerOutput) {
  try {
    verifyLockedPackages(staging, lock);
    const executable = JSON.parse(installerOutput.trim().split("\n").at(-1)).executable;
    if (typeof executable !== "string" || lstatSync(executable).isSymbolicLink() ||
        !inside(join(staging, "node_modules", "playwright-core", ".local-browsers"), realpathSync(executable))) {
      throw new Error("Chrome for Testing is not inside the prepared runtime");
    }
    const version = spawnSync(executable, ["--version"], { encoding: "utf8", timeout: browserStartTimeout });
    if (version.error || version.status !== 0) {
      // Complete packages whose browser this host cannot run (missing system
      // libraries, noexec) are still swapped in: their check then reports
      // launch_failed with the browser's own output or the operating system's
      // refusal to start it, where a discarded tree would report a missing
      // runtime and send every agent to download again.
      const cause = version.error?.message ?? (version.signal ? `signal ${version.signal}` : `exit ${version.status}`);
      process.stderr.write(`Chrome for Testing ${browserVersion} did not run on this host (${cause}); installing the runtime so its check reports why.\n`);
      return;
    }
    if (!qualifiedBrowserVersion(version.stdout)) {
      throw new Error(`Chrome for Testing reports "${version.stdout.trim()}", expected ${browserVersion}`);
    }
  } catch (error) {
    throw failure("install_failed", `The prepared runtime failed verification: ${error.message}`);
  }
}

/** Two renames, with the previous tree restored when the second one fails. */
export function swapRuntime(realRoot, staging) {
  const live = join(realRoot, "node_modules");
  const previous = join(staging, "previous_node_modules");
  let moved = false;
  try { renameSync(live, previous); moved = true; } catch (error) { if (error.code !== "ENOENT") throw error; }
  try { renameSync(join(staging, "node_modules"), live); } catch (error) {
    if (moved) {
      try { renameSync(previous, live); } catch (rollback) {
        throw new Error(`Could not move the new runtime into place (${error.message}) or restore the previous one (${rollback.message}); rerun --install`);
      }
    }
    throw new Error(`Could not move the new runtime into place (${error.message}); the previous runtime is unchanged`);
  }
}

async function reinstall(realRoot, scope, npmCli, browserInstaller) {
  const { lock } = packageConfiguration(realRoot);
  const staging = mkdtempSync(join(realRoot, ".runtime-staging-"));
  let pruned;
  try {
    for (const name of ["package.json", "package-lock.json"]) copyFileSync(join(realRoot, name), join(staging, name));
    await runStep(scope, [npmCli, ...npmArgs], staging, "npm ci", true);
    pruned = pruneBundledSkillFiles(staging);
    const output = await runStep(scope, [browserInstaller, staging], staging, `Chrome for Testing ${browserVersion} download`);
    verifyStaging(staging, lock, output);
    swapRuntime(realRoot, staging);
  } catch (error) {
    try { removeWorkDirectory(realRoot, staging); } catch (cleanup) { error.message += `; ${staging} was not removed (${cleanup.message})`; }
    throw error;
  }
  try { removeWorkDirectory(realRoot, staging); } catch (error) {
    if (!["EBUSY", "ENOTEMPTY"].includes(error.code)) throw error;
    process.stderr.write(`Warning: the previous runtime in ${staging} was not removed (${error.code}); a later install removes it.\n`);
  }
  return pruned;
}

/**
 * Serialised, check-first install. `npmCli` and `browserInstaller` name the
 * JavaScript files run with this Node.js; they default to this Node.js's own
 * npm or, failing that, the first npm on PATH, and to the package's
 * install_browser.mjs (tests substitute local stand-ins).
 */
export async function installRuntime(root, { npmCli, browserInstaller } = {}) {
  requireSupportedNode();
  packageConfiguration(root);
  const realRoot = realpathSync(root);
  const scope = signalScope();
  try {
    const lock = await acquireInstallLock(realRoot, scope);
    try {
      sweepWorkDirectories(realRoot);
      const before = await freshCheck(realRoot, scope);
      // A reinstall cannot fix an OS sandbox refusal, the running Node.js or the package's own files.
      // After waiting, the runtime is the one the other install just prepared:
      // replace it only when it is still missing or outdated, never to repeat
      // a reinstall that left, for example, a browser this host cannot launch.
      const repair = lock.waited ? reinstallReasons.includes(before.reason)
        : !before.ready && !["sandbox_refused", "unsupported_node", "package_invalid"].includes(before.reason);
      if (!repair) return { ...before, reinstalled: false, pruned_bundled_skill_files: [] };
      process.stderr.write(`Runtime check failed (${before.reason}: ${before.error}); preparing a new runtime beside the current one.\n`);
      const pruned = await reinstall(realRoot, scope, npmCli ?? npmEntry(), browserInstaller ?? join(realRoot, "scripts", "install_browser.mjs"));
      // Checked while the lock is held, so no later install's swap is in progress.
      const after = await freshCheck(realRoot, scope);
      const result = reinstallReasons.includes(after.reason)
        ? failureResult(realRoot, "install_failed", `The new runtime still fails its check (${after.reason}: ${after.error})`)
        : after;
      return { ...result, reinstalled: true, pruned_bundled_skill_files: pruned };
    } finally {
      releaseInstallLock(lock);
    }
  } catch (error) {
    // Never a check reason here: a "missing" install failure would loop an agent back into --install.
    throw Object.assign(error, { reason: "install_failed" });
  } finally {
    scope.close();
  }
}

async function main(args) {
  if (args.length === 1 && ["--help", "-h"].includes(args[0])) {
    console.log(`Usage: node setup_runtime.mjs --check | --install

--check    Verify every lockfile package in this package's node_modules at its
           locked version, launch its Chrome for Testing ${browserVersion} with the
           sandbox on, render an in-memory screenshot, and create in-memory PDF and
           editable PPTX files. No downloads. A failure names its reason:
             runtime_missing, runtime_outdated     run --install
             sandbox_refused                       stop for the host administrator
             unsupported_node, package_invalid,
             launch_failed, probe_failed           stop for diagnosis
           Native render QA separately needs LibreOffice and Poppler; check those
           with python3 scripts/render_pptx.py --check.
--install  Refuse an unsupported Node.js (unsupported_node), or a package whose
           package.json, lockfile, SKILL.md or node_modules entry is invalid
           (package_invalid), before locking anything. Otherwise take this
           package's install lock (waiting up to 15 minutes for another
           install), then run --check in a fresh process. A ready result, or
           sandbox_refused or package_invalid, is returned unchanged: the runtime
           is reinstalled only when that check fails for another reason, and
           after waiting for another install only when it is still missing or
           outdated. The new runtime is prepared beside the current one with
           npm ci (lifecycle scripts off; this Node.js runs its own npm or,
           failing that, the first npm on PATH) and Chrome for Testing
           ${browserVersion}, dependency SKILL.md files removed, swapped in,
           and checked again; a browser this host cannot run is swapped in too
           and reported as launch_failed. Reinstalling needs npm and network
           access. A failure of the install itself, or a runtime still missing
           or outdated after it, reports install_failed (stop for diagnosis).

JSON results go to stdout; install progress goes to stderr. Exit 0 means ready.
Run from any working directory. Does not install skills, edit host configuration,
retire older skills, or touch existing installation recovery state.
Uninstalling the plugin leaves your deck files and hosted library unchanged.`);
    return;
  }
  if (args.length !== 1 || !["--check", "--install"].includes(args[0])) {
    throw failure("usage_error", "Choose exactly one of --check or --install; use --help for effects and prerequisites");
  }
  const result = args[0] === "--install" ? await installRuntime(skillRoot) : await checkRuntime(skillRoot);
  console.log(JSON.stringify(result, null, 2));
  if (!result.ready) process.exitCode = 1;
}

// An importer's argv[1] need not be a file, so a failed lookup means "imported".
function invokedDirectly() {
  try {
    return realpathSync(process.argv[1]) === scriptPath;
  } catch {
    return false;
  }
}

if (invokedDirectly()) {
  main(process.argv.slice(2)).catch((error) => {
    // Unclassified --check errors are host failures: stop for diagnosis, never "missing".
    const reason = error.reason ?? (process.argv[2] === "--install" ? "install_failed" : "package_invalid");
    console.log(JSON.stringify(failureResult(skillRoot, reason, error.message), null, 2));
    process.exitCode = error.signal ? 128 + osConstants.signals[error.signal] : 1;
  });
}
