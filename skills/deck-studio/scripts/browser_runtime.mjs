import { spawnSync } from "node:child_process";
import { accessSync, constants, realpathSync, statSync } from "node:fs";
import { Browser, computeExecutablePath } from "@puppeteer/browsers";
import { chromium } from "playwright";
import { browserRoot, browserVersion, qualifiedBrowserVersion } from "./browser_contract.mjs";

// setup_runtime.mjs acquires exact official CfT inside this package. Do not use
// Playwright's own bundled build, a personal Chrome or a shared browser cache.
export const browserPath = computeExecutablePath({ browser: Browser.CHROME, buildId: browserVersion, cacheDir: browserRoot });

// The first launch of a new copy waits for the operating system to scan it: about
// four seconds when measured, past ten on a loaded Mac. Later ones are instant.
const startTimeout = 60000;

// Chromium's own sandbox refusals and Playwright's rewrite of them. An
// operating-system refusal is reported for the host administrator, never retried.
// The zygote is Chromium's first sandboxed process: that it ended can be all that
// shows. A path counts only as the source of a fatal message, because a missing
// library can lie under a similar one.
const sandboxMarks = ["Chromium sandboxing failed!", "No usable sandbox", "crbug.com/357670", "crbug.com/638180",
  "Failed to move to new namespace", "Zygote process exited prematurely", "message from zygote", ":FATAL:sandbox/"];
const sandboxRefused = (text) => sandboxMarks.some((mark) => text.includes(mark));

// Errors about the browser's files carry the reason that setup_runtime.mjs --check reports.
const failure = (reason, message) => Object.assign(new Error(message), { reason });

// Only the lines that report the refusal. The rest is a crash dump, with advice from Chromium and
// Playwright to switch the sandbox off, which nobody may follow here.
const refusal = (text) => failure("sandbox_refused", `The operating system refused the browser's sandbox, and only this computer's administrator can change that. ${
  text.split("\n").filter(sandboxRefused).map((line) => line.trim()).join(" ")}`);

/** The same error, or the refusal it reports. Also for what fails later: a page needs a sandboxed process of its own. */
export const namedRefusal = (error) => sandboxRefused(String(error?.message)) ? refusal(error.message) : error;

/** The path of the browser, once it is a file in this package that this user can run. Starts nothing. */
export function requireBrowserFile() {
  let real;
  try { real = realpathSync(browserPath); } catch (error) {
    if (error.code === "ENOENT") throw failure("runtime_missing", `Chrome for Testing ${browserVersion} is not installed in this package`);
    throw failure("package_invalid", `Cannot inspect Chrome for Testing: ${error.message}`);
  }
  if (real !== browserPath) throw failure("package_invalid", `Chrome for Testing must lie in this package, not behind a link: ${browserPath}`);
  if (!statSync(real).isFile()) throw new Error(`Chrome for Testing is not a file: ${real}`);
  accessSync(real, constants.X_OK);
  return real;
}

function requireBrowserVersion() {
  const version = spawnSync(browserPath, ["--version"], { encoding: "utf8", timeout: startTimeout });
  const output = [version.stderr, version.stdout].filter(Boolean).join("").trim();
  // Before anything else: a refusal can come on either stream, with any exit status.
  if (sandboxRefused(output)) throw refusal(output);
  if (version.error || version.status !== 0) {
    const cause = version.error?.message ?? (version.signal ? `signal ${version.signal}` : `exit ${version.status}`);
    throw new Error(`Chrome for Testing ${browserVersion} did not run (${cause}): ${output}`);
  }
  if (!qualifiedBrowserVersion(version.stdout)) {
    throw failure("runtime_outdated", `Expected package-owned Chrome for Testing ${browserVersion}, found "${version.stdout.trim()}"`);
  }
}

export async function launchBrowser() {
  requireBrowserFile();
  requireBrowserVersion();
  try {
    return await chromium.launch({ executablePath: browserPath, headless: true, chromiumSandbox: true });
  } catch (error) { throw namedRefusal(error); }
}
