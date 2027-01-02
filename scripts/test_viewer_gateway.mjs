// Synthetic accepted releases exercise the actual browser/gateway seam. These
// tests do not claim PDF rendering, visual acceptance or communication quality.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { fixture, fileIdentity, rebindReview, rewriteArtifact, writeRelease } from "../publisher/static-server/test/fixtures.mjs";

if (!process.env.DECKS_TEST_SKILL_ROOT) throw new Error("Set DECKS_TEST_SKILL_ROOT to a complete prepared Deck Studio package");
const producer = resolve(process.env.DECKS_TEST_SKILL_ROOT);
const { launchBrowser } = await import(pathToFileURL(join(producer, "scripts/browser_runtime.mjs")));

async function selected(f, id, { legacyReset = false } = {}) {
  const release = writeRelease(f.libraryRoot, id);
  if (legacyReset) { // the old literal-R button
    const name = "assets/deck.js", current = readFileSync(join(release.directory, name), "utf8");
    const old = current.replace(/<button\b[^>]*\bdata-action="reset"[^>]*>.*?<\/button>/s,
      '<button class="deck-button" type="button" data-action="reset" aria-label="Reset to first slide">R</button>');
    assert.notEqual(old, current);
    rewriteArtifact(release, name, old);
    for (const path of ["proof/report.json", "proof/pdf-report.json"]) {
      const report = JSON.parse(readFileSync(join(release.directory, path), "utf8"));
      report.source.files = report.source.files.map(row => row.path === name ? fileIdentity(name, old) : row);
      rewriteArtifact(release, path, JSON.stringify(report));
    }
    rebindReview(release);
  }
  const response = await f.api(`decks/${id}/publish`, { release_id: "r1" });
  assert.equal(response.status, 200, response.text);
  return release;
}

function deckFrame(page) {
  const frame = page.frames().find(candidate => candidate !== page.mainFrame());
  assert.ok(frame, "the canonical viewer has loaded its presentation frame");
  return frame;
}

async function currentSlide(page, number) {
  await page.waitForFunction(expected => {
    const child = document.querySelector("[data-deck-frame]")?.contentWindow;
    return child?.WebSlidesStudio?.current() === expected - 1 && location.hash === `#slide-${expected}`;
  }, number);
}

async function assertViewerBounds(page, viewport) {
  const bounds = await page.evaluate(() => {
    const element = document.querySelector("[data-deck-frame]");
    const { x, y, width, height, right, bottom } = element.getBoundingClientRect();
    const child = element.contentWindow;
    return { frame: { x, y, width, height, right, bottom }, child: { width: child.innerWidth, height: child.innerHeight },
      scrollWidth: document.documentElement.scrollWidth, clientWidth: document.documentElement.clientWidth };
  });
  assert.deepEqual(bounds.frame, { x: 0, y: 0, width: viewport.width, height: viewport.height,
    right: viewport.width, bottom: viewport.height }, "the presentation fills the viewport without reserved navigation space");
  assert.deepEqual(bounds.child, viewport, "the presentation's own viewport is not reduced by hosted navigation");
  assert.equal(bounds.scrollWidth, bounds.clientWidth, "no horizontal viewport overflow");
  assert.equal(await page.locator("header,.viewer-bar,[data-viewer-reveal],[data-viewer-fullscreen],[data-viewer-return]").count(), 0,
    "the gateway adds no second navigation surface outside the existing slide controls");
  return bounds;
}

async function pillShown(frame, expected) {
  await frame.waitForFunction(expected => {
    const controls = document.querySelector(".deck-controls");
    if (!controls) return false;
    const style = getComputedStyle(controls);
    // Shown means settled: opacity and the scale transform finish together, so
    // a measurement before then reads a slightly shrunken pill.
    return expected
      ? Number(style.opacity) === 1 && style.pointerEvents !== "none" && controls.getAnimations().length === 0
      : Number(style.opacity) <= .01;
  }, expected);
}

async function clickReturn(page, name) {
  const viewport = await page.evaluate(() => ({ width: innerWidth, height: innerHeight }));
  await page.mouse.move(viewport.width / 2, viewport.height / 2);
  const frame = deckFrame(page);
  await pillShown(frame, true);
  // As a hand does it: the way to the button keeps the controls on the screen, however slow the computer is.
  await frame.getByRole("link", { name, exact: true }).click({ force: true });
}

async function unchangedAfterKey(page, key, expectedUrl) {
  await page.keyboard.press(key);
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  assert.equal(page.url(), expectedUrl, `${key} must not hijack a browser or presentation action`);
}

test("hosted viewers enhance the existing pill without reducing the viewport or hijacking other input", async t => {
  const f = await fixture(t);
  const publicRelease = await selected(f, "public", { legacyReset: true });
  await selected(f, "private");
  writeRelease(f.libraryRoot, "private", "hidden");
  await f.api("decks/public/public", { public: true });
  const key = (await f.api("keys", { label: "Team", scope: "collection" })).json.data;
  const wrong = (await f.api("keys", { label: "Wrong team", scope: "collection" })).json.data;
  await f.api("decks/private/grant", { key_id: key.key_id });
  await f.api("decks/public/grant", { key_id: key.key_id });
  const browser = await launchBrowser();
  t.after(() => browser.close());

  for (const viewport of [{ width: 1440, height: 1000 }, { width: 390, height: 844 }]) {
    const context = await browser.newContext({ viewport });
    const page = await context.newPage();
    const errors = [];
    page.on("pageerror", error => errors.push(error.message));
    await page.goto(f.base);
    await page.getByRole("link", { name: "Open Title-public", exact: true }).click();
    await currentSlide(page, 1);
    const frame = deckFrame(page);
    assert.equal(new URL(frame.url()).pathname, "/decks/public/r1/deck.html");
    assert.equal(await frame.locator(".deck-controls").count(), 1);
    const home = frame.getByRole("link", { name: "Back to public decks", exact: true });
    assert.equal(await home.count(), 1);
    assert.equal(await home.getAttribute("href"), "/");
    assert.equal(await home.getAttribute("target"), "_top");
    assert.equal(await home.locator("svg").count(), 1);
    const reset = frame.getByRole("button", { name: "Reset to first slide", exact: true });
    assert.equal(await reset.locator("svg").count(), 1, "the accepted literal-R runtime is enhanced without republishing");
    assert.equal(await reset.getAttribute("title"), "Reset to first slide (R)");
    assert.equal(await reset.getAttribute("aria-keyshortcuts"), "R");
    assert.equal(await frame.locator(".deck-controls button").count(), 3);
    assert.equal(await frame.getByRole("button", { name: "Previous slide", exact: true }).count(), 1);
    assert.equal(await frame.getByRole("button", { name: "Next slide", exact: true }).count(), 1);
    assert.equal(await frame.locator(".deck-count").textContent(), "01/03");
    assert.equal(await page.locator("[data-deck-frame]").evaluate(element => document.activeElement === element), true,
      "the initial keyboard target is the presentation");
    const initialBounds = await assertViewerBounds(page, viewport);
    await page.keyboard.press("ArrowRight");
    await currentSlide(page, 2);
    await page.keyboard.press("End");
    await currentSlide(page, 3);
    await page.reload();
    await currentSlide(page, 3);
    await page.keyboard.press("r");
    await currentSlide(page, 1);
    await page.keyboard.press("End");
    await currentSlide(page, 3);
    await page.keyboard.press("R");
    await currentSlide(page, 1);
    const reloadedFrame = deckFrame(page);

    // Many presenters' clickers send B for "black screen"; the talk must not vanish.
    for (const key of ["b", "Escape"]) await unchangedAfterKey(page, key, page.url());

    await reloadedFrame.waitForFunction(() => document.querySelector(".deck-controls").dataset.visible === "false");
    await pillShown(reloadedFrame, false);
    assert.deepEqual(await assertViewerBounds(page, viewport), initialBounds, "auto-hiding the pill never resizes slides");
    await page.keyboard.press("Tab");
    await reloadedFrame.waitForFunction(() => document.querySelector(".deck-controls").contains(document.activeElement));
    await pillShown(reloadedFrame, true);
    await reloadedFrame.waitForFunction(() => document.querySelector(".deck-controls").dataset.visible === "false");
    await pillShown(reloadedFrame, true);
    assert.deepEqual(await assertViewerBounds(page, viewport), initialBounds, "focus keeps the existing pill visible without shifting the viewport");
    for (let index = 0; index < 4; index++) {
      if (await reloadedFrame.locator("[data-viewer-return]").evaluate(link => document.activeElement === link)) break;
      await page.keyboard.press("Tab");
    }
    assert.equal(await reloadedFrame.locator("[data-viewer-return]").evaluate(link => document.activeElement === link), true,
      "the home link is reachable through native tab order in the original pill");
    await page.keyboard.press("Enter");
    await page.waitForURL(`${f.base}/`);
    assert.equal(await page.getByRole("heading", { name: "Public decks.", exact: true }).count(), 1);
    await page.goto(`${f.base}/decks/public/r1/`);
    await currentSlide(page, 1);
    const printer = deckFrame(page).getByRole("link", { name: "Print or save the PDF", exact: true });
    assert.equal(await printer.evaluate(link => [link.href, link.target, link.rel].join(" ")), `${f.base}/decks/public/r1/deck.pdf _blank noopener`);
    const pill = await deckFrame(page).locator(".deck-controls").boundingBox();
    assert.ok(pill.x >= 0 && pill.x + pill.width <= viewport.width, "the pill fits the window");
    await page.emulateMedia({ media: "print" });
    assert.match(await page.locator("body").innerText(), /^This page doesn’t print\. .* a PDF with all 3 slides, one to a page\.$/);
    await page.emulateMedia({ media: "screen" });
    assert.deepEqual(errors, []);
    await context.close();
  }

  const touchViewport = { width: 390, height: 844 };
  const touchContext = await browser.newContext({ viewport: touchViewport, isMobile: true, hasTouch: true });
  const touchPage = await touchContext.newPage();
  await touchPage.goto(`${f.base}/decks/public/r1/`);
  await currentSlide(touchPage, 1);
  const touchFrame = deckFrame(touchPage);
  const touchBounds = await assertViewerBounds(touchPage, touchViewport);
  await pillShown(touchFrame, false);
  await touchPage.touchscreen.tap(195, 422);
  await pillShown(touchFrame, true);
  await currentSlide(touchPage, 1);
  assert.deepEqual(await assertViewerBounds(touchPage, touchViewport), touchBounds);
  const touchHome = touchFrame.getByRole("link", { name: "Back to public decks", exact: true });
  const hitTarget = await touchHome.boundingBox();
  assert.ok(hitTarget.width >= 44 && hitTarget.height >= 44, "the home icon has a usable touch target");
  // A phone zoomed to 200% has half the width.
  await touchPage.setViewportSize({ width: 195, height: 422 });
  await touchPage.touchscreen.tap(97, 100);
  await pillShown(touchFrame, true);
  const edges = await touchFrame.locator(".deck-controls > *").evaluateAll(all => all.map(one => one.getBoundingClientRect().toJSON()));
  assert.ok(edges.length > 4 && edges.every(box => box.left >= 0 && box.right <= 195 && box.top >= 0 && box.bottom <= 422), JSON.stringify(edges));
  await touchPage.waitForTimeout(2500);
  await pillShown(touchFrame, true); // A finger needs longer to find a button than a pointer that is already moving.
  await touchHome.tap();
  await touchPage.waitForURL(`${f.base}/`);
  assert.equal(await touchPage.evaluate(() => document.documentElement.scrollWidth), 195, "the gallery fits it too");
  await touchContext.close();

  const session = await f.login(key.secret);
  const keyed = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
  await keyed.addCookies([{ name: "decks_session", value: session.cookie.split("=").slice(1).join("="), url: f.base }]);
  const page = await keyed.newPage();
  await page.goto(`${f.base}/collection`);
  await page.getByRole("link", { name: "Open Title-private", exact: true }).click();
  await currentSlide(page, 1);
  assert.equal(await deckFrame(page).locator("[data-viewer-return]").getAttribute("href"), "/collection");
  await page.keyboard.press("End");
  await currentSlide(page, 3);
  await clickReturn(page, "Back to collection");
  await page.waitForURL(`${f.base}/collection`);
  assert.equal(await page.getByRole("heading", { name: "Team", exact: true }).count(), 1);
  await page.goto(`${f.base}/decks/private/r1/#slide-2`);
  await currentSlide(page, 2);
  await page.reload();
  await currentSlide(page, 2);
  await clickReturn(page, "Back to collection");
  await page.waitForURL(`${f.base}/collection`);
  // Public-gallery arrival remains explicit even for an authenticated reader.
  await page.goto(f.base);
  await page.getByRole("link", { name: "Open Title-public", exact: true }).click();
  await currentSlide(page, 1);
  await clickReturn(page, "Back to public decks");
  await page.waitForURL(`${f.base}/`);

  for (const leaf of ["deck.html", "assets/deck.js"]) {
    const raw = await page.request.get(`${f.base}/decks/public/r1/${leaf}`);
    assert.equal(await raw.text(), readFileSync(join(publicRelease.directory, leaf), "utf8"), "hosted enhancement leaves accepted artifact bytes unchanged");
    assert.doesNotMatch(await raw.text(), /data-viewer-return|viewer-bar/);
    if (leaf.endsWith(".js")) assert.match(await raw.text(), /aria-label="Reset to first slide">R<\/button>/);
  }
  assert.equal((await page.goto(`${f.base}/decks/private/hidden/`)).status(), 404);
  assert.equal(await page.locator("[data-deck-frame]").count(), 0);
  await f.api(`keys/${key.key_id}/revoke`, {});
  assert.equal((await page.goto(`${f.base}/decks/private/r1/`)).status(), 401);
  assert.equal(await page.locator("[data-deck-frame]").count(), 0);
  await keyed.close();

  const wrongSession = await f.login(wrong.secret);
  const outsider = await browser.newContext();
  await outsider.addCookies([{ name: "decks_session", value: wrongSession.cookie.split("=").slice(1).join("="), url: f.base }]);
  const denied = await outsider.newPage();
  assert.equal((await denied.goto(`${f.base}/decks/private/r1/`)).status(), 403);
  assert.equal(await denied.locator("[data-deck-frame]").count(), 0);
  await outsider.close();
});

test("a visitor gets from the empty public gallery into a private deck by typing a key", async t => {
  const f = await fixture(t);
  await selected(f, "solo");
  await selected(f, "other");
  const single = (await f.api("keys", { label: "One deck", scope: "collection" })).json.data;
  const team = (await f.api("keys", { label: "Two decks", scope: "collection" })).json.data;
  for (const [deck, key] of [["solo", single], ["solo", team], ["other", team]]) {
    assert.equal((await f.api(`decks/${deck}/grant`, { key_id: key.key_id })).status, 200);
  }
  const browser = await launchBrowser();
  t.after(() => browser.close());

  // No cookie is planted here: every step is one the visitor takes on the page.
  for (const [entry, options] of [
    [/^Enter an access key/, { viewport: { width: 1440, height: 1000 } }],
    ["Enter access key", { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true }],
  ]) {
    const context = await browser.newContext(options);
    const page = await context.newPage();
    const errors = [];
    page.on("pageerror", error => errors.push(error.message));
    const enter = async (key, button = "Open your collection") => {
      await page.getByLabel("Your access key", { exact: true }).fill(key);
      await page.getByRole("button", { name: button, exact: true }).click();
    };

    await page.goto(f.base);
    assert.equal(await page.getByRole("heading", { name: "No public decks yet.", exact: true }).count(), 1);
    await page.getByRole("link", { name: entry, exact: true }).click();
    await enter("not-a-key");
    await page.getByRole("alert").getByText("That key doesn't work.").waitFor();
    assert.equal(await page.evaluate(() => document.activeElement.id), "access-key", "the next try starts in the field");

    // A key for one deck opens that deck, not the public page it came from.
    await enter(single.secret);
    await page.waitForURL(url => url.pathname === "/decks/solo/r1/");
    await currentSlide(page, 1);
    await clickReturn(page, "Back to collection");
    await page.waitForURL(`${f.base}/collection`);
    assert.equal(await page.getByRole("heading", { name: "One deck", exact: true }).count(), 1);

    // A key for several opens the collection to choose from.
    await page.getByRole("link", { name: "Change key", exact: true }).click();
    await page.getByText("You’re in One deck. A new key replaces the old one in every tab and closes any presentation it doesn’t open. A PDF that is already open stays open.", { exact: true }).waitFor();
    await enter(team.secret, "Use this key");
    await page.waitForURL(`${f.base}/collection`);
    assert.equal(await page.getByRole("heading", { name: "Two decks", exact: true }).count(), 1);
    await page.getByRole("link", { name: "Open Title-other", exact: true }).click();
    await currentSlide(page, 1);
    await page.goBack();
    await page.waitForURL(`${f.base}/collection`);

    await page.getByRole("button", { name: "Sign out", exact: true }).click();
    await page.waitForURL(`${f.base}/?signed_out`);
    await page.getByRole("status").getByText("You’re signed out").waitFor();
    assert.equal((await page.goto(`${f.base}/decks/solo/r1/`)).status(), 401, "signing out closes the deck again");

    // A link to one slide, its last slash lost, then the wrong letter's key, then the right one with a space.
    await page.goto(`${f.base}/decks/other/r1#slide-2`);
    await enter(single.secret, "Open deck");
    await page.getByText("The key you used opens One deck, but not this deck.").waitFor();
    await enter(` ${team.secret} `, "Change key and open deck");
    await currentSlide(page, 2);
    assert.equal(page.url(), `${f.base}/decks/other/r1/#slide-2`);
    assert.equal((await page.goto(`${f.base}/decks/other`)).status(), 404);
    await page.getByRole("link", { name: "Open Two decks", exact: true }).click();
    await page.waitForURL(`${f.base}/collection`);
    assert.deepEqual(errors, []);
    await context.close();
  }
});

test("a visitor's tabs agree after a sign-out, a new key and a download, and Back keeps the slide", async t => {
  const f = await fixture(t);
  await selected(f, "talk");
  await selected(f, "other");
  await selected(f, "open");
  await f.api("decks/open/public", { public: true });
  const team = (await f.api("keys", { label: "Team", scope: "collection" })).json.data;
  const one = (await f.api("keys", { label: "One", scope: "collection" })).json.data;
  for (const deck of ["talk", "other"]) await f.api(`decks/${deck}/grant`, { key_id: team.key_id });
  await f.api("decks/other/grant", { key_id: one.key_id });
  const browser = await launchBrowser();
  t.after(() => browser.close());
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 }, acceptDownloads: true });
  const errors = [];
  const tab = async path => {
    const page = await context.newPage();
    page.on("pageerror", error => errors.push(error.message));
    await page.goto(f.base + path);
    return page;
  };
  const shows = (page, heading) => page.getByRole("heading", { name: heading, exact: true, level: 1 }).waitFor();
  const enter = async (page, button, secret = team.secret) => {
    await page.getByLabel("Your access key", { exact: true }).fill(secret);
    await page.getByRole("button", { name: button, exact: true }).click();
  };

  const first = await tab("/login");
  await enter(first, "Open your collection");
  await shows(first, "Team");
  const list = await tab("/collection");
  const talk = await tab("/decks/talk/r1/#slide-2");
  await currentSlide(talk, 2);
  // Nothing that happens to keys closes a public deck.
  const open = await tab("/decks/open/r1/#slide-2");
  await currentSlide(open, 2);
  await open.evaluate(() => { window.sameTalk = true; });
  const typing = await tab("/login");
  await typing.getByLabel("Your access key", { exact: true }).fill("half a key");
  await typing.evaluate(() => window.addEventListener("beforeunload", () => sessionStorage.setItem("left", document.getElementById("access-key").value)));

  await first.getByRole("button", { name: "Sign out", exact: true }).click();
  await first.getByRole("status").getByText("You’re signed out").waitFor();
  await shows(list, "Your collection.");
  await shows(talk, "Open this deck.");
  // A key that was typed and never sent goes at once: loading the page again can take long, or fail.
  await typing.getByText("You’re in Team.").waitFor({ state: "detached" });
  assert.equal(await typing.evaluate(() => sessionStorage.getItem("left")), "");
  assert.equal(await typing.getByLabel("Your access key", { exact: true }).inputValue(), "");
  await typing.getByLabel("Your access key", { exact: true }).fill("half a key");

  // Two tabs loaded their key forms at the same moment; either one works.
  await enter(talk, "Open deck");
  await currentSlide(talk, 2);
  await shows(list, "Team");
  await first.getByRole("status").waitFor({ state: "detached" });
  // Nor does it close the talk behind somebody's back: the form says first what another key does.
  await typing.getByText("You’re in Team. A new key replaces the old one in every tab and closes any presentation it doesn’t open.").waitFor();
  assert.equal(await typing.getByLabel("Your access key", { exact: true }).inputValue(), "");
  await enter(typing, "Use this key");
  await shows(typing, "Team");

  // Back steps through the slides, out of the deck and into it again at the slide that was left.
  await talk.keyboard.press("ArrowRight");
  await currentSlide(talk, 3);
  await talk.goBack();
  await currentSlide(talk, 2);
  await talk.goForward();
  await currentSlide(talk, 3);
  await clickReturn(talk, "Back to collection");
  await talk.waitForURL(`${f.base}/collection`);
  await talk.goBack();
  await currentSlide(talk, 3);
  await talk.goBack();
  await currentSlide(talk, 2);

  // Access ran out: the download asks for the key, and what follows is about the file, not the form.
  const files = [];
  list.on("download", download => files.push(download.suggestedFilename()));
  await context.clearCookies();
  await list.getByRole("link", { name: "PowerPoint: Title-talk", exact: true }).click();
  await shows(list, "Open this deck.");
  assert.deepEqual(files, []);
  const download = list.waitForEvent("download");
  await enter(list, "Open deck");
  await download;
  await shows(list, "Your PowerPoint file is ready.");
  await list.goBack();
  await shows(list, "Team");
  await list.goForward();
  await shows(list, "Your PowerPoint file is ready.");
  await list.setViewportSize({ width: 160, height: 600 });
  await list.reload();
  await shows(list, "Your PowerPoint file is ready.");
  assert.equal(await list.evaluate(() => document.documentElement.scrollWidth), 160, "a small phone at 200% shows the whole page");
  await list.setViewportSize({ width: 1280, height: 800 });
  await list.getByRole("link", { name: "Open Team", exact: true }).click();
  await shows(list, "Team");
  assert.deepEqual(files, ["Title-talk.pptx"], "neither a reload nor Back nor leaving fetches the file again");

  // A new key closes the open deck it doesn't open and leaves the other one on its slide. A check that fails closes nothing.
  const other = await tab("/decks/other/r1/#slide-3");
  await currentSlide(other, 3);
  await other.evaluate(() => { window.sameTalk = true; });
  const checked = request => request.method() === "HEAD";
  await talk.route("**/decks/talk/r1/", route => checked(route.request()) ? route.abort() : route.continue());
  const answers = [talk.waitForEvent("requestfailed", checked), other.waitForEvent("response", answer => checked(answer.request()))];
  await list.goto(`${f.base}/login`);
  await enter(list, "Use this key", one.secret);
  assert.equal((await Promise.all(answers))[1].status(), 200);
  await currentSlide(talk, 2);
  await talk.unrouteAll();
  // While the page loads again, coming back to its tab once more doesn't start that over.
  const checks = [];
  talk.on("request", request => { if (checked(request)) checks.push(request.url()); });
  await talk.route("**/decks/talk/r1/", async route => {
    if (!checked(route.request())) await new Promise(resolve => setTimeout(resolve, 400));
    await route.continue();
  });
  await talk.evaluate(() => {
    window.dispatchEvent(new Event("focus"));
    setTimeout(() => window.dispatchEvent(new Event("focus")), 200);
  });
  await shows(talk, "Open this deck.");
  assert.equal(checks.length, 1);
  await talk.getByText("The key you used opens One, but not this deck.").waitFor();
  await currentSlide(other, 3);
  assert.equal(await other.evaluate(() => window.sameTalk), true, "a talk the new key opens is never interrupted");

  // That answer settles the new key: once access runs out, neither a return to the talk nor another setting ends it.
  await context.clearCookies({ name: "decks_session" });
  const asked = [];
  other.on("request", request => asked.push(request.method()));
  await other.evaluate(() => window.dispatchEvent(new Event("focus")));
  await list.evaluate(() => localStorage.setItem("decks.theme", "light"));
  await other.evaluate(() => new Promise(resolve => setTimeout(resolve, 200)));
  assert.deepEqual(asked, []);

  // The next key can't open it any more, because another release has taken its place. That ends no public talk.
  for (const deck of ["other", "open"]) {
    writeRelease(f.libraryRoot, deck, "r2");
    assert.equal((await f.api(`decks/${deck}/publish`, { release_id: "r2" })).status, 200);
  }
  await list.goto(`${f.base}/login`);
  let answered = open.waitForEvent("response", answer => checked(answer.request()));
  await enter(list, "Open your collection", team.secret);
  await shows(other, "There's nothing at this address.");
  assert.equal((await answered).status(), 404);
  await open.route("**/decks/open/r1/", route => route.abort());
  answered = open.waitForEvent("requestfailed", checked);
  await list.getByRole("button", { name: "Sign out", exact: true }).click();
  await answered;
  await currentSlide(open, 2);
  assert.equal(await open.evaluate(() => window.sameTalk), true, "a public deck stays open throughout");
  assert.deepEqual(errors, []);
  await context.close();
});

test("the key page follows its address and the other tabs, and says when nothing was checked", async t => {
  const f = await fixture(t);
  await selected(f, "talk");
  await selected(f, "other");
  const team = (await f.api("keys", { label: "Team", scope: "collection" })).json.data;
  for (const deck of ["talk", "other"]) await f.api(`decks/${deck}/grant`, { key_id: team.key_id });
  const one = (await f.api("keys", { label: "One", scope: "collection" })).json.data;
  await f.api("decks/other/grant", { key_id: one.key_id });
  const browser = await launchBrowser();
  t.after(() => browser.close());
  // A phone on its side, zoomed in to 200%, with the browser's own bars.
  const height = 130;
  const context = await browser.newContext({ viewport: { width: 426, height } });
  const [first, second] = [await context.newPage(), await context.newPage()];
  const errors = [];
  for (const page of [first, second]) page.on("pageerror", error => errors.push(error.message));
  const enter = async (page, key) => {
    await page.getByLabel("Your access key", { exact: true }).fill(key);
    await page.keyboard.press("Enter");
  };
  // Somebody signs in or out in the same browser. Not from one of the two windows: those load again when that happens.
  const elsewhere = async (path, body = "") => {
    const answer = await context.request.post(f.base + path, { headers: { accept: "application/json", origin: f.base, "content-type": "application/x-www-form-urlencoded" }, data: body });
    assert.equal(answer.status(), 200);
  };
  // A window that is about to load again for another visit mustn't be sent anywhere before it has.
  const settled = page => page.waitForFunction(() => document.readyState === "complete"
    && document.documentElement.dataset.visit === /(?:^|; )decks_visit=([^;]*)/.exec(document.cookie)?.[1]);
  const alert = async (page, words) => {
    const message = page.getByRole("alert").getByText(words);
    await message.waitFor();
    const { top, bottom } = await message.evaluate(element => element.getBoundingClientRect().toJSON());
    assert.ok(top >= 0 && bottom <= height, `"${words}" stands at ${top} to ${bottom}`);
    assert.equal(await page.getByRole("alert").count(), 1);
  };

  await first.goto(`${f.base}/decks/talk/r1/#slide-3`);
  await first.getByRole("heading", { name: "Open this deck." }).click();
  assert.equal(await first.evaluate(() => document.activeElement.id), "", "Safari would come back to what has the focus, not to where someone was");
  await first.keyboard.press("Tab");
  await first.getByRole("link", { name: "Skip to content", exact: true }).press("Enter");
  assert.equal(await first.evaluate(() => document.activeElement.id), "main");
  assert.equal(new URL(first.url()).hash, "#slide-3", "the address still names the slide to open");
  await context.setOffline(true);
  await enter(first, team.secret);
  const field = first.getByLabel("Your access key", { exact: true });
  const kept = async words => {
    await alert(first, words);
    assert.deepEqual([await field.inputValue(), await field.getAttribute("aria-invalid")], [team.secret, null], "the key is still there for the next try");
  };
  await kept("This site isn’t answering.");
  await context.setOffline(false);
  // Something on the way answers instead of the gallery, or too many people ask at once: neither says anything about the key.
  for (const [reply, words] of [
    [{ status: 502, contentType: "text/html", body: '<p role="alert">Bad gateway</p>' }, "This site isn’t answering."],
    [{ status: 401, contentType: "text/html", body: '<p role="alert"></p>' }, "This site isn’t answering."],
    [{ status: 401, json: { message: "Unauthorized" } }, "This site isn’t answering."],
    [{ status: 401, json: { ok: false, error: { code: "proxy", message: "Proxy login required" } } }, "This site isn’t answering."],
    [{ status: 502, json: { ok: false, error: { message: "Upstream down" } } }, "This site isn’t answering."],
    [{ status: 429, json: [] }, "This site isn’t answering."],
    [{ status: 429, json: { ok: false, error: { code: "busy", message: { retry: 60 } } } }, "This site isn’t answering."],
    [{ status: 503, json: { ok: false, error: { code: "busy", message: "Backend overloaded" } } }, "This site isn’t answering."],
    [{ status: 502, json: { ok: false, error: { code: "key_refused", message: "Upstream refused" } } }, "This site isn’t answering."],
    [{ status: 401, json: { ok: true, error: { code: "key_refused", message: "Upstream refused" } } }, "This site isn’t answering."],
    [{ status: 401, json: { ok: false, error: { code: "key_refused", message: "  " } } }, "This site isn’t answering."],
    [{ status: 500, json: { ok: true, data: { location: "/portal" } } }, "This site isn’t answering."],
    [{ status: 200, json: { ok: true, data: { location: ["/portal"] } } }, "This site isn’t answering."],
    [{ status: 200, json: { ok: true } }, "This site isn’t answering."],
    [{ status: 302, headers: { location: "/healthz" } }, "This site isn’t answering."],
    [{ status: 429, json: { ok: false, error: { code: "busy", message: "Wait a minute." } } }, "Wait a minute."],
    [{ status: 200, json: { ok: true, data: { location: "/collection" } } }, "Your browser didn’t keep this site’s cookie"],
  ]) {
    await first.route("**/login", route => route.fulfill(reply));
    await enter(first, team.secret);
    await kept(words);
    await first.unrouteAll();
  }
  await enter(first, "half a key");
  await alert(first, "That key doesn't work.");
  assert.equal(await field.getAttribute("aria-invalid"), "true");
  // The answer about a mistyped key comes after the right one has taken its place.
  let release;
  const held = new Promise(resolve => { release = resolve; });
  await first.route("**/login", async route => { await held; await route.continue(); });
  await enter(first, "wrong");
  await field.fill(team.secret);
  release();
  await first.locator("form:not([data-asking])").waitFor();
  assert.deepEqual([await field.inputValue(), await field.getAttribute("aria-invalid"), await first.getByRole("alert").count()], [team.secret, null, 0]);
  await field.fill("");
  await first.unrouteAll();

  // The key opens the slide in the address, not the one the page was loaded with. The tab that failed then follows.
  await second.goto(`${f.base}/decks/talk/r1/#slide-3`);
  await second.goto(`${f.base}/decks/talk/r1/#slide-2`);
  // Someone gives up on a slow connection just then, and tries again: the page still knows where it was going.
  await second.route("**/decks/talk/r1/", () => {});
  const leaving = second.waitForEvent("requestfailed");
  await second.evaluate(() => window.addEventListener("beforeunload", () => setTimeout(() => window.stop(), 300)));
  await enter(second, team.secret);
  await leaving;
  await second.unrouteAll();
  await second.reload();
  await currentSlide(second, 2);
  await first.waitForURL(`${f.base}/decks/talk/r1/#slide-3`);
  await currentSlide(first, 3);

  await second.goto(`${f.base}/collection`);
  await context.setOffline(true);
  await second.getByRole("button", { name: "Sign out", exact: true }).click();
  const unsure = "This site isn’t answering, so you may still be signed in.";
  await alert(second, unsure);
  await context.setOffline(false);
  const signOut = second.getByRole("button", { name: "Sign out", exact: true });
  const status = async () => (await context.request.get(`${f.base}/collection`)).status();
  for (const reply of [{ status: 503, contentType: "text/html", body: "" }, { status: 302, headers: { location: "/healthz" } },
    { status: 200, json: { ok: true, data: { location: "https://elsewhere.invalid/signed-out" } } },
    { status: 401, json: { ok: false, error: { code: "key_refused", message: "Proxy login required" } } }]) {
    await second.route("**/logout", route => route.fulfill(reply));
    await signOut.click();
    await alert(second, unsure);
    await second.unrouteAll();
    assert.equal(await status(), 200);
  }

  // Whatever part of an answer is lost, nobody is told what the page can't know.
  let lost;
  let broken;
  f.server.prependListener("request", (request, response) => {
    if (request.url === lost) response.end = () => request.socket.destroy();
    // The cookies arrive, the rest doesn't.
    if (request.url === broken && request.method === "POST") response.end = () => {
      response.write("{");
      setTimeout(() => request.socket.destroy(), 50);
    };
  });
  lost = "/logout";
  await signOut.click();
  await alert(second, unsure);
  assert.equal(await status(), 401);
  lost = "";
  await signOut.click();
  await second.waitForURL(`${f.base}/?signed_out`);

  // On a slow connection a second press changes nothing.
  await second.goto(`${f.base}/login?return_to=%2Fdecks%2Ftalk%2Fr1%2F#slide-2`);
  let sent = 0;
  await second.route("**/login", async route => { sent += 1; await new Promise(resolve => setTimeout(resolve, 300)); await route.continue(); });
  await enter(second, team.secret);
  await second.keyboard.press("Enter");
  await currentSlide(second, 2);
  assert.equal(sent, 1);

  // The connection goes right after the sign-out: the other window closes its private deck all the same, without asking anybody.
  await currentSlide(first, 3);
  await first.route("**/decks/talk/r1/", route => route.request().method() === "HEAD" ? undefined : route.continue());
  await second.goto(`${f.base}/collection`);
  lost = "/?signed_out";
  await signOut.click();
  await first.getByRole("heading", { name: "Open this deck.", exact: true }).waitFor();
  assert.equal(await status(), 401);
  lost = "";
  await second.goto(`${f.base}/?signed_out`);
  await second.getByRole("status").getByText("You’re signed out").waitFor();

  // An answer that breaks off after its cookies has signed somebody in or out all the same, and every window shows that.
  await second.goto(`${f.base}/login`);
  broken = "/login";
  await enter(second, one.secret);
  await second.getByText("You’re in").waitFor();
  await first.getByText("The key you used opens One, but not this deck.").waitFor();
  await enter(second, team.secret);
  await currentSlide(first, 3);
  broken = "/logout";
  await second.goto(`${f.base}/collection`);
  await signOut.click();
  await first.getByRole("heading", { name: "Open this deck.", exact: true }).waitFor();
  await second.getByRole("heading", { name: "Your collection.", exact: true }).waitFor();
  broken = "";

  // Whatever way on an answer names, it stays on this site.
  for (const [to, name] of [["//elsewhere.invalid/", "This page can't be opened."], ["https://elsewhere.invalid/", "Your collection."]]) {
    await second.goto(`${f.base}/login`);
    await enter(second, team.secret);
    await second.getByRole("heading", { name: "Team", exact: true }).waitFor();
    await second.route("**/logout", async route => route.fulfill({ response: await route.fetch(), json: { ok: true, data: { location: to } } }));
    await signOut.click();
    await second.getByRole("heading", { name, exact: true }).waitFor();
    assert.equal(new URL(second.url()).origin, f.base);
    await second.unrouteAll();
  }

  // The cookie runs out while the key is on its way, and nothing comes back.
  await enter(second, team.secret);
  await second.getByRole("heading", { name: "Team", exact: true }).waitFor();
  await second.goto(`${f.base}/login`);
  await second.route("**/login", async route => { await context.clearCookies({ name: "decks_visit" }); await route.abort(); });
  await enter(second, one.secret);
  await alert(second, "This site isn’t answering.");
  await second.evaluate(() => window.dispatchEvent(new Event("focus")));
  await second.waitForTimeout(200);
  assert.equal(await second.getByLabel("Your access key", { exact: true }).inputValue(), one.secret, "nobody has signed out, so the key stays");
  await second.unrouteAll();
  await enter(second, team.secret);
  await second.getByRole("heading", { name: "Team", exact: true }).waitFor();
  // Neither has anybody who is still typing. The page shows how things stand without loading again, so that nothing typed
  // meanwhile is lost, and then reads like one that was asked for without a session.
  const typed = second.getByLabel("Your access key", { exact: true });
  const reads = () => second.evaluate(() => [document.title, document.body.innerText, ...[...document.querySelectorAll("a[href]")].map(link => link.hidden ? "" : link.href).filter(Boolean)]);
  await selected(f, "private");
  for (const path of ["/login", "/decks/private/r1/", "/login?return_to=%2Fdecks%2Fprivate%2Fr1%2F"]) for (const begun of ["", "half a "]) {
    await second.goto(`${f.base}${path}`);
    const signedIn = await reads();
    await typed.pressSequentially(begun);
    await second.evaluate(() => { window.same = true; });
    await context.clearCookies();
    await second.evaluate(() => { for (const type of ["pageshow", "focus"]) window.dispatchEvent(new Event(type)); });
    await typed.pressSequentially("key");
    await second.waitForFunction(() => !document.querySelector("[data-signed-in]"));
    const ranOut = await reads();
    assert.notDeepEqual(ranOut, signedIn);
    assert.deepEqual([await typed.inputValue(), await second.evaluate(() => window.same)], [`${begun}key`, true], path);
    await second.goto(`${f.base}${path}`);
    assert.deepEqual(ranOut, await reads(), path);
    await second.goto(`${f.base}/login`);
    await enter(second, team.secret);
    await second.getByRole("heading", { name: "Team", exact: true }).waitFor();
  }
  // A key page made after a sign-out stays as it is, with a key or without, for as long as nobody signs in or out.
  await signOut.click();
  await second.getByRole("status").getByText("You’re signed out").waitFor();
  await second.goto(`${f.base}/login`);
  await context.clearCookies({ name: "decks_visit" });
  await second.evaluate(() => { window.same = true; window.dispatchEvent(new Event("focus")); });
  await second.waitForTimeout(200);
  assert.equal(await second.evaluate(() => window.same), true, "nobody signed in or out");
  await typed.fill("half a key");
  await elsewhere("/logout");
  await second.evaluate(() => window.dispatchEvent(new Event("focus")));
  await second.waitForFunction(() => !window.same);
  assert.equal(await typed.inputValue(), "", "a sign-out takes a typed key with it");
  await enter(second, team.secret);
  await second.getByRole("heading", { name: "Team", exact: true }).waitFor();
  // Nor does it take away what the page has just said about a wrong key or a lost sign-out.
  for (const [path, words, send] of [["/logout", unsure, () => signOut.click()], ["/login", "That key doesn't work.", () => enter(second, "half a key")]]) {
    await second.route(`**${path}`, async route => {
      await context.clearCookies({ name: "decks_visit" });
      if (path === "/login") await route.continue();
      else await route.fulfill({ status: 502, body: "" });
    });
    await send();
    await alert(second, words);
    await second.evaluate(() => window.dispatchEvent(new Event("focus")));
    await second.waitForTimeout(200);
    await alert(second, words);
    // Beside a word about a key the page still says how things stand. Whoever has to sign out again needs the button.
    assert.equal(await second.locator("[data-signed-in]").count() > 0, path === "/logout", path);
    await second.unrouteAll();
    await second.goto(`${f.base}/login`);
    await enter(second, team.secret);
    await second.getByRole("heading", { name: "Team", exact: true }).waitFor();
    await second.goto(`${f.base}/login`);
  }

  // Somebody signs out elsewhere while a key is on its way, and the answer is lost.
  await second.goto(`${f.base}/login`);
  await second.route("**/login", async route => {
    if (route.request().method() === "GET") { await route.continue(); return; }
    await elsewhere("/logout");
    await route.fulfill({ status: 502, body: "" });
  });
  await enter(second, one.secret);
  await second.getByText("You’re in Team.").waitFor({ state: "detached" });
  assert.equal(await second.getByLabel("Your access key", { exact: true }).inputValue(), "");
  await second.unrouteAll();
  await enter(second, team.secret);
  await second.getByRole("heading", { name: "Team", exact: true }).waitFor();

  // While a readable key is on its way from a signed-out page, somebody else signs in and out. Then the answer is lost.
  await signOut.click();
  await second.getByRole("status").getByText("You’re signed out").waitFor();
  await second.goto(`${f.base}/login`);
  await second.evaluate(() => { window.same = true; });
  await second.route("**/login", async route => {
    if (route.request().method() === "GET") { await route.continue(); return; }
    for (const [path, body] of [["/login", `key=${team.secret}`], ["/logout", ""]]) {
      await elsewhere(path, body);
      await second.evaluate(() => { window.dispatchEvent(new Event("focus")); return new Promise(done => setTimeout(done, 100)); });
      await typed.fill("another key"); // typed while the page waits
    }
    await route.abort();
  });
  await second.getByRole("button", { name: "Show key" }).click();
  await enter(second, one.secret);
  await second.waitForFunction(() => !window.same);
  await typed.waitFor();
  assert.deepEqual([await typed.inputValue(), await typed.getAttribute("type")], ["", "password"], "a key outlived a sign-out");
  await second.unrouteAll();
  // The same while nobody looks at this window: it only ever sees the cookie of the second sign-out.
  await second.goto(`${f.base}/login`);
  await second.evaluate(() => { window.same = true; });
  await second.getByRole("button", { name: "Show key" }).click();
  await typed.fill("half a key");
  for (const [path, body] of [["/login", `key=${team.secret}`], ["/logout", ""]])
    await elsewhere(path, body);
  await second.evaluate(() => window.dispatchEvent(new Event("focus")));
  await second.waitForFunction(() => !window.same);
  assert.deepEqual([await typed.inputValue(), await typed.getAttribute("type")], ["", "password"], "a key outlived a sign-out that nobody saw");
  // And on the page that answers a form sent before the script was there. Loading that one again would send the form again.
  await typed.fill("a wrong key");
  await Promise.all([second.waitForResponse(response => response.request().method() === "POST"), second.evaluate(() => document.querySelector("#access-key").form.submit())]);
  await second.getByRole("alert").getByText("That key doesn't work.").waitFor();
  await second.evaluate(() => { window.same = true; });
  await second.getByRole("button", { name: "Show key" }).click();
  await typed.fill("half a key");
  await second.evaluate(() => window.dispatchEvent(new Event("focus")));
  await second.waitForTimeout(200);
  assert.deepEqual([await typed.inputValue(), await second.evaluate(() => window.same)], ["half a key", true], "nobody signed in or out");
  const resent = [];
  second.on("request", request => { if (request.method() === "POST") resent.push(request.url()); });
  for (const [path, body] of [["/login", `key=${team.secret}`], ["/logout", ""]])
    await elsewhere(path, body);
  await second.evaluate(() => window.dispatchEvent(new Event("focus")));
  await second.waitForFunction(() => !window.same);
  await typed.waitFor();
  assert.deepEqual([await typed.inputValue(), await typed.getAttribute("type"), resent], ["", "password", []], "a key outlived a sign-out on the answer to a form");
  // Nor one typed there before its script arrived, if the sign-out came first. A browser without room to note that it has
  // loaded the page again doesn't, but the key goes all the same.
  const full = await context.newPage();
  await full.addInitScript(() => {
    const { setItem } = Storage.prototype;
    Storage.prototype.setItem = function (...item) {
      if (this === sessionStorage) throw new DOMException("No room", "QuotaExceededError");
      setItem.apply(this, item);
    };
  });
  await full.goto(`${f.base}/login`);
  for (const page of [second, full]) {
    const field = page.getByLabel("Your access key", { exact: true }), sent = [];
    page.on("request", request => { if (request.method() === "POST") sent.push(request.url()); });
    await field.fill("a wrong key");
    const script = Promise.withResolvers();
    await page.route("**/ui/gallery-client.mjs", async route => { await script.promise; await route.continue(); });
    await Promise.all([page.waitForResponse(response => response.request().method() === "POST"), page.evaluate(() => document.querySelector("#access-key").form.submit())]);
    await page.getByRole("alert").getByText("That key doesn't work.").waitFor();
    await field.fill("half a key");
    for (const [path, body] of [["/login", `key=${team.secret}`], ["/logout", ""]])
      await elsewhere(path, body);
    script.resolve();
    if (page === second) await page.getByRole("alert").waitFor({ state: "detached" });
    await page.getByRole("button", { name: "Show key" }).waitFor();
    assert.deepEqual([await field.inputValue(), sent.length], ["", 1], "a key outlived a sign-out that its page's script came too late for");
    await page.unrouteAll();
  }
  await full.close();
  await settled(second);
  // Nor one typed into a page that somebody stopped from leaving after the sign-in. It still waits to leave.
  await second.goto(`${f.base}/login`);
  await second.route("**/collection", route => route.abort("aborted"));
  const cut = second.waitForEvent("requestfailed", request => request.url().endsWith("/collection"));
  await enter(second, team.secret);
  await cut;
  await typed.fill("half a key");
  await elsewhere("/logout");
  await second.evaluate(() => window.dispatchEvent(new Event("focus")));
  await second.waitForTimeout(200);
  assert.deepEqual([second.url(), await typed.inputValue()], [`${f.base}/login`, ""], "a key outlived a sign-out on a page that waits to leave");
  await second.unrouteAll();
  await second.goto(`${f.base}/login`);
  await enter(second, team.secret);
  await second.getByRole("heading", { name: "Team", exact: true }).waitFor();

  // Something on the way answers for a deck: that says nothing about the key, and the window asks again.
  await currentSlide(first, 3);
  await first.route("**/decks/talk/r1/", route => route.request().method() === "HEAD"
    ? route.fulfill({ status: 302, headers: { location: "/healthz" } }) : route.continue());
  await second.goto(`${f.base}/login`);
  const redirected = first.waitForRequest(request => request.method() === "HEAD");
  await enter(second, one.secret);
  await redirected;
  await second.waitForURL("**/decks/other/r1/");
  await first.unrouteAll();
  await first.evaluate(() => window.dispatchEvent(new Event("focus")));
  await first.getByText("The key you used opens One, but not this deck.").waitFor();

  // Two keys in quick succession: the answer about the first one comes last, and no longer counts.
  await second.goto(`${f.base}/login`);
  await enter(second, team.secret);
  await currentSlide(first, 3);
  await first.evaluate(() => { window.same = true; });
  let late;
  const answered = new Promise(resolve => { late = resolve; });
  let heads = 0;
  await first.route("**/decks/talk/r1/", async route => {
    if (route.request().method() !== "HEAD" || heads++) { await route.continue(); return; }
    const response = await route.fetch();
    await answered;
    await route.fulfill({ response });
  });
  for (const [key, path] of [[one, "/decks/other/r1/"], [team, "/collection"]]) {
    await second.goto(`${f.base}/login`);
    const asks = first.waitForRequest(request => request.method() === "HEAD");
    await enter(second, key.secret);
    await asks;
    await second.waitForURL(`${f.base}${path}`);
  }
  const last = first.waitForResponse(response => response.status() === 403);
  late();
  await last;
  await first.waitForTimeout(200);
  assert.equal(await first.evaluate(() => window.same), true, "the talk goes on");
  await first.unrouteAll();

  // A download leaves its page behind, so a window that waits for a file's key goes on to the page that offers the file.
  await second.goto(`${f.base}/collection`);
  await signOut.click();
  await second.waitForURL(`${f.base}/?signed_out`);
  await first.goto(`${f.base}/decks/talk/r1/deck.pptx`);
  await second.goto(`${f.base}/login`);
  await enter(second, team.secret);
  await first.getByRole("heading", { name: "Your PowerPoint file is ready.", exact: true }).waitFor();
  await first.goto(`${f.base}/decks/talk/r1/#slide-3`);

  // While two other windows are still loading, somebody signs out and the next person signs in.
  const third = await context.newPage();
  await second.goto(`${f.base}/login`);
  await enter(second, team.secret);
  await second.getByRole("heading", { name: "Team", exact: true }).waitFor();
  await currentSlide(first, 3);
  let go;
  const waiting = new Promise(resolve => { go = resolve; });
  for (const [page, script, path] of [[first, "viewer-client", "/decks/talk/r1/"], [third, "gallery-client", "/collection"]]) {
    await page.route(`**/ui/${script}.mjs`, async route => { await waiting; await route.continue(); });
    const asked = page.waitForRequest(`**/ui/${script}.mjs`);
    page.goto(`${f.base}${path}`).catch(() => {});
    await asked;
  }
  await signOut.click();
  await second.waitForURL(`${f.base}/?signed_out`);
  await second.goto(`${f.base}/login`);
  await enter(second, one.secret);
  await second.waitForURL("**/decks/other/r1/");
  go();
  await first.getByText("The key you used opens One, but not this deck.").waitFor();
  await third.getByRole("heading", { name: "One", exact: true }).waitFor();
  await first.unrouteAll();
  await third.close();

  // Coming back to the tab while it is still leaving doesn't stop it on the way.
  await second.goto(`${f.base}/login`);
  await second.route("**/collection", async route => { await new Promise(resolve => setTimeout(resolve, 400)); await route.continue(); });
  await second.evaluate(() => { setInterval(() => window.dispatchEvent(new Event("focus")), 20); });
  await enter(second, team.secret);
  await second.getByRole("heading", { name: "Team", exact: true }).waitFor();
  await second.getByRole("button", { name: "Sign out", exact: true }).click();
  await second.waitForURL(`${f.base}/?signed_out`);
  await first.getByRole("heading", { name: "Open this deck.", exact: true }).waitFor();

  // An address can name something on a slide. And a key somebody made readable isn't left standing on the page behind.
  await first.unrouteAll();
  await first.goto(`${f.base}/decks/talk/r1/#end`);
  const watch = (page, leaving = "pagehide") => page.evaluate(event => addEventListener(event, () => {
    const { type, value } = document.getElementById("access-key");
    sessionStorage.setItem("left", `${type}:${value}`);
  }), leaving);
  await watch(first);
  await field.fill(team.secret);
  await first.getByRole("button", { name: "Show key", exact: true }).click();
  await field.press("Enter");
  await currentSlide(first, 3);
  assert.equal(await first.evaluate(() => sessionStorage.getItem("left")), "password:");
  await second.goto(`${f.base}/login`);
  await watch(second);
  await second.getByLabel("Your access key", { exact: true }).fill(one.secret);
  await second.getByRole("button", { name: "Show key", exact: true }).click();
  await second.getByRole("link", { name: "Open Team", exact: true }).click();
  await second.getByRole("heading", { name: "Team", exact: true }).waitFor();
  assert.equal(await second.evaluate(() => sessionStorage.getItem("left")), "password:");
  // After a sign-out it is gone before the next page is asked for, which may never come.
  await second.goto(`${f.base}/login`);
  await second.evaluate(() => sessionStorage.removeItem("left"));
  await watch(second, "beforeunload");
  await second.getByLabel("Your access key", { exact: true }).fill(one.secret);
  await second.getByRole("button", { name: "Show key", exact: true }).click();
  await signOut.click();
  await second.waitForURL(`${f.base}/?signed_out`);
  assert.equal(await second.evaluate(() => sessionStorage.getItem("left")), "password:");
  assert.deepEqual(errors, []);
  await context.close();
});

test("no other site signs a visitor in or out, and no cookie keeps a page loading", async t => {
  const f = await fixture(t);
  await selected(f, "talk");
  const keys = [];
  for (const label of ["Team", "Other"]) {
    keys.push((await f.api("keys", { label, scope: "collection" })).json.data);
    await f.api("decks/talk/grant", { key_id: keys.at(-1).key_id });
  }
  const browser = await launchBrowser();
  t.after(() => browser.close());
  const context = await browser.newContext();
  const [home, visited] = [await context.newPage(), await context.newPage()];
  await home.goto(`${f.base}/login?return_to=%2Fcollection`);
  await home.getByLabel("Your access key", { exact: true }).fill(keys[0].secret);
  await home.keyboard.press("Enter");
  await home.getByRole("heading", { name: "Team", exact: true }).waitFor();

  const posts = [];
  visited.on("request", request => { if (request.method() === "POST") posts.push(request.url()); });
  for (const path of ["/logout", "/login", "/login?x=1"]) {
    posts.length = 0;
    await visited.route("http://elsewhere.test/", route => route.fulfill({ contentType: "text/html",
      body: `<form method="post" action="${f.base}${path}"><input name="key" value="${keys[1].secret}"><input name="return_to" value="/collection"></form><script>document.forms[0].submit()</script>` }));
    await visited.goto("http://elsewhere.test/").catch(() => {}); // It leaves at once.
    await visited.getByRole("heading", { name: "This page can't be opened.", exact: true }).waitFor();
    await visited.evaluate(() => window.dispatchEvent(new Event("focus")));
    await visited.waitForTimeout(300);
    assert.deepEqual(posts, [`${f.base}${path}`], "the refused form is not sent again");
    await home.reload();
    await home.getByRole("heading", { name: "Team", exact: true }).waitFor();
  }

  // Another gallery above this address, or a cookie that only the server sees, gives a page two visits to choose from.
  for (const hidden of [false, true]) {
    await context.addCookies([["/", "above"], ["/decks", "closer"]].map(([path, value]) =>
      ({ name: "decks_visit", value, domain: "127.0.0.1", path, httpOnly: hidden && path === "/decks" })));
    await context.clearCookies({ name: "decks_session" });
    let loads = 0;
    const count = response => { if (response.request().isNavigationRequest()) loads += 1; };
    visited.on("response", count);
    await visited.goto(`${f.base}/decks/talk/r1/`);
    await visited.waitForTimeout(500);
    visited.off("response", count);
    await visited.getByRole("heading", { name: "Open this deck.", exact: true }).waitFor();
    assert.equal(loads, hidden ? 2 : 1);
  }
});

test("a browser without JavaScript finds a way into every deck, and out again", async t => {
  const f = await fixture(t);
  await selected(f, "talk");
  const key = (await f.api("keys", { label: "Team", scope: "collection" })).json.data;
  await f.api("decks/talk/grant", { key_id: key.key_id });
  const browser = await launchBrowser();
  t.after(() => browser.close());
  const context = await browser.newContext({ viewport: { width: 320, height: 480 }, javaScriptEnabled: false });
  const page = await context.newPage();
  await page.goto(`${f.base}/login`);
  await page.getByLabel("Your access key", { exact: true }).fill(key.secret);
  await page.getByRole("button", { name: "Open your collection", exact: true }).click();
  await page.waitForURL(`${f.base}/decks/talk/r1/`);
  await page.getByRole("heading", { name: "Title-talk", exact: true }).waitFor();
  const links = await page.getByRole("link").evaluateAll(all => all.map(link => link.getAttribute("href")));
  assert.deepEqual(links, ["/decks/talk/r1/deck.pdf", "/decks/talk/r1/deck.pptx", "/collection"]);
  await page.getByRole("link", { name: "Back to collection", exact: true }).click();
  await page.getByRole("button", { name: "Sign out", exact: true }).click();
  await page.getByRole("status").getByText("You’re signed out").waitFor();
  await context.close();
});

test("ordinary evidence links leave the viewer while slide, popup and download links retain their semantics", async t => {
  const f = await fixture(t);
  await selected(f, "links");
  await f.api("decks/links/public", { public: true });
  const browser = await launchBrowser();
  t.after(() => browser.close());
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, acceptDownloads: true });
  t.after(() => context.close());
  // Exercise real cross-origin navigation without relying on an external site.
  await context.route("https://evidence.invalid/**", route => route.fulfill({
    contentType: "text/html", body: "<!doctype html><title>Evidence</title><h1>External evidence</h1>",
  }));
  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));
  const viewerUrl = `${f.base}/decks/links/r1/`;

  async function openLinkedViewer() {
    await page.goto(viewerUrl);
    await currentSlide(page, 1);
    const frame = deckFrame(page);
    await frame.evaluate(() => {
      const nav = document.createElement("nav");
      nav.style.cssText = "position:fixed;top:120px;left:20px;z-index:100;display:flex;gap:16px;background:white;padding:16px;font:18px sans-serif";
      for (const [id, href, attributes] of [
        ["fragment", "#slide-2", {}],
        ["same-origin", "/", {}],
        ["self", "/", { target: "_self" }],
        ["external", "https://evidence.invalid/source", {}],
        ["blank", "https://evidence.invalid/new-tab", { target: "_blank" }],
        ["modified", "/", {}],
        ["download", "assets/deck.js", { download: "evidence.txt" }],
        ["prevented", "/", {}],
        ["broken", "http://[no", {}],
      ]) {
        const link = document.createElement("a");
        link.id = `test-${id}`;
        link.textContent = id;
        link.href = href;
        for (const [key, value] of Object.entries(attributes)) link.setAttribute(key, value);
        if (id === "prevented") link.addEventListener("click", event => {
          event.preventDefault();
          link.dataset.handled = "true";
        });
        nav.append(link);
      }
      nav.insertAdjacentHTML("beforeend", '<svg width="60" height="20"><a id="test-drawn" href="#slide-3"><rect width="60" height="20"/></a></svg>');
      document.body.append(nav);
    });
    return frame;
  }

  let frame = await openLinkedViewer();
  await frame.locator("#test-fragment").click();
  await currentSlide(page, 2);
  assert.equal(new URL(frame.url()).pathname, "/decks/links/r1/deck.html");
  await frame.locator("#test-drawn").click();
  await currentSlide(page, 3);
  await frame.locator("#test-fragment").click();
  await currentSlide(page, 2);
  await frame.locator("#test-broken").click();
  // Whoever ends up on the page around the slides still turns them.
  await page.evaluate(() => document.querySelector("[data-deck-frame]").blur());
  await page.waitForFunction(() => document.activeElement?.matches("[data-deck-frame]"));
  await page.keyboard.press("PageUp");
  await currentSlide(page, 1);
  await page.keyboard.press("PageDown");
  await currentSlide(page, 2);
  await frame.locator("#test-prevented").click();
  assert.equal(await frame.locator("#test-prevented").getAttribute("data-handled"), "true");
  assert.equal(page.url(), `${viewerUrl}#slide-2`, "an author-handled link must not trigger top navigation");

  const explicitPopup = page.waitForEvent("popup");
  await frame.locator("#test-blank").click();
  const externalPage = await explicitPopup;
  await externalPage.waitForURL("https://evidence.invalid/new-tab");
  assert.equal(await externalPage.getByRole("heading", { name: "External evidence" }).count(), 1);
  assert.equal(page.url(), `${viewerUrl}#slide-2`);
  await externalPage.close();

  const modifiedPopup = context.waitForEvent("page");
  await frame.locator("#test-modified").click({ modifiers: [process.platform === "darwin" ? "Meta" : "Control"] });
  const modifiedPage = await modifiedPopup;
  await modifiedPage.waitForURL(`${f.base}/`);
  assert.equal(page.url(), `${viewerUrl}#slide-2`, "modified clicks retain browser new-tab behavior");
  await modifiedPage.close();

  const pendingDownload = page.waitForEvent("download");
  await frame.locator("#test-download").click();
  const download = await pendingDownload;
  assert.equal(download.suggestedFilename(), "evidence.txt");
  assert.equal(await download.failure(), null);
  assert.equal(page.url(), `${viewerUrl}#slide-2`, "downloads must not navigate the viewer");
  assert.equal(new URL(frame.url()).pathname, "/decks/links/r1/deck.html");

  await frame.locator("#test-same-origin").click();
  await page.waitForURL(`${f.base}/`);
  assert.equal(await page.getByRole("heading", { name: "Public decks.", exact: true }).count(), 1);
  assert.equal(await page.locator("[data-deck-frame]").count(), 0, "same-origin site navigation must not be trapped inside the frame");
  frame = await openLinkedViewer();
  await frame.locator("#test-self").click();
  await page.waitForURL(`${f.base}/`);
  frame = await openLinkedViewer();
  await frame.locator("#test-external").click();
  await page.waitForURL("https://evidence.invalid/source");
  assert.equal(await page.getByRole("heading", { name: "External evidence" }).count(), 1);
  assert.equal(await page.locator("[data-deck-frame]").count(), 0, "ordinary external evidence opens as a top-level page");

  await openLinkedViewer();
  // Denied or cross-origin child loads are no longer active presentations and
  // must not crash the canonical wrapper's same-origin integration handler.
  for (const destination of ["/", "https://evidence.invalid/framed"]) {
    await page.locator("[data-deck-frame]").evaluate((frame, destination) => new Promise(resolve => {
      frame.addEventListener("load", resolve, { once: true });
      frame.src = destination;
    }), destination);
    assert.deepEqual(errors, [], "denied or cross-origin frames must not throw an unhandled SecurityError in the viewer");
    assert.equal(new URL(page.url()).pathname, "/decks/links/r1/");
  }
});
