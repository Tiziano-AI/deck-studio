#!/usr/bin/env node
import { createReadStream, readFileSync, realpathSync, statSync } from "node:fs";
import { createServer } from "node:http";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { randomBytes, timingSafeEqual } from "node:crypto";
import { ArtifactLibrary } from "./library.mjs";
import { artifactPath, DECK_CSP, presentationBase } from "../../../skills/deck-studio/scripts/delivery_profile.mjs";
import { invokedDirectly, requireSupportedNode } from "./node-floor.mjs";
import { GatewayError, PolicyStore, verifier } from "./policy.mjs";
import { renderFile, renderGallery, renderLogin, renderProblem } from "./gallery.mjs";
import { renderViewer } from "./viewer.mjs";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const COOKIE_NAME = "decks_session";
const MAX_BODY_BYTES = 16384;
const GALLERY_CSP = "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; font-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'";

function equal(left, right) {
  return typeof left === "string" && typeof right === "string" && timingSafeEqual(Buffer.from(verifier(left)), Buffer.from(verifier(right)));
}

/** Of two cookies with one name the first counts, here as in src/session.mjs: a browser sends them in the order in which
    `document.cookie` lists them. */
function cookies(request) {
  const sent = new Map();
  for (const part of (request.headers.cookie ?? "").split(";")) {
    const separator = part.indexOf("=");
    const name = part.slice(0, Math.max(0, separator)).trim();
    if (name && !sent.has(name)) sent.set(name, part.slice(separator + 1).trim());
  }
  return sent;
}

function cookie(value, production, clear = false) {
  return [`${COOKIE_NAME}=${value}`, "Path=/", "HttpOnly", "SameSite=Lax", `Max-Age=${clear ? 0 : 43200}`, ...(production ? ["Secure"] : [])].join("; ");
}

/** Read by src/session.mjs: open tabs notice a sign-in or sign-out by a changed value, so no two may share one. It grants nothing. */
function visitCookie(value, production) {
  return [`decks_visit=${value}`, "Path=/", "SameSite=Lax", "Max-Age=43200", ...(production ? ["Secure"] : [])].join("; ");
}

/** Where a sign-in may lead: the public page, the collection, a deck or a file of one. Anything else is no destination. */
function returnPath(path) {
  if (typeof path !== "string" || path.length > 1500 || path.includes("?") || path.includes("#") || path.includes("\\") || /[\x00-\x20\x7f]/.test(path)) return "";
  if (path === "/" || path === "/collection") return path;
  if (/^\/decks\/[^/]+\/[^/]+$/.test(path)) path += "/";
  const normalized = path.endsWith("/") ? path.slice(0, -1) : path;
  return normalized.startsWith("/decks/") && artifactPath(normalized.slice(1)) ? path : "";
}

async function body(request, type) {
  if ((request.headers["content-type"] ?? "").split(";", 1)[0].trim() !== type) {
    throw new GatewayError("unsupported_media_type", `Content-Type must be ${type}.`, 415);
  }
  if (Number(request.headers["content-length"] ?? 0) > MAX_BODY_BYTES) throw new GatewayError("body_too_large", "Request body exceeds the supported size.", 413);
  const chunks = [];
  let size = 0;
  for await (const chunk of request) {
    size += chunk.length;
    if (size > MAX_BODY_BYTES) throw new GatewayError("body_too_large", "Request body exceeds the supported size.", 413);
    chunks.push(chunk);
  }
  const text = Buffer.concat(chunks).toString("utf8");
  try {
    if (type === "application/json") {
      const parsed = JSON.parse(text);
      if (!parsed || Array.isArray(parsed) || typeof parsed !== "object") throw new Error("object required");
      return parsed;
    }
    const values = new URLSearchParams(text);
    if ([...values.keys()].some(key => values.getAll(key).length > 1)) throw new Error("duplicate fields");
    return Object.fromEntries(values);
  } catch {
    throw new GatewayError("invalid_input", "Request body must be a valid object with unique fields.");
  }
}

class RateLimit {
  constructor(now, maximum, capacity = 1024) { this.now = now; this.maximum = maximum; this.capacity = capacity; this.entries = new Map(); }
  admit(id) {
    const now = this.now();
    for (const [key, entry] of this.entries) if (entry.until <= now) this.entries.delete(key);
    let entry = this.entries.get(id);
    if (!entry) {
      if (this.entries.size >= this.capacity) throw new GatewayError("rate_limited", "Request capacity reached; retry after the rate-limit window.", 429);
      entry = { count: 0, until: now + 60000 };
      this.entries.set(id, entry);
    }
    if (++entry.count > this.maximum) throw new GatewayError("rate_limited", "Too many requests; retry after the rate-limit window.", 429);
  }
}

function send(response, status, value, headers = {}) {
  response.writeHead(status, { "content-type": "application/json; charset=utf-8", ...headers });
  response.end(JSON.stringify(value));
}

function html(response, status, value) {
  response.writeHead(status, { "content-type": "text/html; charset=utf-8", "content-security-policy": GALLERY_CSP });
  response.end(value);
}

function stream(response, file, head = false, headers = {}) {
  response.writeHead(200, { "content-type": file.contentType, "content-length": file.size,
    ...(file.disposition ? { "content-disposition": file.disposition } : {}), ...headers });
  const source = createReadStream(null, { fd: file.fd, autoClose: true });
  source.on("error", () => response.destroy());
  if (head) { source.destroy(); response.end(); }
  else source.pipe(response);
}

function routePath(rawTarget) {
  if (!rawTarget.startsWith("/") || rawTarget.startsWith("//")) throw new GatewayError("forbidden", "Invalid request target.", 403);
  let decoded;
  try { decoded = decodeURIComponent(rawTarget.split("?", 1)[0]); }
  catch { throw new GatewayError("forbidden", "Invalid path encoding.", 403); }
  if (decoded.includes("\\") || /[\x00-\x1f\x7f]/.test(decoded) || decoded.split("/").some(part => part === "." || part === "..")) {
    throw new GatewayError("forbidden", "Invalid request path.", 403);
  }
  return decoded;
}

// What a visitor reads when a page can't be shown. Programs, and /api/, get JSON.
const PROBLEMS = {
  403: ["This page can't be opened.", "Go back, reload the page and try again."],
  404: ["There's nothing at this address.", "Check that you have the whole link. If you do, the deck may have been replaced or taken down: ask the person who shared it."],
  503: ["This page is temporarily unavailable.", "Try again in a few minutes."],
};

// A deck, one of its releases, and what somebody asks for in it
const DECK_ROUTE = /^\/decks\/([A-Za-z0-9][A-Za-z0-9_-]{0,127})\/([A-Za-z0-9][A-Za-z0-9_-]{0,127})\/(.*)$/;

function readsPages(request) {
  return (request.headers.accept ?? "").includes("text/html") && !/^\/(?:api|ui)\//.test(request.url ?? "");
}

function keysOf(input, allowed) {
  if (Object.keys(input).some(key => !allowed.includes(key))) throw new GatewayError("invalid_input", `Accepted fields: ${allowed.join(", ") || "none"}.`);
  return input;
}

/** One instance owns one SQLite store. Artifacts never imply access policy. */
export function createGateway({ libraryRoot, policyPath, managementToken, origin, production = false, site = {}, now = () => Date.now(), loginLimit = 150, admissionPython, admissionTimeoutMs } = {}) {
  if (typeof managementToken !== "string" || managementToken.length < 32 || /[\s\x00-\x1f]/.test(managementToken) || managementToken.startsWith("dv_")) {
    throw new GatewayError("configuration", "A separate DECKS_MANAGEMENT_TOKEN of at least 32 non-whitespace characters is required.", 503);
  }
  if (origin) {
    const parsed = new URL(origin);
    if (origin !== parsed.origin || !["http:", "https:"].includes(parsed.protocol) || parsed.username || parsed.password || (production && parsed.protocol !== "https:")) {
      throw new GatewayError("configuration", "DECKS_ORIGIN must be an exact origin, HTTPS in production.", 503);
    }
  } else if (production) throw new GatewayError("configuration", "DECKS_ORIGIN is required in production.", 503);

  const library = new ArtifactLibrary(libraryRoot, { admissionPython, admissionTimeoutMs });
  const policy = new PolicyStore(policyPath, library.root, { now });
  const loginRate = new RateLimit(now, loginLimit);
  const managementRate = new RateLimit(now, 300);
  const publishing = new Set();
  const siteInfo = { title: site.title || "Decks", brand: site.brand || "decks" };
  const server = createServer((request, response) => {
    response.setHeader("cache-control", "no-store");
    response.setHeader("x-content-type-options", "nosniff");
    response.setHeader("referrer-policy", "same-origin");
    response.setHeader("x-frame-options", "SAMEORIGIN");
    if (production) response.setHeader("strict-transport-security", "max-age=31536000");
    handle(request, response).catch(error => {
      if (response.headersSent) { response.destroy(); return; }
      const known = error instanceof GatewayError;
      const status = known ? error.status : 503;
      if (status === 429) response.setHeader("retry-after", "60");
      // No request targets, credential bodies, SQL errors or raw secrets enter logs/results.
      if (readsPages(request)) {
        const [title, text] = PROBLEMS[status] ?? ["That didn't work.", "Go back and try again."];
        let reader = { ...madeFor(request), site: siteInfo };
        try { policy.assertAvailable(); reader = readerOf(viewer(request)); } catch { /* Without a policy there is no session to show. */ }
        html(response, status, renderProblem({ ...reader, title, text })); return;
      }
      send(response, status, { ok: false, error: { code: known ? error.code : "unavailable", message: known ? error.message : "Gateway dependency unavailable; no access granted." } });
    });
  });
  server.requestTimeout = 15000;
  server.headersTimeout = 10000;
  server.maxHeadersCount = 60;
  server.on("close", () => { library.close(); policy.close(); });

  function actualOrigin() { return origin ?? `http://127.0.0.1:${server.address().port}`; }
  function management(request) {
    const authorization = request.headers.authorization;
    return typeof authorization === "string" && authorization.startsWith("Bearer ") && equal(authorization.slice(7), managementToken);
  }
  function viewer(request) {
    const value = cookies(request).get(COOKIE_NAME);
    return { value, session: policy.session(value), ...madeFor(request) };
  }
  /** What keeps other sites from signing a visitor in or out: every browser names the page a form was sent from. */
  function isOurForm(request) {
    return request.headers.origin === actualOrigin() && [undefined, "same-origin"].includes(request.headers["sec-fetch-site"]);
  }
  function sameOrigin(request) {
    if (!isOurForm(request)) throw new GatewayError("forbidden", "A same-origin browser submission is required.", 403);
  }
  /** The visit a page is made for, and whether it answers a form: to load such a page again is to send the form again,
      and with this site as its sender, whoever sent it first. With another site's form no browser says which visit it is. */
  function madeFor(request) {
    const answer = !["GET", "HEAD"].includes(request.method);
    return { answer, visit: answer && !isOurForm(request) ? undefined : cookies(request).get("decks_visit") ?? "" };
  }
  function readerOf({ session, visit, answer }) {
    return { authenticated: Boolean(session), label: session?.label ?? "", visit, answer, site: siteInfo };
  }
  /** Sends a visitor on after a sign-in or sign-out: a page's own script gets the address, a plain form the page. */
  function sendOn(request, response, location, cookies) {
    if (request.headers.accept === "application/json") { send(response, 200, { ok: true, data: { location } }, { "set-cookie": cookies }); return; }
    response.writeHead(303, { location, "set-cookie": cookies }); response.end();
  }
  function refuseKey(request, response, status, target, message) {
    if (request.headers.accept === "application/json") send(response, status, { ok: false, error: { code: status === 401 ? "key_refused" : "busy", message } });
    else loginForm(request, response, status, target, { error: message });
  }
  function loginForm(request, response, status, target, { error = "", refused = false } = {}) {
    html(response, status, renderLogin({ ...readerOf(viewer(request)), error, refused, returnTo: returnPath(target) }));
  }

  /** Whether this session already opens what someone is asking for: their collection, or a deck's page or file. */
  function opens(target, session) {
    if (!session || target === "/collection") return Boolean(session && target);
    const [, deckId, releaseId] = DECK_ROUTE.exec(target) ?? [];
    const deck = deckId ? policy.deck(deckId) : null;
    return deck !== null && deck.release_id === releaseId && policy.canRead(deck, session);
  }
  /** A page says that a file is ready before fetching it. Without the file, its own address tells what is wrong. */
  function isFile(target) {
    const [, deckId, releaseId, file] = DECK_ROUTE.exec(target) ?? [];
    try { return ["deck.pdf", "deck.pptx"].includes(file) && library.release(deckId, releaseId).artifacts.has(file); } catch { return false; }
  }

  async function publish(request, deckId) {
    // Reserve the deck before reading the body. A lost connection does not
    // mean an earlier request has finished (or failed) its admission.
    if (publishing.has(deckId)) {
      throw new GatewayError("publish_in_progress", "Another publish for this deck is still running. Wait, check decks access, then retry only if needed.", 409);
    }
    publishing.add(deckId);
    try {
      const input = keysOf(await body(request, "application/json"), ["release_id"]);
      const admitted = await library.verifyForPublication(deckId, input.release_id);
      library.recheckPublication(admitted);
      return policy.transaction(() => policy.publish(deckId, input.release_id));
    } finally {
      publishing.delete(deckId);
    }
  }

  async function api(request, response, pathname) {
    // Management is a non-browser bearer surface. Viewing cookies never grant it.
    if (!management(request) || request.headers.origin) throw new GatewayError("unauthorized", "A management bearer credential is required outside the browser viewer.", 401);
    managementRate.admit(request.socket.remoteAddress ?? "unknown");
    if (request.method === "GET") {
      const routes = new Map([
        ["/api/v1/keys", () => ({ keys: policy.listKeys(), complete: true })],
        ["/api/v1/decks", () => ({ decks: policy.decks(), complete: true })],
        ["/api/v1/releases", () => library.listReleases()],
      ]);
      if (routes.has(pathname)) { send(response, 200, { ok: true, data: routes.get(pathname)() }); return; }
      const match = /^\/api\/v1\/decks\/([^/]+)\/access$/.exec(pathname);
      if (match) { send(response, 200, { ok: true, data: policy.effective(match[1]) }); return; }
    }
    if (request.method !== "POST") throw new GatewayError("not_found", "Management operation not found.", 404);
    const selection = /^\/api\/v1\/decks\/([^/]+)\/publish$/.exec(pathname);
    if (selection) {
      send(response, 200, { ok: true, data: await publish(request, selection[1]) });
      return;
    }
    const input = await body(request, "application/json");
    let result;
    if (pathname === "/api/v1/keys") {
      keysOf(input, ["label", "scope"]);
      result = policy.transaction(() => policy.issueKey(input.label, input.scope));
    } else {
      const key = /^\/api\/v1\/keys\/([^/]+)\/(rotate|revoke)$/.exec(pathname);
      const deck = /^\/api\/v1\/decks\/([^/]+)\/(public|grant|revoke)$/.exec(pathname);
      if (key) {
        keysOf(input, []);
        result = policy.transaction(() => key[2] === "rotate" ? policy.rotateKey(key[1]) : policy.revokeKey(key[1]));
      } else if (deck) {
        const [ , deckId, action ] = deck;
        keysOf(input, action === "public" ? ["public"] : ["key_id"]);
        result = policy.transaction(() => {
          if (action === "public") return policy.setPublic(deckId, input.public);
          return policy.assign(deckId, input.key_id, action === "grant");
        });
      } else throw new GatewayError("not_found", "Management operation not found.", 404);
    }
    send(response, 200, { ok: true, data: result });
  }

  function reportUnavailable(deck, error) {
    console.error(JSON.stringify({ event: "selected_release_unavailable", deck_id: deck.deck_id,
      release_id: deck.release_id, code: error instanceof GatewayError ? error.code : "unavailable" }));
  }

  async function handle(request, response) {
    const pathname = routePath(request.url ?? "/");
    policy.assertAvailable();
    if (pathname === "/healthz" && ["GET", "HEAD"].includes(request.method)) {
      send(response, 200, { ok: true }); return;
    }
    if (request.headers.host !== new URL(actualOrigin()).host) throw new GatewayError("forbidden", "Unexpected request host.", 403);
    if (pathname.startsWith("/api/")) { await api(request, response, pathname); return; }
    if (pathname === "/login") {
      if (request.method === "GET") {
        const query = new URL(request.url, actualOrigin()).searchParams;
        const target = returnPath(query.get("return_to"));
        const state = viewer(request);
        if (!opens(target, state.session)) { loginForm(request, response, 200, target); return; }
        if (isFile(target)) { html(response, 200, renderFile({ ...readerOf(state), href: target })); return; }
        // Another tab has entered the key meanwhile.
        response.writeHead(303, { location: encodeURI(target) }); response.end(); return;
      }
      if (request.method === "POST") {
        sameOrigin(request);
        const input = await body(request, "application/x-www-form-urlencoded");
        let key;
        let value;
        try {
          // The connection address is authoritative; arbitrary forwarded headers are not. Behind a proxy
          // every visitor shares it, and a roomful opens a link at once.
          loginRate.admit(request.socket.remoteAddress ?? "unknown");
          // Copied from a message, a key brings spaces and line breaks with it.
          key = policy.authenticate(input.key?.replace(/[\s\u200b-\u200d\u2060]+/g, ""));
          if (key) value = policy.transaction(() => { policy.deleteSession(viewer(request).value); return policy.createSession(key.key_id); });
        } catch (error) {
          if (error.status !== 429) throw error;
          response.setHeader("retry-after", "60");
          refuseKey(request, response, 429, input.return_to, "Many people are signing in right now. Wait a minute, then enter your key once more."); return;
        }
        if (!key) {
          refuseKey(request, response, 401, input.return_to, "That key doesn't work. Check that you copied all of it, or ask the person who sent it for the current one."); return;
        }
        let target = returnPath(input.return_to);
        if (!target) {
          const decks = policy.collection(key);
          target = decks.length === 1 ? presentationBase(decks[0].deck_id, decks[0].release_id) : "/collection";
        }
        const location = isFile(target) && opens(target, key) ? `/login?return_to=${encodeURIComponent(target)}` : encodeURI(target);
        sendOn(request, response, location, [cookie(value, production), visitCookie(randomBytes(6).toString("hex"), production)]); return;
      }
      throw new GatewayError("method_not_allowed", "Use GET or POST for login.", 405);
    }
    if (pathname === "/logout") {
      if (request.method !== "POST") throw new GatewayError("method_not_allowed", "Logout requires POST.", 405);
      sameOrigin(request);
      policy.deleteSession(viewer(request).value);
      sendOn(request, response, "/?signed_out", [cookie("", production, true), visitCookie(`out-${randomBytes(6).toString("hex")}`, production)]); return;
    }
    if (!["GET", "HEAD"].includes(request.method)) throw new GatewayError("method_not_allowed", "This route is read-only.", 405);
    if (pathname === "/favicon.ico") { response.writeHead(204); response.end(); return; }
    if (pathname.startsWith("/ui/")) {
      const mapping = new Map([["/ui/gallery.css", ["src/gallery.css", "text/css; charset=utf-8"]], ["/ui/gallery-client.mjs", ["src/gallery-client.mjs", "text/javascript; charset=utf-8"]],
        ["/ui/session.mjs", ["src/session.mjs", "text/javascript; charset=utf-8"]],
        ["/ui/viewer.css", ["src/viewer.css", "text/css; charset=utf-8"]], ["/ui/viewer-client.mjs", ["src/viewer-client.mjs", "text/javascript; charset=utf-8"]]]);
      let file = mapping.get(pathname);
      if (!file && /^\/ui\/fonts\/[A-Za-z0-9_-]+\.woff2$/.test(pathname)) file = [pathname.slice(1), "font/woff2"];
      if (!file) throw new GatewayError("not_found", "UI resource not found.", 404);
      const absolute = realpathSync(resolve(ROOT, file[0]));
      if (absolute !== resolve(ROOT, file[0])) throw new GatewayError("not_found", "UI resource not found.", 404);
      response.writeHead(200, { "content-type": file[1], "content-length": statSync(absolute).size });
      if (request.method === "HEAD") response.end();
      else response.end(readFileSync(absolute));
      return;
    }
    const state = viewer(request);
    const reader = readerOf(state);
    if (pathname === "/" || pathname === "/collection") {
      if (pathname === "/collection" && !state.session) { loginForm(request, response, 401, "/collection"); return; }
      const allowed = pathname === "/" ? policy.decks().filter(deck => deck.is_public) : policy.collection(state.session);
      const decks = [];
      for (const deck of allowed) {
        try { decks.push(library.audience(deck)); }
        catch (error) { reportUnavailable(deck, error); }
      }
      html(response, 200, renderGallery({ ...reader, decks, unavailable: decks.length !== allowed.length,
        collection: pathname === "/collection" ? state.session.label : null,
        signedOut: !reader.authenticated && new URL(request.url, actualOrigin()).searchParams.has("signed_out") }));
      return;
    }
    if (pathname.startsWith("/decks/")) {
      const match = DECK_ROUTE.exec(pathname);
      // Mail programs and people drop the last slash.
      if (!match && DECK_ROUTE.test(`${pathname}/`)) { response.writeHead(308, { location: `${pathname}/${new URL(request.url, actualOrigin()).search}` }); response.end(); return; }
      if (!match) throw new GatewayError("not_found", "Deck resource not found.", 404);
      const [ , deckId, releaseId, leaf ] = match;
      const path = leaf || "deck.html";
      if (management(request) && !request.headers.origin) {
        stream(response, library.openArtifact(deckId, releaseId, path, true), request.method === "HEAD"); return;
      }
      const deck = policy.deck(deckId);
      // Hidden releases and backstage paths reveal no metadata, even to an owner viewer.
      if (!deck || deck.release_id !== releaseId || !artifactPath(path) || path === "deck-manifest.json" || path.split("/")[0] === "proof") {
        throw new GatewayError("not_found", "Deck resource not found.", 404);
      }
      if (!policy.canRead(deck, state.session)) {
        if (!reader.authenticated) { loginForm(request, response, 401, pathname); return; }
        if (readsPages(request)) { loginForm(request, response, 403, pathname, { refused: true }); return; }
        throw new GatewayError("forbidden", "This key does not grant access to that deck.", 403);
      }
      if (!leaf) {
        // Preserve root-route byte integrity before exposing a title or viewer.
        let entry;
        try {
          entry = library.audience(deck, { viewing: true });
        } catch (error) {
          reportUnavailable(deck, error);
          html(response, error instanceof GatewayError ? error.status : 503, renderProblem({ ...reader, title: "This deck is temporarily unavailable.",
            text: "Try again later or contact the person who shared it." }));
          return;
        }
        const query = new URL(request.url, actualOrigin()).searchParams;
        const page = renderViewer({ deck: entry, isPublic: deck.is_public, ...reader,
          returnTo: query.get("return_to") });
        html(response, 200, request.method === "HEAD" ? "" : page); return;
      }
      stream(response, library.openArtifact(deckId, releaseId, path), request.method === "HEAD", { "content-security-policy": DECK_CSP }); return;
    }
    throw new GatewayError("not_found", "Resource not found.", 404);
  }
  return server;
}

if (invokedDirectly(import.meta.url)) {
  try {
    requireSupportedNode();
    const port = Number(process.env.PORT ?? "3000");
    if (!Number.isInteger(port) || port < 1 || port > 65535) throw new GatewayError("configuration", "PORT must be a valid TCP port.", 503);
    const production = process.env.NODE_ENV === "production";
    const server = createGateway({ libraryRoot: process.env.DECKS_LIBRARY_ROOT, policyPath: process.env.DECKS_POLICY_PATH,
      managementToken: process.env.DECKS_MANAGEMENT_TOKEN, origin: process.env.DECKS_ORIGIN, production, admissionPython: process.env.DECKS_ADMISSION_PYTHON,
      site: { title: process.env.DECKS_SITE_TITLE, brand: process.env.DECKS_SITE_BRAND } });
    server.listen(port, process.env.HOST ?? (production ? "0.0.0.0" : "127.0.0.1"), () => console.log("Decks gateway listening."));
    for (const signal of ["SIGINT", "SIGTERM"]) process.once(signal, () => server.close(() => process.exit(0)));
  } catch (error) {
    console.error(JSON.stringify({ ok: false, error: { code: error.code ?? "startup_failed", message: error instanceof GatewayError ? error.message : "Gateway startup failed; configuration and policy must be checked." } }));
    process.exitCode = 1;
  }
}
