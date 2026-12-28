/**
 * Installs this package's runtime. There is no lock and nothing is repaired by itself: an install
 * deletes or moves only what it made or moved in this same run, and old work directories that hold
 * no runtime. One that worked goes only once another has worked in its place, or was refused by the
 * sandbox there, which would refuse the old one too.
 */
import { spawn } from "node:child_process";
import { once } from "node:events";
import { copyFileSync, cpSync, existsSync, lstatSync, mkdtempSync, realpathSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { delimiter, dirname, isAbsolute, join } from "node:path";
import { bundledSkillFiles, leftovers, live, packageConfiguration, packageRoot, previousName, repairable, replaceable, requireSupportedNode, stagingMarker, stagingPrefix } from "./runtime_check.mjs";

const stopSignals = ["SIGINT", "SIGTERM", "SIGHUP"];
const day = 24 * 60 * 60 * 1000;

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
  throw new Error(`Cannot find npm's JavaScript entry beside ${execPath} or on PATH`);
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
  // --prefix: without it, an npm whose directory is gone would search upwards and empty this package's own node_modules.
  await runStep("npm ci", [npmEntry(), "ci", "--prefix", staging, "--ignore-scripts", "--omit=dev", "--no-audit", "--no-fund"], staging, stop);
  packageConfiguration(staging); // refuses a linked node_modules, through which the next line would delete
  for (const path of bundledSkillFiles(staging)) rmSync(path);
  await runStep("The Chrome for Testing download", [join(staging, "scripts", "install_browser.mjs")], staging, stop);
  const { ready, reason, error } = await freshCheck(staging, stop);
  if (!ready) throw new Error(`The new runtime failed its check and was not installed (${reason}: ${error})`);
}

/** What lies at a path, whatever its name; undefined for nothing. */
function identity(path) {
  const entry = lstatSync(path, { bigint: true, throwIfNoEntry: false });
  return entry && `${entry.dev}:${entry.ino}`;
}

/**
 * Moves what `expected` identifies, or nothing if that is undefined. False if something else lies at
 * either end. Only after a rename is it certain what was moved; another's runtime goes straight back.
 */
function move(expected, from, to) {
  if (identity(from) !== expected) return false;
  if (!expected) return true;
  try { renameSync(from, to); } catch (error) {
    if (!existsSync(from) || existsSync(to)) return false;
    throw error;
  }
  if (identity(to) === expected) return true;
  renameSync(to, from);
  return false;
}

/** The only recursive delete. A failure is said and changes no result. */
function remove(staging) {
  try {
    const previous = join(staging, previousName);
    if (existsSync(previous)) renameSync(previous, join(staging, "discarded")); // what a deletion cut short leaves is no runtime to put back
    rmSync(staging, { recursive: true, force: true, maxRetries: 3 });
  } catch (error) {
    process.stderr.write(`Warning: ${staging} was not removed (${error.message}).\n`);
  }
}

async function install(rebuild, stop) {
  for (const { path, since, previous } of leftovers()) if (!previous && Date.now() - since > day) remove(path);

  const seen = identity(live);
  const before = await freshCheck(packageRoot, stop);
  if (!(rebuild ? ["ready", ...replaceable] : repairable).includes(before.reason ?? "ready")) return { ...before, reinstalled: false };
  process.stderr.write(`${rebuild ? "Rebuilding the runtime" : `${before.reason}: ${before.error}`}; preparing a new one beside the current one.\n`);

  const staging = mkdtempSync(join(packageRoot, stagingPrefix));
  const candidate = join(staging, "node_modules"), previous = join(staging, previousName);
  let mine, swapped, after, proved;
  try {
    writeFileSync(join(staging, stagingMarker), "setup_runtime.mjs made this directory.\n");
    await prepare(staging, stop);

    // Another install, or a person, can have put a runtime in place since it was checked. Theirs stays.
    mine = identity(candidate);
    swapped = move(seen, live, previous) && move(mine, candidate, live);
    if (!swapped) process.stderr.write("Another runtime was put in place meanwhile; this install throws its own away.\n");

    after = await freshCheck(packageRoot, stop);
    proved = after.ready || after.reason === "sandbox_refused";
  } finally {
    try {
      if (before.ready && !proved) move(mine, live, candidate);
      if (existsSync(previous) && !existsSync(live)) renameSync(previous, live);
    } catch (error) {
      process.stderr.write(`Warning: the previous runtime was not put back (${error.message}).\n`);
    }
    // Otherwise it stays, and the note of the result says what to do with it.
    if (!existsSync(previous) || proved || (!before.ready && identity(previous) === seen)) remove(staging);
  }
  if (swapped && !proved && (before.ready || repairable.includes(after.reason))) {
    throw new Error(`The new runtime failed its check in place${identity(live) === seen ? ", so the previous one is back" : ""} (${after.reason}: ${after.error})`);
  }
  return { ...after, reinstalled: swapped };
}

/**
 * Installs a missing or outdated runtime and returns the check of what is in place. `rebuild` also
 * replaces one that is ready or fails to run. Any other state is returned unchanged.
 */
export async function installRuntime({ rebuild = false } = {}) {
  requireSupportedNode();
  packageConfiguration();
  const stop = new AbortController();
  const onSignal = (signal) => stop.abort(Object.assign(new Error(`Interrupted by ${signal}`), { signal, next: "Run the same command again to start over." }));
  for (const signal of stopSignals) process.on(signal, onSignal);
  try {
    return await install(rebuild, stop.signal);
  } catch (error) {
    // Never "missing" or "outdated", which would send an agent back into --install.
    const unwritable = ["EACCES", "EPERM", "EROFS"].includes(error.code) && error.path?.startsWith(packageRoot);
    if (unwritable) error.next = "This copy of the package cannot be written here. Make a copy that you can write, and run the same command in that one.";
    throw Object.assign(error, { reason: "install_failed", signal: stop.signal.reason?.signal });
  } finally {
    for (const signal of stopSignals) process.off(signal, onSignal);
  }
}
