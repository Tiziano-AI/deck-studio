// Run: DECKS_TEST_SKILL_ROOT="$HOME/.agents/skills/deck-studio" node --test scripts/test_runtime.mjs
// The explicit root supplies the complete producer under test, including its
// runtime, capture code, scripts, dependencies and package-local Chromium.
import test from "node:test";
import assert from "node:assert/strict";
import { access, chmod, link, mkdtemp, readdir, readFile, writeFile, rm, mkdir, symlink } from "node:fs/promises";
import { execFile } from "node:child_process";
import { createRequire } from "node:module";
import { promisify } from "node:util";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";

const installed = process.env.DECKS_TEST_SKILL_ROOT;
if (!installed) throw new Error("Set DECKS_TEST_SKILL_ROOT to an installed Deck Studio package with Chromium");
const producer = resolve(installed);
const { launchBrowser } = await import(pathToFileURL(join(producer, "scripts/browser_runtime.mjs")));
const { createStaticServer, observeErrors, prepareDeck, captureSlide, safeError } = await import(pathToFileURL(join(producer, "scripts/capture_runtime.mjs")));
const { identity, sourceCapture } = await import(pathToFileURL(join(producer, "scripts/proof_identity.mjs")));
const { LIBRARY_DELIVERY, DECK_CSP, presentationType } = await import(pathToFileURL(join(producer, "scripts/delivery_profile.mjs")));
const { PDFDocument } = createRequire(join(producer, "scripts/export_pdf.mjs"))("pdf-lib");
const css = await readFile(join(producer, "runtime/deck-stage.css"), "utf8");
const js = await readFile(join(producer, "runtime/deck-stage.js"), "utf8");
const execute = promisify(execFile);

async function files(t, { extra = "", script = "", local = false, count = 8, assets = {}, title = "Runtime fixture", distance, slides } = {}) {
  const root = await mkdtemp(join(tmpdir(), "decks-runtime-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  if (local) {
    await writeFile(join(root, "runtime.css"), css);
    await writeFile(join(root, "runtime.js"), js);
  }
  for (const [path, bytes] of Object.entries(assets)) {
    await mkdir(resolve(root, path, ".."), { recursive: true });
    await writeFile(join(root, path), bytes);
  }
  const content = slides ?? Array.from({ length: count }, (_, index) => `<h1 style="font-size:80px">Slide ${index+1}</h1>
      <a href="#slide-3">Jump to three</a><button style="font:inherit" onclick="window.buttonHits=(window.buttonHits||0)+1">Native button</button>
      <div contenteditable="true">Edit here</div>${index === 0 ? extra : ""}`);
  const html = `<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"><title>${title}</title><link rel="icon" href="data:,">${local ? '<link rel="stylesheet" href="runtime.css">' : `<style>${css}</style>`}</head>
    <body data-web-slides-studio${distance === undefined ? "" : ` data-viewing-distance="${distance}"`}><div class="deck-viewport"><main class="deck-stage">
    ${content.map((body, index) => `<section class="slide" style="background:rgb(${220-index*15},230,240)">${body}</section>`).join("")}
    </main></div>${local ? '<script src="runtime.js"></script>' : `<script>${js}</script>`}<script>${script}</script></body></html>`;
  await writeFile(join(root, "deck.html"), html);
  return root;
}

async function serve(t, options = {}) {
  const root = await files(t, options);
  const capture = sourceCapture(root);
  if (options.slow) {
    const read = capture.read;
    capture.read = async file => {
      if (file.endsWith("image.svg")) await new Promise(done => setTimeout(done, 900));
      return read(file);
    };
  }
  const { server, url } = await createStaticServer(root, "deck.html", capture);
  t.after(() => new Promise((done) => server.close(done)));
  return { url, capture, root };
}

async function fixture(t, options) {
  const serving = await serve(t, options);
  const browser = await launchBrowser();
  t.after(() => browser.close());
  return { browser, ...serving };
}

test("number entry reaches four-digit slides and clamps instead of wrapping", async t => {
  const { browser, url } = await fixture(t, { slides: Array(1001).fill("") });
  const page = await browser.newPage();
  await page.goto(url);
  for (const [digits, key, expected] of [["1000", "Enter", 1000], ["2002", "Enter", 1001], ["123", "Escape", 1001]]) {
    await page.keyboard.type(digits);
    await page.keyboard.press(key);
    if (key === "Escape") await page.keyboard.press("Enter");
    assert.equal(new URL(page.url()).hash, `#slide-${expected}`);
  }
});

test("public navigation: numeric timers, native controls, hash and history stay coherent", async (t) => {
  const { browser, url } = await fixture(t);
  const page = await browser.newPage();
  await page.goto(url);
  const current = () => page.evaluate(() => WebSlidesStudio.current());
  await page.keyboard.press("4");
  await page.mouse.move(100, 100);
  await page.waitForTimeout(800);
  assert.equal(await current(), 3);
  await page.keyboard.press("7");
  await page.keyboard.press("ArrowLeft");
  await page.waitForTimeout(800);
  assert.equal(await current(), 2, "navigation cancels pending number entry");
  await page.keyboard.press("5");
  await page.keyboard.press("Escape");
  await page.waitForTimeout(800);
  assert.equal(await current(), 2);
  await page.keyboard.press("Control+ArrowRight");
  assert.equal(await current(), 2);
  await page.locator(".slide.active button").focus();
  await page.keyboard.press("Space");
  assert.equal(await page.evaluate(() => window.buttonHits), 1);
  assert.equal(await current(), 2);
  await page.locator(".slide.active [contenteditable]").focus();
  await page.keyboard.press("ArrowRight");
  assert.equal(await current(), 2);
  await page.evaluate(() => { for (const value of [NaN, Infinity, "3", null, 1.5]) WebSlidesStudio.goTo(value); });
  assert.equal(await current(), 2);
  assert.equal(await page.locator(".slide[inert]").count(), 7);
  await page.evaluate(() => { location.hash = "slide-6"; });
  await page.waitForFunction(() => WebSlidesStudio.current() === 5);
  await page.reload();
  assert.equal(await current(), 5);
  await page.keyboard.press("ArrowRight");
  assert.equal(await current(), 6);
  await page.goBack();
  await page.waitForFunction(() => WebSlidesStudio.current() === 5);
  await page.goForward();
  await page.waitForFunction(() => WebSlidesStudio.current() === 6);
  await page.evaluate(() => { location.hash = "nothing-by-this-name"; });
  await page.waitForFunction(() => WebSlidesStudio.current() === 6 && location.hash === "#slide-7");
  await page.keyboard.press("Home");
  await page.locator('.deck-button[data-action="next"]').focus();
  await page.waitForTimeout(1800);
  assert.equal(await page.locator(".deck-controls").evaluate((el) => getComputedStyle(el).opacity), "1");
  await page.keyboard.press("Space");
  assert.equal(await current(), 1);
});

test("a mouse click on the pill leaves the keyboard and a presenter's clicker working", async (t) => {
  const { browser, url } = await fixture(t);
  const page = await browser.newPage();
  await page.goto(url);
  const current = () => page.evaluate(() => WebSlidesStudio.current());
  const click = async (action) => { await page.mouse.move(400, 300); await page.locator(`.deck-button[data-action="${action}"]`).click(); };
  await click("next");
  await page.keyboard.press("PageDown");
  assert.equal(await current(), 2);
  await click("prev");
  await page.keyboard.press("Space");
  assert.equal(await current(), 2);
  await click("reset");
  await page.keyboard.press("ArrowRight");
  assert.equal(await current(), 1);
  // A button reached with Tab keeps Space and Enter until the mouse takes over; the other keys still turn pages.
  await page.locator('.deck-button[data-action="reset"]').focus();
  await click("next");
  await page.keyboard.press("PageDown");
  await page.keyboard.press("Space");
  assert.equal(await current(), 4);
  await page.locator('.deck-button[data-action="prev"]').focus();
  await page.keyboard.press("Space");
  await page.keyboard.press("Space");
  assert.equal(await current(), 2);
  await page.keyboard.press("ArrowRight");
  assert.equal(await current(), 3);
  const ends = () => page.locator(".deck-button[aria-disabled=true]").evaluateAll(all => all.map(button => button.dataset.action));
  assert.deepEqual(await ends(), []);
  await page.keyboard.press("Home");
  assert.deepEqual(await ends(), ["prev"]);
  await page.keyboard.press("End");
  assert.deepEqual(await ends(), ["next"]);
  assert.equal(await page.evaluate(() => document.activeElement.dataset.action), "prev", "the pressed button keeps its focus");
  await page.keyboard.type("3");
  await page.keyboard.press("Enter");
  assert.equal(await current(), 2, "Enter ends a slide number before it presses the button");
});

test("what an author puts on a slide keeps its own keys and taps, and a link finds the slide that holds its target", async (t) => {
  const { browser, url } = await fixture(t, { slides: [
    '<a href="#note" style="position:absolute;top:0;left:900px;font-size:90px">Note</a>'
      + '<div role="checkbox" aria-checked="false" tabindex="-1" style="position:absolute;top:300px;left:1500px;width:400px;height:300px">On</div>',
    "<h1>Two</h1>", '<h1>Three</h1><p id="note" style="position:absolute;top:1000px">Where it comes from</p>'] });
  const page = await browser.newPage({ viewport: { width: 195, height: 422 }, hasTouch: true, isMobile: true });
  await page.goto(url);
  const current = () => page.evaluate(() => WebSlidesStudio.current());
  await page.getByRole("checkbox").tap();
  await page.getByRole("checkbox").focus();
  await page.keyboard.press("Space");
  assert.equal(await current(), 0);
  const pill = await page.locator(".deck-controls").boundingBox();
  assert.ok(pill.x < 195 / 3 && pill.x + pill.width > 195 * 2 / 3, "on a narrow screen the pill reaches into both sides");
  await page.touchscreen.tap(pill.x + pill.width - 3, pill.y + pill.height / 2);
  assert.equal(await current(), 0, "a tap beside its buttons turns nothing");
  const place = () => page.locator(".deck-stage").evaluate(stage => stage.getBoundingClientRect().toJSON());
  const before = await place();
  await page.getByRole("link", { name: "Note" }).tap();
  await page.waitForFunction(() => WebSlidesStudio.current() === 2 && location.hash === "#slide-3");
  assert.deepEqual(await place(), before, "the browser's own jump moves no slide");
  // Something that only takes the focus for a script or a skip link isn't a control.
  await page.evaluate(() => { for (const part of [document.body, ...document.querySelectorAll(".slide")]) part.tabIndex = -1; });
  await page.locator("#note").tap();
  assert.equal(await current(), 1, "a tap on the left goes back");
  await page.locator(".slide.active").focus();
  await page.keyboard.press("ArrowRight");
  assert.equal(await current(), 2);
});

test("a sideways swipe turns the page; a short, steep, two-finger or zoomed-in one doesn't, nor one that scrolls a table", async (t) => {
  const { browser, url } = await fixture(t, { extra: `<div id="wide" style="position:absolute;top:500px;left:0;width:1900px;height:500px;overflow:auto"><p style="width:4000px;height:900px;margin:0">A wide table</p></div>
    <label style="position:absolute;top:300px;left:1500px;width:400px;height:150px;font-size:40px">Remote<input type="checkbox"></label>` });
  const page = await browser.newPage({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  await page.goto(url);
  const cdp = await page.context().newCDPSession(page);
  const swipe = async (from, to, fingers = 1) => {
    const at = ([x, y]) => Array.from({ length: fingers }, (_, id) => ({ x: x + 40 * id, y, id }));
    await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: at(from) });
    for (const share of [0.3, 0.7, 1]) {
      await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: at([0, 1].map(i => from[i] + (to[i] - from[i]) * share)) });
    }
    await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    return page.evaluate(() => WebSlidesStudio.current());
  };
  // A finger the player doesn't claim is the browser's: on Linux and Windows, Chrome goes Back or Forward with it.
  await page.evaluate(() => { window.moves = []; addEventListener("touchmove", (event) => moves.push(event.defaultPrevented)); });
  const claimed = () => page.evaluate(() => moves.splice(0).some(Boolean));
  assert.deepEqual([await swipe([300, 700], [120, 715]), await claimed()], [1, true]);
  assert.deepEqual([await swipe([100, 700], [290, 690]), await claimed()], [0, true]);
  assert.equal(await swipe([200, 700], [165, 700]), 0);
  await claimed();
  assert.deepEqual([await swipe([250, 500], [170, 700]), await claimed()], [0, false]);
  assert.deepEqual([await swipe([250, 700], [100, 700], 2), await claimed()], [0, false]);
  assert.deepEqual([await swipe([300, 460], [120, 460]), await claimed()], [0, false]);
  assert.ok(await page.evaluate(() => document.querySelector("#wide").scrollLeft) > 0, "the finger scrolls the table");
  // Its keys scroll it too, while it has the focus.
  await page.evaluate(() => { const wide = document.querySelector("#wide"); wide.tabIndex = -1; wide.focus(); });
  await page.keyboard.press("PageDown");
  assert.equal(await page.evaluate(() => WebSlidesStudio.current()), 0);
  // A label belongs to its field, at the side of the slide too.
  await page.locator("label").tap();
  assert.deepEqual(await page.evaluate(() => [WebSlidesStudio.current(), document.querySelector("label input").checked]), [0, true]);
  await cdp.send("Emulation.setPageScaleFactor", { pageScaleFactor: 2 });
  assert.deepEqual([await swipe([300, 700], [120, 700]), await claimed()], [0, false]);
  await page.touchscreen.tap(380, 700);
  assert.equal(await page.evaluate(() => WebSlidesStudio.current()), 0, "a tap in a zoomed page turns nothing");
});

test("duplicate history notifications preserve new number entry; real navigation still cancels it", async (t) => {
  const { browser, url } = await fixture(t);
  const page = await browser.newPage();
  await page.goto(url);
  // Replay the audience-observed order under control: native link popstate,
  // number entry, then the same link's delayed hashchange. Use Enter to make
  // the lost buffer observable without depending on the numeric timer.
  const afterEnter = await page.evaluate(() => {
    const stage = document.querySelector(".deck-stage");
    const key = value => stage.dispatchEvent(new KeyboardEvent("keydown", { key: value, bubbles: true }));
    history.pushState(null, "", "#slide-3");
    window.dispatchEvent(new PopStateEvent("popstate"));
    key("5");
    window.dispatchEvent(new HashChangeEvent("hashchange"));
    key("Enter");
    return WebSlidesStudio.current();
  });
  assert.equal(afterEnter, 4);
  // The same duplicate notification must preserve timer-committed input too.
  await page.evaluate(() => {
    WebSlidesStudio.goTo(2);
    document.querySelector(".deck-stage").dispatchEvent(new KeyboardEvent("keydown", { key: "5", bubbles: true }));
    window.dispatchEvent(new HashChangeEvent("hashchange"));
  });
  await page.waitForFunction(() => WebSlidesStudio.current() === 4);
  const afterRealNavigation = await page.evaluate(() => {
    const stage = document.querySelector(".deck-stage");
    const key = value => stage.dispatchEvent(new KeyboardEvent("keydown", { key: value, bubbles: true }));
    key("7");
    history.pushState(null, "", "#slide-2");
    window.dispatchEvent(new PopStateEvent("popstate"));
    key("Enter");
    const historyTarget = WebSlidesStudio.current();
    WebSlidesStudio.goTo(0);
    key("7");
    key("Home");
    key("Enter");
    return [historyTarget, WebSlidesStudio.current()];
  });
  assert.deepEqual(afterRealNavigation, [1, 0], "real history and explicit same-slide navigation still cancel pending input");
});

test("library capture uses nested audience MIME, CSP and backstage exclusions", async (t) => {
  const { url, root } = await serve(t, { local: true, assets: {
    "chart.json": "{}", "untyped.bin": "private", "proof/page.html": "backstage", "deck-manifest.json": "{}", "clip.mp4": "media", "font.ttf": "font", ".hidden.png": "hidden",
  } });
  assert.equal(new URL(url).pathname, "/decks/qa/candidate/");
  const html = await fetch(url);
  assert.equal(html.status, 200);
  assert.equal(html.headers.get("content-security-policy"), DECK_CSP);
  assert.equal(html.headers.get("content-type"), "text/html; charset=utf-8");
  for (const path of ["chart.json", "untyped.bin", "proof/page.html", "deck-manifest.json", ".hidden.png", "../candidate2/deck.html"]) {
    assert.equal((await fetch(new URL(path, url))).status, 404, path);
  }
  assert.equal((await fetch(new URL("/runtime.js", url))).status, 404, "root-relative resources must not accidentally work");
  for (const path of ["clip.mp4", "font.ttf"]) {
    const response = await fetch(new URL(path, url));
    assert.equal(response.status, 200);
    assert.equal(response.headers.get("content-type"), presentationType(path));
    assert.equal(response.headers.get("content-security-policy"), DECK_CSP);
  }
  await symlink(join(root, "runtime.js"), join(root, "linked.js"));
  await symlink(join(root, "proof"), join(root, "linked-proof"));
  for (const path of ["linked.js", "linked-proof/page.html"]) assert.equal((await fetch(new URL(path, url))).status, 404, path);
});

const image = '<svg xmlns="http://www.w3.org/2000/svg" width="100" height="100"><rect id="square" width="100" height="100" fill="red"/></svg>';

test("library capture binds nested modules and lazy slide resources and observes control-triggered failures", async (t) => {
  const { browser, url, capture } = await fixture(t, { local: true, count: 2,
    extra: '<script type="module" src="assets/chart.mjs"></script>',
    assets: { "image.svg": image, "assets/chart.mjs": 'import {value} from "./data.mjs";document.body.dataset.chart=String(value)', "assets/data.mjs": 'export const value=42' },
    script: 'document.querySelector(".deck-stage").addEventListener("webslides:slidechange", e => {if(e.detail.index===1){const image=new Image();image.src="image.svg";image.loading="lazy";e.detail.slide.append(image)}})',
  });
  const page = await browser.newPage({ viewport: { width: 1920, height: 1080 } });
  await capture.observe(page, new URL(url).origin);
  const check = observeErrors(page);
  const slides = await prepareDeck(page, url, check);
  await captureSlide(page, 0, "qa", check, slides);
  await captureSlide(page, 1, "qa", check, slides);
  assert.equal(await page.locator("body").getAttribute("data-chart"), "42");
  const source = await capture.finish();
  assert.deepEqual(source.files.map(row => row.path), ["assets/chart.mjs", "assets/data.mjs", "deck.html", "image.svg", "runtime.css", "runtime.js"]);
  await page.locator(".slide.active button").evaluate(button => {
    document.addEventListener("securitypolicyviolation", () => { button.textContent = "Blocked"; }, { once: true });
    button.onclick = () => fetch("./chart.json").catch(() => undefined);
  });
  await page.locator(".slide.active button").click();
  await page.getByText("Blocked").waitFor();
  assert.throws(check, /csp_connect-src/);
});

test("blocked and broken slides name the cause without retaining browser logs or URLs", async t => {
  const cases = [
    [{ extra: '<script src="/runtime.js"></script>' }, /http_404_script: \/runtime\.js is not there/],
    [{ extra: '<img src="https://example.invalid/a.png?private=no-echo">' }, /csp_img-src/],
    [{ extra: '<iframe src="https://example.invalid/private"></iframe>' }, /csp_frame-src/],
    [{ extra: '<img src="no,_missing.png"><img src="other.png">' }, /http_404_image: (?:no,_missing|other)\.png is not there/],
    [{ script: 'setTimeout(() => { throw new Error("no-echo"); }, 100)' }, /page_javascript_error/],
    [{ script: 'document.querySelector(".deck-stage").addEventListener("webslides:slidechange", e => {if(e.detail.index===1)fetch("chart.json?private=no-echo").catch(()=>{})})' }, /csp_connect-src/],
    [{ count: 0 }, /no_slides/],
    [{ script: "WebSlidesStudio.total = () => 1" }, /slide_count_mismatch/],
    [{ script: "WebSlidesStudio.goTo = index => { WebSlidesStudio.current = () => index }" }, /capture_slide_state_mismatch/],
  ];
  await using browser = await launchBrowser();
  for (const [options, cause] of cases) {
    const { url } = await serve(t, { count: 2, ...options });
    await using page = await browser.newPage();
    const check = observeErrors(page);
    await assert.rejects(async () => {
      const count = await prepareDeck(page, url, check);
      await captureSlide(page, 1, "qa", check, count);
    }, error => cause.test(`${error.message}; ${safeError(error)}`) && !error.message.includes("no-echo"), String(cause));
  }
});

test("touch links remain reachable; unobstructed background taps navigate; reduced motion fits stage", async (t) => {
  const { browser, url } = await fixture(t);
  const page = await browser.newPage({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, reducedMotion: "reduce" });
  await page.goto(url);
  await page.locator(".slide.active a").tap();
  await page.waitForFunction(() => WebSlidesStudio.current() === 2);
  await page.touchscreen.tap(380, 600);
  assert.equal(await page.evaluate(() => WebSlidesStudio.current()), 3);
  assert.equal(await page.locator(".deck-tapzones").count(), 0);
  const size = await page.locator(".deck-stage").evaluate((el) => ({ width: el.offsetWidth, height: el.offsetHeight, scale: Number(el.dataset.scale) }));
  assert.equal(size.width, 1920);
  assert.equal(size.height, 1080);
  assert.ok(size.scale > 0 && size.scale < 1);
  assert.ok(Number.parseFloat(await page.locator(".slide.active").evaluate((el) => getComputedStyle(el).transitionDuration)) < 0.001);
});

test("printing from the browser gives one page per slide", async t => {
  const { browser, url } = await fixture(t, { count: 4 });
  const page = await browser.newPage();
  await page.goto(url);
  const pdf = await PDFDocument.load(await page.pdf({ preferCSSPageSize: true, printBackground: true }));
  assert.deepEqual(pdf.getPages().map(sheet => sheet.getSize()), Array(4).fill({ width: 1440, height: 810 }));
});

test("shared capture waits for slow images and final transition frames; binds inline/local resources", async (t) => {
  await using browser = await launchBrowser();
  for (const local of [false, true]) {
    const { url, capture } = await serve(t, { extra: '<img src="image.svg" loading="lazy">', assets: { "image.svg": image }, slow: true, local });
    await using page = await browser.newPage({ viewport: { width: 1920, height: 1080 } });
    await capture.observe(page, new URL(url).origin);
    const check = observeErrors(page);
    const slides = await prepareDeck(page, url, check);
    const frame = await captureSlide(page, 0, "qa", check, slides);
    assert.ok(frame.length > 0);
    assert.equal(await page.locator("img").evaluate((image) => image.naturalWidth), 100);
    await captureSlide(page, 1, "pdf", check, slides);
    assert.equal(await page.locator(".slide.active").evaluate((el) => getComputedStyle(el).opacity), "1");
    const proof = await capture.finish();
    assert.deepEqual(proof.files.map((row) => row.path), local ? ["deck.html", "image.svg", "runtime.css", "runtime.js"] : ["deck.html", "image.svg"]);
  }
});

test("a slide with form fields settles like any other", async (t) => {
  // The faults show on a later slide only, where a checkbox repaints next to a rounded field.
  const { report } = await renderQa(t, ["<h1>Cover</h1>", `<style>.slide{padding:64px 80px;font:24px/1.4 Arial}
    input[type=text],textarea{width:100%;font:24px Arial;padding:11px 14px;border:1.5px solid #cbd5e1;border-radius:10px;background:#f8fafc}
    .row{margin:18px 0}.row input{width:20px;height:20px}</style><h2>Tenant</h2><div style="width:1080px;padding:32px 38px">
    <input type="text" value="Nordic Freight"><div class="row"><label><input type="checkbox" checked> Enforce sign-on</label></div>
    <textarea rows="2">198.51.100.0/24</textarea></div>`]);
  assert.deepEqual([report.ok, report.errors], [true, []]);
});

test("one capture contract binds QA and PDF; caught fetch invalidates both without exposing URLs", async t => {
  const root = await files(t, { local: true, count: 2 });
  const proof = join(root, "proof");
  const deck = join(root, "deck.html");
  const pdf = join(root, "deck.pdf");
  const commands = [
    [join(producer, "scripts/render_qa.mjs"), deck, "--out", proof],
    [join(producer, "scripts/export_pdf.mjs"), deck, pdf, "--compact", "--proof", join(proof, "pdf-report.json")],
  ];
  const reports = () => Promise.all(["report.json", "pdf-report.json"].map(async name => JSON.parse(await readFile(join(proof, name)))));
  for (const args of commands) await execute(process.execPath, args);
  const [render, exported] = await reports();
  assert.deepEqual(render.viewports.map(v => v.name), ["desktop"]);
  assert.deepEqual(exported.viewport, { width: 1280, height: 720 });
  assert.deepEqual(render.source, exported.source);
  assert.deepEqual(render.delivery_profile, LIBRARY_DELIVERY);
  assert.deepEqual(exported.delivery_profile, LIBRARY_DELIVERY);
  const previous = await readFile(pdf);
  assert.deepEqual((await PDFDocument.load(previous)).getPage(0).getSize(), exported.viewport);
  const original = await readFile(deck, "utf8");
  await writeFile(deck, original.replace("</body>", '<script>fetch("chart.json?secret=never-log-this").catch(()=>{})</script></body>'));
  for (const args of commands) await assert.rejects(execute(process.execPath, args));
  for (const report of await reports()) {
    assert.equal(report.ok, false);
    assert.deepEqual(report.delivery_profile, LIBRARY_DELIVERY);
    assert.match(report.errors.join(), /csp_connect-src.*fetch/);
    assert.ok(!JSON.stringify(report).includes("never-log-this"));
  }
  assert.deepEqual(await readFile(pdf), previous);
});

const srOnly = "position:absolute;width:1px;height:1px;margin:-1px;padding:0;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap;border:0";

async function renderQa(t, slides, assets = {}, distance) {
  const root = await files(t, { local: true, slides, assets, distance });
  const proof = join(root, "proof");
  const { code = 0, stdout } = await execute(process.execPath, [join(producer, "scripts/render_qa.mjs"), join(root, "deck.html"), "--out", proof]).catch(error => error);
  const report = JSON.parse(await readFile(join(proof, "report.json"), "utf8"));
  assert.deepEqual(report.errors, [], "the capture itself completes");
  assert.equal(code === 0, report.ok);
  assert.deepEqual(report.viewports.map(viewport => viewport.slides.length), [slides.length]);
  return { report, said: JSON.parse(stdout), sheet: await readFile(join(proof, "contact-sheet.html"), "utf8") };
}

test("QA's summary names what fails on a slide, where it belongs and by how much", async (t) => {
  const { said } = await renderQa(t, [
    '<svg aria-label="Thirty turns of wool" width="400" height="400" style="position:absolute;left:0;top:20px;overflow:visible"><g><rect y="-24" width="80" height="80"/></g></svg>'
      + '<p style="position:absolute;margin:0;left:1820px;top:600px;width:160px;height:80px;font-size:40px">Out</p>',
    '<div class="card" style="font-size:12px"><h2 style="font-size:48px">Revenue grew</h2><style>.x{color:red}</style>A note inside the card</div>',
    `<p>${Array.from({ length: 7 }, (_, index) => `<b style="font-size:14px">Tiny ${index}</b>`).join(" ")}</p>`,
    '<svg id="chart" class="" width="400" height="400" style="position:absolute;left:0;top:20px;overflow:visible"><g class=""><rect y="-24" width="80" height="80"/><text x="20" y="100" font-size="32">Axis label</text></g></svg>'
      + '<img src="image.svg" alt="Factory floor" width="100" height="50" style="position:absolute;left:1850px;top:200px">',
    '<p style="position:absolute;margin:0;left:1820px;top:100px;width:102.4px;height:60px;font-size:32px">Edge</p>'
      + '<p style="position:absolute;margin:0;left:1760px;top:-2.4px;width:100px;height:60px;white-space:nowrap;font-size:36px">A long line that runs far past the right edge</p>',
    '<svg width="400" height="400" style="position:absolute;left:0;top:20px;overflow:visible">' + '<rect y="-24" width="80" height="80"/>'.repeat(6) + '</svg>'
      + '<div style="position:absolute;left:600px;top:300px;width:200px;height:50px;overflow:hidden;font-size:40px;line-height:50px">One<br>Two<br>Three</div><p style="font-size:12px;margin:300px 0 0 900px">Tiny</p>',
  ], { "image.svg": image });
  const long = said.failures[4].found.pop();
  assert.match(long, /^“A long line that runs far past the right edge”: 2 px past the top, \d{3} px past the right$/);
  assert.deepEqual(said.failures, [
    { slide: 1, errors: ["slide_bounds_overflow"], found: ["<g> in <svg> Thirty turns of wool: 4 px past the top", "<rect> in <svg> Thirty turns of wool: 4 px past the top", "“Out”: 60 px past the right"] },
    { slide: 2, errors: ["hard_microtype"], found: ["“A note inside the card” is 12 px"] },
    { slide: 3, errors: ["hard_microtype"], found: [0, 1, 2, 3, 4].map(index => `“Tiny ${index}” is 14 px`).concat("and 2 more in the report") },
    { slide: 4, errors: ["slide_bounds_overflow"], found: ["<g> in <svg> chart: 4 px past the top", "<rect> in <svg> chart: 4 px past the top", "<img> Factory floor: 30 px past the right"] },
    { slide: 5, errors: ["slide_bounds_overflow"], found: ["“Edge”: 2 px past the right"] },
    { slide: 6, errors: ["slide_bounds_overflow", "internal_clipping", "hard_microtype"], found: [...Array(3).fill("<rect>: 4 px past the top"), "“One Two Three” is 100 px too tall for its own box", "“Tiny” is 12 px", "and 3 more in the report"] },
  ]);
});

test("QA's warnings name what covers a text, which letters a font lacks and which font nothing uses", async (t) => {
  const font = await readFile(join(producer, "styles/tulip-beds/fonts", (await readdir(join(producer, "styles/tulip-beds/fonts"))).find(name => /\.(?:ttf|woff2)$/.test(name))));
  const { said } = await renderQa(t, [
    `<style>${[["Shown", ""], ["Shown", ";font-weight:900"], ["Shown", ";unicode-range:U+400-4FF"], ["Forgotten", ""]].map(([family, more]) => `@font-face{font-family:${family};src:url(face.ttf)${more}}`).join("")}</style>
      <p style="font:40px Shown;margin:100px">Shown</p>`,
    '<p style="position:absolute;margin:0;left:100px;top:100px;font-size:40px">Hidden words</p><div class="scrim" style="position:absolute;left:0;top:0;width:900px;height:400px;background:#fff"></div>'
      + '<p style="position:absolute;margin:0;left:100px;top:500px;font-size:40px">Behind a drawing</p><svg aria-label="Cover art" width="900" height="100" style="position:absolute;left:0;top:480px"><rect width="900" height="100" fill="#eee"/></svg>',
    `<p style="font-size:36px;line-height:1">${"word ".repeat(181)}</p>`,
    '<p style="font:40px Shown,Arial">April → May</p><p style="font:40px Shown">Up ↗</p><svg width="200" height="60"><text y="50" style="font:40px Shown">Up 平</text></svg><p style="font:40px Shown">Odd \u0379</p><p hidden>\u037f\u0380</p><p style="font:40px Arial">April → May</p><p style="font:40px sans-serif">June → 七月</p>',
  ], { "face.ttf": font }, 3);
  const [boxed, ...more] = said.warnings.filter(warning => warning.startsWith("Slide 4: Letters that no font on this computer has"));
  assert.match(boxed, /a box or a gap stands there: [\u0379 平七月]+ in “/); // a computer without Chinese fonts names those too
  assert.deepEqual(more, []);
  const loans = said.warnings.filter(warning => warning.startsWith("Slide 4: ") && warning !== boxed);
  for (const loan of loans) assert.match(loan, /^Slide 4: Letters missing from the font Shown, drawn here in [^:]+: [↗ 平]+ in “Up [↗平]”/);
  for (const letter of ["↗", "平"]) assert.ok([...loans, boxed].some(line => line.split(" in “")[0].includes(letter)), letter);
  assert.doesNotMatch(loans.join("\n"), /April|June/);
  assert.deepEqual(said.warnings.filter(warning => warning !== boxed && !loans.includes(warning)), [
    "Slide 2: “Hidden words” is covered by <div> scrim",
    "Slide 2: “Behind a drawing” is covered by <rect> in <svg> Cover art",
    "Slide 3: 181 words, 904 characters: dense; split it rather than set smaller type",
    "Nothing uses the font Forgotten: a misspelt name, or a declaration to delete",
  ]);
});

test("QA checks bare slide text, visible labels and the fitted stage", async t => {
  const { report } = await renderQa(t, [
    '<style>.slide:has(.bare){font-size:15px}</style>Bare text<i class="bare"></i>',
    '<p style="font-size:16px">First warning</p><p style="font-size:24px">Clear</p>' +
      `<span style="${srOnly};font-size:8px">Clipped <b>label</b></span><p style="display:none;font-size:8px">Hidden</p>` +
      '<div aria-hidden="true"><span style="font-size:10px">Decoration</span></div><b data-decorative style="font-size:8px">•</b>',
    '<style>.deck-stage:has(.active .narrow){width:1800px}</style><i class="narrow"></i>',
    '<style>.slide:has(.shift){left:10px}</style><i class="shift"></i>',
    '<svg viewBox="0 0 100 50" width="1600" height="800"><text x="5" y="20" font-size="3">Large in its drawing</text>' +
      '<foreignObject x="5" y="30" width="90" height="10"><p style="margin:0;font-size:2px">Large on a panel</p></foreignObject></svg>',
    '<svg viewBox="0 0 4000 2000" width="800" height="400"><text x="50" y="500" font-size="40">Small in <tspan>its drawing</tspan></text>' +
      '<text x="50" y="100" font-size="20" transform="rotate(20) scale(8)">Clear</text></svg>',
    '<script>document.querySelector(".deck-stage").addEventListener("webslides:slidechange",e=>{if(e.detail.index===6)e.target.dataset.scale="Infinity"})</script>',
  ]);
  const [bare, labels, narrow, shift, enlarged, shrunk, infinite] = report.viewports[0].slides.map(slide => slide.probe);
  assert.deepEqual(bare.hardFailures, ["hard_microtype"]);
  assert.equal(bare.smallFontElements[0].tag, "section");
  assert.equal(labels.minFontPx, 16);
  assert.deepEqual(labels.hardFailures, []);
  assert.deepEqual(labels.smallFontWarnings.map(row => row.text), ["First warning"]);
  for (const probe of [narrow, shift, infinite]) assert.deepEqual(probe.hardFailures, ["stage_not_fitted"]);
  assert.deepEqual([enlarged.hardFailures, enlarged.minFontPx, enlarged.smallFontWarnings], [[], 32, []]);
  assert.deepEqual([shrunk.hardFailures, shrunk.smallFontWarnings], [["hard_microtype"], []]);
  assert.deepEqual(shrunk.smallFontElements.map(row => [row.text, row.fontSizePx]), [["Small in its drawing", 8], ["its drawing", 8]]);
});

test("QA measures the letters for the distance the deck states", async (t) => {
  const font = await readFile(join(producer, "styles/tulip-beds/fonts", (await readdir(join(producer, "styles/tulip-beds/fonts"))).find(name => /\.(?:ttf|woff2)$/.test(name))));
  const face = '<style>@font-face{font-family:Shown;src:url(face.ttf)}.slide{font:30px Shown}p{margin:0}</style>';
  const slides = [
    `${face}<p>A sentence that somebody in the last row has to read</p><p>Nothing has moved.</p><p>Six words<br>in a label here</p>
      <p>Trees per hundred metres of<br>this street</p><p style="font-size:20px">Lime trees</p><p style="font-size:20px">1,240</p><p style="font-size:20px">•</p>
      <p style="font-size:20px" data-decorative>Only there for its texture</p>`,
    `<p style="font-size:60px">A sentence large enough for the room with <b style="font-size:30px">bold words</b> in it<sup style="font-size:30px">12</sup></p>
      <p style="text-transform:uppercase;font-size:33px">A whole sentence in capitals needs smaller type</p><p style="font-size:33px">A whole sentence in small letters needs larger type</p>`,
    `<svg viewBox="0 0 900 100" width="1800" height="200"><text x="10" y="60" font-size="30">A drawing that is enlarged makes its sentences larger</text></svg>
      <div style="transform:scale(.5);transform-origin:0 0"><p style="font-size:60px">Half of sixty pixels is what people see of this one</p></div>
      <div style="scale:.5"><p style="font-size:60px">And half of sixty pixels is what they see of this one</p></div>
      <div style="zoom:.5"><p style="font-size:60px">The same goes for a sentence that is zoomed out</p></div>
      <p style="font-size:60px"><span style="transform:scale(.5)">Nothing shrinks a sentence inside a line of text, though</span></p>`,
    '<p style="font-size:32px;font-family:sans-serif">会議室の一番後ろの席からでも読める大きさの文字が必要です。</p><p style="font-size:32px;font-family:sans-serif">会議室</p>',
  ];
  const { report, said } = await renderQa(t, slides, { "face.ttf": font }, 4);
  assert.equal(report.viewing_distance, 4);
  const found = report.viewports[0].slides.map(({ probe }) => probe.smallFontWarnings.map(({ text, label }) => [text.slice(0, 22), label]));
  assert.deepEqual(found, [
    [["A sentence that somebo", false], ["Nothing has moved.", false], ["Trees per hundred metr", false], ["Lime trees", true], ["1,240", true]],
    [["bold words", false], ["A whole sentence in sm", false]],
    [["Half of sixty pixels i", false], ["And half of sixty pixe", false], ["The same goes for a se", false]],
    [["会議室の一番後ろの席からでも読める大きさの文", false]],
  ]);
  const [read, label] = said.warnings;
  assert.match(read, /^Too small from 4 picture heights: 30 px, where text to read in this face needs 4\d px: “A sentence that somebody in the last row has to read” and “Nothing has moved\.”, and \d more \(slides 1, 2, 3\)$/);
  assert.ok(said.warnings.some(warning => /^Too small from 4 picture heights: 20 px, where a label in this face needs \d\d px: “Lime trees” and “1,240” \(slide 1\)$/.test(warning)), label);

  // Somebody who reads alone gets the size of print in a book, for a label too, and nobody gets less. A deck that
  // doesn't say who reads it is measured for them and told so.
  const sizes = [24, 21].flatMap(size => [`<p style="font-size:${size}px">A sentence that somebody reads alone at a screen</p>`, `<p style="font-size:${size}px">Lime trees</p>`]);
  const alone = /^Too small for somebody who reads alone: 21 px, where (?:text to read|a label) in this face needs 2\d px: /;
  for (const [distance, why] of [["alone"], [undefined, /^The deck doesn't say who reads it/], ["far", /^data-viewing-distance="far" is neither "alone" nor a number/]]) {
    const { report } = await renderQa(t, sizes.map(size => `${face}${size}`), { "face.ttf": font }, distance);
    assert.equal(report.viewing_distance, 0);
    assert.deepEqual(report.viewports[0].slides.map(({ probe }) => probe.smallFontWarnings.length), [0, 0, 1, 1]);
    const [first, ...rest] = report.warnings;
    if (why) assert.match(first, why); else rest.unshift(first);
    assert.equal(rest.length, 2, rest.join("\n"));
    for (const warning of rest) assert.match(warning, alone);
  }
  const { report: huddle } = await renderQa(t, sizes.map(size => `${face}${size}`), { "face.ttf": font }, 3);
  assert.deepEqual(huddle.viewports[0].slides.map(({ probe }) => probe.smallFontWarnings.length), [1, 0, 1, 1]);
});

test("a runtime loaded before its slides explains where the script belongs", async t => {
  const root = await files(t, { local: true, count: 1 });
  const deck = join(root, "deck.html");
  const script = '<script src="runtime.js"></script>';
  await writeFile(deck, (await readFile(deck, "utf8")).replace(script, "").replace("</head>", script + "</head>"));
  const proof = join(root, "proof");
  await assert.rejects(execute(process.execPath, [join(producer, "scripts/render_qa.mjs"), deck, "--out", proof]));
  assert.match(JSON.parse(await readFile(join(proof, "report.json"))).errors.join(), /runtime_not_ready.*after the stage/);
});

test("QA counts each visible text once and reports only real text overlaps", async (t) => {
  const words = Array.from({ length: 60 }, (_, index) => `word${index + 1}`);
  const { report } = await renderQa(t, [
    `<article><div><p><span>${words.join(" ")}</span><span style="display:none">hidden words stay uncounted</span></p></div></article><p>Alpha <strong>beta</strong> gamma</p><p>un<em>believ</em>able</p><ul><li>one</li><li>two</li></ul>`,
    '<p style="margin:120px;width:900px;font-size:80px;line-height:0.9"><span>The first clause of this sentence wraps</span> <span>while its second clause continues</span></p>',
    '<div style="position:absolute;left:100px;top:100px;font-size:40px;line-height:3">Upper label</div><div style="position:absolute;left:100px;top:190px;font-size:40px;line-height:3">Lower label</div>',
    '<div style="position:absolute;left:100px;top:600px;font-size:60px;line-height:1">Overlapping headline</div><div style="position:absolute;left:140px;top:620px;font-size:60px;line-height:1">Second block on top</div>',
    '<p style="margin:120px;font-size:80px;line-height:0.8"><span>First line of text</span><br><span>Second line of text</span></p>',
    '<p style="margin:120px;writing-mode:vertical-rl;font-size:80px;line-height:0.8"><span>First column</span><br><span>Second column</span></p>',
    '<div style="position:absolute;left:300px;top:100px;writing-mode:vertical-rl;font-size:60px;line-height:1">縦書きの見出しです</div><p style="position:absolute;left:280px;top:190px;margin:0;font-size:60px;line-height:1">Hi</p>',
    '<div style="position:absolute;left:600px;top:700px;transform:rotate(-90deg);transform-origin:left top;font-size:60px;line-height:1;white-space:nowrap">Rotated axis label text</div><p style="position:absolute;left:585px;top:220px;margin:0;font-size:60px;line-height:1">Hi</p>',
    `<p>${Array.from({ length: 200 }, (_, index) => `dense${index + 1}`).join(" ")}</p>`,
    '<div style="transform:scale(.7);transform-origin:0 0"><p style="margin:120px;font-size:80px;line-height:0.8"><span>First line of text</span><br><span>Second line of text</span></p></div>',
    '<div style="transform:scale(1.5);transform-origin:0 0"><div style="position:absolute;left:100px;top:100px;font-size:40px;line-height:1">Upper scaled label</div><div style="position:absolute;left:100px;top:124px;font-size:40px;line-height:1">Lower scaled label</div></div>',
    '<div style="position:absolute;left:300px;top:600px;transform:rotate(-90deg);transform-origin:0 0"><div style="position:absolute;left:0;top:0;font-size:40px;line-height:.5">Q1</div><div style="position:absolute;left:27px;top:0;font-size:40px;line-height:.5">Q2</div></div>',
    '<div style="margin:120px"><div style="font-size:24px;line-height:1.4;text-box:trim-both cap alphabetic">Chapter two · Platform</div><h1 style="margin:20px 0 0;font-size:128px;line-height:1.1;text-box:trim-both cap alphabetic">Ship it weekly</h1></div>'
      + '<details style="margin:0 120px;font-size:28px"><summary>Sources</summary><p style="margin:0;font-size:28px">Internal telemetry, weekly snapshots from the delivery pipeline</p></details><p style="margin:16px 120px 0;font-size:40px">Pilot teams cut their lead time</p>'
      + `<span style="${srOnly};font-size:40px">An accessible label for the chart</span><p style="margin:0 120px;font-size:40px">The chart follows this line</p>`,
  ]);
  const counted = [...words, "Alpha", "beta", "gamma", "unbelievable", "one", "two"].join(" ");
  const { slides } = report.viewports[0];
  const [nested, wrapped, padded, overlapping, tight, verticalTight, vertical, rotated, dense, scaledTight, scaledOverlapping, rotatedShort, unseen] = slides.map(slide => slide.probe);
  assert.equal(nested.textWords, 66);
  // The command's own summary names them, so nobody has to dig for a collision.
  assert.ok(report.warnings.includes("Slide 4: “Overlapping headline” and “Second block on top” overlap"));
  assert.ok(report.warnings.some((warning) => /^Slide 9: 200 words/.test(warning)));
  assert.match(report.warnings[1], /^Too small for somebody who reads alone: 16 px, .*: “word1 word2 .* \(slides 1, 9\)$/);
  assert.deepEqual(report.warnings.filter((warning) => /^Slide (1|2|3|5|6|10|13):/.test(warning)), []);
  assert.equal(nested.textChars, counted.length);
  assert.deepEqual(nested.densityWarnings, []);
  assert.equal(dense.textWords, 200);
  assert.equal(dense.densityWarnings.length, 1, "a truly dense slide still warns");
  assert.deepEqual(wrapped.overlapWarnings, [], `inline runs of one wrapped sentence`);
  assert.deepEqual(padded.overlapWarnings, [], `boxes that share only line-height padding`);
  assert.deepEqual(overlapping.overlapWarnings.map(row => [row.a.text, row.b.text]), [["Overlapping headline", "Second block on top"]]);
  assert.deepEqual(tight.overlapWarnings, [], `lines of one paragraph set with tight leading`);
  assert.deepEqual(verticalTight.overlapWarnings, [], `columns of one vertical paragraph set with tight leading`);
  assert.deepEqual(vertical.overlapWarnings.map(row => [row.a.text, row.b.text]), [["縦書きの見出しです", "Hi"]], `vertical text`);
  assert.deepEqual(rotated.overlapWarnings.map(row => [row.a.text, row.b.text]), [["Rotated axis label text", "Hi"]], `rotated text`);
  assert.deepEqual(scaledTight.overlapWarnings, [], `tight leading inside a wrapper scaled down`);
  assert.deepEqual(scaledOverlapping.overlapWarnings.map(row => [row.a.text, row.b.text]), [["Upper scaled label", "Lower scaled label"]], `lines overlapping inside a wrapper scaled up`);
  assert.deepEqual(rotatedShort.overlapWarnings.map(row => [row.a.text, row.b.text]), [["Q1", "Q2"]], `short tight labels colliding inside a rotated wrapper`);
  assert.deepEqual([unseen.overlapWarnings, unseen.hardFailures], [[], []], `a kicker and title under text-box-trim, the content of a closed details and a visually hidden label`);
});

test("QA warns about text an opaque element drawn above it hides, and not about text a viewer still sees", async (t) => {
  const text = top => `position:absolute;left:100px;top:${top}px;margin:0;font-size:40px`;
  const cover = top => `position:absolute;left:60px;top:${top - 40}px;width:900px;height:200px`;
  const { report } = await renderQa(t, [
    '<div style="position:absolute;left:100px;top:100px;width:900px;padding:0 0 300px;background:#fff;z-index:2;font-size:40px">Card title</div><p style="position:absolute;left:100px;top:200px;margin:0;font-size:40px">Body text hidden behind the card</p>',
    `<p style="${text(100)}">Caption under a photo</p><img src="image.svg" alt="" style="${cover(100)}">`
      + `<p style="${text(850)}">Label under a decorative circle</p><svg width="600" height="300" style="position:absolute;left:0;top:700px"><circle cx="300" cy="150" r="150" fill="teal"/></svg>`
      + `<p style="${text(500)}">Caption under an SVG image</p><svg width="1000" height="200" style="${cover(500)}"><image href="image.svg" width="1000" height="200" preserveAspectRatio="none"/></svg>`,
    '<img src="image.svg" alt="" style="position:absolute;left:0;top:0;width:1920px;height:1080px">'
      + '<div style="position:relative;margin:120px;padding:40px;width:900px;background:#fff"><h2 style="margin:0;font-size:60px">Card heading</h2><p style="margin:0;font-size:40px">Body on its own card</p></div>'
      + '<p style="position:relative;margin:0 120px;font-size:40px;color:#fff">Caption straight on the photo</p>'
      + '<div style="position:absolute;inset:0;z-index:2"></div>'
      + '<div style="position:absolute;inset:0;z-index:3;background:url(grain.svg);pointer-events:none"></div>'
      + '<div style="position:absolute;inset:0;z-index:4;background:rgba(0,0,0,.3)"></div>'
      + '<div style="position:absolute;inset:0;z-index:5;background:linear-gradient(transparent,rgba(0,0,0,.4))"></div>'
      + '<div style="position:absolute;inset:0;z-index:6;background:#000;opacity:.2"></div>'
      + '<svg width="1920" height="1080" style="position:absolute;left:0;top:0;z-index:7"><circle cx="500" cy="420" r="400" fill="teal" fill-opacity=".3"/></svg>',
    '<style>.lifted::after{content:"";position:absolute;left:0;right:0;top:100%;height:120px;background:rgba(0,0,0,.25)}</style>'
      + '<div class="lifted" style="position:absolute;left:100px;top:100px;width:900px;height:200px;background:#fff;z-index:2"></div>'
      + '<p style="position:absolute;left:120px;top:330px;margin:0;font-size:40px">Text under the shadow strip of a card</p>'
      + '<p style="position:absolute;left:100px;top:700px;margin:0;font-size:40px">Label a connector line crosses</p>'
      + '<p style="position:absolute;left:1200px;top:300px;margin:0;font-size:40px;white-space:nowrap">Label under a ring</p>'
      + '<svg width="1920" height="1080" style="position:absolute;left:0;top:0;z-index:3"><line x1="0" y1="723" x2="1100" y2="723" stroke="#000" stroke-opacity=".3" stroke-width="12"/>'
      + '<circle cx="1365" cy="523" r="180" fill="teal" stroke="#000" stroke-opacity=".3" stroke-width="100"/></svg>',
    `<p style="${text(100)}">Text where a mask fades the panel out</p><div style="${cover(100)};background:#fff;mask-image:linear-gradient(transparent 0 50%,#000 100%)"></div>`
      + `<p style="${text(350)}">Text under a panel filtered faint</p><div style="${cover(350)};background:#000;filter:opacity(.1)"></div>`
      + `<p style="${text(600)}">Text beside a corner icon</p><div style="${cover(600)};width:1200px;background:url(image.svg) no-repeat right top/40px 40px"></div>`
      + `<p style="${text(850)}">Text under unpainted padding</p><div style="${cover(850)};height:80px;padding:120px 0 0;background:#000;background-clip:content-box"></div>`,
    '<style>.backdrop{position:absolute;inset:0;background:#14213d}.backdrop::after{content:"";position:absolute;inset:0;background:url(grain.svg);opacity:.12;z-index:5}</style>'
      + '<div class="backdrop"></div><div style="position:relative;z-index:1;padding:160px 120px;color:#fff"><h1 style="margin:0;font-size:110px;line-height:.95">Film grain over a dark backdrop</h1></div>',
    `<p style="${text(100)}">Text under a faint panel</p><div style="position:absolute;inset:0;opacity:.2"><div style="${cover(100)};background:#000"></div></div>`
      + `<p style="${text(500)}">Text under a faint shape</p><svg width="1000" height="300" style="position:absolute;left:0;top:400px"><g opacity=".2"><rect x="60" y="60" width="900" height="120" fill="#000"/></g></svg>`
      + `<p style="${text(900)};color:#fff">Caption on the vignette</p><svg width="1920" height="1080" style="position:absolute;left:0;top:0"><defs><linearGradient id="vig" x2="0" y2="1"><stop offset="0" stop-color="#000" stop-opacity="0"/><stop offset="1" stop-color="#000" stop-opacity=".3"/></linearGradient></defs><rect width="1920" height="1080" fill="url(#vig)"/></svg>`,
  ], { "image.svg": image, "grain.svg": '<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24"><circle cx="3" cy="3" r="1"/></svg>' });
  const { slides } = report.viewports[0];
  const [card, layers, seen, unjudged, unpainted, overlaid, faint] = slides.map(slide => slide.probe.coveredTextWarnings.map(row => [row.element.text, row.coveredBy.tag, row.coveredBy.text]));
  assert.deepEqual(card, [["Body text hidden behind the card", "div", "Card title"]], `text behind another element's opaque card`);
  assert.deepEqual(layers, [["Caption under a photo", "img", ""], ["Label under a decorative circle", "circle", ""], ["Caption under an SVG image", "image", ""]], `an image, a filled SVG shape and an SVG image drawn above text`);
  assert.deepEqual(seen, [], `own card, image below, transparent, pointer-events:none and translucent layers`);
  assert.deepEqual(unjudged, [], `a translucent pseudo-element strip outside an opaque card, a line's stroke and a ring's stroke outside its fill`);
  assert.deepEqual(unpainted, [], `a cover a mask fades out or a filter makes faint, a background image, a background colour not painted to the border box`);
  assert.deepEqual(overlaid, [], `a pseudo-element drawn above text by an element whose opaque background lies below it`);
  assert.deepEqual(faint, [], `covers inside a translucent wrapper and a shape filled with a gradient`);
  assert.deepEqual(slides.map(slide => slide.probe.hardFailures), [[], [], [], [], [], [], []], `covered text warns without failing the slide`);
});

test("QA exempts a declared graphic bleed and still fails text or undeclared overflow", async (t) => {
  const { report, sheet } = await renderQa(t, [
    '<h1 style="margin:120px;font-size:80px">Declared bleed</h1><svg data-bleed class="orb" width="600" height="600" style="position:absolute;right:-200px;top:-200px"><circle cx="300" cy="300" r="300" fill="teal"/></svg><img data-bleed src="image.svg" alt="" style="position:absolute;left:-100px;bottom:-100px;width:400px;height:400px"><div data-bleed style="position:absolute;left:1700px;top:700px;width:600px;height:600px;background:navy"></div>'
      + '<style>.ring::after{content:"";display:block;height:100%;border-radius:50%;background:gold}</style><div data-bleed class="ring" style="position:absolute;left:800px;top:900px;width:400px;height:400px"></div>'
      + '<svg width="0" height="0" style="position:absolute"><symbol id="dot" viewBox="0 0 10 10"><title>Dot</title><circle cx="5" cy="5" r="5" fill="orange"/></symbol></svg><svg data-bleed class="mark" width="400" height="400" style="position:absolute;left:-150px;top:500px"><use href="#dot"/></svg>'
      + '<svg data-bleed class="arrow" width="400" height="200" style="position:absolute;left:1700px;top:300px"><defs><linearGradient id="fade" gradientUnits="userSpaceOnUse" x2="300"><stop offset="0" stop-color="teal"/><stop offset="1" stop-color="navy"/></linearGradient>'
      + '<marker id="head" markerWidth="10" markerHeight="10" refX="5" refY="5"><path d="M0,0 L10,5 L0,10 z"/></marker><mask id="soft"><rect width="400" height="200" fill="white"/></mask></defs>'
      + '<line x1="0" y1="100" x2="300" y2="100" stroke="url(#fade)" stroke-width="8" marker-end="url(#head)" mask="url(#soft)"/></svg>'
      + '<div data-bleed class="masked" style="position:absolute;left:-100px;top:250px;width:400px;height:200px;background:teal;mask-image:url(image.svg)"></div>',
    '<div data-bleed style="position:absolute;left:1700px;top:100px;width:600px;font-size:40px">Caption that runs off</div>',
    '<svg data-bleed width="600" height="200" style="position:absolute;left:1600px;top:400px"><text x="250" y="100" font-size="40">Label</text></svg>',
    '<style>.tag::before{content:"Caption that runs off the slide edge"}</style><div data-bleed class="tag" style="position:absolute;left:1500px;top:100px;width:800px;font-size:60px"></div>',
    '<svg width="0" height="0" style="position:absolute"><symbol id="lbl"><text x="0" y="80" font-size="60">Quarterly revenue by region</text></symbol></svg><svg data-bleed width="800" height="200" style="position:absolute;left:1500px;top:300px"><use href="#lbl"/></svg>',
    '<svg data-bleed width="400" height="200" style="position:absolute;left:1700px;top:300px"><use href="image.svg#square"/></svg>',
    '<div style="position:absolute;left:1700px;top:700px;width:600px;height:600px;background:red"></div>',
    '<div data-bleed style="position:absolute;left:1700px;top:100px;width:600px;height:200px"><template shadowrootmode="open"><p style="margin:0;font-size:40px">Caption in an open shadow tree</p></template></div>',
    '<svg width="0" height="0" style="position:absolute"><marker id="callout" markerWidth="300" markerHeight="80" refY="40" markerUnits="userSpaceOnUse"><text y="50" font-size="40">Peak</text></marker></svg>'
      + '<svg data-bleed width="600" height="200" style="position:absolute;left:1600px;top:400px"><polyline points="0,150 200,100" fill="none" stroke="black" stroke-width="4" marker-end="url(#callout)"/></svg>',
    '<svg width="0" height="0" style="position:absolute"><pattern id="stamp" width="200" height="100" patternUnits="userSpaceOnUse"><text y="60" font-size="40">Draft</text></pattern></svg>'
      + '<svg data-bleed width="600" height="200" style="position:absolute;left:1600px;top:650px"><rect width="600" height="200" fill="url(#stamp)"/></svg>',
    '<svg width="0" height="0" style="position:absolute"><mask id="reveal"><text y="120" font-size="120" fill="white">Reveal</text></mask></svg><div data-bleed style="position:absolute;left:1500px;top:800px;width:800px;height:200px;background:navy;mask-image:url(#reveal)"></div>',
    '<svg data-bleed width="600" height="200" style="position:absolute;left:1600px;top:400px"><rect width="600" height="200" fill="url(image.svg#square)"/></svg>',
    `<div data-bleed style="position:absolute;left:1500px;top:300px;width:800px;height:100px;font-size:60px;display:list-item;list-style:inside 'Peak revenue in Q3 '"></div>`,
    '<div data-bleed style="position:absolute;left:1700px;top:100px;width:600px;height:200px;background:teal"><input value="Typed value that runs off the slide" style="width:600px;font-size:40px"></div>',
  ], { "image.svg": image });
  assert.equal(report.ok, false);
  const overflowing = [["div"], ["svg", "text"], ["div"], ["svg", "use"], ["svg"], ["div"], ["div"], ["svg"], ["svg", "rect"], ["div"], ["svg", "rect"], ["div"], ["div", "input"]];
  const { slides } = report.viewports[0];
  const [declared, ...failed] = slides;
  assert.equal(declared.ok, true);
  assert.deepEqual(declared.probe.hardFailures, []);
  assert.deepEqual(declared.probe.overflowElements, []);
  assert.deepEqual(declared.probe.bleedElements.map(row => [row.tag, row.name ?? ""]), [["svg", "orb"], ["img", ""], ["div", ""], ["div", "ring"], ["svg", "mark"], ["svg", "arrow"], ["div", "masked"]], `every declared bleed is listed`);
  for (const [index, slide] of failed.entries()) {
    assert.equal(slide.ok, false, `slide ${slide.index}`);
    assert.deepEqual(slide.probe.hardFailures, ["slide_bounds_overflow"], `slide ${slide.index}`);
    assert.deepEqual(slide.probe.overflowElements.map(row => row.tag), overflowing[index], `slide ${slide.index}`);
    assert.deepEqual(slide.probe.bleedElements, [], `slide ${slide.index}`);
  }
  const cards = sheet.match(/<article[\s\S]*?<\/article>/g).map(card => card.match(/<strong>declared bleeds:<\/strong> (\d+)/)?.[1] ?? null);
  assert.deepEqual(cards, ["7", ...overflowing.map(() => null)], "the contact sheet marks each card whose slide declares bleeds, with their count");
});

test("QA fails text that runs past the slide from a box inside it unless something inside the slide may hide it", async (t) => {
  const runsOff = "position:absolute;margin:0;font-size:60px;white-space:nowrap";
  const { report } = await renderQa(t, [
    `<p style="${runsOff};left:1280px;top:200px;width:600px">A headline that runs well past its own box</p>`,
    '<p style="position:absolute;left:100px;top:940px;width:700px;height:120px;margin:0;font-size:48px;line-height:1.25">A caption set in a fixed-height box whose wrapped lines keep going below the bottom edge of the slide</p>',
    `<p data-bleed style="${runsOff};left:1280px;top:200px;width:600px">Declared bleed text that runs off</p>`,
    '<div style="position:absolute;left:1800px;top:500px;width:0;white-space:nowrap;font-size:40px">An anchored label that runs off</div>',
    '<h1 style="position:absolute;left:100px;top:4px;margin:0;font-size:160px;line-height:.8">Tight headline</h1>'
      + `<div style="position:absolute;left:1280px;top:400px;width:600px;clip-path:inset(0)"><p style="margin:0;font-size:60px;white-space:nowrap">A ticker its strip clips on purpose</p></div>`
      + `<div style="position:absolute;left:1280px;top:500px;width:600px;mask-image:linear-gradient(90deg,#000 80%,transparent)"><p style="margin:0;font-size:60px;white-space:nowrap">A ticker its mask fades out</p></div>`
      + `<p style="${runsOff};left:1500px;top:600px;width:300px;visibility:hidden">Hidden text that would run off</p>`
      + `<div style="opacity:0"><p style="${runsOff};left:1500px;top:700px;width:300px">Faded-out text that would run off</p></div>`
      + `<p style="${runsOff};left:1500px;top:800px;display:none">Text that is never rendered</p>`
      + '<div style="position:absolute;left:0;top:1000px;transform:rotate(-90deg);transform-origin:0 0;font-size:60px;line-height:.9;white-space:nowrap">Revenue by quarter</div>'
      + '<div style="position:absolute;left:0;top:440px;width:120px;height:120px;transform:rotate(-90deg);transform-origin:0 0;font-size:60px;line-height:.9;white-space:nowrap">Margin by Q</div>'
      + '<div style="position:absolute;left:1280px;top:300px;width:600px;contain:paint"><p style="margin:0;font-size:60px;white-space:nowrap">A ticker that its strip contains on purpose</p></div>'
      + '<div style="position:absolute;right:96px;top:56px;font-size:360px;font-weight:800;text-box:trim-both cap alphabetic">03</div>'
      + '<details style="position:absolute;left:400px;bottom:60px;max-width:1200px;font-size:24px"><summary>Sources</summary><p style="margin:8px 0 0">Industry survey 2025, n=1,240 buyers; vendor filings for fiscal years 2022 to 2025; analyst interviews conducted in October.</p></details>'
      + `<span style="${srOnly};left:1700px;top:900px;font-size:40px">An accessible label for the chart that follows</span>`,
    `<div style="position:absolute;left:1280px;top:400px;width:600px;overflow:hidden"><p style="margin:0;font-size:60px;white-space:nowrap">A ticker its strip clips on purpose</p></div>`,
    `<p style="${runsOff};left:1500px;top:300px;width:300px;line-height:0">A headline set solid that runs off</p>`,
    '<style>.slide:has(> .own){white-space:nowrap;font-size:60px;padding:120px}</style><i class="own"></i>A sentence typed straight into the slide that runs well past its right edge and keeps on going',
  ]);
  const { slides } = report.viewports[0];
  const [nowrap, fixedHeight, declared, anchored, silent, clipped, solid, own] = slides.map(slide => slide.probe);
  for (const [name, probe, tag] of [["nowrap", nowrap, "p"], ["fixed height", fixedHeight, "p"], ["data-bleed", declared, "p"], ["zero-width box", anchored, "div"], ["zero line height", solid, "p"], ["the slide's own text", own, "section"]]) {
    assert.deepEqual(probe.hardFailures, ["slide_bounds_overflow"], `${name}`);
    assert.deepEqual(probe.overflowElements.map(row => row.tag), [tag], `${name}`);
  }
  assert.deepEqual([silent.hardFailures, silent.overflowElements], [[], []], `tight leading at an edge, unrotated or rotated, in a square box or under text-box-trim; a clip path, a mask, paint containment; hidden, transparent, unrendered and closed-details text; a visually hidden label`);
  assert.deepEqual([clipped.hardFailures, clipped.overflowElements], [["internal_clipping"], []], `text an overflow clip cuts is internal clipping`);
});

test("the producer rejects retired, unknown and duplicate options before touching disk", async t => {
  const root = await files(t);
  const paths = [join(root, "deck.html"), join(root, "deck.pdf")];
  const proof = join(root, "proof.json");
  for (const flags of [["--delivery", "library"], ["--typo"], ["--compact", "--compact"], ["--proof", proof, "--proof", proof]]) {
    await assert.rejects(execute(process.execPath, [join(producer, "scripts/export_pdf.mjs"), ...paths, ...flags]), /usage:/);
  }
  await assert.rejects(execute(process.execPath, [join(producer, "scripts/render_qa.mjs"), paths[0], "--out", proof, "--delivery", "local"]), /usage:/);
  for (const path of [proof, paths[1]]) await assert.rejects(access(path));
  const sheet = join(root, "contact-sheet.html");
  await writeFile(sheet, "source");
  await symlink(root, join(root, "alias"));
  await assert.rejects(execute(process.execPath, [join(producer, "scripts/render_qa.mjs"), sheet, "--out", join(root, "alias")]), /separate proof folder/);
  assert.equal(await readFile(sheet, "utf8"), "source");
});

test("a PDF destination cannot replace the deck or its resources directly or by a link", async t => {
  const root = await files(t, { local: true, count: 1 });
  const deck = join(root, "deck.html");
  const script = join(root, "runtime.js");
  const sym = join(root, "source.pdf");
  const hard = join(root, "linked.pdf");
  await symlink(deck, sym);
  await link(script, hard);
  const before = await Promise.all([deck, script].map(path => readFile(path)));
  for (const output of [deck, script, sym, hard]) {
    await assert.rejects(execute(process.execPath, [join(producer, "scripts/export_pdf.mjs"), deck, output]), /usage:|symlink, hard link/);
  }
  assert.deepEqual(await Promise.all([deck, script, sym, hard].map(path => readFile(path))), [...before, ...before]);
});

// The report the PDF exporter writes before capture starts, and leaves behind when a run is interrupted.
const interruptedPdfReport = {
  schema_version: 2, ok: false, deck: "deck.html", pdf: "deck.pdf", compact: false, viewport: { width: 1920, height: 1080 },
  slideCount: 0, pageCount: 0, bytes: 0, errors: ["capture_incomplete"],
};

test("PDF export carries the deck title and never overwrites another file as its report", async (t) => {
  const root = await files(t, { local: true, count: 2, title: "R&amp;D — Café review" });
  const proof = join(root, "proof");
  await mkdir(proof);
  const pdf = join(root, "deck.pdf");
  const exportTo = report => execute(process.execPath, [join(producer, "scripts/export_pdf.mjs"), join(root, "deck.html"), pdf, "--proof", report]);
  const renderReport = join(proof, "report.json");
  await writeFile(renderReport, `${JSON.stringify({ schema_version: 3, ok: true, viewports: [] })}\n`);
  const unrelated = [
    { pdf: "", pageCount: null },
    { pdf: "reading-list.pdf", pageCount: 12, title: "Reading list" },
    { ...interruptedPdfReport, viewport: "1920x1080" },
    { ...interruptedPdfReport, owner: "another tool" },
  ];
  for (const [index, value] of unrelated.entries()) await writeFile(join(proof, `other-${index}.json`), `${JSON.stringify(value)}\n`);
  for (const target of [renderReport, join(root, "deck.html"), ...unrelated.map((_, index) => join(proof, `other-${index}.json`))]) {
    const before = await readFile(target, "utf8");
    await assert.rejects(exportTo(target), /not an earlier PDF export report|usage:/, target);
    assert.equal(await readFile(target, "utf8"), before, target);
  }
  await assert.rejects(access(pdf), "a refused report target stops the export before it writes");
  await assert.rejects(exportTo(pdf), /usage:/);
  await assert.rejects(access(pdf), "the PDF cannot be its own report");
  const pdfReport = join(proof, "pdf-report.json");
  await writeFile(pdfReport, `${JSON.stringify(interruptedPdfReport, null, 2)}\n`);
  for (let run = 0; run < 2; run += 1) {
    await exportTo(pdfReport);
    assert.equal(JSON.parse(await readFile(pdfReport, "utf8")).ok, true, "its own earlier report, interrupted or complete, is replaced");
  }
  const before = await readFile(pdf);
  assert.equal((await PDFDocument.load(before)).getTitle(), "R&D — Café review");

  // Notes in a PDF somebody received survive the next export, whichever way their reader saves:
  // added after our bytes, or written anew with our name still in it.
  const report = await readFile(pdfReport, "utf8");
  const reader = await PDFDocument.load(before, { updateMetadata: false });
  reader.addPage();
  assert.match(reader.getProducer(), /Deck Studio/);
  for (const noted of [Buffer.concat([before, Buffer.from("\n%%EOF\n")]), Buffer.from(await reader.save())]) {
    await writeFile(pdf, noted);
    await assert.rejects(exportTo(pdfReport), /someone’s notes or edits/);
    assert.deepEqual(await readFile(pdf), noted);
    assert.equal(await readFile(pdfReport, "utf8"), report);
  }
  await writeFile(pdf, before);

  // An export from before the seal is known by its report, also after a new one has failed.
  const older = before.subarray(0, before.lastIndexOf("\n%"));
  await writeFile(pdf, older);
  await assert.rejects(execute(process.execPath, [join(producer, "scripts/export_pdf.mjs"), join(root, "deck.html"), pdf]), /name that with --proof/);
  await writeFile(pdfReport, JSON.stringify({ ...JSON.parse(report), bytes: older.length, artifact: identity("deck.pdf", older) }));
  const page = await readFile(join(root, "deck.html"), "utf8");
  await writeFile(join(root, "deck.html"), page.replace("</body>", '<img src="gone.png"></body>'));
  await assert.rejects(exportTo(pdfReport));
  assert.deepEqual(await readFile(pdf), older);
  await writeFile(join(root, "deck.html"), page);
  await exportTo(pdfReport);
  await writeFile(pdf, before);

  // A dynamic request, absent from the source markup, turns even our own PDF
  // into a render input. A directory alias must not hide that collision.
  await symlink(root, join(root, "alias"));
  const deck = join(root, "deck.html");
  await writeFile(deck, (await readFile(deck, "utf8")).replace("</body>", '<script>new Image().src="deck.pdf"</script></body>'));
  await assert.rejects(execute(process.execPath, [join(producer, "scripts/export_pdf.mjs"), deck, join(root, "alias/deck.pdf")]),
    error => /pdf_target_is_a_source_file/.test(error.stdout));
  assert.deepEqual(await readFile(pdf), before);
});

test("unsafe names, links or inaccessible destinations leave the prior report and PDF alone", async t => {
  const root = await files(t);
  const out = join(root, "out");
  await mkdir(out);
  await symlink(out, join(root, "alias"));
  const pdf = join(out, "deck.pdf");
  const proof = join(out, "report.json");
  const exportTo = (report, output = pdf) => execute(process.execPath, [join(producer, "scripts/export_pdf.mjs"), join(root, "deck.html"), output, "--proof", report]);
  for (const name of ["deck.pdf", "DECK.PDF", "new/deck.pdf"]) {
    await assert.rejects(exportTo(join(root, "alias", name)), /usage:/);
  }
  assert.deepEqual(await readdir(out), []);
  const earlier = JSON.stringify(interruptedPdfReport);
  await writeFile(proof, earlier);
  await link(proof, pdf);
  await assert.rejects(exportTo(proof), /hard link/);
  await rm(pdf);
  await symlink(join(root, "nowhere.json"), join(root, "dangling.json"));
  await assert.rejects(exportTo(join(root, "dangling.json")), /symlink/);
  await assert.rejects(access(join(root, "nowhere.json")));
  await writeFile(pdf, "unrelated");
  await assert.rejects(exportTo(proof), /new PDF name/);
  assert.equal(await readFile(pdf, "utf8"), "unrelated");
  if (process.getuid() !== 0) {
    const locked = join(root, "locked");
    await mkdir(locked, { mode: 0o000 });
    try { await assert.rejects(exportTo(proof, join(locked, "deck.pdf")), /EACCES/); }
    finally { await chmod(locked, 0o700); }
  }
  assert.equal(await readFile(proof, "utf8"), earlier);
});
