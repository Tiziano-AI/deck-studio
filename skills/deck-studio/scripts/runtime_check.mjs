/** What a complete runtime of this package is, and the check of it. Reads only. */
import { existsSync, lstatSync, readFileSync, readdirSync, realpathSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, isAbsolute, join, relative, sep } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

export const packageRoot = realpathSync(fileURLToPath(new URL("..", import.meta.url)));

/** An error with the reason that setup_runtime.mjs reports and, where the reason's own advice does not fit, the next step. */
export const failure = (reason, message, next) => Object.assign(new Error(message), { reason, next });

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

export const stagingPrefix = ".runtime-staging-";
/**
 * runtime_install.mjs writes this file first into each of its work directories. It names the inodes
 * of the package and of the directory, so that a copy of either is nobody's. Without the device
 * numbers: a restart can change those, and the install it interrupted must still be recognized.
 */
export const stagingMarker = ".made-by-setup_runtime";
const inode = (path) => lstatSync(path, { bigint: true }).ino;
export const stagingMark = (path) => `Made by setup_runtime.mjs in package inode ${inode(dirname(path))} as directory inode ${inode(path)}\n`;
export function madeByInstall(path) {
  const marker = join(path, stagingMarker);
  try { return lstatSync(marker).isFile() && readFileSync(marker, "utf8") === stagingMark(path); } catch { return false; } // absent, or closed to this user
}
/** `made`: work directories of an install in progress or of a killed one; `others`: whatever else has such a name; each absent if there is none. */
export const stagingEntries = () => Object.groupBy(
  readdirSync(packageRoot).filter((name) => name.startsWith(stagingPrefix)).map((name) => join(packageRoot, name)),
  (path) => (madeByInstall(path) ? "made" : "others"));
export function stagingNote({ made, others } = stagingEntries()) {
  return [
    made && `An install is running or was killed; the next --install removes what it left: ${made.join(", ")}.`,
    others && `Not made by an install of this package, so every install leaves it for you to decide: ${others.join(", ")}.`,
  ].filter(Boolean).join(" ") || undefined;
}
// A new runtime is checked there without starting its browser, which starts once: in the package it will serve.
const staged = madeByInstall(packageRoot);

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
    launcher.requireBrowserFile();
    if (staged) return launcher.browserPath;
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

export async function checkRuntime() {
  requireSupportedNode();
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
