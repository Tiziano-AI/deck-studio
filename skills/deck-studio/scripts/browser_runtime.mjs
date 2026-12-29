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
// shows, unless it lacked a library. A path counts only as the source of a fatal
// message, because a missing library can lie under a similar one.
const sandboxMarks = ["Chromium sandboxing failed!", "No usable sandbox", "crbug.com/357670", "crbug.com/638180",
  "Failed to move to new namespace", "Zygote process exited prematurely", "message from zygote", ":FATAL:sandbox/"];
const sandboxRefused = (text) => !text.includes("error while loading shared libraries") && sandboxMarks.some((mark) => text.includes(mark));

// Errors about the browser's files carry the reason that setup_runtime.mjs --check reports.
const failure = (reason, message) => Object.assign(new Error(message), { reason });

// Only the lines that report the refusal, without the sentences in which Chromium and Playwright advise
// to switch the sandbox off: nobody may follow that here. The rest is a crash dump.
function refusal(text) {
  const reported = text.split("\n").filter(sandboxRefused).flatMap((line) => line.trim().split(/(?<=[.!])\s+/));
  const cause = text.includes("crbug.com/638180") ? "The browser's sandbox doesn't work for the root user: run this as an ordinary user."
    : "The operating system refused the browser's sandbox, and only this computer's administrator can change that.";
  return failure("sandbox_refused", [cause, ...reported.filter((sentence) => !/no-sandbox|chromiumSandbox/.test(sentence))].join(" "));
}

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
  const output = [version.stderr, version.stdout].filter(Boolean).join("\n").trim();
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
  let browser;
  try {
    browser = await chromium.launch({ executablePath: browserPath, headless: true, chromiumSandbox: true });
    // A page needs a sandboxed process of its own, which can be refused although the browser has started.
    await (await browser.newPage()).close();
    return browser;
  } catch (error) {
    await browser?.close().catch(() => {});
    throw sandboxRefused(String(error?.message)) ? refusal(error.message) : error;
  }
}
