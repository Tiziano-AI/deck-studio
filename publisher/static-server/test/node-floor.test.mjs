import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { requireSupportedNode } from "../src/node-floor.mjs";

const source = name => fileURLToPath(new URL(`../src/${name}`, import.meta.url));

test("the gateway admits only patched 26.x releases", () => {
  for (const version of ["24.24.0", "25.9.0", "26.0.0", "26.9.9", "26.14.9", "26.15.0", "26.15.1-rc.1", "27.0.0", "126.15.1", ""]) {
    assert.throws(() => requireSupportedNode(version), { code: "unsupported_node" }, version);
  }
  for (const version of ["26.15.1", "26.15.10", "26.16.0", "26.100.0"]) assert.doesNotThrow(() => requireSupportedNode(version));
  // The declared engines range and the check must name the same floor.
  const { engines } = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8"));
  assert.throws(() => requireSupportedNode("26.15.0"), error => error.message.includes(`Node.js ${engines.node} is required`));
});

test("the server and the access CLI refuse a Node.js below the floor before acting, while importing them does not", t => {
  const directory = mkdtempSync(join(tmpdir(), "decks-node-floor-"));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const libraryRoot = join(directory, "library");
  mkdirSync(libraryRoot);
  // The child really runs this Node.js; only the version it reports is the refused one.
  const older = join(directory, "older.mjs");
  writeFileSync(older, 'Object.defineProperty(process.versions, "node", { value: "26.15.0" });\n');
  const run = (...argv) => spawnSync(process.execPath, ["--import", pathToFileURL(older).href, ...argv], { cwd: directory, encoding: "utf8", timeout: 10000,
    env: { ...process.env, DECKS_LIBRARY_ROOT: libraryRoot, DECKS_POLICY_PATH: join(directory, "missing.sqlite") } });

  const server = run(source("server.mjs"));
  assert.deepEqual([server.status, server.stdout], [1, ""]);
  assert.equal(JSON.parse(server.stderr).error.code, "unsupported_node");
  assert.match(JSON.parse(server.stderr).error.message, /found 26\.15\.0/);

  const policy = join(directory, "policy.sqlite");
  const cli = run(source("cli.mjs"), "policy", "init", "--db", policy, "--library-root", libraryRoot);
  assert.equal(cli.status, 1);
  assert.deepEqual([JSON.parse(cli.stdout).error.code, JSON.parse(cli.stdout).error.effect], ["unsupported_node", "none"]);
  assert.equal(existsSync(policy), false);

  // The producer's delivery tests import the gateway on Node.js 24.
  const imported = run("--input-type=module", "-e", `await import(${JSON.stringify(pathToFileURL(source("server.mjs")).href)}); await import(${JSON.stringify(pathToFileURL(source("cli.mjs")).href)});`);
  assert.deepEqual([imported.status, imported.stdout, imported.stderr], [0, "", ""]);
});
