// Explicit package-owned acquisition into one target package root, normally
// setup_runtime.mjs's staging directory. Render/export commands never import this.
import { lstatSync, realpathSync } from "node:fs";
import { createRequire } from "node:module";
import { isAbsolute, join, relative, sep } from "node:path";
import { pathToFileURL } from "node:url";
import { browserMetadataSha256, browserVersion, verifyBrowserMetadata } from "./browser_contract.mjs";

try {
  const [target, ...extra] = process.argv.slice(2);
  if (!target || extra.length || !isAbsolute(target)) throw new Error("Usage: node install_browser.mjs /absolute/target/package/root");
  const root = realpathSync(target);
  const modules = join(root, "node_modules");
  // Node resolves upward when the target lacks the package, for example into
  // the live runtime this one replaces; only the target's own copy is accepted.
  const entry = realpathSync(createRequire(join(root, "package.json")).resolve("@puppeteer/browsers"));
  const place = relative(modules, entry);
  if (!place || place === ".." || place.startsWith(`..${sep}`) || isAbsolute(place)) {
    throw new Error(`@puppeteer/browsers resolved outside ${modules}: ${entry}`);
  }
  // The browser goes into the target's own directory: node_modules and playwright-core are real
  // directories, never links that would send the download elsewhere, and the browser directory
  // does not exist yet. The downloader creates it and everything inside; it would write through
  // a link it found there, and reuse an archive or installation it found there.
  for (const path of [modules, join(modules, "playwright-core")]) {
    const stat = lstatSync(path);
    if (stat.isSymbolicLink() || !stat.isDirectory()) throw new Error(`Refusing to download Chrome for Testing through ${path}: it is a link or not a directory`);
  }
  const cacheDir = join(modules, "playwright-core", ".local-browsers");
  let present = true;
  try { lstatSync(cacheDir); } catch (error) { if (error.code !== "ENOENT") throw error; present = false; }
  if (present) throw new Error(`Refusing to download Chrome for Testing into ${cacheDir}: it already exists; the download goes only into a target without one`);
  const { Browser, install } = await import(pathToFileURL(entry));
  await verifyBrowserMetadata();
  const browser = await install({ browser: Browser.CHROME, buildId: browserVersion, cacheDir });
  console.log(JSON.stringify({ version: browserVersion, metadataSha256: browserMetadataSha256, executable: browser.executablePath }));
} catch (error) {
  console.error(`install_browser: ${error.message}`);
  process.exitCode = 1;
}
