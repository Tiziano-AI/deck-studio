import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, renameSync, symlinkSync, writeFileSync, unlinkSync } from "node:fs";
import { join } from "node:path";
import { request as httpRequest } from "node:http";
import { createGateway } from "../src/server.mjs";
import { initializePolicy, PolicyStore } from "../src/policy.mjs";
import { fixture, writeRelease } from "./fixtures.mjs";

const resourcePaths = ["", "deck.html", "deck.pdf", "cover.png", "assets/deck.css", "assets/font.woff2"];

async function seed(f) {
  for (const id of ["alpha", "beta", "gamma"]) {
    writeRelease(f.libraryRoot, id);
    assert.equal((await f.api(`decks/${id}/publish`, { release_id: "r1" })).status, 200);
  }
  writeFileSync(join(f.libraryRoot, "catalog.json"), JSON.stringify({ private: "full catalog" }));
  const north = (await f.api("keys", { label: "North", scope: "collection" })).json.data;
  const south = (await f.api("keys", { label: "South", scope: "collection" })).json.data;
  const owner = (await f.api("keys", { label: "Owner", scope: "all" })).json.data;
  await f.api("decks/alpha/public", { public: true });
  await f.api("decks/beta/grant", { key_id: north.key_id });
  await f.api("decks/gamma/grant", { key_id: north.key_id });
  await f.api("decks/gamma/grant", { key_id: south.key_id });
  return { north, south, owner };
}

function titles(text, included, excluded = []) {
  for (const id of included) assert.match(text, new RegExp(`Title-${id}`));
  for (const id of excluded) assert.doesNotMatch(text, new RegExp(`Title-${id}`));
  assert.doesNotMatch(text, /Backstage-only|do-not-show-viewers/);
}

test("anonymous, North, South, owner and management have distinct real HTTP access", async t => {
  const f = await fixture(t);
  const { north, south, owner } = await seed(f);
  const anonymous = await f.request("/");
  assert.equal(anonymous.status, 200);
  titles(anonymous.text, ["alpha"], ["beta", "gamma"]);
  assert.equal(anonymous.headers.get("cache-control"), "no-store");
  assert.equal((await f.request("/collection")).status, 401);
  const sessions = {};
  for (const [name, key] of Object.entries({ north, south, owner })) {
    const session = await f.login(key.secret);
    assert.equal(session.status, 303);
    assert.match(session.headers.get("set-cookie"), /HttpOnly; SameSite=Lax/);
    assert.doesNotMatch(session.headers.get("set-cookie"), new RegExp(key.secret));
    sessions[name] = session.cookie;
  }
  titles((await f.request("/collection", { cookie: sessions.north })).text, ["beta", "gamma"], ["alpha"]);
  titles((await f.request("/collection", { cookie: sessions.south })).text, ["gamma"], ["alpha", "beta"]);
  titles((await f.request("/collection", { cookie: sessions.owner })).text, ["alpha", "beta", "gamma"]);
  titles((await f.request("/", { cookie: sessions.north })).text, ["alpha"], ["beta", "gamma"]);

  for (const leaf of resourcePaths) {
    const path = `/decks/beta/r1/${leaf}`;
    const hidden = await f.request(path);
    assert.equal(hidden.status, 401);
    assert.doesNotMatch(hidden.text, /Title-beta|Backstage-only/);
    assert.equal((await f.request(path, { cookie: sessions.north })).status, 200, leaf);
    assert.equal((await f.request(path, { cookie: sessions.south })).status, 403, leaf);
    assert.equal((await f.request(path, { cookie: sessions.owner })).status, 200, leaf);
    assert.equal((await f.request(`/decks/alpha/r1/${leaf}`)).status, 200, leaf);
  }
  for (const path of ["/catalog.json", "/decks/beta/r1/deck-manifest.json", "/decks/beta/r1/proof/report.json"]) {
    for (const cookie of [undefined, ...Object.values(sessions)]) assert.equal((await f.request(path, { cookie })).status, 404, path);
    const managed = await f.request(path, { headers: { authorization: `Bearer ${f.managementToken}` } });
    assert.equal(managed.status, path === "/catalog.json" ? 404 : 200, path);
  }
  for (const cookie of Object.values(sessions)) assert.equal((await f.request("/api/v1/keys", { cookie })).status, 401);
  assert.equal((await f.api("keys", undefined, north.secret)).status, 401);
  assert.equal((await f.login(f.managementToken)).status, 401);
  await f.api("decks/alpha/grant", { key_id: north.key_id });
  titles((await f.request("/collection", { cookie: sessions.north })).text, ["alpha", "beta", "gamma"]);
  const listing = await f.api("keys");
  assert.equal(listing.json.data.complete, true);
  assert.doesNotMatch(listing.text, /"secret"|"verifier"/);
  for (const key of [north, south, owner]) assert.ok(!listing.text.includes(key.secret));
  assert.equal(readFileSync(f.policyPath).includes(Buffer.from(north.secret)), false);
});

test("a broken selection leaves authorized neighbors visible and a working key usable", async t => {
  const f = await fixture(t);
  const { north, south } = await seed(f);
  await f.api("decks/gamma/public", { public: true });
  const manifest = join(f.libraryRoot, "decks/gamma/r1/deck-manifest.json");
  const original = readFileSync(manifest);
  writeFileSync(manifest, "{damaged");
  const log = t.mock.method(console, "error", () => {});
  const gallery = await f.request("/");
  assert.equal(gallery.status, 200);
  titles(gallery.text, ["alpha"], ["beta", "gamma"]);
  const northLogin = await f.login(north.secret);
  const collection = await f.request("/collection", { cookie: northLogin.cookie });
  assert.equal(collection.status, 200);
  titles(collection.text, ["beta"], ["alpha", "gamma"]);
  assert.equal(log.mock.callCount(), 2);
  for (const call of log.mock.calls) {
    assert.deepEqual(JSON.parse(call.arguments[0]), {
      event: "selected_release_unavailable", deck_id: "gamma", release_id: "r1", code: "invalid_release",
    });
  }
  await f.api("decks/gamma/public", { public: false });
  assert.equal((await f.request("/decks/gamma/r1/")).status, 401);
  const member = await f.login(south.secret, { returnTo: "" });
  assert.equal(member.status, 303);
  const target = member.headers.get("location");
  const page = await f.request(target, { cookie: member.cookie });
  assert.equal(page.status, 409);
  assert.match(page.headers.get("content-type"), /^text\/html/);
  assert.match(page.text, /temporarily unavailable/);
  titles(page.text, [], ["alpha", "beta", "gamma"]);
  const only = await f.request("/collection", { cookie: member.cookie });
  assert.equal(only.status, 200);
  assert.match(only.text, /temporarily unavailable/);
  assert.doesNotMatch(only.text, /No decks in this collection/);
  writeFileSync(manifest, original);
  const restored = await f.request(target, { cookie: member.cookie });
  assert.equal(restored.status, 200);
  titles(restored.text, ["gamma"], ["alpha", "beta"]);
  unlinkSync(join(f.libraryRoot, "decks/gamma/r1/deck.html"));
  titles((await f.request("/collection", { cookie: northLogin.cookie })).text, ["beta"], ["alpha", "gamma"]);
});

test("native PPTX downloads preserve exact bytes and the selected deck's audience policy", async t => {
  const f = await fixture(t);
  const native = writeRelease(f.libraryRoot, "native", "r1", { native: true, title: 'Köln\'s "first" 50 % / plan.' });
  const saved = "K%C3%B6ln%27s%20first%2050%20%25%20plan"; // Its title, without what a file name can't hold.
  writeRelease(f.libraryRoot, "unselected-native", "r1", { native: true });
  writeRelease(f.libraryRoot, "without-native", "r1", { native: false });
  assert.equal((await f.api("decks/native/publish", { release_id: "r1" })).status, 200);
  const incomplete = await f.api("decks/without-native/publish", { release_id: "r1" });
  assert.equal(incomplete.status, 409);
  assert.equal(incomplete.json.error.code, "release_not_admitted");
  const allowed = (await f.api("keys", { label: "Native assigned", scope: "collection" })).json.data;
  const wrong = (await f.api("keys", { label: "Not assigned", scope: "collection" })).json.data;
  await f.api("decks/native/grant", { key_id: allowed.key_id });
  const member = await f.login(allowed.secret);
  const outsider = await f.login(wrong.secret);
  const path = "/decks/native/r1/deck.pptx";
  assert.equal((await f.request(path)).status, 401);
  assert.equal((await f.request(path, { cookie: outsider.cookie })).status, 403);
  const download = await fetch(`${f.base}${path}`, { headers: { cookie: member.cookie }, redirect: "manual" });
  assert.equal(download.status, 200);
  assert.equal(download.headers.get("content-type"), "application/vnd.openxmlformats-officedocument.presentationml.presentation");
  assert.equal(download.headers.get("content-disposition"), `attachment; filename="native.pptx"; filename*=UTF-8''${saved}.pptx`);
  const pdf = await f.request("/decks/native/r1/deck.pdf", { cookie: member.cookie });
  assert.equal(pdf.headers.get("content-disposition"), `inline; filename="native.pdf"; filename*=UTF-8''${saved}.pdf`);
  assert.deepEqual(Buffer.from(await download.arrayBuffer()), readFileSync(join(native.directory, "deck.pptx")));
  const gallery = await f.request("/collection", { cookie: member.cookie });
  assert.match(gallery.text, /href="\/decks\/native\/r1\/deck.pptx" aria-label=/);

  // The key for a file leads to a page about it, for whoever may read it. For anybody else it stays a key form.
  for (const file of [path, "/decks/native/r1/deck.pdf"]) {
    const page = `/login?return_to=${encodeURIComponent(file)}`;
    const opened = await f.login(allowed.secret, { returnTo: file });
    assert.equal(opened.headers.get("location"), page);
    assert.match((await f.request(page, { cookie: opened.cookie })).text, new RegExp(`href="${file}" data-start`));
    assert.equal((await f.login(wrong.secret, { returnTo: file })).headers.get("location"), file, "which explains the refusal");
    for (const cookie of [outsider.cookie, undefined]) {
      const form = (await f.request(page, { cookie })).text;
      assert.match(form, new RegExp(`name="return_to" value="${file}"`));
      assert.doesNotMatch(form, /data-start/);
    }
  }
  for (const cookie of [undefined, member.cookie, outsider.cookie]) {
    for (const leaf of ["proof/pptx-report.json", "proof/pptx-visual-review.json", "proof/pptx/slide-01.png"]) {
      assert.equal((await f.request(`/decks/native/r1/${leaf}`, { cookie })).status, 404, leaf);
    }
    for (const source of ["author.mjs", "SOURCE.md"]) {
      assert.ok([401, 403, 404].includes((await f.request(`/decks/native/r1/${source}`, { cookie })).status));
    }
    assert.equal((await f.request("/decks/unselected-native/r1/deck.pptx", { cookie })).status, 404);
  }
  await f.api("decks/native/public", { public: true });
  assert.equal((await f.request(path)).status, 200);
  const publicGallery = await f.request("/");
  assert.match(publicGallery.text, /\/decks\/native\/r1\/deck.pptx/);
  assert.doesNotMatch(publicGallery.text, /\/decks\/without-native\/r1\/deck.pptx/);
  assert.equal((await f.request("/decks/without-native/r1/deck.pptx")).status, 404);
  writeRelease(f.libraryRoot, "native", "r2", { native: true });
  assert.equal((await f.api("decks/native/publish", { release_id: "r2" })).status, 200);
  for (const cookie of [undefined, member.cookie]) assert.equal((await f.request(path, { cookie })).status, 404);
  await f.api("decks/native/public", { public: false });
  assert.equal((await f.request("/decks/native/r2/deck.pptx")).status, 401);
  await f.api("decks/native/revoke", { key_id: allowed.key_id });
  assert.equal((await f.request("/decks/native/r2/deck.pptx", { cookie: member.cookie })).status, 403);
  const current = join(f.libraryRoot, "decks/native/r2/deck.pptx");
  const changed = readFileSync(current);
  changed[changed.length - 1] ^= 1;
  writeFileSync(current, changed);
  assert.equal((await f.request("/decks/native/r2/deck.pptx", { headers: { authorization: `Bearer ${f.managementToken}` } })).status, 503);
});

test("fresh authorization covers assignment removal, key rotation/revocation and public reversal", async t => {
  const f = await fixture(t);
  const { north } = await seed(f);
  const session = await f.login(north.secret);
  await f.api("decks/beta/revoke", { key_id: north.key_id });
  for (const leaf of resourcePaths) assert.equal((await f.request(`/decks/beta/r1/${leaf}`, { cookie: session.cookie })).status, 403);
  await f.api("decks/alpha/public", { public: false });
  assert.equal((await f.request("/decks/alpha/r1/deck.pdf")).status, 401);
  titles((await f.request("/")).text, [], ["alpha", "beta", "gamma"]);
  const rotated = await f.api(`keys/${north.key_id}/rotate`, {});
  assert.equal(rotated.status, 200);
  assert.equal((await f.request("/collection", { cookie: session.cookie })).status, 401);
  assert.equal((await f.login(north.secret)).status, 401);
  const newSession = await f.login(rotated.json.data.secret);
  assert.equal(newSession.status, 303);
  await f.api(`keys/${north.key_id}/revoke`, {});
  for (const leaf of resourcePaths) assert.equal((await f.request(`/decks/gamma/r1/${leaf}`, { cookie: newSession.cookie })).status, 401);
  assert.equal((await f.login(rotated.json.data.secret)).status, 401);
  assert.equal((await f.api(`keys/${north.key_id}/rotate`, {})).status, 404);
});

test("current release selection hides immutable older releases and retains independent policy", async t => {
  const f = await fixture(t);
  const { north, owner } = await seed(f);
  writeRelease(f.libraryRoot, "alpha", "r2");
  writeRelease(f.libraryRoot, "unselected", "r1");
  writeRelease(f.libraryRoot, "legacy", "r1", { schema: 2 });
  const selected = await f.api("decks/alpha/publish", { release_id: "r2" });
  assert.equal(selected.status, 200);
  assert.equal(selected.json.data.is_public, true);
  const session = await f.login(owner.secret);
  for (const cookie of [undefined, session.cookie]) {
    for (const leaf of resourcePaths) assert.equal((await f.request(`/decks/alpha/r1/${leaf}`, { cookie })).status, 404);
    assert.equal((await f.request("/decks/unselected/r1/", { cookie })).status, 404);
  }
  assert.equal((await f.request("/decks/alpha/r2/")).status, 200);
  assert.equal((await f.request("/decks/alpha/r1/", { headers: { authorization: `Bearer ${f.managementToken}` } })).status, 200);
  assert.equal((await f.api("decks/legacy/publish", { release_id: "r1" })).status, 409);
  assert.equal((await f.api("decks/unselected/publish", { release_id: "r1" })).json.data.is_public, false);
  const state = (await f.api("decks/unselected/access")).json.data;
  assert.deepEqual(state.keys.map(key => key.key_id), [owner.key_id]);
  assert.equal((await f.api("decks/beta/access")).json.data.keys.some(key => key.key_id === north.key_id), true);
});

test("sessions and policy persist through restart; missing/corrupt policy never reinitializes", async t => {
  const f = await fixture(t);
  const { north } = await seed(f);
  const session = await f.login(north.secret);
  await f.stop();
  await f.start();
  assert.equal((await f.request("/decks/beta/r1/", { cookie: session.cookie })).status, 200);
  titles((await f.request("/collection", { cookie: session.cookie })).text, ["beta", "gamma"], ["alpha"]);
  renameSync(f.policyPath, `${f.policyPath}.held`);
  assert.equal((await f.request("/")).status, 503);
  // Without its policy the gallery knows nobody. A page that named another visit than the browser's would load itself again.
  const lost = (await f.request("/", { cookie: `${session.cookie}; decks_visit=0123456789ab`, headers: { accept: "text/html" } })).text;
  assert.match(lost, /data-visit="0123456789ab"/);
  assert.doesNotMatch(lost, /Sign out/);
  assert.equal((await f.request("/decks/alpha/r1/deck.pdf")).status, 503);
  await f.stop();
  assert.throws(() => createGateway({ libraryRoot: f.libraryRoot, policyPath: f.policyPath, managementToken: f.managementToken }), /Policy is missing/);
  writeFileSync(f.policyPath, "not a sqlite policy");
  assert.throws(() => createGateway({ libraryRoot: f.libraryRoot, policyPath: f.policyPath, managementToken: f.managementToken }), /corrupt/);
  assert.throws(() => initializePolicy(f.policyPath, f.libraryRoot), /never replaces/);
  assert.throws(() => initializePolicy(join(f.libraryRoot, "policy.sqlite"), f.libraryRoot), /outside/);
});

test("corruption of an already-open policy fails closed on the next HTTP read", async t => {
  const f = await fixture(t);
  await seed(f);
  assert.equal((await f.request("/decks/alpha/r1/")).status, 200);
  writeFileSync(f.policyPath, "corrupted policy bytes");
  for (const path of ["/", "/healthz", "/decks/alpha/r1/", "/api/v1/keys"]) {
    assert.equal((await f.request(path, { headers: { authorization: `Bearer ${f.managementToken}` } })).status, 503, path);
  }
});

test("only the gallery's own pages sign a visitor in or out, and a new key ends the old session", async t => {
  const f = await fixture(t);
  const { north, south } = await seed(f);
  const session = await f.login(north.secret, { returnTo: "/decks/beta/r1/" });
  assert.equal(session.headers.get("location"), "/decks/beta/r1/");
  assert.match(session.headers.get("set-cookie"), /^decks_session=ds_[\w-]{43}; Path=\/; HttpOnly; SameSite=Lax; Max-Age=43200, decks_visit=[0-9a-f]{12}; Path=\/; SameSite=Lax; Max-Age=43200$/);

  const content = { "content-type": "application/x-www-form-urlencoded", accept: "text/html" };
  const body = new URLSearchParams({ key: south.secret, return_to: "/collection" }).toString();
  for (const from of [{ origin: "https://evil.test" }, { origin: "null" }, {}, { origin: f.base, "sec-fetch-site": "cross-site" },
    { origin: f.base, "sec-fetch-site": "same-site" }, { origin: f.base, "sec-fetch-site": "none" }, { origin: f.base, "sec-fetch-site": "" }]) {
    for (const path of ["/login", "/logout"]) {
      const refused = await f.request(path, { method: "POST", cookie: session.cookie, headers: { ...content, ...from }, body });
      assert.equal(refused.status, 403, `${path} ${JSON.stringify(from)}`);
      assert.equal(refused.headers.get("set-cookie"), null);
      // Its script must know that loading this page again would send the form once more, from this site. Which visit it is
      // stays open: a browser sends no cookies with another site's form.
      assert.match(refused.text, /<html lang="en" data-brand="\w+" data-answer>/);
    }
  }
  assert.equal((await f.request("/collection", { cookie: session.cookie })).status, 200, "none of them touched the session");
  const refused = await f.request("/login", { method: "POST", cookie: `${session.cookie}; decks_visit=here`, headers: { ...content, origin: f.base }, body: "key=wrong" });
  assert.equal(refused.status, 401);
  assert.match(refused.text, /<html lang="en" data-brand="\w+" data-visit="here" data-answer>/);
  // A form sends its origin only while the page may say where it is.
  assert.equal((await f.request("/login")).headers.get("referrer-policy"), "same-origin");

  const switched = await f.login(south.secret, { cookie: session.cookie, returnTo: "/decks/beta/r1/" });
  // Of two cookies with one name the first counts, as it does in the page. One without a value isn't ours.
  const twice = await f.request("/collection", { cookie: `decks_visit1; ${session.cookie}; decks_visit=here; ${switched.cookie}; decks_visit=above`, headers: { accept: "text/html" } });
  assert.deepEqual([twice.status, /data-visit="(\w*)"/.exec(twice.text)[1]], [401, "here"]);
  const visit = result => /decks_visit=([\w-]+)/.exec(result.headers.get("set-cookie"))[1];
  assert.notEqual(switched.cookie, session.cookie);
  assert.notEqual(visit(switched), visit(session), "which is how the other tabs notice");
  assert.equal((await f.request("/collection", { cookie: session.cookie })).status, 401);
  assert.equal((await f.request("/decks/beta/r1/", { cookie: switched.cookie })).status, 403);
  titles((await f.request("/collection", { cookie: switched.cookie })).text, ["gamma"], ["beta"]);

  assert.equal((await f.request("/logout", { cookie: switched.cookie })).status, 405);
  const logout = () => f.request("/logout", { method: "POST", cookie: switched.cookie, headers: { ...content, origin: f.base } });
  const outs = [await logout(), await logout()];
  assert.notEqual(visit(outs[0]), visit(outs[1]), "a tab that missed what came between must see that something did");
  for (const result of outs) {
    assert.equal(result.status, 303, "signing out twice is signing out");
    assert.equal(result.headers.get("location"), "/?signed_out");
    assert.match(result.headers.get("set-cookie"), /^decks_session=;.*Max-Age=0, decks_visit=out-[0-9a-f]{12};/);
  }
  assert.equal((await f.request("/collection", { cookie: switched.cookie })).status, 401);
  assert.equal((await f.login(north.secret, { returnTo: "//evil.test" })).headers.get("location"), "/collection");
  // An address no deck can have is still only an address: the key counts and the page says there's nothing there.
  for (const id of ["my.deck", "-deck", "d".repeat(129)]) {
    const nowhere = await f.login(north.secret, { returnTo: `/decks/${id}/r1/deck.pdf` });
    assert.equal(nowhere.headers.get("location"), `/decks/${id}/r1/deck.pdf`);
    assert.equal((await f.request("/collection", { cookie: nowhere.cookie })).status, 200);
    const page = await f.request(`/decks/${id}/r1/deck.pdf`, { cookie: nowhere.cookie, headers: { accept: "text/html" } });
    assert.equal(page.status, 404);
    assert.match(page.text, /There&#39;s nothing at this address\.|There's nothing at this address\./);
    assert.equal((await f.request(`/decks/${id}/r1`)).status, 404);
  }
  // The page's own script asks for the way on instead of being sent there, so that nothing else on the network can pass for the answer.
  const script = (path, fields, cookie) => f.request(path, { method: "POST", cookie, headers: { ...content, origin: f.base, accept: "application/json" },
    body: new URLSearchParams(fields).toString() });
  const entered = await script("/login", { key: north.secret, return_to: "/decks/beta/r1/" });
  assert.equal(entered.status, 200);
  assert.deepEqual(JSON.parse(entered.text), { ok: true, data: { location: "/decks/beta/r1/" } });
  const cookie = entered.headers.get("set-cookie").split(";", 1)[0];
  assert.equal((await f.request("/collection", { cookie })).status, 200);
  const wrong = await script("/login", { key: "dv_wrong", return_to: "" });
  assert.equal(wrong.status, 401);
  assert.equal(JSON.parse(wrong.text).error.code, "key_refused");
  assert.match(JSON.parse(wrong.text).error.message, /^That key doesn't work\./);
  const left = await script("/logout", {}, cookie);
  assert.deepEqual([left.status, JSON.parse(left.text).data], [200, { location: "/?signed_out" }]);
  assert.match(left.headers.get("set-cookie"), /^decks_session=;.*Max-Age=0, decks_visit=out-[0-9a-f]{12};/);
  assert.equal((await f.request("/collection", { cookie })).status, 401);
  assert.equal((await f.request("/api/v1/keys", { headers: { authorization: `Bearer ${f.managementToken}`, origin: f.base } })).status, 401);
});

test("in production every cookie stays on HTTPS", async t => {
  const f = await fixture(t);
  const { north } = await seed(f);
  await f.stop();
  const origin = "https://decks.example";
  await f.start({ production: true, origin });
  const ask = (path, headers, body) => new Promise((resolve, reject) => {
    const request = httpRequest(f.base + path, { method: body ? "POST" : "GET", headers: { host: "decks.example", ...headers } },
      response => { response.resume(); response.on("end", () => resolve(response)); });
    request.on("error", reject);
    request.end(body);
  });
  const signed = await ask("/login", { origin, "content-type": "application/x-www-form-urlencoded" }, new URLSearchParams({ key: north.secret }).toString());
  assert.equal(signed.statusCode, 303);
  const [session, visit] = signed.headers["set-cookie"];
  assert.match(session, /^decks_session=ds_[\w-]{43}; Path=\/; HttpOnly; SameSite=Lax; Max-Age=43200; Secure$/);
  assert.match(visit, /; Secure$/);
  assert.equal((await ask("/collection", { cookie: session.split(";", 1)[0] })).statusCode, 200);
});

test("a visitor's browser gets a page and a way on where a program gets JSON", async t => {
  const f = await fixture(t);
  const { north, south } = await seed(f);
  const visit = (path, options = {}) => f.request(path, { ...options, headers: { accept: "text/html,*/*;q=0.8", ...options.headers } });
  const program = async (path, options) => JSON.parse((await f.request(path, options)).text).error.code;
  const { cookie } = await f.login(south.secret);

  // Somebody else's deck: their own key is named and another can be typed, on the deck's page as on its files.
  for (const path of ["/decks/beta/r1/", "/decks/beta/r1/deck.pdf"]) {
    const refused = await visit(path, { cookie });
    assert.equal(refused.status, 403);
    assert.match(refused.text, new RegExp(`but not this deck\\..*name="return_to" value="${path}"`, "s"));
    assert.doesNotMatch(refused.text, /Title-beta/);
    assert.equal(await program(path, { cookie }), "forbidden");
  }
  const member = await f.login(north.secret, { returnTo: "/decks/beta/r1/" });
  assert.equal(member.headers.get("location"), "/decks/beta/r1/");

  // The key page passes on whoever can already read what they ask for, and nobody else.
  const asks = async (target, reader) => {
    const answer = await visit(`/login?return_to=${encodeURIComponent(target)}`, { cookie: reader });
    return answer.status === 303 ? answer.headers.get("location") : answer.status;
  };
  for (const target of ["/decks/beta/r1/", "/collection"]) {
    assert.equal(await asks(target, member.cookie), target);
    assert.equal(await asks(target), 200, target);
  }
  // A lost last slash comes back, any letter travels, and an address where nothing is explains itself.
  for (const [target, address] of [["/decks/beta/r1", "/decks/beta/r1/"], ["/decks/beta/r1/café€.png", "/decks/beta/r1/caf%C3%A9%E2%82%AC.png"],
    ["/decks/beta/r1/%2e%2e/%2e%2e/collection", "/decks/beta/r1/%252e%252e/%252e%252e/collection"]]) {
    assert.equal(await asks(target, member.cookie), address);
    assert.equal((await f.login(north.secret, { returnTo: target })).headers.get("location"), address);
    if (target !== "/decks/beta/r1") assert.equal((await visit(address, { cookie: member.cookie })).status, 404);
  }
  assert.equal(await asks("/decks/beta/r1/", cookie), 200, "the key of another collection");
  for (const target of ["", "/decks/beta/r2/", "/decks/unknown/r1/", "https://evil.invalid/", "//evil.invalid/decks/beta/r1/"]) assert.equal(await asks(target, member.cookie), 200, target);

  for (const path of ["/nowhere", "/decks/beta/gone/", "/decks/beta", "/decks/"]) {
    const missing = await visit(path, { cookie });
    assert.equal(missing.status, 404, path);
    assert.match(missing.text, /There&#39;s nothing at this address\..*href="\/collection"/s, path);
    assert.equal(await program(path, { cookie }), "not_found", path);
  }
  for (const path of ["/api/v1/keys", "/ui/none.css"]) assert.ok(JSON.parse((await visit(path)).text).error, path);

  // A dropped last slash is put back, whoever asks, and says nothing about the deck.
  for (const path of ["/decks/beta/r1", "/decks/unknown/r9"]) {
    const bare = await visit(`${path}?return_to=%2F`);
    assert.equal(bare.status, 308);
    assert.equal(bare.headers.get("location"), `${path}/?return_to=%2F`);
  }

  // A key copied with the spaces and line breaks of the message around it.
  const wrapped = ` \t${south.secret.slice(0, 20)}\r\n ${south.secret.slice(20)}\u00a0\u200b\n`;
  assert.equal((await f.login(wrapped)).status, 303);
});

test("only an implicit login opens the sole assigned deck; explicit destinations and collection remain navigable", async t => {
  const f = await fixture(t);
  const { north, south } = await seed(f);
  const empty = (await f.api("keys", { label: "Empty", scope: "collection" })).json.data;
  await f.api("decks/alpha/public", { public: false });
  const gallery = await f.request("/");
  assert.match(gallery.text, /No public decks yet/);
  const links = Array.from(gallery.text.matchAll(/href="(\/login[^"]*)"/g), match => match[1]);
  assert.equal(links.length, 2);
  async function implicitLogin(key, link) {
    const form = await f.request(link);
    const target = /name="return_to" value="([^"]*)"/.exec(form.text)?.[1];
    assert.equal(target, "", "the form must preserve an absent destination, not materialize /collection");
    const result = await f.login(key, { returnTo: target });
    assert.equal(result.status, 303);
    return result;
  }
  const single = await implicitLogin(south.secret, links[1]);
  assert.equal(single.headers.get("location"), "/decks/gamma/r1/");
  titles((await f.request(single.headers.get("location"), { cookie: single.cookie })).text, ["gamma"], ["alpha", "beta"]);
  assert.equal((await implicitLogin(empty.secret, links[0])).headers.get("location"), "/collection");
  assert.equal((await implicitLogin(north.secret, links[1])).headers.get("location"), "/collection");
  for (const target of ["/collection", "/", "/decks/gamma/r1/"]) {
    const explicit = await f.login(south.secret, { returnTo: target });
    assert.equal(explicit.status, 303);
    assert.equal(explicit.headers.get("location"), target);
  }
  const collection = await f.request("/collection", { cookie: single.cookie });
  assert.equal(collection.status, 200);
  assert.equal(collection.headers.get("location"), null);
  assert.match(collection.text, /action="\/logout"/);
  assert.match(collection.text, /href="\/login(?:\?[^"]*)?">Change key<\/a>/);
});

test("tries at a key are limited, whatever a proxy header claims, and the way back stays open", async t => {
  const f = await fixture(t, { loginLimit: 3 });
  const { north } = await seed(f);
  const attempt = (key, forwarded, accept = "text/html") => f.request("/login", { method: "POST", headers: { origin: f.base, "content-type": "application/x-www-form-urlencoded",
    "x-forwarded-for": forwarded, accept }, body: new URLSearchParams({ key, return_to: "/decks/beta/r1/" }).toString() });
  for (const address of ["1.1.1.1", "2.2.2.2", "3.3.3.3"]) assert.equal((await attempt("wrong", address)).status, 401);
  const limited = await attempt(north.secret, "4.4.4.4");
  assert.equal(limited.status, 429);
  assert.equal(limited.headers.get("retry-after"), "60");
  assert.equal(limited.headers.get("set-cookie"), null);
  assert.match(limited.text, /name="return_to" value="\/decks\/beta\/r1\/".*Many people are signing in right now\./s);
  assert.equal(JSON.parse((await attempt(north.secret, "5.5.5.5", "application/json")).text).error.code, "busy", "it says nothing about the key");
  // Reading a key form is free: it leaves nothing behind, here or in the visitor's browser.
  for (const path of ["/login", "/collection", "/decks/beta/r1/", "/login"]) {
    const form = await f.request(path);
    assert.equal(form.status, path === "/login" ? 200 : 401);
    assert.equal(form.headers.get("set-cookie"), null);
  }
});

test("bounded bodies and raw traversal are refused", async t => {
  const f = await fixture(t);
  const tooLarge = await f.request("/api/v1/keys", { method: "POST", headers: { authorization: `Bearer ${f.managementToken}`, "content-type": "application/json" }, body: JSON.stringify({ label: "x".repeat(17000), scope: "collection" }) });
  assert.equal(tooLarge.status, 413);
  for (const path of ["/decks/a/r/%2e%2e/secret", "/decks/a/r/%5c..%5csecret", "/%00", "/%zz"]) {
    const status = await new Promise((resolve, reject) => {
      const request = httpRequest(f.base, { path }, response => { response.resume(); response.on("end", () => resolve(response.statusCode)); });
      request.on("error", reject); request.end();
    });
    assert.equal(status, 403, path);
  }
});

test("artifact allowlist and realpath containment deny loose files and symlink escapes", async t => {
  const f = await fixture(t);
  const { directory, manifest } = writeRelease(f.libraryRoot, "alpha");
  writeFileSync(join(f.directory, "outside.css"), "outside-sensitive");
  assert.equal((await f.api("decks/alpha/publish", { release_id: "r1" })).status, 200);
  await f.api("decks/alpha/public", { public: true });
  // Loose files added after admission still cannot enter the audience allowlist.
  writeFileSync(join(directory, "secret.txt"), "never serve this");
  assert.equal((await f.request("/decks/alpha/r1/secret.txt")).status, 404);
  assert.equal((await f.request("/decks/alpha/r1/assets/not-listed.css")).status, 404);
  unlinkSync(join(directory, "assets", "deck.css"));
  symlinkSync(join(f.directory, "outside.css"), join(directory, "assets", "deck.css"));
  assert.equal((await f.request("/decks/alpha/r1/assets/deck.css")).status, 404);
  assert.equal((await f.api("decks/alpha/publish", { release_id: "r1" })).status, 409);
  const traversal = { ...manifest, artifacts: [...manifest.artifacts, { path: "../outside.css", sha256: "0".repeat(64), bytes: 1 }] };
  writeFileSync(join(directory, "deck-manifest.json"), JSON.stringify(traversal));
  assert.equal((await f.request("/decks/alpha/r1/")).status, 409);
});

test("same-size artifact tampering is denied before bytes are served", async t => {
  const f = await fixture(t);
  const { directory } = writeRelease(f.libraryRoot, "alpha");
  await f.api("decks/alpha/publish", { release_id: "r1" });
  await f.api("decks/alpha/public", { public: true });
  const original = readFileSync(join(directory, "deck.html"));
  const changed = Buffer.from(original);
  changed[changed.length - 1] ^= 1;
  writeFileSync(join(directory, "deck.html"), changed);
  const denied = await f.request("/decks/alpha/r1/");
  assert.equal(denied.status, 503);
  assert.doesNotMatch(denied.text, /Title-alpha/);
});

test("production requires an exact HTTPS origin and trusts no forwarded one", async t => {
  const f = await fixture(t, { production: true, origin: "https://decks.example" });
  assert.equal((await f.request("/login", { headers: { "x-forwarded-host": "decks.example" } })).status, 403);
  const config = { libraryRoot: f.libraryRoot, policyPath: f.policyPath, managementToken: f.managementToken, production: true };
  assert.throws(() => createGateway(config), /DECKS_ORIGIN/);
  assert.throws(() => createGateway({ ...config, origin: "http://decks.example" }), /HTTPS/);
  assert.throws(() => createGateway({ ...config, origin: "https://decks.example/extra" }), /exact origin/);
});

test("one key's sessions never crowd out another's: past its share, its oldest goes", async t => {
  const f = await fixture(t);
  const { north, south } = await seed(f);
  let now = Date.now();
  const store = new PolicyStore(f.policyPath, f.libraryRoot, { now: () => now });
  t.after(() => store.close());
  const other = store.createSession(south.key_id);
  const sessions = store.transaction(() => Array.from({ length: 1001 }, () => { now += 1; return store.createSession(north.key_id); }));
  assert.equal(store.session(sessions[0]), null);
  for (const kept of [sessions[1], sessions[1000], other]) assert.ok(store.session(kept));
});

test("expired sessions fail on the next request", async t => {
  let now = 1000000;
  const f = await fixture(t, { now: () => now });
  const { north } = await seed(f);
  const session = await f.login(north.secret);
  now += 13 * 60 * 60 * 1000;
  assert.equal((await f.request("/decks/beta/r1/", { cookie: session.cookie })).status, 401);
  const store = new PolicyStore(f.policyPath, f.libraryRoot, { now: () => now });
  assert.equal(store.session(session.cookie.split("=")[1]), null);
  store.close();
});
