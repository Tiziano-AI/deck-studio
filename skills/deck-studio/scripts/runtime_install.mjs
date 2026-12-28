/**
 * Installs this package's runtime. One install runs at a time. It prepares a complete new runtime
 * in a directory beside the current one, and moves it into place only after the new one's own check.
 */
import { spawn } from "node:child_process";
import { once } from "node:events";
import { closeSync, copyFileSync, cpSync, lstatSync, mkdtempSync, openSync, realpathSync, renameSync, rmSync, statSync } from "node:fs";
import { basename, delimiter, dirname, isAbsolute, join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { bundledSkillFiles, packageConfiguration, packageRoot, requireSupportedNode, stagingDirectories, stagingName } from "./runtime_check.mjs";

// Ships empty and stays empty: the lock is a transaction that never writes. A host that compares
// the package with its source finds nothing added.
const lockPath = join(packageRoot, ".runtime-install.sqlite");
const sqliteBusy = 5;
const stopSignals = ["SIGINT", "SIGTERM", "SIGHUP"];
// Results that send an agent to --install, and the only ones it repairs.
const repairable = ["runtime_missing", "runtime_outdated"];
// Results of a complete runtime that does not work on this host. It is installed all the same:
// a discarded one would read as missing and send every agent to download it again.
const hostFailures = ["sandbox_refused", "launch_failed", "probe_failed"];

/**
 * Waits for this package's install lock: an exclusive SQLite transaction on a file that is never
 * deleted. The operating system ends it with this process, however the process ends.
 */
async function takeLock(stop, waitMs) {
  const { DatabaseSync } = await import("node:sqlite"); // not at the top: an unsupported Node.js can lack it
  const identity = () => [packageRoot, lockPath].map((path) => {
    const { dev, ino } = lstatSync(path, { bigint: true });
    return `${dev}:${ino}`;
  }).join();
  // Create the file first, so that its identity is known before SQLite opens it. Never open it again
  // while the lock is held: closing any descriptor of a file drops this process's locks on it.
  closeSync(openSync(lockPath, "a"));
  const locked = identity();
  const database = new DatabaseSync(lockPath, { timeout: 0 });
  const deadline = performance.now() + waitMs;
  try {
    for (let waiting = false; ; waiting = true) {
      stop.throwIfAborted();
      try { database.exec("BEGIN EXCLUSIVE"); break; } catch (error) {
        if ((error.errcode & 0xff) !== sqliteBusy) throw new Error(`Cannot lock ${lockPath}: ${error.message}`);
      }
      if (performance.now() >= deadline) {
        throw new Error(`Another runtime install still holds ${lockPath}; rerun --install after it finishes, or stop it first if it hangs (lsof names its process)`);
      }
      if (!waiting) process.stderr.write(`Waiting for another runtime install to release ${lockPath}.\n`);
      await sleep(500);
    }
  } catch (error) {
    database.close();
    throw error;
  }
  return {
    release: () => database.close(),
    /** A host can replace the package directory meanwhile; the lock then covers nothing at this path. */
    requireSamePackage() {
      let now;
      try { now = identity(); } catch { /* gone */ }
      if (now !== locked) throw new Error(`${packageRoot} was replaced during this install; rerun --check there`);
    },
  };
}

/** The only recursive delete: a staging directory directly inside this package. A failure leaves it for a later install. */
export function removeStaging(path) {
  try {
    if (!stagingName.test(basename(path)) || path !== join(packageRoot, basename(path)) || !lstatSync(path).isDirectory()) {
      throw new Error("not a staging directory of this package");
    }
    rmSync(path, { recursive: true, force: true, maxRetries: 3 });
  } catch (error) {
    if (error.code !== "ENOENT") process.stderr.write(`Warning: ${path} was not removed (${error.message}); a later install tries again.\n`);
  }
}

/** Two renames; when the second one fails, the current runtime is moved back. */
export function swapRuntime(staging) {
  const live = join(packageRoot, "node_modules");
  const previous = join(staging, "previous_node_modules");
  let moved = false;
  try { renameSync(live, previous); moved = true; } catch (error) { if (error.code !== "ENOENT") throw error; }
  try { renameSync(join(staging, "node_modules"), live); } catch (error) {
    try { if (moved) renameSync(previous, live); } catch (rollback) {
      throw new Error(`Could not move the new runtime into place (${error.message}) or the previous one back (${rollback.message}); rerun --install`);
    }
    throw new Error(`Could not move the new runtime into place (${error.message}); the previous one is unchanged`);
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
  throw new Error(`Cannot find npm's JavaScript entry beside ${execPath} or on PATH; install npm with this Node.js`);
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

async function prepare(staging, npmCli, stop) {
  for (const name of ["package.json", "package-lock.json"]) copyFileSync(join(packageRoot, name), join(staging, name));
  cpSync(join(packageRoot, "scripts"), join(staging, "scripts"), { recursive: true });
  // --prefix: if this process is killed and the next install removes the directory under a running
  // npm, npm would otherwise search upwards and empty this package's own node_modules.
  await runStep("npm ci", [npmCli, "ci", "--prefix", staging, "--ignore-scripts", "--omit=dev", "--no-audit", "--no-fund"], staging, stop);
  for (const path of bundledSkillFiles(staging)) rmSync(path);
  await runStep("The Chrome for Testing download", [join(staging, "scripts", "install_browser.mjs")], staging, stop);
  const { ready, reason, error } = await freshCheck(staging, stop);
  if (!ready && !hostFailures.includes(reason)) throw new Error(`The new runtime failed its check and was not installed (${reason}: ${error})`);
}

async function installHoldingLock(lock, rebuild, npmCli, stop) {
  lock.requireSamePackage();
  for (const path of stagingDirectories()) removeStaging(path);
  // Another install may have finished while this one waited.
  const before = await freshCheck(packageRoot, stop);
  if (rebuild ? before.reason === "sandbox_refused" : !repairable.includes(before.reason)) return { ...before, reinstalled: false };
  process.stderr.write(`${rebuild ? "Rebuilding the runtime" : `${before.reason}: ${before.error}`}; preparing a new one beside the current one.\n`);
  const staging = mkdtempSync(join(packageRoot, ".runtime-staging-"));
  try {
    await prepare(staging, npmCli ?? npmEntry(), stop);
    lock.requireSamePackage();
    swapRuntime(staging);
  } catch (error) {
    if (!stop.aborted) lock.requireSamePackage(); // a replaced package explains any other failure
    throw error;
  } finally {
    removeStaging(staging); // with the previous runtime, once swapped
  }
  const after = await freshCheck(packageRoot, stop);
  if (repairable.includes(after.reason)) throw new Error(`The new runtime fails its check once in place (${after.reason}: ${after.error})`);
  return { ...after, reinstalled: true };
}

/**
 * Installs a missing or outdated runtime and returns its check. Any other state is returned
 * unchanged, unless `rebuild` asks for a new runtime regardless. Tests supply `npmCli` and `waitMs`.
 */
export async function installRuntime({ rebuild = false, npmCli, waitMs = 15 * 60 * 1000 } = {}) {
  requireSupportedNode();
  packageConfiguration();
  const stop = new AbortController();
  const onSignal = (signal) => stop.abort(Object.assign(new Error(`Interrupted by ${signal}`), { signal }));
  for (const signal of stopSignals) process.on(signal, onSignal);
  let lock;
  try {
    lock = await takeLock(stop.signal, waitMs);
    return await installHoldingLock(lock, rebuild, npmCli, stop.signal);
  } catch (error) {
    // Never "missing" or "outdated", which would send an agent back into --install.
    throw Object.assign(error, { reason: "install_failed" });
  } finally {
    lock?.release();
    for (const signal of stopSignals) process.off(signal, onSignal);
  }
}
