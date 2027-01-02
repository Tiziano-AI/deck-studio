#!/usr/bin/env node
// Render desktop proof under the same delivery policy as the audience gateway.
import { spawnSync } from "node:child_process";
import { mkdir, readFile, realpath } from "node:fs/promises";
import { basename, dirname, join, resolve } from "node:path";
import { identity, replaceFile } from "./proof_identity.mjs";
import { captureDeck, DESKTOP, safeError } from "./capture_runtime.mjs";
import { LIBRARY_DELIVERY } from "./delivery_profile.mjs";

// Judges only what the browser's own measurements settle; what they leave open is not judged and is
// left to the visual review that every slide gets.
async function inspectPage(page, index, slideCount, viewingDistance) {
  return page.evaluate(({ index, slideCount, width, height, viewingDistance }) => {
    const HARD_MIN_FONT_PX = 16;
    // What a letter must measure, and the type size of an ordinary face that gives it. People who watch together can't
    // come closer or take their time: for each picture height between them and the slide the small letters get 1/200 of
    // the distance (AVIXA V202.01), and the capitals of a label 16 minutes of arc (ISO 9241-303). Nobody gets less than
    // somebody who reads alone, three picture heights from a slide that fills a laptop: 0.2 degrees for the small
    // letters, where reading reaches its full speed (Legge and Bigelow 2011), and again 16 minutes for the capitals.
    // Scripts without capitals go by the type size, which gives their letters ISO's heights for Japanese.
    const READ = { letters: Math.max(11.8, 5.4 * viewingDistance), size: Math.max(24, 11 * viewingDistance) };
    const LABEL = { letters: Math.max(16, 5 * viewingDistance), size: Math.max(24, 7 * viewingDistance) };
    const LABEL_WORDS = 6;
    const SIZE_TOLERANCE = 0.97;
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

    // What its author calls an element.
    function nameOf(element) {
      return ["aria-label", "alt", "id", "class"].map((name) => element.getAttribute(name)?.trim()).find(Boolean)?.slice(0, 60) ?? null;
    }

    // What a reader can find it by: the text it shows, its name, and the nearest named thing around it.
    // A shape or group is known by its name: words somewhere inside a drawing would point to the wrong
    // place. `own` leaves out what the elements inside it say, unless its own words come first.
    function describeElement(element, extra = {}, own = false) {
      const drawn = element instanceof SVGElement && !element.closest("text");
      const words = (text) => String(text ?? "").replace(/\s+/g, " ").trim();
      const shown = drawn ? "" : words(element.innerText ?? element.textContent);
      const mine = own ? Array.from(element.childNodes).filter((node) => node.nodeType === Node.TEXT_NODE).map((node) => words(node.data)).find(Boolean) : "";
      let owner = element === activeSlide ? null : element.parentElement;
      while (owner && owner !== activeSlide && !nameOf(owner)) owner = owner.parentElement;
      return {
        tag: element.tagName.toLowerCase(),
        name: nameOf(element),
        text: (mine && !shown.startsWith(mine) ? mine : shown).slice(0, 120),
        within: owner && owner !== activeSlide ? `<${owner.tagName.toLowerCase()}> ${nameOf(owner)}` : null,
        ...extra,
      };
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

    // How many pixels one CSS pixel of an element's type takes on the slide: a drawing's viewBox, a transform
    // or a zoom makes it larger or smaller than its font size says.
    function drawnScale(element) {
      const factor = (matrix) => Math.sqrt(Math.abs(matrix.a * matrix.d - matrix.b * matrix.c));
      const drawing = element instanceof SVGElement ? element : element.closest("foreignObject");
      const matrix = drawing?.getScreenCTM?.();
      let scale = matrix ? factor(matrix) : (element.currentCSSZoom ?? 1);
      for (let node = element; node && node !== drawing && node !== activeSlide; node = node.parentElement) {
        const style = window.getComputedStyle(node);
        if (style.display === "inline") continue; // a transform does nothing there
        if (style.transform !== "none") scale *= factor(new DOMMatrix(style.transform));
        if (style.scale !== "none") scale *= factor(new DOMMatrix(`scale(${style.scale.split(" ").slice(0, 2).join()})`));
      }
      return scale;
    }

    // The box that lays an element's text out as one piece: a paragraph, a table cell, a line of a drawing.
    function blockOf(element) {
      if (element instanceof SVGElement) return element.closest("text") ?? element;
      let block = element;
      while (block !== activeSlide && ["inline", "contents"].includes(window.getComputedStyle(block).display)) block = block.parentElement;
      return block;
    }

    // A few words that don't end like a sentence. Its box decides, not the piece in bold.
    function isLabel(element) {
      const text = blockTexts.get(blockOf(element)).replace(/\s+/g, " ").trim();
      const words = [...segmenter.segment(text)].filter(({ isWordLike }) => isWordLike).length;
      return words <= LABEL_WORDS && !(words > 2 && /[.!?\u2026\u3002\uff01\uff1f]["'\u2019\u201d\u00bb)\]]*$/.test(text));
    }

    // The type size this text would need for its farthest reader, where it falls short of it. Raised
    // and lowered signs are always smaller than the words they belong to.
    function sizeNeeded(element, style, fontSize) {
      if (element.closest("sup, sub")) return null;
      const own = Array.from(element.childNodes).filter((node) => node.nodeType === Node.TEXT_NODE).map((node) => node.data).join("");
      const label = isLabel(element);
      const { letters, size } = label ? LABEL : READ;
      let needed = size;
      if (/[\p{Lu}\p{Ll}\p{N}]/u.test(own) && !/[\p{Lo}]/u.test(own)) {
        const small = !label && /\p{Ll}/u.test(own) && style.textTransform !== "uppercase" && style.fontVariantCaps === "normal";
        pen.font = `${style.fontStyle} ${style.fontWeight} 100px ${style.fontFamily}`;
        const drawn = pen.measureText(small ? "x" : "H").actualBoundingBoxAscent / 100;
        if (drawn > 0) needed = letters / drawn;
      } else if (!/[\p{L}\p{N}]/u.test(own)) return null;
      return fontSize < needed * SIZE_TOLERANCE ? { fontSizePx: fontSize, neededPx: Math.max(HARD_MIN_FONT_PX, Math.ceil(needed)), label } : null;
    }

    // The rendered lines of an element's own text. Across a line a text rect spans the font's ascent and
    // descent; a line gives it only its line-height, so where an upright element sets tighter leading the
    // overhang shared with the neighbouring line is trimmed, though never below half the font size, which
    // is all a line under text-box-trim counts to. Other text keeps its whole rects.
    function ownText(element) {
      const nodes = Array.from(element.childNodes).filter(node => node.nodeType === Node.TEXT_NODE && node.data.trim());
      if (!nodes.length) return null;
      for (let node = element; node !== activeSlide; node = node.parentElement) {
        if (clippedAway(node)) return null;
      }
      const scale = uprightScale(element);
      const style = window.getComputedStyle(element);
      const vertical = !style.writingMode.startsWith("horizontal");
      const half = Number.parseFloat(style.fontSize) / 2;
      const band = (trimmed(element) ? half : Math.max(Number.parseFloat(style.lineHeight), half)) * scale;
      const lines = [];
      for (const node of nodes) {
        for (const rect of textRects(node)) {
          const trim = scale !== null && Number.isFinite(band) ? Math.max(0, ((vertical ? rect.width : rect.height) - band) / 2) : 0;
          const [x, y] = vertical ? [trim, 0] : [0, trim];
          lines.push({ left: rect.left + x, right: rect.right - x, top: rect.top + y, bottom: rect.bottom - y });
        }
      }
      return { scale, lines };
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
    const stageRect = stage?.getBoundingClientRect().toJSON();
    const activeSlide = active[0] ?? null;
    const activeRect = activeSlide?.getBoundingClientRect().toJSON();
    const scale = Number(stage?.dataset.scale);
    const ready = document.documentElement.dataset.webSlidesReady === "true";
    const hardFailures = [];
    if (!ready || slides.length !== slideCount || active.length !== 1 || activeSlide !== slides[index] || !stage?.contains(activeSlide)) {
      hardFailures.push("capture_slide_state_mismatch");
    }
    // At the design viewport the centered, fitted stage and slide each fill the screen at 1:1.
    const fits = (element, rect) => element?.offsetWidth === width && element.offsetHeight === height &&
      Math.abs(rect.left) <= BOUNDS_TOLERANCE && Math.abs(rect.top) <= BOUNDS_TOLERANCE &&
      Math.abs(rect.right - width) <= BOUNDS_TOLERANCE && Math.abs(rect.bottom - height) <= BOUNDS_TOLERANCE;
    if (scale !== 1 || !fits(stage, stageRect) || !fits(activeSlide, activeRect)) hardFailures.push("stage_not_fitted");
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
    const blockTexts = new Map();
    const segmenter = new Intl.Segmenter(document.documentElement.lang || undefined, { granularity: "word" });
    const pen = document.createElement("canvas").getContext("2d");
    let minFontPx = null;
    // Rendered text, each run once: hidden text, styles and scripts are left out.
    const compactText = String(activeSlide?.innerText ?? "").replace(/\s+/g, " ").trim();
    const bleeds = activeSlide ? Array.from(activeSlide.querySelectorAll("[data-bleed]")).filter(isGraphic) : [];
    const bleedElements = bleeds.map((element) => describeElement(element));

    if (activeSlide && activeRect) {
      const past = (rect) => ({
        left: activeRect.left - rect.left, top: activeRect.top - rect.top,
        right: rect.right - activeRect.right, bottom: rect.bottom - activeRect.bottom,
      });
      const outside = (rect) => Object.values(past(rect)).some((px) => px > BOUNDS_TOLERANCE);
      // Which edges it crosses and by how much.
      const crossed = (rects) => {
        const sides = ["left", "top", "right", "bottom"].map((side) => [side, Math.max(...rects.map((rect) => past(rect)[side]))]);
        return { past: Object.fromEntries(sides.filter(([, px]) => px > BOUNDS_TOLERANCE).map(([side, px]) => [side, Math.round(px)])) };
      };
      // Text is never exempt: a visible upright line of an element's own text past the slide fails, even
      // from a box inside it, where nothing short of the slide may hide it.
      const textOutside = (element, text) =>
        text !== null &&
        text.scale !== null &&
        text.lines.some((line) => area(line) > 0 && outside(line)) &&
        !mayHide(element, activeSlide);
      const shown = [activeSlide, ...activeSlide.querySelectorAll("*")]
        .filter((element) => element.checkVisibility({ opacityProperty: true, visibilityProperty: true }));
      const seen = new Set(shown);
      const walker = document.createTreeWalker(activeSlide, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT);
      while (walker.nextNode()) {
        const { data = walker.currentNode.nodeName === "BR" ? " " : "", parentElement } = walker.currentNode;
        if (!data || !seen.has(parentElement) || parentElement.closest("script, style")) continue;
        const block = blockOf(parentElement);
        blockTexts.set(block, (blockTexts.get(block) ?? "") + data);
      }
      for (const element of shown) {
        const rect = element.getBoundingClientRect();
        const visible = rect.width > 0 && rect.height > 0;
        const text = ownText(element);
        const boxOutside = visible && outside(rect) && !bleeds.some((bleed) => bleed.contains(element));
        const lines = textOutside(element, text) ? text.lines.filter((line) => area(line) > 0) : [];
        if (boxOutside || lines.length) {
          overflowElements.push(describeElement(element, crossed(boxOutside ? [rect, ...lines] : lines)));
        }
        if (!visible) continue;
        const style = window.getComputedStyle(element);

        // The slide itself may deliberately clip a declared bleed.
        const excess = (overflow, px) => (overflow !== "visible" && px > SCROLL_TOLERANCE ? px : 0);
        const tooTall = excess(style.overflowY, element.scrollHeight - element.clientHeight);
        const tooWide = excess(style.overflowX, element.scrollWidth - element.clientWidth);
        if ((tooTall || tooWide) && element !== activeSlide && normalizedText(element) && !clippedAway(element)) {
          clippingElements.push(describeElement(element, { tooTall, tooWide }));
        }

        if (text?.lines.some(line => area(line) > 0)) {
          const fontSize = Number((Number.parseFloat(style.fontSize) * drawnScale(element)).toFixed(2));
          if (Number.isFinite(fontSize) && !element.closest('[aria-hidden="true" i], [data-decorative]')) {
            minFontPx = minFontPx === null ? fontSize : Math.min(minFontPx, fontSize);
            const small = sizeNeeded(element, style, fontSize);
            if (fontSize < HARD_MIN_FONT_PX) {
              smallFontElements.push(describeElement(element, { fontSizePx: fontSize }, true));
            } else if (small) {
              smallFontWarnings.push(describeElement(element, small, true));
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
              a: describeElement(left.element, {}, true),
              b: describeElement(right.element, {}, true),
            });
            if (overlapWarnings.length >= 20) break;
          }
        }
        if (overlapWarnings.length >= 20) break;
      }

      for (const { element, lines } of textCandidates) {
        const cover = coverOf(element, lines);
        if (cover) coveredTextWarnings.push({ element: describeElement(element, {}, true), coveredBy: describeElement(cover) });
        if (coveredTextWarnings.length >= 20) break;
      }
    }

    const textWords = compactText ? compactText.split(/\s+/).length : 0;
    if (textWords > DENSITY_WORD_WARNING || compactText.length > DENSITY_CHAR_WARNING) {
      densityWarnings.push({
        textChars: compactText.length,
        textWords,
        reason: "dense; split it rather than set smaller type",
      });
    }

    // A broken font file has already stopped the capture. A family that nothing asked for can be a misspelt name.
    const unusedFonts = [...Map.groupBy(document.fonts, (face) => face.family)]
      .filter(([, faces]) => faces.every((face) => face.status === "unloaded")).map(([family]) => family);

    if (Object.values(viewportScroll).some(Boolean)) hardFailures.push("viewport_scrollbars");
    if (overflowElements.length > 0) hardFailures.push("slide_bounds_overflow");
    if (clippingElements.length > 0) hardFailures.push("internal_clipping");
    if (smallFontElements.length > 0) hardFailures.push("hard_microtype");

    return {
      ready,
      slideCount: slides.length,
      activeCount: active.length,
      scale,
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
      unusedFonts,
      hardFailures,
      minFontPx,
      textChars: compactText.length,
      textWords,
    };
  }, { index, slideCount, viewingDistance, ...DESKTOP });
}

// Letters the deck's font doesn't have. This computer draws them in a font nobody chose, the next one in another.
// Only a font the deck brings is judged: any other already depends on the computer. A font the element names
// itself is a choice, not a loan.
async function borrowedLetters(cdp, declared) {
  const plain = (name) => name.trim().replace(/^["']|["']$/g, "");
  const { root } = await cdp.send("DOM.getDocument", { depth: -1 });
  const { nodeId } = await cdp.send("DOM.querySelector", { nodeId: root.nodeId, selector: ".slide.active, .slide.visible" });
  const find = (node) => (node.nodeId === nodeId ? node : node.children?.reduce((found, child) => found ?? find(child), undefined));
  const loans = [];
  // Each letter is laid out alone, out of sight, to see which ones that other font draws.
  const lettersIn = async (nodeId, familyName) => {
    const { object } = await cdp.send("DOM.resolveNode", { nodeId });
    const { result: { objectId } } = await cdp.send("Runtime.callFunctionOn", { objectId: object.objectId, functionDeclaration: `function () {
      const drawing = this.parentElement.namespaceURI === "http://www.w3.org/2000/svg";
      const alone = document.createElementNS(this.parentElement.namespaceURI, drawing ? "tspan" : "span");
      alone.style.cssText = "position:absolute;visibility:hidden";
      for (const letter of new Set(this.data.replace(/\\s/g, ""))) alone.append(document.createTextNode(letter));
      this.after(alone);
      alone.getBoundingClientRect(); // lays them out
      return alone;
    }` });
    const { node } = await cdp.send("DOM.describeNode", { objectId, depth: 1 });
    const { nodeIds } = await cdp.send("DOM.pushNodesByBackendIdsToFrontend", { backendNodeIds: node.children.map((child) => child.backendNodeId) });
    const drawn = await Promise.all(nodeIds.map((id) => cdp.send("CSS.getPlatformFontsForNode", { nodeId: id })));
    await cdp.send("Runtime.callFunctionOn", { objectId, functionDeclaration: "function () { this.remove(); }" });
    return node.children.map((child) => child.nodeValue).filter((_, index) => drawn[index].fonts.some((font) => font.familyName === familyName));
  };
  const visit = async (node, parent) => {
    for (const child of node.children ?? []) await visit(child, node);
    if (node.nodeType !== 3 || !node.nodeValue.trim()) return;
    const { fonts } = await cdp.send("CSS.getPlatformFontsForNode", { nodeId: node.nodeId });
    if (fonts.every((font) => font.isCustomFont)) return;
    const { computedStyle } = await cdp.send("CSS.getComputedStyleForNode", { nodeId: parent.nodeId });
    const families = computedStyle.find(({ name }) => name === "font-family").value.split(",").map(plain);
    if (!declared.includes(families[0].toLowerCase())) return;
    for (const { familyName, isCustomFont } of fonts)
      if (!isCustomFont && !families.some((name) => name.toLowerCase() === familyName.toLowerCase()))
        loans.push({ text: node.nodeValue.trim().replace(/\s+/g, " "), family: families[0], drawnIn: familyName, letters: await lettersIn(node.nodeId, familyName) });
  };
  await visit(find(root));
  return loans;
}

// Letters no font on this computer has. Each looks like a character that doesn't exist: a box, or nothing.
const boxedLetters = (page) => page.evaluate(() => {
  const pen = Object.assign(document.createElement("canvas"), { width: 64, height: 64 }).getContext("2d");
  const drawn = (letter) => {
    pen.clearRect(0, 0, 64, 64);
    pen.fillText(letter, 8, 48);
    return pen.canvas.toDataURL();
  };
  const texts = document.createTreeWalker(document.querySelector(".slide.active, .slide.visible"), NodeFilter.SHOW_TEXT);
  const boxed = [];
  while (texts.nextNode()) {
    const { data, parentElement } = texts.currentNode;
    // Not the characters that are meant to be invisible, nor marks, which need a letter
    const letters = new Set(data.replace(/[\s\p{M}\p{Cc}\p{Cf}\p{Co}\p{Default_Ignorable_Code_Point}]/gu, ""));
    if (!letters.size || !parentElement.checkVisibility({ visibilityProperty: true })) continue;
    const { fontStyle, fontWeight, fontFamily } = getComputedStyle(parentElement);
    pen.font = `${fontStyle} ${fontWeight} 40px ${fontFamily}`;
    const nothing = drawn("\u0378");
    const missing = [...letters].filter((letter) => drawn(letter) === nothing);
    if (missing.length) boxed.push({ text: data.trim().replace(/\s+/g, " "), letters: missing });
  }
  return boxed;
});

// What the command prints: somebody who reads only the summary must know what to repair, and must not take
// a collision for silence.
const place = ({ within }) => (within ? ` in ${within}` : "");
const quote = ({ text, tag, name, within }) => (text ? `“${text.length > 60 ? `${text.slice(0, 60)}…` : text}”`
  : name ? `<${tag}> ${name}` : `<${tag}>${place({ within })}`);

function sayFailures({ index, probe }) {
  const sides = (past) => Object.entries(past).map(([side, px]) => `${px} px past the ${side}`).join(", ");
  const excess = ({ tooTall, tooWide }) => [[tooTall, "tall"], [tooWide, "wide"]].filter(([px]) => px > 0).map(([px, way]) => `${px} px too ${way}`).join(" and ");
  const box = ({ width, height, left, top }) => `${Math.round(width)} × ${Math.round(height)} at ${Math.round(left)}, ${Math.round(top)}`;
  const failed = (name) => probe.hardFailures.includes(name);
  const kinds = [
    failed("stage_not_fitted") && probe.stageRect && probe.activeRect
      ? [`the stage is ${box(probe.stageRect)}, the slide ${box(probe.activeRect)}, scale ${probe.scale}; each must be ${DESKTOP.width} × ${DESKTOP.height} at 0, 0`] : [],
    failed("viewport_scrollbars") ? [`the page scrolls: something outside the stage is larger than the window`] : [],
    probe.overflowElements.map((element) => `${quote(element)}${element.text || element.name ? place(element) : ""}: ${sides(element.past)}`),
    probe.clippingElements.map((element) => `${quote(element)} is ${excess(element)} for its own box`),
    probe.smallFontElements.map((element) => `${quote(element)} is ${element.fontSizePx} px`),
  ].filter((kind) => kind.length);
  // About five lines, and never a kind of failure without one.
  let spare = Math.max(0, 5 - kinds.length);
  const found = kinds.flatMap((kind) => {
    const shown = kind.slice(0, 1 + spare);
    spare -= shown.length - 1;
    return shown;
  });
  const more = kinds.flat().length - found.length;
  return { slide: index, errors: probe.hardFailures, found: more ? [...found, `and ${more} more in the report`] : found };
}

function sayWarnings({ index, probe }) {
  const lettersIn = (texts) => `${[...new Set(texts.flatMap(({ letters }) => letters))].join(" ")} in ${quote(texts[0])}${texts.length > 1 ? `, and ${texts.length - 1} more` : ""}`;
  return [
    ...(probe.boxedLetters.length ? [`Letters that no font on this computer has, so that a box or a gap stands there: ${lettersIn(probe.boxedLetters)}`] : []),
    ...[...Map.groupBy(probe.borrowedLetters, ({ family, drawnIn }) => `${family}, drawn here in ${drawnIn}`)]
      .map(([where, loans]) => `Letters missing from the font ${where}: ${lettersIn(loans)}`),
    ...probe.overlapWarnings.map(({ a, b }) => `${quote(a)} and ${quote(b)} overlap`),
    ...probe.coveredTextWarnings.map(({ element, coveredBy }) => `${quote(element)} is covered by ${quote(coveredBy)}`),
    ...probe.densityWarnings.map(({ textWords, textChars, reason }) => `${textWords} words, ${textChars} characters: ${reason}`),
  ].map((warning) => `Slide ${index}: ${warning}`);
}

// Small type is a matter of a few sizes, not of many places: one line for each size, with where it stands.
function saySmallType(slides, distance) {
  const found = slides.flatMap(({ index, probe }) => probe.smallFontWarnings.map((text) => ({ index, ...text })));
  return [...Map.groupBy(found, ({ fontSizePx, label }) => `${label} ${fontSizePx}`).values()]
    .toSorted(([a], [b]) => a.label - b.label || a.fontSizePx - b.fontSizePx)
    .map((texts) => {
      const [{ fontSizePx, label }] = texts;
      const needed = [...new Set(texts.map(({ neededPx }) => neededPx))].sort((a, b) => a - b);
      const examples = [...new Set(texts.map(quote))];
      const where = [...new Set(texts.map(({ index }) => index))];
      return `Too small ${distance ? `from ${distance} picture heights` : "for somebody who reads alone"}: ${fontSizePx} px, where ${label ? "a label" : "text to read"} in this face needs ${needed.length > 1 ? `${needed[0]} to ${needed.at(-1)}` : needed[0]} px: `
        + `${examples.slice(0, 2).join(" and ")}${examples.length > 2 ? `, and ${examples.length - 2} more` : ""} (slide${where.length > 1 ? "s" : ""} ${where.join(", ")})`;
    });
}

function buildContactSheet(slides) {
  const cards = slides.map(({ ok, index, screenshot, probe }) => {
    const failures = probe.hardFailures.join(", ") || "none";
    const warnings = probe.smallFontWarnings.length + probe.borrowedLetters.length + probe.boxedLetters.length + probe.overlapWarnings.length + probe.coveredTextWarnings.length +
      probe.densityWarnings.length;
    const bleeds = probe.bleedElements.length ? ` · <strong>declared bleeds:</strong> ${probe.bleedElements.length}` : "";
    return `<article class="card ${ok ? "pass" : "fail"}">
  <h3>Slide ${index}</h3>
  <img src="${screenshot}" alt="Slide ${index}">
  <p><strong>hard failures:</strong> ${failures} · <strong>warnings:</strong> ${warnings}${bleeds}</p>
</article>`;
  }).join("\n");
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <title>Deck Studio QA Contact Sheet</title>
  <style>
    body{margin:0;padding:32px;background:#111;color:#eee;font:14px/1.45 system-ui,sans-serif}
    h1{margin:0 0 18px}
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
  <div class="grid">${cards}</div>
</body>
</html>
`;
}

async function run() {
  const [input, flag, output, extra] = process.argv.slice(2);
  if (!/\.html?$/i.test(input) || input.startsWith("-") || flag !== "--out" || !output || output.startsWith("-") || extra !== undefined) {
    throw new Error("usage: render_qa.mjs <deck.html> --out <proof-dir>");
  }
  const deck = resolve(input);
  const outDir = resolve(output);
  await mkdir(outDir, { recursive: true });
  if (await realpath(outDir) === await realpath(dirname(deck))) throw new Error("Choose a separate proof folder, e.g. --out proof.");
  await mkdir(join(outDir, "screenshots"), { recursive: true });
  const path = join(outDir, "report.json");
  const report = { schema_version: 3, ok: false, deck: basename(deck), delivery_profile: LIBRARY_DELIVERY,
    viewports: [], errors: ["capture_incomplete"], proof_files: [] };
  const save = () => replaceFile(path, `${JSON.stringify(report, null, 2)}\n`);
  async function record(name, bytes) {
    const file = join(outDir, name);
    await replaceFile(file, bytes);
    const row = identity(name, await readFile(file));
    report.proof_files.push(row);
    return row.bytes;
  }
  await save();
  const slides = [];
  try {
    // Keep the structural check in the same stdlib owner as release admission.
    const result = spawnSync("python3", ["-EsB", join(import.meta.dirname, "validate_deck.py"), deck], { encoding: "utf8" });
    if (result.status !== 0) {
      if (result.stdout) console.error(JSON.parse(result.stdout).error);
      throw new Error(result.error ? "python3_required" : "invalid_deck_structure");
    }
    const structure = JSON.parse(result.stdout);
    report.warnings = structure.warnings;
    report.source = await captureDeck(deck, DESKTOP, "qa", async (page, slideCount, screenshotAt) => {
      if (slideCount !== structure.slide_count) throw new Error("slide_count_mismatch");
      report.viewports.push({ name: "desktop", ...DESKTOP, slideCount, slides });
      const cdp = await page.context().newCDPSession(page);
      await cdp.send("DOM.enable");
      await cdp.send("CSS.enable");
      // How many picture heights away the farthest reader is. Somebody who reads alone can come as close as they like.
      const stated = await page.evaluate(() => document.body.dataset.viewingDistance);
      report.viewing_distance = Number(stated) >= 1 && Number(stated) <= 20 ? Number(stated) : 0;
      if (!report.viewing_distance && stated !== "alone") {
        report.warnings.push(`${stated === undefined ? "The deck doesn't say who reads it from how far away" : `data-viewing-distance="${stated}" is neither "alone" nor a number of picture heights`}: `
          + `its text was measured for somebody who reads alone. Write data-viewing-distance on <body>, 4 for a meeting room or a call, 6 for a hall, or "alone"`);
      }
      const declared = await page.evaluate(() => [...document.fonts].map((face) => face.family.replace(/^["']|["']$/g, "").toLowerCase()));
      for (let index = 0; index < slideCount; index++) {
        const frame = await screenshotAt(index);
        const probe = await inspectPage(page, index, slideCount, report.viewing_distance);
        probe.borrowedLetters = await borrowedLetters(cdp, declared);
        probe.boxedLetters = await boxedLetters(page);
        const screenshot = `screenshots/desktop-slide-${String(index + 1).padStart(2, "0")}.png`;
        const screenshotBytes = await record(screenshot, frame);
        if (!screenshotBytes) probe.hardFailures.push("empty_screenshot");
        slides.push({ index: index + 1, ok: !probe.hardFailures.length, screenshot, screenshotBytes, probe });
      }
    });
    const unused = slides.at(-1).probe.unusedFonts.map((family) => `Nothing uses the font ${family}: a misspelt name, or a declaration to delete`);
    report.warnings.push(...saySmallType(slides, report.viewing_distance), ...slides.flatMap(sayWarnings), ...unused);
    report.errors = [];
    report.ok = slides.every(slide => slide.ok);
  } catch (error) {
    report.errors = [safeError(error)];
  }

  report.contactSheet = "contact-sheet.html";
  await record(report.contactSheet, buildContactSheet(slides));
  await save();
  const failures = slides.filter(slide => !slide.ok).map(sayFailures);
  console.log(JSON.stringify({ ok: report.ok, report: path, errors: report.errors, failures, warnings: report.warnings }, null, 2));
  if (!report.ok) process.exitCode = 1;
}

run().catch((error) => {
  console.error(JSON.stringify({ ok: false, error: error.message }, null, 2));
  process.exit(1);
});
