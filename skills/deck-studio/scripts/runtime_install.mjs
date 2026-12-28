/**
 * Installs this package's runtime. One install runs at a time. It prepares a complete new runtime
 * in a directory beside the current one, and moves it into place only once everything but the start
 * of its browser has been checked there.
 */
import { spawn } from "node:child_process";
import { once } from "node:events";
import { accessSync, closeSync, constants, copyFileSync, cpSync, existsSync, lstatSync, mkdtempSync, openSync, readdirSync, realpathSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { basename, delimiter, dirname, isAbsolute, join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { bundledSkillFiles, failure, madeByInstall, packageConfiguration, packageRoot, requireSupportedNode, stagingEntries, stagingMarker } from "./runtime_check.mjs";

// Ships empty and stays empty: the lock is a transaction that never writes. A host that compares
// the package with its source finds nothing added.
const lockPath = join(packageRoot, ".runtime-install.sqlite");
const live = join(packageRoot, "node_modules");
const sqliteBusy = 5;
const stopSignals = ["SIGINT", "SIGTERM", "SIGHUP"];
// The check results that --install and --rebuild act on. Neither changes anything after another one.
const repairable = ["runtime_missing", "runtime_outdated"];
const rebuildable = ["ready", ...repairable, "launch_failed", "probe_failed"];

/** Remembers what lies at these paths. The function it returns throws once any of it has been replaced. */
function remember(...paths) {
  const identity = () => paths.map((path) => {
    const { dev, ino } = lstatSync(path, { bigint: true });
    return `${dev}:${ino}`;
  }).join();
  const first = identity();
  return () => {
    let now;
    try { now = identity(); } catch { /* gone */ }
    if (now !== first) throw failure("install_failed", `${paths[0]} was replaced during this install`, "Run --check on the package that is there now.");
  };
}

/**
 * Waits for this package's install lock: an exclusive SQLite transaction on a file that is never
 * deleted. The operating system ends it with this process, however the process ends.
 */
async function takeLock(stop, waitMs) {
  const { DatabaseSync } = await import("node:sqlite"); // not at the top: an unsupported Node.js can lack it
  accessSync(packageRoot, constants.W_OK); // SQLite would name a closed directory only as a read-only database
  // Create the file first, so that its identity is known before SQLite opens it. Never open it again
  // while the lock is held: closing any descriptor of a file drops this process's locks on it.
  closeSync(openSync(lockPath, "a"));
  // A host can replace the package directory meanwhile; the lock then covers nothing at this path.
  const requireSamePackage = remember(packageRoot, lockPath);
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
  return { release: () => database.close(), requireSamePackage };
}

/**
 * Removes a staging directory that an install made in this package. One that ended between its two
 * renames left the previous runtime there and none in place: that one goes back first, and if it
 * cannot, the directory stays. This is the only recursive delete.
 */
export function clearStaging(path) {
  if (path !== join(packageRoot, basename(path)) || !madeByInstall(path)) throw new Error(`No install made this directory in this package: ${path}`);
  const previous = join(path, "previous_node_modules");
  if (existsSync(previous) && !existsSync(live)) {
    try { renameSync(previous, live); } catch (error) {
      throw new Error(`The previous runtime could not be moved back and is kept in ${path}, from where the next install restores it: ${error.message}`);
    }
  }
  const remove = (target) => rmSync(target, { recursive: true, force: true, maxRetries: 3 });
  try {
    for (const name of readdirSync(path)) if (name !== stagingMarker) remove(join(path, name));
    remove(path); // the marker last, so that a deletion cut short still shows whose it was
  } catch (error) {
    process.stderr.write(`Warning: ${path} was not removed (${error.message}); a later install tries again.\n`);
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
 * and SIGKILL 5 s later. Whatever the step leaves in its group ends with it.
 */
async function runNode(args, cwd, stop, stdout) {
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
    return { code, output, ending: signal ? `signal ${signal}` : `exit ${code}` };
  } finally {
    clearTimeout(timer);
    stop.removeEventListener("abort", pass);
  }
}

async function runStep(label, args, cwd, stop) {
  const { code, ending } = await runNode(args, cwd, stop, process.stderr.fd);
  if (code !== 0) throw new Error(`${label} failed (${ending}); its own message is on stderr`);
}

/** The result of --check from the package copy at `root`, in a fresh process that has loaded nothing from an older tree. */
async function freshCheck(root, stop) {
  const { code, output, ending } = await runNode([join(root, "scripts", "setup_runtime.mjs"), "--check"], root, stop, "pipe");
  try {
    const result = JSON.parse(output);
    if (result.ready === (code === 0)) return result;
  } catch { /* reported below */ }
  return { ready: false, package: root, reason: "install_failed", error: `The runtime check reported no result (${ending})` };
}

async function prepare(staging, stop) {
  for (const name of ["package.json", "package-lock.json"]) copyFileSync(join(packageRoot, name), join(staging, name));
  cpSync(join(packageRoot, "scripts"), join(staging, "scripts"), { recursive: true });
  // --prefix: if this process is killed and the next install removes the directory under a running
  // npm, npm would otherwise search upwards and empty this package's own node_modules.
  await runStep("npm ci", [npmEntry(), "ci", "--prefix", staging, "--ignore-scripts", "--omit=dev", "--no-audit", "--no-fund"], staging, stop);
  packageConfiguration(staging); // refuses a linked node_modules, through which the next line would delete
  for (const path of bundledSkillFiles(staging)) rmSync(path);
  await runStep("The Chrome for Testing download", [join(staging, "scripts", "install_browser.mjs")], staging, stop);
  const { ready, reason, error } = await freshCheck(staging, stop);
  if (!ready) throw new Error(`The new runtime failed its check and was not installed (${reason}: ${error})`);
}

async function installHoldingLock(requireSamePackage, rebuild, stop) {
  requireSamePackage();
  for (const path of stagingEntries().made) clearStaging(path);
  // Another install may have finished while this one waited.
  const before = await freshCheck(packageRoot, stop);
  if (!(rebuild ? rebuildable : repairable).includes(before.reason ?? "ready")) return { ...before, reinstalled: false };
  process.stderr.write(`${rebuild ? "Rebuilding the runtime" : `${before.reason}: ${before.error}`}; preparing a new one beside the current one.\n`);
  const staging = mkdtempSync(join(packageRoot, ".runtime-staging-"));
  writeFileSync(join(staging, stagingMarker), "setup_runtime.mjs made this directory; its next --install removes it.\n");
  const requireSameStaging = remember(staging);
  try {
    await prepare(staging, stop);
    requireSamePackage();
    if (existsSync(live)) renameSync(live, join(staging, "previous_node_modules"));
    renameSync(join(staging, "node_modules"), live);
  } finally {
    // In a replaced package nothing is this install's to delete. That also explains any failure above.
    requireSamePackage();
    requireSameStaging();
    clearStaging(staging);
  }
  const after = await freshCheck(packageRoot, stop);
  if (repairable.includes(after.reason)) throw new Error(`The new runtime fails its check once in place (${after.reason}: ${after.error})`);
  return { ...after, reinstalled: true };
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
    return await installHoldingLock(lock.requireSamePackage, rebuild, stop.signal);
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
