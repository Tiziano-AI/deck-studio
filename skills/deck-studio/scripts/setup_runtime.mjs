#!/usr/bin/env node
/** The command line of this package's runtime: --check, --install and --rebuild. */
import { constants } from "node:os";
import { browserVersion } from "./browser_contract.mjs";
import { asResult, checkRuntime } from "./runtime_check.mjs";
import { installRuntime } from "./runtime_install.mjs";

const install = "Run setup_runtime.mjs --install; it downloads the locked packages and Chrome for Testing into this package.";
// Where a result doesn't bring its own next step, as setup_running does.
const nextSteps = {
  runtime_missing: install,
  runtime_outdated: install,
  sandbox_refused: "Stop for the host administrator: the operating system refused Chromium's sandbox. Do not retry through another launcher, privilege or sandbox setting.",
  unsupported_node: "Stop: run the same command with a supported Node.js.",
  package_invalid: "Stop for diagnosis of the reported package error; neither --install nor --rebuild changes it.",
  launch_failed: "Stop for diagnosis: Chrome for Testing is present but did not run; the error carries its output, or the operating system's refusal to start it.",
  probe_failed: "Stop for diagnosis: a library that writes PDF or PowerPoint files failed in memory.",
  install_failed: "Stop for diagnosis: correct the reported error, then run the same command again.",
  usage_error: "Run --help for the available modes.",
};

function nextStep({ reason, reinstalled }) {
  if (!["launch_failed", "probe_failed"].includes(reason)) return nextSteps[reason];
  return `${nextSteps[reason]} ${reinstalled ? "Its files are new, so --rebuild would not help." : "Only once diagnosis shows damaged runtime files, --rebuild replaces them."}`;
}

const help = `Usage: node setup_runtime.mjs --check | --install | --rebuild

--check    Verify every lockfile package in this package's node_modules at its
           locked version and no other, start its Chrome for Testing
           ${browserVersion} with the sandbox on, render an in-memory screenshot,
           create an in-memory PDF and ZIP file, and load the libraries
           that prepare fonts for PowerPoint. Changes nothing.
           Native render QA separately needs LibreOffice and Poppler; check those
           with python3 <skill>/scripts/render_pptx.py --check.
--install  If that check says runtime_missing or runtime_outdated, install the
           runtime; return any other result unchanged. npm ci (lifecycle scripts
           off) and the Chrome download prepare it in .runtime-setup; then it is
           moved into place and checked in full. If it fails, the runtime that it
           replaced goes back, and the reason is install_failed or
           sandbox_refused. One that replaced none stays, with its own reason.
           Needs npm and network access, and a package that can be written.
--rebuild  Also replace a runtime that is ready, launch_failed or probe_failed.
           Only for files that diagnosis has shown to be damaged.

A result that is not ready names its reason and the next step. One setup runs in
a package at a time. While .runtime-setup is there, one that would change the
runtime ends with setup_running, and every result says what to do if the setup
that made it was cut off.

JSON results go to stdout; install progress goes to stderr. Exit 0 means ready.
Run from any working directory. Does not install skills, edit host configuration
or retire older skills. Uninstalling the plugin leaves your deck files and hosted
library unchanged.`;

const modes = { "--check": () => checkRuntime(), "--install": () => installRuntime(), "--rebuild": () => installRuntime({ rebuild: true }) };
const args = process.argv.slice(2);
if (args.length === 1 && ["--help", "-h"].includes(args[0])) {
  console.log(help);
} else {
  const result = args.length === 1 && Object.hasOwn(modes, args[0]) ? await modes[args[0]]()
    : asResult({ reason: "usage_error", message: "Exactly one of --check, --install or --rebuild is required" });
  if (!result.ready) {
    process.exitCode = result.signal ? 128 + constants.signals[result.signal] : 1;
    result.next ??= nextStep(result);
  }
  console.log(JSON.stringify(result, null, 2));
}
