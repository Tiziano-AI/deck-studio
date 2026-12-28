import test from "node:test";
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { once } from "node:events";
import http2 from "node:http2";
import { tmpdir } from "node:os";
import { fileURLToPath, pathToFileURL } from "node:url";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { runCli } from "../src/cli.mjs";
import { fixture, writeRelease } from "./fixtures.mjs";

const CLI = fileURLToPath(new URL("../src/cli.mjs", import.meta.url));

function childCli(argv, env, input = "") {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [CLI, ...argv], { env, stdio: ["pipe", "pipe", "pipe"] });
    let stdout = "", stderr = "";
    child.stdout.on("data", data => { stdout += data; }); child.stderr.on("data", data => { stderr += data; });
    child.on("error", reject);
    child.on("close", code => resolve({ code, stdout, stderr }));
    child.stdin.end(input);
  });
}

test("CLI completes the publish/access job through the real management HTTP surface", async t => {
  const f = await fixture(t);
  writeRelease(f.libraryRoot, "sample");
  const env = { ...process.env, DECKS_URL: f.base, DECKS_MANAGEMENT_TOKEN: f.managementToken };
  const call = argv => runCli(argv, { env });
  const releases = await call(["releases", "list"]);
  assert.equal(releases.ok, true);
  assert.equal(releases.data.complete, true);
  assert.deepEqual(releases.data.issues, []);
  assert.equal(releases.data.releases[0].deck_id, "sample");
  const published = await call(["decks", "publish", "sample", "--release", "r1"]);
  assert.equal(published.data.is_public, false);
  const issued = await call(["keys", "issue", "--label", "North"]);
  assert.equal(issued.ok, true);
  assert.match(issued.data.secret, /^dv_/);
  const keyId = issued.data.key_id;
  await call(["decks", "grant", "sample", "--key", keyId]);
  const inspected = await call(["decks", "access", "sample"]);
  assert.equal(inspected.data.keys[0].key_id, keyId);
  const viewer = await f.login(issued.data.secret);
  assert.equal((await f.request("/decks/sample/r1/", { cookie: viewer.cookie })).status, 200);
  const listed = await childCli(["keys", "list", "--json"], env);
  assert.equal(listed.code, 0);
  const listing = JSON.parse(listed.stdout);
  assert.equal(listing.schema_version, 1);
  assert.equal(listing.data.keys[0].key_id, keyId);
  assert.equal(listed.stdout.includes(issued.data.secret), false);
  assert.equal(listed.stderr.includes(f.managementToken), false);
  assert.equal((await call(["decks", "public", "sample", "--value", "true"])).data.is_public, true);
  await call(["decks", "revoke", "sample", "--key", keyId]);
  assert.deepEqual((await call(["decks", "access", "sample"])).data.keys, []);
  await call(["keys", "revoke", keyId]);
  assert.ok((await call(["keys", "list"])).data.keys[0].revoked_at);
});

test("CLI credentials are env/stdin only, redirects are refused, and usage errors remain machine readable", async t => {
  const f = await fixture(t);
  const env = { ...process.env, DECKS_URL: f.base };
  delete env.DECKS_MANAGEMENT_TOKEN;
  const stdin = await childCli(["keys", "list", "--token-stdin"], env, `${f.managementToken}\n`);
  assert.equal(stdin.code, 0);
  assert.equal(JSON.parse(stdin.stdout).ok, true);
  const blocked = await childCli(["keys", "list", "--token", "never-print-this"], env);
  assert.equal(blocked.code, 2);
  assert.equal(JSON.parse(blocked.stdout).error.code, "usage");
  assert.equal(blocked.stdout.includes("never-print-this"), false);
  await assert.rejects(() => runCli(["keys", "list", "--url", "http://remote.example"], { env }), /HTTPS/);
  await assert.rejects(() => runCli(["keys", "list"], { env: { ...env, DECKS_MANAGEMENT_TOKEN: "" } }), /token/);
  await assert.rejects(() => runCli(["keys", "list", "--url", `https://user:private@example.test`], { env }), /HTTPS/);
  await assert.rejects(() => runCli(["decks", "public", "sample", "--value", "yes"], { env }), /true or false/);
  const rejected = await runCli(["keys", "list"], { env: { ...env, DECKS_MANAGEMENT_TOKEN: "a".repeat(43) } });
  assert.equal(rejected.error.code, "unauthorized");
  assert.equal(rejected.http_status, 401);
});

test("CLI initialization is an explicit empty policy creation and never replaces existing state", async t => {
  const f = await fixture(t);
  const target = join(f.directory, "explicit-policy.sqlite");
  const args = ["policy", "init", "--db", target, "--library-root", f.libraryRoot];
  const first = await childCli(args, process.env);
  assert.equal(first.code, 0);
  const initialized = JSON.parse(first.stdout);
  assert.equal(initialized.data.decks, 0);
  assert.equal(initialized.data.keys, 0);
  const original = readFileSync(target);
  const repeated = await childCli(args, process.env);
  assert.equal(repeated.code, 1);
  assert.equal(JSON.parse(repeated.stdout).error.code, "conflict");
  assert.deepEqual(readFileSync(target), original);
});

test("CLI started through a symlinked directory runs, and importing it runs nothing", t => {
  const directory = mkdtempSync(join(tmpdir(), "decks-cli-link-"));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const libraryRoot = join(directory, "library");
  mkdirSync(libraryRoot);
  const entry = join(directory, "src", "cli.mjs");
  symlinkSync(dirname(CLI), join(directory, "src"), "dir");
  for (const [index, options] of [[], ["--preserve-symlinks-main"]].entries()) {
    const target = join(directory, `policy-${index}.sqlite`);
    const started = spawnSync(process.execPath, [...options, entry, "policy", "init", "--db", target, "--library-root", libraryRoot], { cwd: tmpdir(), encoding: "utf8" });
    assert.equal(started.status, 0, started.stderr);
    assert.deepEqual(JSON.parse(started.stdout), { schema_version: 1, ok: true, command: "policy init",
      data: { policy_path: target, schema_version: 1, decks: 0, keys: 0 } });
    assert.equal(existsSync(target), true);
  }
  // Run unguarded, the CLI would print its help or a usage error on stdout.
  const importer = join(directory, "importer.mjs");
  const url = JSON.stringify(pathToFileURL(entry).href);
  writeFileSync(importer, `await import(${url});\n`);
  const imports = [[importer, "keys", "list"], ["--input-type=module", "-e", `await import(${url})`],
    ["--input-type=module", "-e", `await import(${url})`, "not-a-file"]];
  for (const argv of imports) {
    const imported = spawnSync(process.execPath, argv, { cwd: directory, encoding: "utf8" });
    assert.deepEqual([imported.status, imported.stdout, imported.stderr], [0, "", ""], argv.join(" "));
  }
});

test("publish allows for full admission and recheck; a lost reply does not repeat selection", async t => {
  const f = await fixture(t);
  const env = { DECKS_URL: f.base, DECKS_MANAGEMENT_TOKEN: f.managementToken };
  // Model the reply arriving just after the server's 30-second admission budget.
  const timeout = t.mock.method(AbortSignal, "timeout", ms => ms <= 31000 ? AbortSignal.abort() : new AbortController().signal);
  const publish = release => ["decks", "publish", "sample", "--release", release];
  writeRelease(f.libraryRoot, "sample");
  const selected = await runCli(publish("r1"), { env });
  timeout.mock.restore();
  assert.equal(selected.data.release_id, "r1");
  writeRelease(f.libraryRoot, "sample", "r2");
  let attempts = 0;
  const lost = await runCli(publish("r2"), { env, fetcher: async (...args) => {
    attempts++;
    await (await fetch(...args)).text();
    throw new Error("reply lost");
  } });
  assert.equal(lost.error.code, "outcome_unknown");
  assert.match(lost.error.message, /sample\/r2.*still be running.*decks access sample.*before retrying/i);
  assert.equal(attempts, 1);
  assert.equal((await f.api("decks/sample/access")).json.data.release_id, "r2");
});

test("a lost issue response is outcome-unknown with one surviving key, not an automatic retry", async t => {
  const f = await fixture(t);
  let invocations = 0;
  const result = await runCli(["keys", "issue", "--label", "North"], {
    env: { DECKS_URL: f.base, DECKS_MANAGEMENT_TOKEN: f.managementToken },
    fetcher: async (...args) => { invocations++; const response = await fetch(...args); await response.text(); throw new Error("response lost"); },
  });
  assert.equal(result.ok, false);
  assert.equal(result.error.code, "outcome_unknown");
  assert.equal(result.error.effect, "unknown");
  assert.equal(invocations, 1);
  const listing = await f.api("keys");
  assert.equal(listing.json.data.keys.length, 1);
  const recovery = await f.api(`keys/${listing.json.data.keys[0].key_id}/rotate`, {});
  assert.equal(recovery.status, 200);
  assert.match(recovery.json.data.secret, /^dv_/);
});

test("over HTTPS the CLI speaks the HTTP/2 its Node line negotiates and sends a mutation once", async t => {
  // Node 26's fetch negotiates HTTP/2 with an HTTPS origin, which is how the CLI reaches a hosted gateway.
  const directory = mkdtempSync(join(tmpdir(), "decks-cli-tls-"));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const key = join(directory, "key.pem"), certificate = join(directory, "cert.pem");
  const made = spawnSync("openssl", ["req", "-x509", "-newkey", "ec", "-pkeyopt", "ec_paramgen_curve:prime256v1", "-nodes", "-days", "2",
    "-keyout", key, "-out", certificate, "-subj", "/CN=localhost", "-addext", "subjectAltName=DNS:localhost"], { stdio: "ignore" });
  if (made.error || made.status !== 0) { t.skip("openssl is unavailable to create a throwaway certificate"); return; }
  const token = "t".repeat(43);
  const seen = [];
  let loseIssueResponse = false;
  const server = http2.createSecureServer({ key: readFileSync(key), cert: readFileSync(certificate), allowHTTP1: true }, (request, response) => {
    seen.push({ method: request.method, version: request.httpVersion, bearer: request.headers.authorization === `Bearer ${token}` });
    request.resume();
    request.on("end", () => {
      if (request.method === "POST" && loseIssueResponse) { (request.stream?.session ?? request.socket).destroy(); return; }
      response.writeHead(200, { "content-type": "application/json" });
      response.end(JSON.stringify(request.method === "POST" ? { ok: true, data: { key_id: "key_0123456789abcdef01234567", secret: "dv_once" } } : { ok: true, data: { keys: [] } }));
    });
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => new Promise(done => server.close(done)));
  const env = { ...process.env, NODE_EXTRA_CA_CERTS: certificate, DECKS_URL: `https://localhost:${server.address().port}`, DECKS_MANAGEMENT_TOKEN: token };

  const listed = await childCli(["keys", "list"], env);
  assert.equal(listed.code, 0);
  assert.deepEqual(JSON.parse(listed.stdout).data.keys, []);
  const issued = await childCli(["keys", "issue", "--label", "North"], env);
  assert.equal(issued.code, 0);
  assert.equal(JSON.parse(issued.stdout).data.secret, "dv_once");
  assert.deepEqual(seen.map(({ method, version, bearer }) => [method, version, bearer]), [["GET", "2.0", true], ["POST", "2.0", true]]);

  loseIssueResponse = true;
  seen.length = 0;
  const lost = await childCli(["keys", "issue", "--label", "South"], env);
  assert.equal(lost.code, 1);
  const outcome = JSON.parse(lost.stdout);
  assert.equal(outcome.error.code, "outcome_unknown");
  assert.equal(outcome.error.effect, "unknown");
  assert.equal(seen.filter(entry => entry.method === "POST").length, 1);
  assert.equal(`${listed.stderr}${issued.stderr}${lost.stdout}${lost.stderr}`.includes(token), false);
});

test("publication rejects changed bytes without changing the selected release", async t => {
  const f = await fixture(t);
  writeRelease(f.libraryRoot, "sample");
  const next = writeRelease(f.libraryRoot, "sample", "r2");
  await f.api("decks/sample/publish", { release_id: "r1" });
  const original = readFileSync(join(next.directory, "deck.html"));
  const changed = Buffer.from(original);
  changed[changed.length - 1] = "!".charCodeAt(0);
  writeFileSync(join(next.directory, "deck.html"), changed);
  assert.equal((await f.api("decks/sample/publish", { release_id: "r2" })).status, 409);
  assert.equal((await f.api("decks/sample/access")).json.data.release_id, "r1");
  assert.equal((await f.api("decks/sample/public", { public: "true" })).status, 400);
  assert.equal((await f.api("decks/sample/access")).json.data.is_public, false);
});
