/**
 * Installs this package's runtime, one setup at a time.
 *
 * Whoever creates the work directory is the only setup in this package until it deletes it again. A
 * second one is told so and changes nothing. Nothing here waits, or cleans up after another setup.
 *
 * Why this cannot lose the only working runtime: one rename moves it from node_modules to
 * previous_node_modules in the work directory. It leaves that place in two ways only: back to
 * node_modules, or, once the new one has passed the full check in place, to be deleted. While it lies
 * there the work directory is not deleted. So whenever a setup is cut off, the runtime is in one of
 * these two places, and leftover() in runtime_check.mjs says how to put it back by hand.
 */
import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { copyFileSync, existsSync, mkdirSync, readdirSync, realpathSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { delimiter, dirname, isAbsolute, join } from "node:path";
import { pathToFileURL } from "node:url";
import { packageRoot } from "./browser_contract.mjs";
import { asResult, bundledSkillFiles, leftover, live, makerFile, packageConfiguration, previousRuntime, repairable, replaceable, workDirectory } from "./runtime_check.mjs";

// Where this setup builds. No other setup uses the name, so what a step of a killed one still writes reaches no later runtime.
const building = join(workDirectory, randomUUID());
const newRuntime = join(building, "node_modules");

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

// Runs first in every step. A setup that is killed outright can't stop its step any more. The step notices, because the
// channel between them closes, and ends with its whole group as soon as it is free to: nothing goes on downloading.
const endWithSetup = `data:text/javascript,${encodeURIComponent('process.once("disconnect", () => process.kill(-process.pid, "SIGKILL")); process.channel.unref();')}`;

/**
 * Runs one Node.js step in a process group of its own, to its end. A stop signal is passed to the
 * whole group, and SIGKILL 5 s later. Whatever the step leaves in its group ends with it.
 */
async function runNode(args, cwd, stop, stdout) {
  stop.throwIfAborted();
  const child = spawn(process.execPath, ["--import", endWithSetup, ...args], { cwd, detached: true, stdio: ["ignore", stdout, "inherit", "ipc"] });
  const signalGroup = (signal) => { try { process.kill(-child.pid, signal); } catch { /* already gone */ } };
  let timer;
  const pass = () => { signalGroup(stop.reason.signal); timer = setTimeout(signalGroup, 5000, "SIGKILL"); };
  stop.addEventListener("abort", pass);
  child.once("exit", () => signalGroup("SIGKILL"));
  let output = "";
  child.stdout?.setEncoding("utf8").on("data", (chunk) => { output += chunk; });
  try {
    const [code, signal] = await once(child, "close");
    return { code, output, ending: signal ? `signal ${signal}` : `exit ${code}` };
  } finally {
    clearTimeout(timer);
    stop.removeEventListener("abort", pass);
  }
}

async function runStep(label, args, stop) {
  const { code, ending } = await runNode(args, building, stop, process.stderr.fd);
  stop.throwIfAborted();
  if (code !== 0) throw new Error(`${label} failed (${ending}); its own message is on stderr`);
}

/** What checkRuntime finds in the package copy at `root`, in a fresh process that has loaded nothing from an older runtime. */
async function freshCheck(root, stop, options = {}) {
  const module = pathToFileURL(join(root, "scripts", "runtime_check.mjs"));
  const script = `import { checkRuntime } from ${JSON.stringify(module)}; console.log(JSON.stringify(await checkRuntime(${JSON.stringify(options)})));`;
  const { output, ending } = await runNode(["--input-type=module", "--eval", script], root, stop, "pipe");
  let result;
  try { result = JSON.parse(output); } catch { /* reported below */ }
  // A refused sandbox, once printed, stays the result. Anything else is worth nothing after a stop signal.
  if (result?.reason === "sandbox_refused") return stop.aborted ? { ...result, error: `${result.error} (${stop.reason.message})` } : result;
  stop.throwIfAborted();
  return result ?? failed(new Error(`The runtime check reported no result (${ending})`));
}

/** The result of a setup that `error` ended. Never "missing" or "outdated", which would send an agent straight back into --install. */
function failed(error) {
  const unwritable = ["EACCES", "EPERM", "EROFS"].includes(error.code) && error.path?.startsWith(packageRoot);
  const next = unwritable ? "This copy of the package cannot be written here. Make a copy that you can write, and run the same command in that one." : error.next;
  return asResult({ reason: "install_failed", message: error.message, next, signal: error.signal });
}

/** Builds the new runtime in the work directory and checks all of it but the start of its browser. */
async function prepare(stop) {
  mkdirSync(join(building, "scripts"), { recursive: true });
  // File by file: a copy of a read-only directory would be one that clear() cannot delete.
  for (const name of ["package.json", "package-lock.json"]) copyFileSync(join(packageRoot, name), join(building, name));
  for (const name of readdirSync(join(packageRoot, "scripts"))) {
    if (name.endsWith(".mjs")) copyFileSync(join(packageRoot, "scripts", name), join(building, "scripts", name));
  }
  // --prefix: without it, an npm whose directory is gone would search upwards and empty this package's own node_modules.
  await runStep("npm ci", [npmEntry(), "ci", "--prefix", building, "--ignore-scripts", "--omit=dev", "--no-audit", "--no-fund"], stop);
  packageConfiguration(building); // refuses a linked node_modules, through which the next line would delete
  for (const path of bundledSkillFiles(building)) rmSync(path);
  await runStep("The Chrome for Testing download", [join(building, "scripts", "install_browser.mjs")], stop);
  const { prepared, reason, error } = await freshCheck(building, stop, { prepared: true });
  if (!prepared) throw new Error(`The new runtime failed its check and was not installed (${reason}: ${error})`);
}

// What a check says about the work directory while it is our own.
const ours = { note: undefined, next: undefined };

/** Puts the prepared runtime in place and checks it there. Unless it proves ready, the one that it replaces goes back. */
async function swap(stop) {
  let result;
  try {
    if (existsSync(live)) renameSync(live, previousRuntime);
    renameSync(newRuntime, live);
    result = { ...await freshCheck(packageRoot, stop), reinstalled: true, ...ours };
  } catch (error) { result = failed(error); }
  if (result.ready) return result;

  const { reason } = result, replaces = existsSync(previousRuntime);
  if (reason !== "install_failed") result.error = `The new runtime failed its check in place (${reason}: ${result.error})`;
  // One that replaces none stays, with its own reason, unless that would send an agent back into --install.
  if (reason !== "sandbox_refused" && (replaces || repairable.includes(reason))) result.reason = "install_failed";
  if (replaces) moveBack(result);
  return result;
}

function moveBack(result) {
  result.reinstalled = false;
  try {
    if (existsSync(live)) renameSync(live, newRuntime);
    renameSync(previousRuntime, live);
    result.error += ". The previous runtime is back in place.";
  } catch (error) {
    result.error += `. The previous runtime could not be moved back (${error.message}). It lies in ${previousRuntime}, and the new one in ${existsSync(live) ? live : newRuntime}.`;
    result[result.reason === "sandbox_refused" ? "note" : "next"] = leftover(result).steps; // after a refusal, `next` is the administrator's
  }
}

/** Deletes the work directory, unless a runtime lies in it that must go back. */
function clear(result) {
  try {
    // Renamed first: a deletion that is cut off must not leave half a runtime where one is put back from.
    if (result.ready && existsSync(previousRuntime)) renameSync(previousRuntime, join(workDirectory, "discarded"));
    if (!existsSync(previousRuntime)) rmSync(workDirectory, { recursive: true, force: true, maxRetries: 3 });
  } catch (error) { result.note = `${workDirectory} could not be deleted (${error.message}). Delete it; until then no setup can run in this package.`; }
}

/**
 * Installs a missing or outdated runtime and returns the check of what is in place. `rebuild` also
 * replaces one that is ready or fails to run. Any other state is returned unchanged.
 */
export async function installRuntime({ rebuild = false } = {}) {
  const stopping = new AbortController(), stop = stopping.signal;
  for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"]) {
    process.on(signal, () => stopping.abort(Object.assign(new Error(`Interrupted by ${signal}`), { signal, next: "Run the same command again to start over." })));
  }
  const nothingToDo = ({ ready, reason }) => !(rebuild ? ready || replaceable.includes(reason) : repairable.includes(reason));
  let result, alone = false;
  try {
    result = { ...await freshCheck(packageRoot, stop), reinstalled: false };
    if (nothingToDo(result)) return result;
    mkdirSync(workDirectory);
    alone = true; // the only setup in this package, from here on
    writeFileSync(makerFile, `${process.pid}`);
    // Another setup may have finished since the first check.
    result = { ...await freshCheck(packageRoot, stop), reinstalled: false, ...ours };
    if (!nothingToDo(result)) {
      process.stderr.write(`Preparing a new runtime beside the current one (${result.error ?? "rebuild"}).\n`);
      await prepare(stop);
      result = await swap(stop);
    }
  } catch (error) {
    if (!alone && error.code === "EEXIST") {
      const { state, steps } = leftover();
      return asResult({ reason: "setup_running", message: state, next: steps });
    }
    result = failed(error);
  }
  if (alone) clear(result);
  return result;
}
