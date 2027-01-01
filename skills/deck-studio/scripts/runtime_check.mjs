/** What a complete runtime of this package is, and the check of it. Reads only. */
import { existsSync, lstatSync, readFileSync, readdirSync, realpathSync } from "node:fs";
import { createRequire } from "node:module";
import { isAbsolute, join, relative } from "node:path";
import { packageRoot } from "./browser_contract.mjs";

export const live = join(packageRoot, "node_modules");

// The one work directory of runtime_install.mjs, the place in it of a runtime that a new one is
// replacing, and the file with the number of the process that made it.
export const workDirectory = join(packageRoot, ".runtime-setup");
export const previousRuntime = join(workDirectory, "previous_node_modules");
export const makerFile = join(workDirectory, "pid");

// The reasons that a new runtime can change. The others are the host's, Node's or the package's.
export const repairable = ["runtime_missing", "runtime_outdated"];
export const replaceable = [...repairable, "launch_failed", "probe_failed"];

/** An error with the reason that --check reports. */
const failure = (reason, message) => Object.assign(new Error(message), { reason });
/** An unclassified error is the host's: stop for diagnosis, never "missing". */
export const asResult = ({ reason = "package_invalid", message, next, signal }) => ({ ready: false, package: packageRoot, reason, error: message, next, signal });

// Each library that writes a deliverable makes a small one in memory. The three that prepare a
// deck's fonts for PowerPoint would need a font for that: they are only loaded.
const libraryProbes = {
  "pdf-lib": async ({ PDFDocument }) => { const pdf = await PDFDocument.create(); pdf.addPage([1920, 1080]); await pdf.save(); },
  jszip: (JSZip) => new JSZip().file("probe.txt", "ready").generateAsync({ type: "nodebuffer" }),
  fontverter: null,
  harfbuzzjs: null,
  "subset-font": null,
};

export function requireSupportedNode(version = process.versions.node) {
  const parts = /^(\d+)\.(\d+)\.(\d+)$/.exec(version)?.slice(1).map(Number);
  // Security fixes have a separate floor on each supported release line.
  // A numerically newer major (for example 26.0.0) can still be vulnerable.
  const floor = parts && { 24: [24, 0], 26: [15, 1] }[parts[0]];
  if (!floor || parts[1] < floor[0] || (parts[1] === floor[0] && parts[2] < floor[1])) {
    throw failure("unsupported_node", `Node.js >=24.24.0 <25 or >=26.15.1 <27 is required (found ${version})`);
  }
}

/**
 * The package's manifest and lockfile, once they agree and pin every direct dependency to one
 * version. Needs no installed runtime: scripts/validate_product.py runs it on clean source.
 */
export function packageConfiguration(root = packageRoot) {
  let manifest, lock;
  try {
    manifest = JSON.parse(readFileSync(join(root, "package.json"), "utf8"));
    lock = JSON.parse(readFileSync(join(root, "package-lock.json"), "utf8"));
  } catch (error) {
    throw failure("package_invalid", `Cannot read package.json and package-lock.json: ${error.message}`);
  }
  if (manifest?.name !== "@tiziano-ai/deck-studio") throw failure("package_invalid", "Not a Deck Studio skill package");
  const locked = lock?.packages?.[""];
  const sorted = (dependencies) => JSON.stringify(Object.entries(dependencies ?? {}).sort());
  if (locked?.name !== manifest.name || locked.version !== manifest.version || sorted(locked.dependencies) !== sorted(manifest.dependencies)) {
    throw failure("package_invalid", "package.json and package-lock.json disagree");
  }
  for (const [name, version] of Object.entries(manifest.dependencies ?? {})) {
    if (!/^\d+\.\d+\.\d+(?:-[\w.-]+)?$/.test(version) || lock.packages[`node_modules/${name}`]?.version !== version) {
      throw failure("package_invalid", `Dependency must have an exact matching lock: ${name}`);
    }
  }
  const modules = lstatSync(join(root, "node_modules"), { throwIfNoEntry: false });
  if (modules && !modules.isDirectory()) throw failure("package_invalid", "node_modules must be a package-owned directory, not a symlink or file");
  return { manifest, lock };
}

function packageVersion(path) {
  try {
    const version = JSON.parse(readFileSync(path, "utf8"))?.version;
    return typeof version === "string" ? version : "no version";
  } catch (error) {
    // An interrupted extraction can cut a manifest short or leave none. Any other read error is the host's.
    if (error instanceof SyntaxError) return "malformed package.json";
    if (error.code === "ENOENT") return "no package.json";
    throw error;
  }
}

/**
 * The version of every package where npm places one: in node_modules, in a scope there, and the
 * same inside each package. Keyed as in the lockfile; null for a link or file in such a place.
 */
function installedPackages() {
  const installed = new Map();
  const entry = (key) => lstatSync(join(packageRoot, key), { throwIfNoEntry: false });
  function visit(directory) {
    for (const name of readdirSync(join(packageRoot, directory)).sort()) {
      if (name.startsWith(".")) continue; // npm's own .bin and .package-lock.json
      const key = `${directory}/${name}`;
      if (!entry(key)?.isDirectory()) { installed.set(key, null); continue; }
      if (name.startsWith("@")) { visit(key); continue; }
      installed.set(key, packageVersion(join(packageRoot, key, "package.json")));
      const nested = `${key}/node_modules`, inside = entry(nested);
      if (inside?.isDirectory()) visit(nested); else if (inside) installed.set(nested, null);
    }
  }
  visit("node_modules");
  return installed;
}

/** SKILL.md files that dependencies ship; a host would offer them as skills of their own. */
export function bundledSkillFiles(root = packageRoot) {
  const files = [];
  function visit(directory) {
    for (const entry of readdirSync(directory, { withFileTypes: true })) {
      const path = join(directory, entry.name);
      if (entry.isDirectory()) visit(path); // never through a link
      else if (entry.name === "SKILL.md") files.push(path);
    }
  }
  visit(join(root, "node_modules"));
  return files;
}

/** Every locked package at its locked version, no other one that a require could reach first, and no extra skill. */
function verifyPackages(lock) {
  let installed, bundled;
  try {
    installed = installedPackages();
    bundled = bundledSkillFiles();
  } catch (error) {
    throw failure(error.code === "ENOENT" ? "runtime_missing" : "package_invalid", `Cannot inspect node_modules: ${error.message}`);
  }
  // An install leaves out development packages, and optional ones made for another platform.
  const locked = new Map(Object.entries(lock.packages).filter(([key, entry]) => key && !entry.dev));
  for (const [key, entry] of locked) {
    const version = installed.get(key);
    if (version === null) throw failure("package_invalid", `Locked package must be a directory in this package, not a symlink: ${key}`);
    if (version === undefined) {
      if (entry.optional || entry.devOptional) continue;
      throw failure("runtime_missing", `Locked package is not installed: ${key}`);
    }
    if (version !== entry.version) throw failure("runtime_outdated", `Installed package differs from the lockfile: ${key} (${version}, locked ${entry.version})`);
  }
  const unlisted = [...installed.keys()].find((key) => !locked.has(key));
  if (unlisted) throw failure("runtime_outdated", `Installed package is not in the lockfile: ${unlisted}`);
  if (bundled.length) throw failure("runtime_outdated", `Dependency SKILL.md files would be discovered as extra skills (${bundled.length} found)`);
}

/** Missing dependency code is a missing runtime, which an install restores; a missing script of this package is not. */
function missingModuleReason(error) {
  if (!["MODULE_NOT_FOUND", "ERR_MODULE_NOT_FOUND"].includes(error.code)) return undefined;
  return String(error.url).startsWith(new URL(".", import.meta.url).href) ? "package_invalid" : "runtime_missing";
}

/** Starts the package's browser as every render and export does, renders a page, and reads from the browser itself that its sandbox is on. In a `prepared` runtime it only finds the browser. */
async function probeBrowser(prepared) {
  let browser, launcher;
  try {
    launcher = await import("./browser_runtime.mjs"); // loads the packages verified above
    if (prepared) return launcher.requireBrowserFile();
    browser = await launcher.launchBrowser();
    const page = await browser.newPage({ viewport: { width: 320, height: 180 } });
    await page.setContent("<!doctype html><title>Deck Studio runtime check</title><p>Ready</p>");
    await page.screenshot();
    await page.goto("chrome://version");
    // Without such a switch Chromium either runs sandboxed or refuses to start.
    const switches = (await page.locator("#command_line").textContent())?.match(/ --[a-z-]+/g);
    if (!switches) throw failure("package_invalid", "Chrome for Testing did not show the switches it was started with");
    const disabled = switches.find((name) => /sandbox\b/.test(name));
    if (disabled) throw failure("package_invalid", `This package's launcher started Chrome for Testing with${disabled}`);
  } catch (error) {
    throw failure(missingModuleReason(error) ?? error.reason ?? "launch_failed", `Chrome for Testing could not render the probe: ${error.message}`);
  } finally {
    await browser?.close().catch(() => {});
  }
  return launcher.browserPath;
}

async function inspectRuntime({ manifest, lock }, prepared) {
  verifyPackages(lock);
  const require = createRequire(join(packageRoot, "package.json"));
  const versions = {};
  for (const name of [...Object.keys(manifest.dependencies), "playwright-core"]) {
    // Node looks in parent directories for a package whose entry file is absent here.
    let entry;
    try { entry = relative(join(packageRoot, "node_modules", name), realpathSync(require.resolve(name))); } catch (error) {
      throw failure(missingModuleReason(error) ?? "package_invalid", `Cannot resolve ${name}: ${error.message}`);
    }
    if (entry.startsWith("..") || isAbsolute(entry)) throw failure("runtime_missing", `${name} has no entry file in this package`);
    versions[name] = lock.packages[`node_modules/${name}`].version;
  }
  const chromium = await probeBrowser(prepared);
  const probes = prepared ? { chromium: "present, not started" } : { chromium: "rendered", sandbox: "on" };
  for (const [name, probe] of Object.entries(libraryProbes)) {
    try {
      const library = await import(name);
      await probe?.(library.default ?? library);
    } catch (error) {
      throw failure(missingModuleReason(error) ?? "probe_failed", `${name} probe failed: ${error.message}`);
    }
    probes[name] = probe ? "created" : "loaded";
  }
  return { package: packageRoot, versions, chromium, probes };
}

/** The directory in node_modules' place: another one, or the same one after it was moved away and back, reads differently. What happens deeper inside doesn't show. */
function standing() {
  const entry = lstatSync(live, { bigint: true, throwIfNoEntry: false });
  return entry && `${entry.dev}:${entry.ino}:${entry.ctimeNs}`;
}

/**
 * The check of the runtime in place. What it says holds for one runtime that stood there from its start
 * to its end. `prepared` is for runtime_install.mjs, before it moves a new one into place: then the
 * browser is only found, because a host may allow its sandbox by path, and the result doesn't say "ready".
 */
export async function checkRuntime({ prepared = false } = {}) {
  let begun, result;
  try {
    requireSupportedNode();
    const configuration = packageConfiguration();
    begun = standing();
    if (!begun) throw failure("runtime_missing", "node_modules is absent");
    result = { [prepared ? "prepared" : "ready"]: true, ...await inspectRuntime(configuration, prepared) };
  } catch (error) { result = asResult(error); }
  // Before the last look at the runtime: a setup that puts the earlier one back after this shows in that look.
  const setup = existsSync(workDirectory);
  // Only a refused sandbox outlasts a replacement: it is the host's.
  if (begun && standing() !== begun && result.reason !== "sandbox_refused") result = asResult({ reason: "runtime_missing", message: "node_modules was replaced during the check" });
  if (setup) {
    const { state, steps } = leftover(result);
    result.note = `${state} ${steps}`;
    // The runtime in place may be the unproved one that a cut-off setup left: first its way out, then diagnosis.
    if (replaceable.includes(result.reason)) result.next = steps;
  }
  return result;
}

/** What the number in the maker's file shows. It can have gone to another program, and the maker can be on another computer. */
function makerState() {
  let maker, here = "a process";
  try { maker = Number(readFileSync(makerFile, "utf8")); } catch { /* not written yet, or closed to this user */ }
  if (!maker) return "its process is not known";
  try { process.kill(maker, 0); } catch (error) { if (error.code === "ESRCH") here = "no process"; }
  return `made by process ${maker}; ${here} with that number runs on this computer now`;
}

/**
 * The one text about a work directory that is there: what it means, and what to do. It keeps its
 * conditions even where the answer is known now, because a setup can go on or be cut off between the
 * writing and the reading. The check that it asks for can be trusted, because no setup starts while
 * the directory is there. It sends nobody back into setup after a refused sandbox.
 */
export function leftover({ reason } = {}) {
  return {
    state: `A setup is running in this package, or one was cut off: ${workDirectory} (${makerState()}).`,
    steps: `If one is running, here or on another computer that uses this folder, let it finish: only a check after its end counts, because it can still replace this runtime. If none is running, run setup_runtime.mjs --check. If that says ready, delete ${workDirectory}. If it names something that this computer lacks, such as a system library or a supported Node.js, repeat the check once that is there, or on a computer that has it. Otherwise: if ${previousRuntime} exists, delete ${live}, if it is there, and move ${previousRuntime} to ${live}; then delete ${workDirectory}${reason === "sandbox_refused" ? "" : " and run setup again"}.`,
  };
}
