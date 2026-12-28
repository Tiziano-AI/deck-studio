/** What a complete runtime of this package is, and the check of it. Reads only. */
import { existsSync, lstatSync, readFileSync, readdirSync, realpathSync } from "node:fs";
import { createRequire } from "node:module";
import { basename, isAbsolute, join, relative, sep } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

export const packageRoot = realpathSync(fileURLToPath(new URL("..", import.meta.url)));
export const live = join(packageRoot, "node_modules");

// The check results that --install acts on, and those that a new runtime can help with at all.
export const repairable = ["runtime_missing", "runtime_outdated"];
export const replaceable = [...repairable, "launch_failed", "probe_failed"];

/** What lies at a path. `id` stays with it under any name; `since` changes with every rename, even one that is undone, but not with what happens deeper inside. */
export function look(path) {
  const entry = lstatSync(path, { bigint: true, throwIfNoEntry: false });
  const id = entry && `${entry.dev}:${entry.ino}`;
  return { id, since: entry && `${id} since ${entry.ctimeNs}` };
}

/** An error with the reason that setup_runtime.mjs reports. */
export const failure = (reason, message) => Object.assign(new Error(message), { reason });
/** An unclassified error is the host's: stop for diagnosis, never "missing". */
export const asResult = ({ reason = "package_invalid", message }) => ({ ready: false, package: packageRoot, reason, error: message });

// Each library that writes a deliverable makes a small one in memory. One line per library.
const libraryProbes = {
  "pdf-lib": async ({ PDFDocument }) => { const pdf = await PDFDocument.create(); pdf.addPage([1920, 1080]); await pdf.save(); },
  jszip: (JSZip) => new JSZip().file("probe.txt", "ready").generateAsync({ type: "nodebuffer" }),
  pptxgenjs: (PptxGenJS) => { const deck = new PptxGenJS(); deck.addSlide().addText("Ready", { x: 1, y: 1, w: 8, h: 1 }); return deck.write({ outputType: "nodebuffer" }); },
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
  try { return JSON.parse(readFileSync(path, "utf8"))?.version; } catch (error) {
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
  const isDirectory = (key) => lstatSync(join(packageRoot, key)).isDirectory();
  function visit(directory) {
    for (const name of readdirSync(join(packageRoot, directory)).sort()) {
      if (name.startsWith(".")) continue; // npm's own .bin and .package-lock.json
      const key = `${directory}/${name}`;
      if (!isDirectory(key)) { installed.set(key, null); continue; }
      if (name.startsWith("@")) { visit(key); continue; }
      installed.set(key, packageVersion(join(packageRoot, key, "package.json")));
      const nested = `${key}/node_modules`;
      if (!existsSync(join(packageRoot, nested))) continue;
      if (isDirectory(nested)) visit(nested); else installed.set(nested, null);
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
    if (error.code === "ENOENT") throw failure("runtime_missing", "node_modules is absent, or an install was replacing it");
    throw failure("package_invalid", `Cannot inspect node_modules: ${error.message}`);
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

// The work directories of runtime_install.mjs: their names, the file it puts into each of them, and
// the place in it of a runtime that a new one is replacing.
export const stagingPrefix = ".runtime-staging-";
export const stagingMarker = ".made-by-setup_runtime";
export const previousName = "previous_node_modules";

/** Not a link, and nothing else lies in the previous runtime's place. */
function madeByInstall(path) {
  try {
    const previous = lstatSync(join(path, previousName), { throwIfNoEntry: false });
    return lstatSync(path).isDirectory() && lstatSync(join(path, stagingMarker)).isFile() && previous?.isDirectory() !== false;
  } catch { return false; } // without the marker, or closed to this user
}

// A new runtime is checked in such a directory without starting its browser, which starts once: in place, where a host may allow it by its path.
const staged = basename(packageRoot).startsWith(stagingPrefix) && madeByInstall(packageRoot);

/** What a person can do about the work directories here. When somebody reads it, another runtime can be in place, so no deletion rests on the check it comes with. */
export function leftoverNote({ reason }) {
  let names;
  try { names = readdirSync(packageRoot).filter((name) => name.startsWith(stagingPrefix)); } catch (error) {
    return `Work directories that an install may have left are not named here, because ${packageRoot} cannot be listed (${error.message}).`;
  }
  return names.map((name) => {
    const path = join(packageRoot, name), previous = join(path, previousName);
    if (!madeByInstall(path)) return `${path} is not recognised as a work directory of this package's install. It may be somebody's own.`;
    const removal = "It can be removed once no install is running and a new --check is ready.";
    if (!existsSync(previous)) return `${path} is a work directory of this package's install. ${removal}`;
    const byHand = `The ordinary way there is --install, or --rebuild where the next step names it. Without network or disk space, and once no install is running, put that runtime back by hand: move ${live}, if it is there, to ${join(path, "replaced_node_modules")}, then ${previous} to ${live}, and run --check.`;
    return `${path} is a work directory of this package's install and holds a runtime that it moved aside. ${removal}${replaceable.includes(reason) ? ` ${byHand}` : ""}`;
  }).join(" ") || undefined;
}

/** Missing dependency code is a missing runtime, which an install restores; a missing script of this package is not. */
function missingModuleReason(error) {
  if (!["MODULE_NOT_FOUND", "ERR_MODULE_NOT_FOUND"].includes(error.code)) return undefined;
  return String(error.url).startsWith(pathToFileURL(join(packageRoot, "scripts", sep)).href) ? "package_invalid" : "runtime_missing";
}

/** Starts the package's browser as every render and export does, renders a page, and reads from the browser itself that its sandbox is on. In a staging directory it only finds the browser. */
async function probeBrowser() {
  let browser, launcher;
  try {
    launcher = await import("./browser_runtime.mjs"); // loads the packages verified above
    if (staged) return launcher.requireBrowserFile();
    browser = await launcher.launchBrowser();
    const page = await browser.newPage({ viewport: { width: 320, height: 180 } });
    await page.setContent("<!doctype html><title>Deck Studio runtime check</title><p>Ready</p>");
    await page.screenshot();
    await page.goto("chrome://version");
    // Without such a switch Chromium either runs sandboxed or refuses to start.
    const disabled = / --[a-z-]*sandbox\b/.exec(await page.locator("#command_line").textContent());
    if (disabled) throw failure("package_invalid", `This package's launcher started Chrome for Testing with${disabled[0]}`);
  } catch (error) {
    const unstarted = launcher?.sandboxRefused(error.message) ? "sandbox_refused" : "launch_failed";
    throw failure(missingModuleReason(error) ?? error.reason ?? unstarted, `Chrome for Testing could not render the probe: ${error.message}`);
  } finally {
    await browser?.close().catch(() => {});
  }
  return launcher.browserPath;
}

async function inspectRuntime() {
  const { manifest, lock } = packageConfiguration();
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
  const chromium = await probeBrowser();
  const probes = staged ? { chromium: "present" } : { chromium: "rendered", sandbox: "on" };
  for (const [name, probe] of Object.entries(libraryProbes)) {
    try { await probe(require(name)); } catch (error) {
      throw failure(missingModuleReason(error) ?? "probe_failed", `${name} probe failed: ${error.message}`);
    }
    probes[name] = "created";
  }
  return { ready: true, package: packageRoot, versions, chromium, probes };
}

/** What a check found, if the runtime that it began on never left its place. Otherwise only a refused sandbox holds: it is the host's. */
export function ofStanding({ since }, found) {
  if (look(live).since === since || found.reason === "sandbox_refused") return found;
  return asResult({ reason: "runtime_missing", message: "node_modules was replaced during the check" });
}

export async function checkRuntime() {
  requireSupportedNode();
  const begun = look(live);
  return ofStanding(begun, await inspectRuntime().catch(asResult));
}
