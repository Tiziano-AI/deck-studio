#!/usr/bin/env node
/** The command line of this package's runtime: --check, --install and --rebuild. */
import { constants } from "node:os";
import { browserVersion } from "./browser_contract.mjs";
import { checkRuntime, failure, packageRoot } from "./runtime_check.mjs";
import { installRuntime } from "./runtime_install.mjs";

const install = "Run setup_runtime.mjs --install; it downloads the locked packages and Chrome for Testing into this package.";
const rebuild = "Only once diagnosis shows damaged runtime files, --rebuild replaces them.";
const nextSteps = {
  runtime_missing: install,
  runtime_outdated: install,
  sandbox_refused: "Stop for the host administrator: the operating system refused Chromium's sandbox. Do not retry through another launcher, privilege or sandbox setting.",
  unsupported_node: "Stop: run setup with Node.js 24.x (24.24.0 or later) or 26.x (26.15.1 or later).",
  package_invalid: "Stop for diagnosis of the reported package error.",
  launch_failed: `Stop for diagnosis: Chrome for Testing is present but did not run; the error carries its output, or the operating system's refusal to start it. ${rebuild}`,
  probe_failed: `Stop for diagnosis: a library that writes PDF or PowerPoint files failed in memory. ${rebuild}`,
  install_failed: "Stop for diagnosis: correct the reported error, then rerun --install.",
  usage_error: "Run --help for the available modes.",
};

const help = `Usage: node setup_runtime.mjs --check | --install | --rebuild

--check    Verify every lockfile package in this package's node_modules at its
           locked version and no other, start its Chrome for Testing
           ${browserVersion} with the sandbox on, render an in-memory screenshot,
           and create in-memory PDF and PPTX files. Changes nothing. A failure
           names its reason:
             runtime_missing, runtime_outdated     run --install
             sandbox_refused                       stop for the host administrator
             unsupported_node, package_invalid,
             launch_failed, probe_failed           stop for diagnosis
           Native render QA separately needs LibreOffice and Poppler; check those
           with python3 scripts/render_pptx.py --check.
--install  Install the runtime if it is missing or outdated, and return any other
           check result unchanged. One install runs at a time; others wait up to
           15 minutes and then use what it left. The new runtime is prepared
           beside the current one with npm ci (lifecycle scripts off; this
           Node.js runs its own npm or, failing that, the first on PATH) and
           Chrome for Testing, checked, moved into place and checked again.
           Needs npm and network access. A failure before the move reports
           install_failed and leaves the current runtime as it was.
--rebuild  Install a new runtime even when the check finds the right versions.
           Only for files that diagnosis has shown to be damaged. Refused after
           sandbox_refused, which no reinstall changes.

JSON results go to stdout; install progress goes to stderr. Exit 0 means ready.
Run from any working directory. Does not install skills, edit host configuration
or retire older skills. Uninstalling the plugin leaves your deck files and hosted
library unchanged.`;

const modes = { "--check": checkRuntime, "--install": () => installRuntime(), "--rebuild": () => installRuntime({ rebuild: true }) };
const args = process.argv.slice(2);
if (args.length === 1 && ["--help", "-h"].includes(args[0])) {
  console.log(help);
} else {
  let result;
  try {
    if (args.length !== 1 || !Object.hasOwn(modes, args[0])) throw failure("usage_error", "Choose exactly one of --check, --install or --rebuild; --help names their effects");
    result = await modes[args[0]]();
    if (!result.ready) process.exitCode = 1;
  } catch (error) {
    // An unclassified error is the host's: stop for diagnosis, never "missing".
    result = { ready: false, package: packageRoot, reason: error.reason ?? "package_invalid", error: error.message };
    process.exitCode = error.signal ? 128 + constants.signals[error.signal] : 1;
  }
  if (!result.ready) result.next = nextSteps[result.reason];
  console.log(JSON.stringify(result, null, 2));
}
