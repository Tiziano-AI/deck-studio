/**
 * Installs this package's runtime. One install runs at a time. It prepares a complete new runtime
 * in a directory beside the current one, checks everything there but the start of its browser, and
 * moves it into place. A runtime that worked is deleted only once the new one works in its place.
 */
import { spawn } from "node:child_process";
import { once } from "node:events";
import { accessSync, closeSync, constants, copyFileSync, cpSync, existsSync, lstatSync, mkdtempSync, openSync, readdirSync, realpathSync, renameSync, rmdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { basename, delimiter, dirname, isAbsolute, join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { bundledSkillFiles, failure, madeByInstall, packageConfiguration, packageRoot, requireSupportedNode, stagingEntries, stagingMark, stagingMarker, stagingPrefix } from "./runtime_check.mjs";

// Ships empty and stays empty: the lock is a transaction that never writes. A host that compares
// the package with its source finds nothing added.
const lockPath = join(packageRoot, ".runtime-install.sqlite");
const live = join(packageRoot, "node_modules");
// The new runtime's place in a staging directory, and the place of the one it replaces for as long
// as the new one is unproven. A runtime to be deleted lies in the first.
const runtimesIn = (staging) => [join(staging, "node_modules"), join(staging, "previous_node_modules")];
const sqliteBusy = 5;
const stopSignals = ["SIGINT", "SIGTERM", "SIGHUP"];
// The check results that --install and --rebuild act on. Neither changes anything after another one.
const repairable = ["runtime_missing", "runtime_outdated"];
const rebuildable = ["ready", ...repairable, "launch_failed", "probe_failed"];

/** Remembers what lies at these paths. The function it returns throws once a host has replaced any of it: nothing there is this install's any more. */
function remember(...paths) {
  const identity = () => paths.map((path) => lstatSync(path, { bigint: true })).map(({ dev, ino }) => `${dev}:${ino}`).join();
  const first = identity();
  return () => {
    let now;
    try { now = identity(); } catch { /* gone */ }
    if (now !== first) throw failure("install_failed", `${packageRoot}, or something in it that this install uses, was replaced meanwhile`, "Run --check on the package that is there now.");
  };
}

/**
 * Waits for this package's install lock: an exclusive SQLite transaction on a file that is never
 * deleted. The operating system ends it with this process, however the process ends.
 */
async function takeLock(stop, waitMs) {
  const { DatabaseSync } = await import("node:sqlite"); // not at the top: an unsupported Node.js can lack it
  accessSync(packageRoot, constants.W_OK); // SQLite would name a closed directory only as a read-only database
  if (lstatSync(lockPath, { throwIfNoEntry: false })?.isFile() === false) throw new Error(`The install lock must be a file of this package, not a link or directory: ${lockPath}`);
  // Create the file first, so that its identity is known before SQLite opens it. Never open it again
  // while the lock is held: closing any descriptor of a file drops this process's locks on it.
  closeSync(openSync(lockPath, "a"));
  const requireSame = remember(packageRoot, lockPath);
  const database = new DatabaseSync(lockPath, { timeout: 0 });
  const deadline = performance.now() + waitMs;
  try {
    for (let waiting = false; ; waiting = true) {
      stop.throwIfAborted();
      try { database.exec("BEGIN EXCLUSIVE"); break; } catch (error) {
        if ((error.errcode & 0xff) !== sqliteBusy) throw new Error(`Cannot lock ${lockPath}: ${error.message}`);
      }
      if (performance.now() >= deadline) {
        throw failure("install_failed", `Another runtime install still holds ${lockPath} (lsof names its process)`, "Run the same command again once that install has finished; stop that one first only if it hangs.");
      }
      if (!waiting) process.stderr.write(`Waiting for another runtime install to release ${lockPath}.\n`);
      await sleep(500);
    }
  } catch (error) {
    database.close();
    throw error;
  }
  return { release: () => database.close(), requireSame, stop };
}

/**
 * Removes a staging directory that an install made in this package. If it still holds the previous
 * runtime, the new one never proved itself, so the previous one goes back first; if it cannot, the
 * directory stays. This is the only recursive delete.
 */
export function clearStaging(path) {
  const requireOwn = () => {
    if (path !== join(packageRoot, basename(path)) || !madeByInstall(path)) throw new Error(`No install made this directory in this package: ${path}`);
  };
  requireOwn();
  const [next, previous] = runtimesIn(path);
  // With a runtime in both other places, the live one is of another origin and stays.
  if (lstatSync(previous, { throwIfNoEntry: false })?.isDirectory() && !(existsSync(live) && existsSync(next))) {
    try {
      if (existsSync(live)) renameSync(live, next);
      renameSync(previous, live);
    } catch (error) {
      throw new Error(`The previous runtime could not be moved back and is kept in ${path}, from where the next install restores it: ${error.message}`);
    }
  }
  try {
    // The marker last, so that a deletion cut short still shows whose it was.
    for (const name of [...readdirSync(path).filter((name) => name !== stagingMarker), stagingMarker]) {
      requireOwn(); // each of them takes a host long enough to replace the package
      rmSync(join(path, name), { recursive: true, force: true, maxRetries: 3 });
    }
    rmdirSync(path);
  } catch (error) {
    process.stderr.write(`Warning: ${path} was not removed (${error.message}).\n`);
  }
}

/** npm's JavaScript entry, for the Node.js running setup: its own npm or, failing that, the first one on PATH. */
export function npmEntry(execPath = process.execPath, searchPath = process.env.PATH ?? "") {
  const bin = dirname(execPath);
  // A relative PATH entry names the current directory, not an installation.
  const onPath = searchPath.split(delimiter).filter((directory) => isAbsolute(directory)).map((directory) => join(directory, "npm"));
  for (const place of [join(bin, "npm"), join(bin, "..", "lib", "node_modules", "npm", "bin", "npm-cli.js"), ...onPath]) {
    try {
      const entry = realpathSync(place);
      if (/\.[cm]?js$/.test(entry) && statSync(entry).isFile()) return entry; // not a shell shim
    } catch { /* absent, or closed to this user */ }
  }
  throw failure("install_failed", `Cannot find npm's JavaScript entry beside ${execPath} or on PATH`, "Install npm with this Node.js, then run the same command again.");
}

/**
 * Runs one Node.js step in a process group of its own. A stop signal is passed to the whole group,
 * and SIGKILL 5 s later. Whatever the step leaves in its group ends with it. An install waits only
 * for such steps, so what it is about to change is checked here after each of them.
 */
async function runNode(args, cwd, { stop, requireSame }, stdout) {
  stop.throwIfAborted();
  const child = spawn(process.execPath, args, { cwd, detached: true, stdio: ["ignore", stdout, "inherit"] });
  const signalGroup = (signal) => { try { process.kill(-child.pid, signal); } catch { /* already gone */ } };
  let timer;
  const pass = () => { signalGroup(stop.reason.signal); timer = setTimeout(signalGroup, 5000, "SIGKILL"); };
  stop.addEventListener("abort", pass);
  child.once("exit", () => signalGroup("SIGKILL"));
  let output = "";
  child.stdout?.setEncoding("utf8").on("data", (chunk) => { output += chunk; });
  try {
    const [code, signal] = await once(child, "close");
    stop.throwIfAborted();
    requireSame();
    return { code, output, ending: signal ? `signal ${signal}` : `exit ${code}` };
  } finally {
    clearTimeout(timer);
    stop.removeEventListener("abort", pass);
  }
}

async function runStep(label, args, cwd, held) {
  const { code, ending } = await runNode(args, cwd, held, process.stderr.fd);
  if (code !== 0) throw new Error(`${label} failed (${ending}); its own message is on stderr`);
}

/** The result of --check from the package copy at `root`, in a fresh process that has loaded nothing from an older tree. */
async function freshCheck(root, held) {
  const { code, output, ending } = await runNode([join(root, "scripts", "setup_runtime.mjs"), "--check"], root, held, "pipe");
  try {
    const result = JSON.parse(output);
    if (result.ready === (code === 0)) return result;
  } catch { /* reported below */ }
  return { ready: false, package: root, reason: "install_failed", error: `The runtime check reported no result (${ending})` };
}

async function prepare(staging, held) {
  for (const name of ["package.json", "package-lock.json"]) copyFileSync(join(packageRoot, name), join(staging, name));
  cpSync(join(packageRoot, "scripts"), join(staging, "scripts"), { recursive: true });
  // --prefix: if this process is killed and the next install removes the directory under a running
  // npm, npm would otherwise search upwards and empty this package's own node_modules.
  await runStep("npm ci", [npmEntry(), "ci", "--prefix", staging, "--ignore-scripts", "--omit=dev", "--no-audit", "--no-fund"], staging, held);
  packageConfiguration(staging); // refuses a linked node_modules, through which the next line would delete
  for (const path of bundledSkillFiles(staging)) rmSync(path);
  await runStep("The Chrome for Testing download", [join(staging, "scripts", "install_browser.mjs")], staging, held);
  const { ready, reason, error } = await freshCheck(staging, held);
  if (!ready) throw new Error(`The new runtime failed its check and was not installed (${reason}: ${error})`);
}

async function installHoldingLock(lock, rebuild) {
  lock.requireSame();
  for (const path of stagingEntries().made ?? []) clearStaging(path);
  // Another install may have finished while this one waited.
  const before = await freshCheck(packageRoot, lock);
  if (!(rebuild ? rebuildable : repairable).includes(before.reason ?? "ready")) return { ...before, reinstalled: false };
  process.stderr.write(`${rebuild ? "Rebuilding the runtime" : `${before.reason}: ${before.error}`}; preparing a new one beside the current one.\n`);
  const staging = mkdtempSync(join(packageRoot, stagingPrefix));
  writeFileSync(join(staging, stagingMarker), stagingMark(staging));
  const held = { ...lock, requireSame: remember(packageRoot, lockPath, staging) };
  const [next, previous] = runtimesIn(staging);
  const givePreviousUp = () => { if (existsSync(previous)) renameSync(previous, next); };
  try {
    await prepare(staging, held);
    if (existsSync(live)) renameSync(live, previous);
    renameSync(next, live);
    if (!before.ready) givePreviousUp(); // without it, every later install would download again
    const after = await freshCheck(packageRoot, held);
    if (after.ready || after.reason === "sandbox_refused") givePreviousUp(); // the previous browser would be refused too
    else if (before.ready || repairable.includes(after.reason)) {
      throw new Error(`The new runtime failed its check in place${before.ready ? ", so the previous one is back" : ""} (${after.reason}: ${after.error})`);
    }
    return { ...after, reinstalled: true };
  } finally {
    held.requireSame(); // also explains any failure above
    clearStaging(staging); // puts back a previous runtime that was not given up
  }
}

/**
 * Installs a missing or outdated runtime and returns its check. `rebuild` also replaces one that is
 * ready or fails to run. Any other state is returned unchanged. A test shortens `waitMs`.
 */
export async function installRuntime({ rebuild = false, waitMs = 15 * 60 * 1000 } = {}) {
  requireSupportedNode();
  packageConfiguration();
  const stop = new AbortController();
  const onSignal = (signal) => stop.abort(Object.assign(new Error(`Interrupted by ${signal}`), { signal, next: "Run the same command again to start over." }));
  for (const signal of stopSignals) process.on(signal, onSignal);
  let lock;
  try {
    lock = await takeLock(stop.signal, waitMs);
    return await installHoldingLock(lock, rebuild);
  } catch (error) {
    // Never "missing" or "outdated", which would send an agent back into --install.
    const unwritable = ["EACCES", "EPERM", "EROFS"].includes(error.code) && error.path?.startsWith(packageRoot);
    if (unwritable) error.next = "This copy of the package cannot be written here. Make a copy that you can write, and run the same command in that one.";
    throw Object.assign(error, { reason: "install_failed", signal: stop.signal.reason?.signal });
  } finally {
    lock?.release();
    for (const signal of stopSignals) process.off(signal, onSignal);
  }
}
