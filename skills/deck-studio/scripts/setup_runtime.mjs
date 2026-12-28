#!/usr/bin/env node
/** The command line of this package's runtime: --check, --install and --rebuild. */
import { constants } from "node:os";
import { browserVersion } from "./browser_contract.mjs";
import { checkRuntime, failure, leftoverNote, packageRoot } from "./runtime_check.mjs";
import { installRuntime } from "./runtime_install.mjs";

const install = "Run setup_runtime.mjs --install; it downloads the locked packages and Chrome for Testing into this package.";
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
           check result unchanged. The new runtime is prepared beside the
           current one with npm ci (lifecycle scripts off; this Node.js runs its
           own npm or, failing that, the first on PATH) and Chrome for Testing.
           All but the start of its browser is checked there; then it is moved
           into place and gets the full check. Needs npm and network access, and
           a package that can be written. A failure before the move reports
           install_failed and leaves the current runtime as it was. A runtime
           that another install or a person put in place meanwhile stays.
--rebuild  Also replace a runtime that reads as ready, launch_failed or
           probe_failed. Only for files that diagnosis has shown to be damaged.
           If a ready one's replacement then fails, the ready one is put back.
           Returns any other check result unchanged, sandbox_refused included.

An install that is killed leaves a .runtime-staging-* directory, perhaps with the
previous runtime in it. Nothing is put back by itself: the note of every result
names such directories and says what can be done about them.

JSON results go to stdout; install progress goes to stderr. Exit 0 means ready.
Run from any working directory. Does not install skills, edit host configuration
or retire older skills. Uninstalling the plugin leaves your deck files and hosted
library unchanged.`;

const modes = { "--check": checkRuntime, "--install": () => installRuntime(), "--rebuild": () => installRuntime({ rebuild: true }) };
const args = process.argv.slice(2);
if (args.length === 1 && ["--help", "-h"].includes(args[0])) {
  console.log(help);
} else {
  let result, next;
  try {
    if (args.length !== 1 || !Object.hasOwn(modes, args[0])) throw failure("usage_error", "Exactly one of --check, --install or --rebuild is required");
    result = await modes[args[0]]();
    if (!result.ready) process.exitCode = 1;
  } catch (error) {
    // An unclassified error is the host's: stop for diagnosis, never "missing".
    result = { ready: false, package: packageRoot, reason: error.reason ?? "package_invalid", error: error.message };
    next = error.next;
    process.exitCode = error.signal ? 128 + constants.signals[error.signal] : 1;
  }
  if (!result.ready) result.next = next ?? nextSteps[result.reason];
  if (["launch_failed", "probe_failed"].includes(result.reason)) {
    result.next += result.reinstalled ? " Its files are new, so --rebuild would not help." : " Only once diagnosis shows damaged runtime files, --rebuild replaces them.";
  }
  result.note = leftoverNote(result);
  console.log(JSON.stringify(result, null, 2));
}
