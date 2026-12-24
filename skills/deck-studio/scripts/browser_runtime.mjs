import { spawnSync } from "node:child_process";
import { lstatSync, realpathSync } from "node:fs";
import { dirname, isAbsolute, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { Browser, computeExecutablePath } from "@puppeteer/browsers";
import { chromium } from "playwright";
import { browserStartTimeout, browserVersion, qualifiedBrowserVersion } from "./browser_contract.mjs";

// setup_runtime.mjs acquires exact official CfT inside this package. Do not use
// Playwright's own bundled build, a personal Chrome or a shared browser cache.
export const browserRoot = resolve(dirname(realpathSync(fileURLToPath(import.meta.url))), "../node_modules/playwright-core/.local-browsers");

// Chromium's own sandbox refusals and Playwright's rewrite of them. An
// operating-system refusal is reported for the host administrator, never retried.
const sandboxMarks = ["Chromium sandboxing failed!", "No usable sandbox", "crbug.com/357670", "crbug.com/638180",
  "Failed to move to new namespace", "sandbox/linux/", "zygote_host_impl_linux.cc", "setuid_sandbox_host.cc", "namespace_sandbox.cc"];
export const sandboxRefused = (text) => sandboxMarks.some((mark) => String(text).includes(mark));

// Errors carry the reason that setup_runtime.mjs --check reports.
const failure = (reason, message) => Object.assign(new Error(message), { reason });

export function browserExecutable() {
  const expected = computeExecutablePath({ browser: Browser.CHROME, buildId: browserVersion, cacheDir: browserRoot });
  let executable;
  try {
    if (lstatSync(expected).isSymbolicLink()) throw failure("package_invalid", `Chrome for Testing must not be a symlink: ${expected}`);
    executable = realpathSync(expected);
  } catch (error) {
    if (error.reason) throw error;
    if (error.code === "ENOENT") throw failure("runtime_missing", `Chrome for Testing ${browserVersion} is not installed in this package; run setup_runtime.mjs --install`);
    throw failure("package_invalid", `Cannot inspect Chrome for Testing: ${error.message}`);
  }
  const place = relative(browserRoot, executable);
  if (place === ".." || place.startsWith(`..${sep}`) || isAbsolute(place)) throw failure("package_invalid", "Chrome for Testing is not package-local");
  const version = spawnSync(executable, ["--version"], { encoding: "utf8", timeout: browserStartTimeout });
  if (version.error || version.status !== 0) {
    const cause = version.error?.message ?? (version.signal ? `signal ${version.signal}` : `exit ${version.status}`);
    const stderr = version.stderr?.trim();
    throw failure("launch_failed", `Chrome for Testing ${browserVersion} did not run (${cause})${stderr ? `: ${stderr}` : ""}`);
  }
  if (!qualifiedBrowserVersion(version.stdout)) {
    throw failure("runtime_outdated", `Expected package-owned Chrome for Testing ${browserVersion}, found "${version.stdout.trim()}"; run setup_runtime.mjs --install`);
  }
  return executable;
}

export async function launchBrowser() {
  const executablePath = browserExecutable();
  try {
    return await chromium.launch({ executablePath, headless: true, chromiumSandbox: true });
  } catch (error) {
    throw Object.assign(error, { reason: sandboxRefused(error.message) ? "sandbox_refused" : "launch_failed" });
  }
}
