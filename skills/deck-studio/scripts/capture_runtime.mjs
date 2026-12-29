// Shared QA/PDF capture: the same resources, final frames and failure rules.
import { createServer } from "node:http";
import { lstat, stat } from "node:fs/promises";
import { basename, dirname, join } from "node:path";
import { launchBrowser } from "./browser_runtime.mjs";
import { sourceCapture } from "./proof_identity.mjs";
import { audienceArtifact, DECK_CSP, presentationBase, presentationType } from "./delivery_profile.mjs";

export const DESKTOP = { width: 1920, height: 1080 };

export async function createStaticServer(root, htmlName, capture) {
  if (basename(htmlName) !== htmlName || !/\.html?$/i.test(htmlName)) throw new Error("expected_html_file");
  const base = presentationBase("qa", "candidate");
  const server = createServer(async (request, response) => {
    try {
      const pathname = decodeURIComponent(new URL(request.url ?? "/", "http://localhost").pathname);
      if (!["GET", "HEAD"].includes(request.method)) return response.writeHead(405).end();
      if (!pathname.startsWith(base)) return response.writeHead(404).end();
      const leaf = pathname.slice(base.length) || "deck.html";
      if (!audienceArtifact(leaf)) return response.writeHead(404).end();
      const source = leaf === "deck.html" ? htmlName : leaf;
      // The audience gateway refuses symlinks, including in parent segments.
      let file = root;
      for (const part of source.split("/")) {
        file = join(file, part);
        if ((await lstat(file)).isSymbolicLink()) return response.writeHead(404).end();
      }
      const bytes = await capture.read(file);
      response.writeHead(200, { "content-type": presentationType(leaf), "content-security-policy": DECK_CSP });
      response.end(request.method === "HEAD" ? undefined : bytes);
    } catch {
      response.writeHead(404).end("not found");
    }
  });
  await new Promise((resolveListen, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolveListen);
  });
  return { server, url: `http://127.0.0.1:${server.address().port}${base}` };
}

// Attach before navigation. Browser favicon discovery is not a deck resource.
export function observeErrors(page) {
  const errors = new Set();
  const favicon = url => url && URL.parse(url)?.pathname === "/favicon.ico";
  // Install in every document before scripts. Keep only directive names, never
  // blocked URLs (which may contain secrets) or raw browser/provider logs.
  const ready = page.exposeFunction("__decksCaptureCspFailure", (directive) => {
    errors.add(`csp_${String(directive).replace(/[^a-z-]/g, "").slice(0, 64) || "violation"}`);
  }).then(() => page.addInitScript(() => {
    document.addEventListener("securitypolicyviolation", (event) => {
      void window.__decksCaptureCspFailure(event.effectiveDirective);
    });
  }));
  page.on("pageerror", () => errors.add("page_javascript_error"));
  page.on("console", (message) => {
    if (message.type() === "error" && !favicon(message.location().url)) errors.add("browser_console_error");
  });
  page.on("requestfailed", (request) => {
    if (!favicon(request.url())) errors.add(`failed_${request.resourceType()}_request`);
  });
  page.on("response", (response) => {
    if (response.status() >= 400 && !favicon(response.url())) {
      const error = `http_${response.status()}_${response.request().resourceType()}`;
      // The name in the deck folder, without a query, which may hold a secret.
      const folder = URL.parse(".", page.url())?.pathname ?? "/", path = URL.parse(response.url())?.pathname ?? "";
      errors.add(response.status() === 404 ? `${error} ${path.startsWith(folder) ? path.slice(folder.length) : path}` : error);
    }
  });
  const check = () => {
    if (errors.size) throw new Error([...errors].join(", "));
  };
  check.ready = ready;
  return check;
}

export async function prepareDeck(page, url, checkErrors) {
  await checkErrors.ready;
  await page.goto(url, { waitUntil: "domcontentloaded" });
  try {
    await page.waitForFunction(() => {
      const state = document.documentElement.dataset;
      return state.webSlidesError || state.webSlidesReady === "true";
    }, null, { timeout: 5000 });
  } catch (error) {
    checkErrors();
    if (error.name === "TimeoutError") throw new Error("runtime_not_ready");
    throw error;
  }
  const count = await page.evaluate(() => {
    // Load lazy images even on initially hidden slides.
    for (const image of document.images) image.loading = "eager";
    const slides = document.querySelectorAll(".slide").length;
    if (!slides) return "no_slides";
    const api = window.WebSlidesStudio;
    if (!["goTo", "current", "total"].every(key => typeof api?.[key] === "function")) return "runtime_not_ready";
    return api.total() === slides ? slides : "slide_count_mismatch";
  });
  if (typeof count !== "number") throw new Error(count);
  // Playwright's own caret hiding restyles every form field at each screenshot, and the repaint keeps changing a
  // few pixels, so a slide with a form would never settle.
  await page.addStyleTag({ content: ".deck-controls { display: none !important; } * { caret-color: transparent !important; }" });
  return count;
}

export async function captureSlide(page, index, reason, checkErrors, slideCount) {
  await page.evaluate(({ index, reason }) => window.WebSlidesStudio.goTo(index, reason), { index, reason });
  await page.waitForLoadState("networkidle", { timeout: 10000 });
  checkErrors();
  await page.evaluate(async () => {
    let timer;
    try {
      await Promise.race([
        (async () => {
          await document.fonts.ready;
          for (const face of document.fonts) if (face.status === "error") throw new Error("failed_font");
          await Promise.all([...document.images].filter((image) => image.currentSrc || image.src).map(async (image) => {
            await image.decode();
            if (!image.naturalWidth) throw new Error("failed_image");
          }));
          const animations = document.getAnimations().filter((animation) => animation.playState !== "finished");
          if (animations.some((animation) => animation.effect?.getComputedTiming().iterations === Infinity)) {
            throw new Error("continuous_animation_has_no_final_frame");
          }
          await Promise.all(animations.map((animation) => animation.finished.catch(() => undefined)));
        })(),
        new Promise((_, reject) => { timer = setTimeout(() => reject(new Error("render_readiness_timeout")), 10000); }),
      ]);
    } finally { clearTimeout(timer); }
  });
  let previous;
  let matches = 0;
  const deadline = Date.now() + 5000;
  while (Date.now() < deadline) {
    checkErrors();
    await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
    const frame = await page.screenshot({ type: "png", fullPage: false, caret: "initial" });
    matches = previous?.equals(frame) ? matches + 1 : 0;
    if (matches >= 2) {
      checkErrors();
      const valid = await page.evaluate(({ index, slideCount }) => {
        const slides = document.querySelectorAll(".slide");
        const active = document.querySelectorAll(".slide.active, .slide.visible");
        return (slideCount === undefined || slides.length === slideCount) && slides.length === window.WebSlidesStudio.total() &&
          window.WebSlidesStudio.current() === index && active.length === 1 && active[0] === slides[index] &&
          active[0].checkVisibility({ visibilityProperty: true, opacityProperty: true }) && Number(getComputedStyle(active[0]).opacity) === 1;
      }, { index, slideCount });
      if (!valid) throw new Error("capture_slide_state_mismatch");
      return frame;
    }
    previous = frame;
    await page.waitForTimeout(100);
  }
  throw new Error("render_frame_did_not_stabilize");
}

export async function captureDeck(deck, viewport, reason, render) {
  await stat(deck);
  const root = dirname(deck);
  const capture = sourceCapture(root);
  const serving = await createStaticServer(root, basename(deck), capture);
  await using server = serving.server;
  await using browser = await launchBrowser();
  const page = await browser.newPage({ viewport });
  const check = observeErrors(page);
  await capture.observe(page, new URL(serving.url).origin);
  try {
    const count = await prepareDeck(page, serving.url, check);
    await render(page, count, index => captureSlide(page, index, reason, check, count));
    return await capture.finish();
  } finally {
    // Report e.g. a blocked image request, not the subsequent decode error.
    check();
  }
}

export function safeError(error) {
  // Proof artifacts carry diagnostics, never local source paths or browser logs.
  const message = String(error?.message ?? error);
  if (/^[a-z][a-z_]+$/.test(error?.reason ?? "")) return error.reason;
  if (message === "runtime_not_ready") return "runtime_not_ready: Load deck-stage.js after the stage and slides, or defer the external script.";
  if (message === "no_slides") return "no_slides: Add at least one .slide inside .deck-stage.";
  if (message.includes("csp_connect-src")) return "csp_connect-src: Replace fetch or XHR with inline data or a local classic script.";
  if (message.includes("csp_frame-src")) return "csp_frame-src: Replace the blocked frame with local content.";
  const blocked = message.match(/\bcsp_[a-z-]+/)?.[0];
  if (blocked || message === "external_resource") return `${blocked ?? message}: Inline resources or use allowed files relative to the deck.`;
  const [, missing, name] = message.match(/\b(http_404_[a-z]+) (\S*?)(?:, |$)/) ?? [];
  if (missing) return `${missing}: ${name} is not there. Check relative filenames, supported types and symlinks.`;
  if (message === "pdf_target_is_a_source_file") return "pdf_target_is_a_source_file: Export to a different PDF; the deck loads this one.";
  if (message === "slide_count_mismatch" || message === "capture_slide_state_mismatch") return `${message}: Keep the same .slide elements in order and activate only the requested one.`;
  if (message === "editable_text_behind_opaque_shape") return `${message}: The converter would put a box over words that the browser shows in front. Move those words after the box in the page.`;
  if (message === "layout_changed_during_measurement") return `${message}: A script still rebuilds this slide; let it finish while the deck loads.`;
  if (error?.name === "TimeoutError") return "capture_timeout: Check for stalled requests or a script that never finishes.";
  if (["ENOENT", "EACCES", "ENOTDIR", "ENOSPC"].includes(error?.code)) return `${error.code}: Check input and output paths, permissions and free space.`;
  if (/^[a-z][a-z0-9_-]*(?:, [a-z][a-z0-9_-]*)*$/.test(message)) return message.slice(0, 512);
  if (message.startsWith("source changed during rendering:")) return "source_changed_during_rendering";
  if (message.includes("escapes source root")) return "resource_outside_source";
  if (message.includes("failed_image") || message.includes("EncodingError")) return "failed_image";
  if (message.includes("failed_font")) return "failed_font";
  if (message.includes("continuous_animation_has_no_final_frame")) return "continuous_animation_has_no_final_frame";
  if (message.includes("render_readiness_timeout")) return "render_readiness_timeout";
  return "capture_failed";
}
