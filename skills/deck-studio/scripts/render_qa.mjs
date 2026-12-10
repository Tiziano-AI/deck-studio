#!/usr/bin/env node
/**
 * Render QA for Deck Studio decks.
 *
 * Input: deck.html and --out proof directory.
 * Output: proof/report.json, proof/contact-sheet.html, and desktop/phone screenshots.
 * Side effects: starts a local HTTP server during the run and writes proof files.
 */

import { mkdir, readFile, stat, writeFile } from "node:fs/promises";
import { join, resolve, basename, dirname } from "node:path";
import { launchBrowser } from "./browser_runtime.mjs";
import { identity, sourceCapture } from "./proof_identity.mjs";
import { createStaticServer, observeErrors, prepareDeck, captureSlide, safeError } from "./capture_runtime.mjs";
import { LIBRARY_DELIVERY } from "./delivery_profile.mjs";

function usage() {
  console.error("usage: render_qa.mjs <deck.html> --out <proof-dir> [--delivery local|library]");
  process.exit(1);
}

function parseArgs(argv) {
  const deck = argv[2];
  const outFlag = argv.indexOf("--out");
  if (!deck || outFlag === -1 || !argv[outFlag + 1]) usage();
  const deliveryFlag = argv.indexOf("--delivery");
  const delivery = deliveryFlag === -1 ? "local" : argv[deliveryFlag + 1];
  if (!["local", "library"].includes(delivery)) usage();
  return { deck: resolve(deck), outDir: resolve(argv[outFlag + 1]), delivery };
}

// Judges only what the browser's own measurements settle; what they leave open is not judged and is
// left to the visual review that every slide gets.
async function inspectPage(page) {
  return page.evaluate(() => {
    const HARD_MIN_FONT_PX = 11;
    const WARNING_MIN_FONT_PX = 13;
    const DENSITY_WORD_WARNING = 180;
    const DENSITY_CHAR_WARNING = 1200;
    const OVERLAP_WARNING_RATIO = 0.18;
    const SCROLL_TOLERANCE = 2;
    const BOUNDS_TOLERANCE = 2;
    const FIELDS_AND_EMBEDS = "input, textarea, select, iframe, object, embed";
    const TEXTLESS_CONTENT = /^(?:none|normal|""|(?:url\("(?:[^"\\]|\\.)*"\)\s*)+)$/;
    const COLOR = /^(?:rgba?|hsla?|hwb|lab|lch|oklab|oklch|color)\([^()]*\)$/;
    const URLS = /url\("((?:[^"\\]|\\.)*)"\)/g;
    const REFERENCING = ["fill", "stroke", "markerStart", "markerMid", "markerEnd", "clipPath", "maskImage", "filter"];
    // The computed values under which an element can hide nothing it contains.
    const SHOWS_ALL = {
      overflowX: "visible", overflowY: "visible", clip: "auto", clipPath: "none",
      maskImage: "none", webkitMaskBoxImageSource: "none", filter: "none", contentVisibility: "visible",
    };

    function normalizedText(element) {
      return String(element.textContent ?? "").replace(/\s+/g, " ").trim();
    }

    function hasOwnText(element) {
      return Array.from(element.childNodes).some(
        (node) => node.nodeType === Node.TEXT_NODE && String(node.textContent ?? "").trim().length > 0,
      );
    }

    function describeElement(element, extra = {}) {
      return {
        tag: element.tagName.toLowerCase(),
        className: String(element.getAttribute("class") ?? "").slice(0, 120),
        text: normalizedText(element).slice(0, 120),
        ...extra,
      };
    }

    // Rendered at all: the browser's own answer leaves out an element that it or an ancestor hides, makes
    // fully transparent or skips, as a closed <details> does its content, and one that has no box.
    function isRendered(element) {
      return element.checkVisibility({ opacityProperty: true, visibilityProperty: true });
    }

    function isVisibleElement(element) {
      const rect = element.getBoundingClientRect();
      return isRendered(element) && rect.width > 0 && rect.height > 0;
    }

    // The usual visually hidden label: a box that clips itself to a pixel shows none of its text.
    function clippedAway(element) {
      return window.getComputedStyle(element).overflowX !== "visible" && (element.clientWidth <= 1 || element.clientHeight <= 1);
    }

    // text-box-trim on an element, or on a block it is laid out in, cuts leading that the line height
    // then no longer measures.
    function trimmed(element) {
      for (let node = element; node; node = node.parentElement) {
        if ((window.getComputedStyle(node).textBoxTrim ?? "none") !== "none") return true;
      }
      return false;
    }

    const range = document.createRange();

    function textRects(node) {
      range.selectNodeContents(node);
      return Array.from(range.getClientRects());
    }

    function area(rect) {
      return Math.max(0, rect.right - rect.left) * Math.max(0, rect.bottom - rect.top);
    }

    // The scale the browser draws an element at when it shows it upright and uniformly scaled: its bounding
    // box is its layout box times one factor, within the two pixels offset sizes may round away, and the
    // box's unequal sides would show a quarter turn. Null otherwise, as for an SVG element or a square box.
    function uprightScale(element) {
      const [width, height] = [element.offsetWidth, element.offsetHeight];
      if (!(Math.abs(width - height) > 1)) return null;
      const rect = element.getBoundingClientRect();
      const scale = width > height ? rect.width / width : rect.height / height;
      const miss = width > height ? rect.height - scale * height : rect.width - scale * width;
      return Math.abs(miss) <= 2 * scale ? scale : null;
    }

    // The rendered lines of an element's own text. Across a line a text rect spans the font's ascent and
    // descent; a line gives it only its line-height, so where an upright element sets tighter leading the
    // overhang shared with the neighbouring line is trimmed, though never below half the font size, which
    // is all a line under text-box-trim counts to. Other text keeps its whole rects.
    function textLines(element, scale) {
      const style = window.getComputedStyle(element);
      const vertical = !style.writingMode.startsWith("horizontal");
      const half = Number.parseFloat(style.fontSize) / 2;
      const band = (trimmed(element) ? half : Math.max(Number.parseFloat(style.lineHeight), half)) * scale;
      const lines = [];
      for (const node of element.childNodes) {
        if (node.nodeType !== Node.TEXT_NODE || String(node.textContent ?? "").trim().length === 0) continue;
        for (const rect of textRects(node)) {
          const trim = scale !== null && Number.isFinite(band) ? Math.max(0, ((vertical ? rect.width : rect.height) - band) / 2) : 0;
          const [x, y] = vertical ? [trim, 0] : [0, trim];
          lines.push({ left: rect.left + x, right: rect.right - x, top: rect.top + y, bottom: rect.bottom - y });
        }
      }
      return lines;
    }

    function overlapRatio(a, b) {
      let overlapArea = 0;
      for (const left of a) {
        for (const right of b) {
          overlapArea += area({
            left: Math.max(left.left, right.left),
            right: Math.min(left.right, right.right),
            top: Math.max(left.top, right.top),
            bottom: Math.min(left.bottom, right.bottom),
          });
        }
      }
      if (overlapArea <= 0) return 0;
      const total = (lines) => Math.max(1, lines.reduce((sum, line) => sum + area(line), 0));
      return overlapArea / Math.min(total(a), total(b));
    }

    // A computed colour carries any alpha as the fourth rgba() argument or after a slash.
    function opaqueColor(color) {
      const alpha = color.startsWith("rgba(") ? color.split(",")[3] : color.split("/")[1];
      return alpha === undefined || Number.parseFloat(alpha) >= (alpha.includes("%") ? 100 : 1);
    }

    // Whether an element hit above some text certainly hides the sampled point: an image, video or canvas,
    // or an element with an opaque background colour painted to its border box, whose box holds the point,
    // or an SVG shape whose opaque fill colour does. Nothing is judged where it or an ancestor short of the
    // one it shares with the text is translucent, masked, filtered or blended.
    function paintsOver(cover, text, x, y) {
      for (let node = cover; node && !node.contains(text); node = node.parentElement) {
        const style = window.getComputedStyle(node);
        const masked = style.maskImage !== "none" || style.webkitMaskBoxImageSource !== "none";
        if (Number(style.opacity) < 1 || masked || style.filter !== "none" || style.mixBlendMode !== "normal") return false;
      }
      const style = window.getComputedStyle(cover);
      if (cover instanceof SVGGeometryElement) {
        const matrix = cover.getScreenCTM();
        return (
          matrix !== null &&
          COLOR.test(style.fill) &&
          opaqueColor(style.fill) &&
          Number(style.fillOpacity) >= 1 &&
          cover.isPointInFill(new DOMPoint(x, y).matrixTransform(matrix.inverse()))
        );
      }
      const holds = (rect) => x >= rect.left && x <= rect.right && y >= rect.top && y <= rect.bottom;
      if (!Array.from(cover.getClientRects()).some(holds)) return false;
      return cover.matches("img, video, canvas, image") || (opaqueColor(style.backgroundColor) && /^border-box(?:, border-box)*$/.test(style.backgroundClip));
    }

    // The first element drawn above an element's text, outside its own ancestors and descendants, that
    // hides it at a quarter, half or three quarters along one of its rendered lines. Hit testing gives
    // the paint order but leaves out anything set to pointer-events:none: such a layer never covers,
    // and such text is not judged. It lists an element once more for a ::before or ::after it draws, so
    // one listed again below the text has only that pseudo-element above it, which is not judged.
    function coverOf(element, lines) {
      for (const line of lines) {
        const width = line.right - line.left;
        const height = line.bottom - line.top;
        for (const fraction of [0.25, 0.5, 0.75]) {
          const x = line.left + width * (width >= height ? fraction : 0.5);
          const y = line.top + height * (width >= height ? 0.5 : fraction);
          const stack = document.elementsFromPoint(x, y);
          const own = stack.indexOf(element);
          const cover = stack
            .slice(0, Math.max(0, own))
            .find((hit) => !hit.contains(element) && !element.contains(hit) && !stack.includes(hit, own) && paintsOver(hit, element, x, y));
          if (cover) return cover;
        }
      }
      return null;
    }

    // Whether an element may hide part of its text: it or an element it is rendered inside, short of
    // the slide, clips, masks, filters, contains paint or skips its content.
    function mayHide(element, slide) {
      for (let node = element; node && node !== slide; node = node.assignedSlot ?? node.parentElement ?? node.parentNode?.host) {
        const style = window.getComputedStyle(node);
        if (Object.entries(SHOWS_ALL).some(([property, value]) => style[property] !== value)) return true;
        if (/paint|strict|content/.test(style.contain)) return true;
      }
      return false;
    }

    // Whether an element draws text by reference: an SVG <use>, or a url() paint, marker, clip path, mask or
    // filter, naming an element that holds text or that no #id lookup in this document finds. Computed style
    // keeps url(#id) as written and makes other URLs absolute; one without a fragment is an image file.
    function drawsText(node) {
      const style = window.getComputedStyle(node);
      const urls = REFERENCING.flatMap((property) => Array.from(style[property].matchAll(URLS), (match) => match[1].replace(/\\(.)/g, "$1")));
      if (node instanceof SVGUseElement) urls.push(node.href.baseVal);
      return urls
        .filter((url) => url.includes("#") && !url.startsWith("data:"))
        .map((url) => (url.startsWith("#") ? document.getElementById(url.slice(1)) : null))
        .some(
          (target) =>
            !target || [target, ...target.querySelectorAll("*")].some((inner) => inner.matches("text, foreignObject") && normalizedText(inner).length > 0),
        );
    }

    // Whether an element generates text: ::before or ::after content other than nothing or images, or a
    // list item's marker, unless its list-style-type is none and any ::marker content is textless.
    function generatesText(node) {
      const style = window.getComputedStyle(node);
      const textless = (pseudo) => TEXTLESS_CONTENT.test(window.getComputedStyle(node, pseudo).content);
      return (
        !textless("::before") ||
        !textless("::after") ||
        (style.display.includes("list-item") && (style.listStyleType !== "none" || !textless("::marker")))
      );
    }

    // A declared bleed is a purely graphic drawing allowed past the slide: it holds no form field or
    // embedded document and no shadow root page script can see, and it renders no text of its own,
    // generated or drawn by reference. A declaration on anything else exempts nothing.
    function isGraphic(element) {
      if (element.matches(FIELDS_AND_EMBEDS) || element.querySelector(FIELDS_AND_EMBEDS)) return false;
      const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
      for (let node = walker.nextNode(); node; node = walker.nextNode()) {
        if (String(node.textContent ?? "").trim().length > 0 && textRects(node).length > 0) return false;
      }
      return [element, ...element.querySelectorAll("*")].every((node) => !node.shadowRoot && !generatesText(node) && !drawsText(node));
    }

    const slides = Array.from(document.querySelectorAll(".slide"));
    const active = slides.filter((slide) => slide.classList.contains("active") || slide.classList.contains("visible"));
    const stage = document.querySelector(".deck-stage");
    const stageRect = stage ? stage.getBoundingClientRect() : null;
    const activeSlide = active[0] ?? null;
    const activeRect = activeSlide ? activeSlide.getBoundingClientRect() : null;
    const viewportScroll = {
      documentX: document.documentElement.scrollWidth > window.innerWidth + 1,
      documentY: document.documentElement.scrollHeight > window.innerHeight + 1,
      bodyX: document.body.scrollWidth > window.innerWidth + 1,
      bodyY: document.body.scrollHeight > window.innerHeight + 1,
    };

    const overflowElements = [];
    const clippingElements = [];
    const smallFontElements = [];
    const smallFontWarnings = [];
    const overlapWarnings = [];
    const coveredTextWarnings = [];
    const densityWarnings = [];
    const textCandidates = [];
    let minFontPx = null;
    // Rendered text, each run once: hidden text, styles and scripts are left out.
    const compactText = String(activeSlide?.innerText ?? "").replace(/\s+/g, " ").trim();
    const bleeds = activeSlide ? Array.from(activeSlide.querySelectorAll("[data-bleed]")).filter(isGraphic) : [];
    const bleedElements = bleeds.map((element) => describeElement(element));

    if (activeSlide && activeRect) {
      const outside = (rect) =>
        rect.left < activeRect.left - BOUNDS_TOLERANCE ||
        rect.top < activeRect.top - BOUNDS_TOLERANCE ||
        rect.right > activeRect.right + BOUNDS_TOLERANCE ||
        rect.bottom > activeRect.bottom + BOUNDS_TOLERANCE;
      const ownText = (element) => {
        if (!hasOwnText(element) || !isRendered(element) || clippedAway(element)) return null;
        const scale = uprightScale(element);
        return { scale, lines: textLines(element, scale) };
      };
      // Text is never exempt: a visible upright line of an element's own text past the slide fails, even
      // from a box inside it, where nothing short of the slide may hide it.
      const textOutside = (element, text) =>
        text !== null &&
        text.scale !== null &&
        text.lines.some((line) => area(line) > 0 && outside(line)) &&
        !mayHide(element, activeSlide);
      if (textOutside(activeSlide, ownText(activeSlide))) overflowElements.push(describeElement(activeSlide));
      for (const element of Array.from(activeSlide.querySelectorAll("*"))) {
        const visible = isVisibleElement(element);
        const text = ownText(element);
        const boxOutside = visible && outside(element.getBoundingClientRect()) && !bleeds.some((bleed) => bleed.contains(element));
        if (boxOutside || textOutside(element, text)) overflowElements.push(describeElement(element));
        if (!visible) continue;
        const style = window.getComputedStyle(element);

        const clipsY = style.overflowY !== "visible" && style.overflowY !== "unset" && style.overflowY !== "initial";
        const clipsX = style.overflowX !== "visible" && style.overflowX !== "unset" && style.overflowX !== "initial";
        const scrollClipped =
          normalizedText(element).length > 0 &&
          !clippedAway(element) &&
          ((clipsY && element.scrollHeight > Math.ceil(element.clientHeight) + SCROLL_TOLERANCE) ||
            (clipsX && element.scrollWidth > Math.ceil(element.clientWidth) + SCROLL_TOLERANCE));
        if (scrollClipped) {
          clippingElements.push(
            describeElement(element, {
              clientWidth: element.clientWidth,
              clientHeight: element.clientHeight,
              scrollWidth: element.scrollWidth,
              scrollHeight: element.scrollHeight,
              overflowX: style.overflowX,
              overflowY: style.overflowY,
            }),
          );
        }

        if (text) {
          const fontSize = Number.parseFloat(style.fontSize);
          if (Number.isFinite(fontSize)) {
            minFontPx = minFontPx === null ? fontSize : Math.min(minFontPx, fontSize);
            if (fontSize < HARD_MIN_FONT_PX) {
              smallFontElements.push(describeElement(element, { fontSizePx: fontSize }));
            } else if (fontSize < WARNING_MIN_FONT_PX) {
              smallFontWarnings.push(describeElement(element, { fontSizePx: fontSize }));
            }
          }
          textCandidates.push({ element, lines: text.lines });
        }
      }

      for (let leftIndex = 0; leftIndex < textCandidates.length; leftIndex += 1) {
        const left = textCandidates[leftIndex];
        for (let rightIndex = leftIndex + 1; rightIndex < textCandidates.length; rightIndex += 1) {
          const right = textCandidates[rightIndex];
          if (left.element.contains(right.element) || right.element.contains(left.element)) continue;
          const ratio = overlapRatio(left.lines, right.lines);
          if (ratio > OVERLAP_WARNING_RATIO) {
            overlapWarnings.push({
              ratio: Number(ratio.toFixed(3)),
              a: describeElement(left.element),
              b: describeElement(right.element),
            });
            if (overlapWarnings.length >= 20) break;
          }
        }
        if (overlapWarnings.length >= 20) break;
      }

      for (const { element, lines } of textCandidates) {
        const cover = coverOf(element, lines);
        if (cover) coveredTextWarnings.push({ element: describeElement(element), coveredBy: describeElement(cover) });
        if (coveredTextWarnings.length >= 20) break;
      }
    }

    const textWords = compactText ? compactText.split(/\s+/).length : 0;
    if (textWords > DENSITY_WORD_WARNING || compactText.length > DENSITY_CHAR_WARNING) {
      densityWarnings.push({
        textChars: compactText.length,
        textWords,
        reason: "dense slide text requires de visu judgment and may need a split instead of smaller type",
      });
    }

    const fontWarnings = [];
    if (document.fonts) {
      for (const fontFace of Array.from(document.fonts)) {
        if (fontFace.status !== "loaded") {
          fontWarnings.push({
            family: fontFace.family,
            status: fontFace.status,
            weight: fontFace.weight,
            style: fontFace.style,
          });
        }
      }
    }

    const hardFailures = [];
    if (overflowElements.length > 0) hardFailures.push("slide_bounds_overflow");
    if (clippingElements.length > 0) hardFailures.push("internal_clipping");
    if (smallFontElements.length > 0) hardFailures.push("hard_microtype");

    return {
      ready: document.documentElement.dataset.webSlidesReady === "true",
      slideCount: slides.length,
      activeCount: active.length,
      scale: Number(stage?.dataset.scale ?? "0"),
      stageRect,
      activeRect,
      viewportScroll,
      overflowElements,
      bleedElements,
      clippingElements,
      smallFontElements,
      smallFontWarnings,
      overlapWarnings,
      coveredTextWarnings,
      densityWarnings,
      fontWarnings,
      hardFailures,
      minFontPx,
      textChars: compactText.length,
      textWords,
    };
  });
}

function escapeHtml(value) {
  return String(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

function buildContactSheet(report) {
  const sections = [];
  for (const viewport of report.viewports) {
    const cards = viewport.slides
      .map((slide) => {
        const fileName = `screenshots/${basename(slide.screenshot)}`;
        const failures = slide.probe.hardFailures.length ? slide.probe.hardFailures.join(", ") : "none";
        const warnings =
          slide.probe.smallFontWarnings.length +
          slide.probe.overlapWarnings.length +
          slide.probe.coveredTextWarnings.length +
          slide.probe.densityWarnings.length +
          slide.probe.fontWarnings.length;
        const bleeds = slide.probe.bleedElements.length ? ` · <strong>declared bleeds:</strong> ${slide.probe.bleedElements.length}` : "";
        return `<article class="card ${slide.ok ? "pass" : "fail"}">
  <h3>${escapeHtml(viewport.name)} · slide ${slide.index}</h3>
  <img src="${escapeHtml(fileName)}" alt="${escapeHtml(viewport.name)} slide ${slide.index}">
  <p><strong>ok:</strong> ${slide.ok ? "true" : "false"} · <strong>hard failures:</strong> ${escapeHtml(failures)} · <strong>warnings:</strong> ${warnings}${bleeds}</p>
</article>`;
      })
      .join("\n");
    sections.push(`<section><h2>${escapeHtml(viewport.name)} ${viewport.width}×${viewport.height}</h2><div class="grid">${cards}</div></section>`);
  }
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <title>Deck Studio QA Contact Sheet</title>
  <style>
    body{margin:0;padding:32px;background:#111;color:#eee;font:14px/1.45 system-ui,sans-serif}
    h1,h2{margin:0 0 18px} h2{margin-top:36px}
    .grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(360px,1fr));gap:18px}
    .card{border:1px solid #333;background:#1b1b1b;padding:12px}
    .card.fail{border-color:#ff6b6b}.card.pass{border-color:#3a6}
    .card h3{margin:0 0 10px;font-size:14px}
    img{display:block;width:100%;height:auto;background:#000}
    p{margin:10px 0 0;color:#ccc}
  </style>
</head>
<body>
  <h1>Deck Studio QA Contact Sheet</h1>
  ${sections.join("\n")}
</body>
</html>
`;
}

async function run() {
  const { deck, outDir, delivery } = parseArgs(process.argv);
  await mkdir(join(outDir, "screenshots"), { recursive: true });

  const root = dirname(deck);
  const htmlName = basename(deck);
  const capture = sourceCapture(root);
  let server;
  let browser;
  const viewports = [
    { name: "desktop", width: 1920, height: 1080 },
    { name: "phone", width: 390, height: 844 },
  ];
  const report = { schema_version: 3, ok: false, deck: htmlName, viewports: [], errors: ["capture_incomplete"], proof_files: [] };
  if (delivery === "library") report.delivery_profile = LIBRARY_DELIVERY;
  await writeFile(join(outDir, "report.json"), `${JSON.stringify(report, null, 2)}\n`);

  try {
    await stat(deck);
    const serving = await createStaticServer(root, htmlName, capture, { delivery });
    server = serving.server;
    const { url } = serving;
    browser = await launchBrowser();
    report.ok = true;
    report.errors = [];
    for (const viewport of viewports) {
      const page = await browser.newPage({ viewport: { width: viewport.width, height: viewport.height } });
      capture.observe(page, new URL(url).origin);
      const checkErrors = observeErrors(page);
      await prepareDeck(page, url, checkErrors);
      const firstProbe = await inspectPage(page);
      const slideCount = firstProbe.slideCount;
      const slides = [];

      for (let index = 0; index < slideCount; index += 1) {
        const frame = await captureSlide(page, index, "qa", checkErrors);
        const probe = await inspectPage(page);
        const fileName = `${viewport.name}-slide-${String(index + 1).padStart(2, "0")}.png`;
        const screenshotPath = join(outDir, "screenshots", fileName);
        await writeFile(screenshotPath, frame);
        const screenshotBytes = (await stat(screenshotPath)).size;
        const slideOk =
          probe.ready &&
          probe.activeCount === 1 &&
          probe.scale > 0 &&
          !Object.values(probe.viewportScroll).some(Boolean) &&
          probe.overflowElements.length === 0 &&
          probe.clippingElements.length === 0 &&
          probe.smallFontElements.length === 0 &&
          screenshotBytes > 0;
        if (!slideOk) report.ok = false;
        const screenshot = `screenshots/${fileName}`;
        report.proof_files.push(identity(screenshot, await readFile(screenshotPath)));
        slides.push({ index: index + 1, ok: slideOk, screenshot, screenshotBytes, probe });
      }

      report.viewports.push({ ...viewport, slideCount, slides });
      await page.close();
    }
    report.source = await capture.finish();
  } catch (error) {
    report.ok = false;
    report.errors.push(safeError(error));
  } finally {
    await browser?.close();
    if (server) await new Promise((done) => server.close(done));
  }

  const contactSheetPath = join(outDir, "contact-sheet.html");
  report.contactSheet = "contact-sheet.html";
  await writeFile(contactSheetPath, buildContactSheet(report));
  report.proof_files.push(identity("contact-sheet.html", await readFile(contactSheetPath)));
  await writeFile(join(outDir, "report.json"), `${JSON.stringify(report, null, 2)}\n`);
  console.log(JSON.stringify({ ok: report.ok, report: join(outDir, "report.json") }, null, 2));
  if (!report.ok) process.exit(1);
}

run().catch((error) => {
  console.error(JSON.stringify({ ok: false, error: error.message }, null, 2));
  process.exit(1);
});
