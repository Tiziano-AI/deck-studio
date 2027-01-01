// Runs in the deck's page. readSlide(i) returns slide i as the objects PowerPoint has: shapes with text in
// them, pictures, tables, charts and groups, in paint order, in slide pixels. It measures what the browser
// drew and does not re-implement CSS. What PowerPoint cannot draw becomes a picture request ("shot") that
// export_pptx.mjs takes afterwards; everything lost or approximated goes into `notes`.
(() => {
  // Past either of these a drawing is a picture, not something a person edits piece by piece.
  const PIECES = 60;
  const POINTS = 4000;
  const SLIDE = { x: 0, y: 0, w: 1920, h: 1080 };
  const px = (value) => parseFloat(value) || 0;
  const near = (a, b, by = 1.5) => Math.abs(a - b) <= by;
  const key = (value) => JSON.stringify(value);
  const ink = new OffscreenCanvas(1, 1).getContext("2d", { willReadFrequently: true });
  let slide;
  let notes;
  let shots;
  let shotCount = 0;
  let blends, exceptions, clippedText, painted, ramped, raster, floats, words, auditIssues, initials;
  const sourceOf = new WeakMap();

  const note = (el, what, how) => {
    const same = notes.find((n) => n.what === what && n.how === how);
    const name = describe(el);
    if (!same) notes.push({ what, how, elements: [name] });
    else if (!same.elements.includes(name)) same.elements.push(name);
  };
  // The words somebody sees in it, those of two blocks apart.
  const wordsOf = (el) => {
    const nodes = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    let words = "";
    let last;
    while (nodes.nextNode()) {
      const parent = nodes.currentNode.parentElement;
      if (!parent.checkVisibility()) continue;
      let block = parent;
      while (block !== el && isInline(getComputedStyle(block))) block = block.parentElement;
      words += (block === last ? "" : " ") + nodes.currentNode.data;
      last = block;
    }
    return words.trim().replace(/\s+/g, " ");
  };
  const describe = (el) => {
    const owner = el.dataset?.dsPptxPseudo ? el.parentElement : el;
    const label = altOf(owner) || owner.dataset.title || wordsOf(owner);
    const classes = [...owner.classList].map((name) => `.${name}`).join("");
    const tag = owner.localName + (owner.id ? `#${owner.id}` : "") + classes + (el === owner ? "" : `::${el.dataset.dsPptxPseudo}`);
    const index = painted.get(owner)?.ordinal;
    // A piece of a drawing has neither words nor a number somebody could find. Its place leads there.
    if (!label && owner.ownerSVGElement) {
      const { x, y, w, h } = box(owner);
      return `<${tag}> in <${[owner.ownerSVGElement.localName, ...owner.ownerSVGElement.classList].join(".")}> at ${Math.round(x)},${Math.round(y)} (${Math.round(w)}×${Math.round(h)})`;
    }
    return `<${tag}>${label ? ` "${label.slice(0, 60)}"` : ""}${index && !owner.id ? ` (${owner.localName} ${index})` : ""}`;
  };
  const linkOf = (el) => el?.getAttribute("href") ? { href: el.getAttribute("href"), element: describe(el) } : undefined;

  // ---------- small readers ----------

  function color(css, alpha = 1) {
    let m = /^rgba?\(([\d.]+), ([\d.]+), ([\d.]+)(?:, ([\d.]+))?\)$/.exec(css);
    if (!m) {
      // any other color space: let the browser convert it
      ink.clearRect(0, 0, 1, 1);
      ink.fillStyle = "#000";
      ink.fillStyle = css;
      ink.fillRect(0, 0, 1, 1);
      const [r, g, b, a] = ink.getImageData(0, 0, 1, 1).data;
      m = [0, r, g, b, a / 255];
    }
    const a = (m[4] === undefined ? 1 : +m[4]) * alpha;
    return a < 0.004
      ? null
      : {
          hex: [1, 2, 3]
            .map((i) => Math.round(+m[i]).toString(16).padStart(2, "0"))
            .join("")
            .toUpperCase(),
          a: Math.round(a * 1000) / 1000,
        };
  }

  const box = (el) => {
    const r = el.getBoundingClientRect();
    return { x: r.left, y: r.top, w: r.width, h: r.height };
  };
  const union = (items) => {
    const x = Math.min(...items.map((i) => i.x));
    const y = Math.min(...items.map((i) => i.y));
    return { x, y, w: Math.max(...items.map((i) => i.x + i.w)) - x, h: Math.max(...items.map((i) => i.y + i.h)) - y };
  };
  const inside = (a, b, by = 2) =>
    a.x >= b.x - by && a.y >= b.y - by && a.x + a.w <= b.x + b.w + by && a.y + a.h <= b.y + b.h + by;
  const cut = (a, b) => {
    const x = Math.max(a.x, b.x);
    const y = Math.max(a.y, b.y);
    return { x, y, w: Math.min(a.x + a.w, b.x + b.w) - x, h: Math.min(a.y + a.h, b.y + b.h) - y };
  };
  const split = (css) => {
    const out = [""];
    let depth = 0;
    for (const c of css) {
      depth += (c === "(") - (c === ")");
      if (c === "," && !depth) out.push("");
      else out[out.length - 1] += c;
    }
    return out.map((s) => s.trim());
  };

  // A picture of some elements alone, on transparency. `bare` leaves out what an element contains.
  function seeThrough(img) {
    const canvas = Object.assign(document.createElement("canvas"), { width: img.naturalWidth, height: img.naturalHeight });
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    ctx.drawImage(img, 0, 0);
    const pixels = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
    for (let i = 3; i < pixels.length; i += 4) if (pixels[i] < 255) return true;
    return false;
  }
  const vectorImage = (source) => /^data:image\/svg|\.svg(?:[?#]|$)/i.test(source);
  function shot(elements, area, { bare, solid, blend } = {}) {
    const source = elements.length === 1 && elements[0];
    // SVG's fallback intrinsic size (often just 300 × 150) is not a pixel limit.
    const scale = source && !vectorImage(source.currentSrc || source.src) && (source.naturalWidth || source.videoWidth || (source.localName === "canvas" && source.width))
      ? Math.min((source.naturalWidth || source.videoWidth || source.width) / Math.max(1, area.w),
          (source.naturalHeight || source.videoHeight || source.height) / Math.max(1, area.h))
      : Infinity;
    const id = ++shotCount;
    for (const el of elements) el.setAttribute("data-ds-pptx-shot", `${el.getAttribute("data-ds-pptx-shot") ?? ""} ${id}`);
    // What lets light through to the end of the slide shows the stage. PowerPoint has nothing there.
    const under = solid && (blend || elements.includes(slide)) && behindOf(slide).hex;
    shots.push({ id, area: cut(area, SLIDE), bare, solid, under, blend,
      scale: Math.min(scale, solid || blend || (bare && area.w * area.h > 800000) ? 1 : 1.5) });
    const image = { shot: id };
    if (source) sourceOf.set(image, source);
    return image;
  }
  function picture(el, area, why, how = "Kept as a picture") {
    area = cut(withFilter(el, withShadow(el, area)), SLIDE);
    if (area.w <= 0 || area.h <= 0) return [];
    if (words.has(el)) {
      exceptions.add(el);
      how += "; its lettering is part of the picture, not editable text";
    }
    note(el, why, how);
    return [{ kind: "picture", ...area, image: shot([el], area), alt: altOf(el) ?? (el.textContent.trim() || undefined) }];
  }
  function altOf(el) {
    const label =
      el.getAttribute("aria-labelledby")?.split(/\s+/).map((id) => document.getElementById(id)?.textContent).join(" ") ??
      el.getAttribute("aria-label") ??
      el.getAttribute("alt") ??
      el.querySelector?.(":scope > title, :scope > figcaption")?.textContent;
    return label?.trim() || (el.closest("[aria-hidden=true]") || label === "" ? "" : undefined);
  }

  // ---------- boxes ----------

  // A linear gradient whose stops PowerPoint can hold, or null.
  function gradient(css, r, alpha) {
    const m = /^linear-gradient\((.*)\)$/s.exec(css);
    if (!m) return null;
    const parts = split(m[1]);
    let angle = 180;
    const turn = /^(-?[\d.]+)deg$/.exec(parts[0]);
    const to = /^to (.*)$/.exec(parts[0]);
    if (turn) angle = +turn[1];
    if (to) angle = { top: 0, right: 90, bottom: 180, left: 270 }[to[1]] ?? NaN;
    if (Number.isNaN(angle)) return null;
    if (turn || to) parts.shift();
    const rad = (angle * Math.PI) / 180;
    const length = Math.abs(r.w * Math.sin(rad)) + Math.abs(r.h * Math.cos(rad));
    const stops = [];
    for (const part of parts) {
      const css = part.replace(/( -?[\d.]+(px|%))+$/, "");
      const at = part.slice(css.length).trim().split(/\s+/);
      if (!CSS.supports("color", css) || /currentcolor/i.test(css)) return null;
      const tint = color(css, alpha);
      for (const p of at)
        stops.push({
          at: p ? (p.endsWith("%") ? px(p) / 100 : px(p) / length) : null,
          ...(tint ?? { hex: null, a: 0 }),
        });
    }
    stops[0].at ??= 0;
    stops.at(-1).at ??= 1;
    stops.forEach((stop, i) => {
      if (stop.at === null) {
        const j = stops.findIndex((s, k) => k > i && s.at !== null);
        stop.at = stops[i - 1].at + (stops[j].at - stops[i - 1].at) / (j - i + 1);
      }
      stop.at = Math.max(stop.at, stops[i - 1]?.at ?? stop.at); // CSS never lets a stop go back
      stop.hex ??= stops[i + 1]?.hex ?? stops[i - 1]?.hex ?? "FFFFFF";
    });
    const count = stops.length + (stops[0].at > 0) + (stops.at(-1).at < 1);
    return count > 10 || stops.some((s) => s.at < -0.001 || s.at > 1.001) ? null : { angle: (angle + 270) % 360, stops };
  }
  // One color as it is seen through another.
  function laidOver(top, base) {
    const a = top.a + base.a * (1 - top.a);
    const mix = (i) => (parseInt(top.hex.slice(i, i + 2), 16) * top.a + parseInt(base.hex.slice(i, i + 2), 16) * base.a * (1 - top.a)) / (a || 1);
    return { hex: [0, 2, 4].map((i) => Math.round(mix(i)).toString(16).padStart(2, "0")).join("").toUpperCase(), a };
  }
  // The stretch of a box's gradient that falls on a part of it. Office fits a gradient to whatever it fills.
  function stretch({ angle, stops }, whole, part) {
    const [dx, dy] = [Math.cos((angle * Math.PI) / 180), Math.sin((angle * Math.PI) / 180)];
    const along = (r) => Math.abs(r.w * dx) + Math.abs(r.h * dy);
    const middle = (r) => (r.x + r.w / 2) * dx + (r.y + r.h / 2) * dy;
    const size = along(part) / along(whole);
    const from = 0.5 + (middle(part) - middle(whole)) / along(whole) - size / 2;
    const tint = (at) => {
      const next = stops.findIndex((stop) => stop.at > at);
      if (next < 1) return stops.at(next);
      const [a, b] = [stops[next - 1], stops[next]];
      const share = (at - a.at) / (b.at - a.at);
      const alpha = a.a + (b.a - a.a) * share;
      return { ...laidOver({ hex: b.hex, a: (share * b.a) / (alpha || 1) }, { hex: a.hex, a: 1 }), a: alpha };
    };
    const inner = stops.filter((stop) => stop.at > from && stop.at < from + size);
    return { angle, stops: [{ ...tint(from), at: 0 }, ...inner.map((stop) => ({ ...stop, at: (stop.at - from) / size })), { ...tint(from + size), at: 1 }] };
  }
  // A gradient as large as its box. A percentage moves nothing then.
  const fits = (s) => s.backgroundSize === "auto" && /^(-?[\d.]+%|0px) (-?[\d.]+%|0px)$/.test(s.backgroundPosition);

  function fillOf(el, s, seen, alpha, r = seen) {
    if (s.backgroundClip === "text") return null; // the paint of its letters
    if (s.backgroundImage === "none") return color(s.backgroundColor, alpha);
    const layers = split(s.backgroundImage);
    if (layers.length === 1 && fits(s)) {
      const native = gradient(layers[0], r, alpha);
      if (native && (!color(s.backgroundColor) || native.stops.every((stop) => stop.a >= alpha - 0.001))) return native;
    }
    note(el, "A patterned or layered background", "The background is a picture; text stays editable");
    return {
      ...shot([el], seen, {
        bare: true,
        solid: el === slide || (alpha === 1 && color(s.backgroundColor)?.a === 1 && s.borderRadius === "0px"),
      }),
      alpha: 1,
    };
  }

  function strongest(shadows) {
    const strength = (s) => s.a * (Math.hypot(s.x, s.y) + s.blur * 0.6 + Math.max(0, s.spread));
    return shadows.sort((a, b) => strength(b) - strength(a))[0];
  }
  // Layout bounds exclude the shadow. Allow for the box turning or skewing
  // the offset as well as the blur before cutting the isolated picture.
  function withShadow(el, r) {
    const s = getComputedStyle(el);
    const shadows = shadowsOf(s.boxShadow, 1).filter((shadow) => !shadow.inner);
    if (!shadows.length) return r;
    const scale = Math.max(1, r.w / (el.offsetWidth || r.w || 1), r.h / (el.offsetHeight || r.h || 1));
    const by = Math.ceil(scale * Math.max(...shadows.map((v) => Math.hypot(v.x, v.y) + v.blur * 1.6 + Math.max(0, v.spread))));
    return { x: r.x - by, y: r.y - by, w: r.w + 2 * by, h: r.h + 2 * by };
  }
  // Where a filter can paint: as far around the shape as its offsets and blurs reach together, within its own region.
  function withFilter(el, r) {
    const { filter } = getComputedStyle(el);
    if (filter === "none") return r;
    const m = el.ownerSVGElement && el.getScreenCTM();
    const scale = m ? Math.hypot(m.a, m.b) : Math.max(1, r.w / (el.offsetWidth || r.w || 1));
    const wide = (values) => Math.max(0, ...values.map(Math.abs));
    let area = r;
    for (const [, name, args] of filter.matchAll(/([\w-]+)\(((?:[^()]|\([^()]*\))*)\)/g)) {
      let by = 0;
      let region = SLIDE;
      if (name === "url") {
        const source = document.getElementById(/#([^")]+)/.exec(args)?.[1]);
        if (!source?.matches("filter")) continue;
        const steps = [...source.querySelectorAll("*")];
        const read = (step, key) => (step.getAttribute(key) ?? "").split(/[\s,]+/).map(Number).filter(Number.isFinite);
        for (const step of steps)
          by += wide([...read(step, "dx"), ...read(step, "dy")]) + 3 * wide(read(step, "stdDeviation")) + wide(read(step, "radius")) + wide(read(step, "scale")) / 2;
        const b = m && el.getBBox();
        if (source.primitiveUnits.baseVal === 2 && b) by *= Math.max(b.width, b.height);
        if (m) {
          const [x, y, w, h] = ["x", "y", "width", "height"].map((key, i) => {
            const length = source[key].baseVal;
            if (source.filterUnits.baseVal === 1) return length.value;
            const part = length.unitType === 2 ? length.valueInSpecifiedUnits / 100 : length.value;
            return part * (i % 2 ? b.height : b.width) + (i ? (i === 1 ? b.y : 0) : b.x);
          });
          const at = [[x, y], [x + w, y], [x, y + h], [x + w, y + h]].map(([a, c]) => new DOMPoint(a, c).matrixTransform(m));
          region = union(at.map((p) => ({ x: p.x, y: p.y, w: 0, h: 0 })));
        }
        // Noise, a tile or a plain color covers the whole region unless the shape cuts it out again.
        if (m && steps.some((step) => step.matches("feTurbulence,feFlood,feImage,feTile")) && !steps.some((step) => step.matches("feComposite")))
          by = SLIDE.w;
      } else {
        const sizes = [...args.replace(/\w+\([^)]*\)/g, "").matchAll(/(-?[\d.]+)px/g)].map((size) => +size[1]);
        if (name === "blur") by = 3 * sizes[0];
        if (name === "drop-shadow") by = wide(sizes.slice(0, 2)) + 3 * sizes[2];
      }
      by = Math.ceil(by * scale);
      area = union([area, cut({ x: area.x - by, y: area.y - by, w: area.w + 2 * by, h: area.h + 2 * by }, region)]);
    }
    return area;
  }
  function shadowsOf(css, alpha) {
    if (css === "none") return [];
    return split(css).map(shadow).filter(Boolean);
    function shadow(first) {
      const m = /^(.*?\)) (-?[\d.]+)px (-?[\d.]+)px ([\d.]+)px(?: (-?[\d.]+)px)?( inset)?$/.exec(first);
      const tint = m && color(m[1], alpha);
      if (!tint) return;
      const cast = { ...tint, inner: Boolean(m[6]), x: +m[2], y: +m[3], blur: +m[4], spread: +(m[5] ?? 0) };
      return { ...cast, ring: !cast.x && !cast.y && !cast.blur && cast.spread > 0 };
    }
  }

  // The radius of each corner, clockwise from the top left.
  function cornersOf(s, r) {
    const radii = ["TopLeft", "TopRight", "BottomRight", "BottomLeft"].map((corner) => {
      const [a, b = a] = s[`border${corner}Radius`]
        .split(" ")
        .map((v) => (v.endsWith("%") ? (px(v) / 100) * r.w : px(v)));
      return Math.min(s[`border${corner}Radius`].includes("%") ? a : (a + b) / 2, r.w / 2);
    });
    const squeeze = Math.min(1, ...[0, 1, 2, 3].map((i) => (i % 2 ? r.h : r.w) / (radii[i] + radii[(i + 1) % 4] || 1)));
    return radii.map((radius) => radius * squeeze);
  }
  // Corners that are not as wide as they are tall, as percentages make them in an oblong box; else null.
  function bentOf(s, r) {
    const [a, b, c, d] = ["TopLeft", "TopRight", "BottomRight", "BottomLeft"].map((corner) => {
      const [across, down = across] = s[`border${corner}Radius`].split(" ");
      return [[across, r.w], [down, r.h]].map(([v, span]) => (v.endsWith("%") ? (px(v) / 100) * span : px(v)));
    });
    if ([a, b, c, d].every(([across, down]) => near(across, down))) return null;
    const squeeze = Math.min(1, r.w / (a[0] + b[0]), r.w / (c[0] + d[0]), r.h / (a[1] + d[1]), r.h / (b[1] + c[1]));
    return [a, b, c, d].map((corner) => corner.map((radius) => radius * squeeze));
  }
  const isOval = (s) => s.borderTopLeftRadius.includes("%") && px(s.borderTopLeftRadius) >= 50;
  // A rounded container that clips its contents rounds them too, where their corners meet its own.
  const trimmed = (r, ...clips) =>
    [
      [0, 0],
      [1, 0],
      [1, 1],
      [0, 1],
    ].map(([i, j], k) => {
      const meets = (c) => near(r.x + i * r.w, c.x + i * c.w) && near(r.y + j * r.h, c.y + j * c.h);
      return Math.max(0, ...clips.map((c) => (c && meets(c) ? c.round[k] : 0)));
    });

  const columned = (s) => s.columnCount !== "auto" || s.columnWidth !== "auto";
  // The shapes of one box as its container cuts them.
  const within = (items, el, clip) => !clip ? items : items.map((item) => {
    if (item.preset === "rect") {
      const seen = cut(item, clip);
      const by = (item.line?.w ?? 0) / 2;
      const round = trimmed({ x: seen.x - by, y: seen.y - by, w: seen.w + 2 * by, h: seen.h + 2 * by }, clip);
      if (!item.line || (inside(item, clip) && round.some(Boolean)))
        return { ...item, preset: undefined, ...seen, ...geometry(seen, round.map((radius) => Math.max(0, radius - by))) };
    }
    if (!inside(item, clip)) note(el, "clipped by its container", "drawn whole");
    return item;
  }).filter((item) => (item.w > 0 && item.h > 0) || item.preset === "line");

  // The fill, border and shadow of one box: usually one shape, plus a line for each side that differs.
  function skin(el, s, r, alpha, clip = SLIDE, bordered = true) {
    const cropped = !inside(r, clip, 0.5);
    const round = cornersOf(s, r);
    const sides = ["Top", "Right", "Bottom", "Left"].map((side) => {
      const w = !bordered || s[`border${side}Style`] === "none" ? 0 : px(s[`border${side}Width`]);
      return { w, style: s[`border${side}Style`], color: w ? color(s[`border${side}Color`], alpha) : null };
    });
    const seen = sides.filter((side) => side.color);
    const even = seen.length === 4 && sides.every((side) => key(side) === key(sides[0]));
    const rim = !even && seen.length && round.some((radius) => radius > 1) &&
      seen.some((side) => side.style !== "solid" || key(side.color) !== key(seen[0].color));
    const fill = rim ? shot([el], cut(r, clip), { bare: "border" }) : fillOf(el, s, cut(r, clip), alpha, r);
    if (rim) note(el, "Different borders meeting at a rounded corner", "The background and border are one picture");
    if (fill) sourceOf.set(fill, el);
    const cast = /^drop-shadow\((.*)\)$/.exec(s.filter)?.[1];
    const effects = shadowsOf(s.boxShadow, alpha);
    const soft = effects.filter((one) => !one.ring);
    const effect = strongest(soft);
    const shadow = fill && (effect ?? (cast && strongest(shadowsOf(`${cast} 0px`, alpha))));
    const oval = isOval(s) && round.every((radius) => radius >= Math.min(r.w, r.h) / 2 - 0.5);
    const bent = !oval && bentOf(s, r);
    // The outline of the box, or of one that much larger.
    const outline = (at, by) => geometry(at, oval ? "ellipse" : bent ? bent.map((corner) => corner.map((radius) => Math.max(0, radius + by)))
      : round.map((radius) => radius && Math.max(0, radius + by)));
    // A line around the box, or inside it, that takes no room.
    const ring = (by, line) => {
      const at = { x: r.x - by, y: r.y - by, w: r.w + 2 * by, h: r.h + 2 * by };
      return { kind: "shape", ...at, line, ...outline(at, by) };
    };
    const out = [];
    if (s.outlineStyle !== "none" && px(s.outlineWidth)) {
      const w = px(s.outlineWidth);
      out.push(ring(Math.max(-Math.min(r.w, r.h) / 2, px(s.outlineOffset) + w / 2),
        { color: color(s.outlineColor, alpha), w, dash: dashOf({ style: s.outlineStyle }) }));
    }
    if (soft.length > 1) note(el, "several shadows", "the strongest is kept");
    if (effect && !fill && el.localName !== "img")
      note(el, "shadow of a box without a fill", "left out");
    // A zero-size box with transparent neighboring borders is a CSS triangle,
    // not a fat rectangular line (common for arrows in process diagrams).
    if (!fill && seen.length === 1 && near(sides[1].w + sides[3].w, r.w, 0.1) &&
        near(sides[0].w + sides[2].w, r.h, 0.1)) {
      const corners = [[r.x, r.y], [r.x + r.w, r.y], [r.x + r.w, r.y + r.h], [r.x, r.y + r.h]];
      const i = sides.indexOf(seen[0]);
      const path = [["M", ...corners[i]], ["L", ...corners[(i + 1) % 4]],
        ["L", r.x + sides[3].w, r.y + sides[0].w], ["Z"]];
      return [...out, { kind: "shape", ...r, fill: seen[0].color, paths: [path] }];
    }
    // Hard shadows that only spread are lines; each shows where the one before it ends.
    // One inside a box without borders is its border.
    const rings = [true, false].map((inner) => effects.filter((one) => one.ring && one.inner === inner));
    const inset = !seen.length && rings[0].length === 1 ? rings[0].pop() : undefined;
    const line = even ? { color: sides[0].color, w: sides[0].w, dash: dashOf(sides[0]) }
      : inset ? { color: inset, w: Math.min(inset.spread, r.w, r.h) } : undefined;
    const by = line ? line.w / 2 : 0;
    const frame = { x: r.x + by, y: r.y + by, w: r.w - 2 * by, h: r.h - 2 * by };
    const edge = (fill || line) && outline(frame, -by);
    // A painted background that runs off the slide is pictured as far as it is seen.
    if (fill?.shot && cropped)
      out.push(
        { kind: "shape", ...cut(r, clip), fill, preset: "rect", parts: [el] },
        ...(line ? [{ kind: "shape", ...frame, line, ...edge }] : []),
      );
    // The outer half of a compound pen's gap is outside the Office fill.
    // Once wider than a pixel, paint the full box underneath it.
    else if (line?.dash === "double" && line.w / 6 > 1 && fill && s.backgroundClip === "border-box")
      out.push(
        { kind: "shape", ...r, fill, shadow, ...outline(r, 0) },
        { kind: "shape", ...frame, line, ...edge },
      );
    else if (fill || line)
      out.push({
        kind: "shape",
        parts: fill?.shot && [el],
        ...frame,
        fill,
        line,
        shadow,
        ...edge,
      });
    if (
      !rim && !even &&
      seen.length &&
      round.some((radius) => radius > 1)
    ) {
      const inner = {
        x: r.x + sides[3].w,
        y: r.y + sides[0].w,
        w: r.w - sides[1].w - sides[3].w,
        h: r.h - sides[0].w - sides[2].w,
      };
      const less = round.map((radius, i) =>
        Math.max(0, radius - Math.max(sides[i === 0 || i === 3 ? 3 : 1].w, sides[i < 2 ? 0 : 2].w)),
      );
      out.push({
        kind: "shape",
        ...r,
        fill: seen[0].color,
        paths: [[...roundedPath(r, round), ...roundedPath(inner, less)]],
      });
    } else if (!rim && !even)
      sides.forEach((side, i) => {
        if (!side.color) return;
        const h = side.w / 2;
        const [x1, y1, x2, y2] = [
          [r.x, r.y + h, r.x + r.w, r.y + h],
          [r.x + r.w - h, r.y, r.x + r.w - h, r.y + r.h],
          [r.x, r.y + r.h - h, r.x + r.w, r.y + r.h - h],
          [r.x + h, r.y, r.x + h, r.y + r.h],
        ][i];
        out.push({
          kind: "shape",
          x: x1,
          y: y1,
          w: x2 - x1,
          h: y2 - y1,
          preset: "line",
          line: { color: side.color, w: side.w, dash: dashOf(side) },
        });
      });
    for (const [side, list] of rings.entries()) {
      let from = 0;
      for (const { spread, ...tint } of list) {
        if (spread <= from) continue;
        const middle = (from + spread) / 2;
        out.push(ring(side ? middle : -middle - sides[0].w, { color: tint, w: spread - from }));
        from = spread;
      }
    }
    if (px(s.outlineOffset) < 0 && out.length > 1 && s.outlineStyle !== "none") out.push(out.shift());
    return out;
  }
  const dashOf = (side) =>
    ({ dashed: "dash", dotted: "dot" })[side.style] ?? (side.style === "double" ? "double" : undefined);

  function geometry(r, round) {
    if (round === "ellipse") return { preset: "ellipse" };
    if (Array.isArray(round[0])) return { paths: [roundedPath(r, round)] };
    if (round.every((radius) => radius < 0.5)) return { preset: "rect" };
    if (round.some((radius) => radius > Math.min(r.w, r.h) + 0.5)) return { paths: [slicedPath(r, round)] };
    if (round.every((radius) => near(radius, round[0], 0.5)))
      return { preset: "roundRect", adjust: round[0] / Math.min(r.w, r.h) };
    return { paths: [roundedPath(r, round)] };
  }
  // Each corner as one radius, or as one across and one down.
  function roundedPath({ x, y, w, h }, corners) {
    const [a, b, c, d] = corners.map((corner) => [corner].flat()).map(([across, down = across]) => ({ x: across, y: down }));
    const k = 1 - 0.5523;
    const X = x + w;
    const Y = y + h;
    return [
      ["M", x + a.x, y],
      ["L", X - b.x, y],
      ["C", X - b.x * k, y, X, y + b.y * k, X, y + b.y],
      ["L", X, Y - c.y],
      ["C", X, Y - c.y * k, X - c.x * k, Y, X - c.x, Y],
      ["L", x + d.x, Y],
      ["C", x + d.x * k, Y, x, Y - d.y * k, x, Y - d.y],
      ["L", x, y + a.y],
      ["C", x, y + a.y * k, x + a.x * k, y, x + a.x, y],
      ["Z"],
    ];
  }

  // A box thinner than the corners that trim it, as a bar along the edge of a rounded card: its ends follow the curve.
  function slicedPath({ x, y, w, h }, [a, b, c, d]) {
    const inset = (down, top, bottom) => {
      const [radius, into] = top - down > bottom - (h - down) ? [top, top - down] : [bottom, bottom - (h - down)];
      return into <= 0 ? 0 : Math.min(w, radius - Math.sqrt(radius * radius - into * into));
    };
    const deep = Math.min(h, Math.max(a, b, c, d));
    const steps = Array.from({ length: 13 }, (_, i) => (deep * i) / 12);
    const levels = [...new Set([...steps, ...steps.map((step) => h - deep + step)])].sort((m, n) => m - n);
    const left = levels.map((down) => [x + inset(down, a, d), y + down]);
    const right = levels.map((down) => [x + w - inset(down, b, c), y + down]).reverse();
    return [...[...left, ...right].map((p, i) => [i ? "L" : "M", ...p]), ["Z"]];
  }

  // Simple cuts have the same bounds and geometry on fills and photographs.
  function cutout(css, r) {
    if (css === "none") return null;
    const length = (v, span) => v.endsWith("%") ? px(v) * span / 100 : px(v);
    const poly = /^polygon\((.*)\)$/.exec(css);
    if (poly) {
      const points = split(poly[1]).map((p) => p.split(" "));
      if (points.length < 3 || points.some((p) => p.length !== 2 || !p.every((v) => /^-?[\d.]+(%|px)$/.test(v)))) return null;
      const path = points.map(([x, y], i) => [i ? "L" : "M", r.x + length(x, r.w), r.y + length(y, r.h)]);
      return { paths: [[...path, ["Z"]]], ...extent(path) };
    }
    const m = /^(circle|ellipse|inset)\(([\d.%px ]+?)(?: (at|round) ([\d.%px ]+))?\)$/.exec(css);
    if (!m) return null;
    const [a, b = a, c = a, d = b] = m[2].split(" ");
    if (m[1] === "inset") {
      const [t, x, u, y] = [length(a, r.h), length(b, r.w), length(c, r.h), length(d, r.w)];
      const size = { x: r.x + y, y: r.y + t, w: r.w - x - y, h: r.h - t - u };
      if (size.w <= 0 || size.h <= 0) return null;
      if (m[4] && !/^\d+(?:\.\d+)?px$/.test(m[4])) return null;
      return { ...size, ...geometry(size, Array(4).fill(px(m[4]))) };
    }
    const [x, y] = (m[4] || "50% 50%").split(" ");
    if (!y) return null;
    const rx = length(a, m[1] === "circle" ? Math.hypot(r.w, r.h) / Math.SQRT2 : r.w);
    const ry = m[1] === "circle" ? rx : length(b, r.h);
    return { x: r.x + length(x, r.w) - rx, y: r.y + length(y, r.h) - ry, w: rx * 2, h: ry * 2, preset: "ellipse" };
  }
  // ---------- text ----------

  // The box a background is laid out in, as it lies around the middle of one line: that of an inline element goes on from
  // line to line, as if they stood side by side.
  function ribbon(el, y) {
    const parts = [...el.getClientRects()];
    if (parts.length < 2 || getComputedStyle(el).webkitBoxDecorationBreak === "clone") return box(el);
    const off = (q) => Math.abs((q.top + q.bottom) / 2 - y);
    const at = y === undefined ? 0 : parts.indexOf(parts.toSorted((a, b) => off(a) - off(b))[0]);
    const long = (list) => list.reduce((sum, q) => sum + q.width, 0);
    return { x: parts[at].left - long(parts.slice(0, at)), y: parts[at].top, w: long(parts), h: parts[at].height };
  }

  const styles = new WeakMap();
  function runOf(el, scale) {
    if (styles.has(el)) return styles.get(el);
    const s = getComputedStyle(el);
    const svg = el.ownerSVGElement;
    const alpha = opacityOf(el);
    const size = px(s.fontSize) * scale;
    // A line under or through a block runs through everything in it that flows.
    const line = [];
    for (let up = el; up && up !== slide; up = up.parentElement) {
      line.push(getComputedStyle(up));
      if (outOfFlow(line.at(-1)) || /^inline-/.test(line.at(-1).display)) break;
    }
    const decor = (kind) => line.find((l) => l.textDecorationLine.includes(kind));
    const link = el.closest("a[href]");
    const under = decor("underline");
    const through = decor("line-through");
    const clipped = s.webkitTextFillColor !== s.color ? s.webkitTextFillColor : s.color;
    // PowerPoint strikes words through in their own color, with a line of its own weight.
    const heavy = px(through?.textDecorationThickness) * scale;
    const struck = through && (through.textDecorationColor !== clipped || heavy > 0.1 * size) &&
      { color: color(through.textDecorationColor, alpha), w: heavy || Math.max(1, size / 10) };
    const stroke = px(s.webkitTextStrokeWidth) * scale;
    const features = [
      ...s.fontVariantNumeric.split(" ").flatMap((name) => FIGURES[name] ?? []),
      ...split(s.fontFeatureSettings).filter((feature) => feature !== "normal"),
    ].join(",");
    const joined = /ordinal|\w+-fractions/.exec(s.fontVariantNumeric) ?? /"(frac|ordn|[dh]lig)" [^0]/.exec(features);
    if (joined) note(el, `font feature ${joined[0]}`, "PowerPoint uses the font's ordinary letters and figures");
    const run = {
      font: {
        families: s.fontFamily,
        // Chrome may draw the same CSS family with different fallback faces
        // by language. Keep those distinct in the measured-font cache.
        language: el.closest("[lang]")?.lang,
        weight: +s.fontWeight,
        italic: s.fontStyle !== "normal",
        width: px(s.fontStretch) || 100,
        axes: s.fontVariationSettings,
        optical: s.fontOpticalSizing === "auto" ? px(s.fontSize) : 0,
        kern: s.fontKerning !== "none",
        features: features || undefined,
      },
      size,
      color: color(svg ? s.fill : clipped, alpha * (svg ? +s.fillOpacity : 1)) ?? { hex: "000000", a: 0 },
      spacing: s.letterSpacing === "normal" ? 0 : px(s.letterSpacing) * scale,
      underline: under?.textDecorationStyle,
      underlineColor:
        under && under.textDecorationColor !== clipped ? color(under.textDecorationColor, alpha) : undefined,
      strike: Boolean(through && !struck) || undefined,
      caps: s.textTransform === "uppercase" ? "all" : s.fontVariantCaps === "small-caps" ? "small" : undefined,
      direction: s.direction,
      lang: el.closest("[lang]")?.lang || undefined,
      link: linkOf(link),
      shadow: strongest(shadowsOf(s.textShadow, alpha)),
      stroke: stroke ? { color: color(s.webkitTextStrokeColor, alpha), w: stroke } : undefined,
    };
    // Transparent letters show the background that is clipped to them, their own or that of what they stand in.
    let ramp;
    let painter = !svg && !color(s.webkitTextFillColor) && el;
    while (painter && painter !== slide && getComputedStyle(painter).backgroundClip !== "text") painter = painter.parentElement;
    if (painter && painter !== slide) {
      const ps = getComputedStyle(painter);
      const layers = split(ps.backgroundImage);
      const native = layers.length === 1 && fits(ps) && gradient(layers[0], ribbon(painter), alpha);
      if (native) {
        ramp = { native, painter };
        const [{ hex, a }] = native.stops;
        run.color = { hex, a };
      } else {
        const tints = (ps.backgroundImage.match(/rgba?\([^)]*\)/g) ?? []).map((tint) => color(tint, alpha)).filter(Boolean);
        run.color = tints.sort((a, b) => b.a - a.a)[0] ?? color(ps.backgroundColor, alpha) ?? { hex: behindOf(painter).hex, a: 0 };
        if (ps.backgroundImage !== "none") note(painter, "A patterned or radial text fill", "A single color is used for editable text");
      }
    }
    if (split(s.textShadow).length > 1) note(el, "several text shadows", "the strongest is kept");
    ink.font = `${s.fontStyle} ${s.fontWeight} ${size}px ${s.fontFamily}`;
    ink.fontStretch = "normal";
    const m = ink.measureText(" ");
    const word = px(s.wordSpacing) * scale;
    const extra = {
      run,
      ramp,
      struck,
      word,
      leading: px(s.lineHeight) * scale || m.fontBoundingBoxAscent + m.fontBoundingBoxDescent,
      transform: s.textTransform,
      pre: s.whiteSpaceCollapse,
      currency: s.direction === "ltr" && /\p{Sc}\p{N}/u.test(el.textContent),
      descent: m.fontBoundingBoxDescent,
      height: m.fontBoundingBoxAscent + m.fontBoundingBoxDescent,
      space: m.width + run.spacing + word,
    };
    el.setAttribute("data-ds-pptx-type", ""); // lets the exporter ask Chrome which font it really used here
    styles.set(el, extra);
    return extra;
  }
  function opacityOf(el) {
    let alpha = 1;
    for (let up = el; up && up !== slide; up = up.parentElement) alpha *= +getComputedStyle(up).opacity;
    return alpha;
  }

  const range = document.createRange();
  const outOfFlow = (s) => s.position === "absolute" || s.position === "fixed" || s.float !== "none";
  const isInline = (s) => s.display.startsWith("inline") || s.display.startsWith("ruby") || s.display === "contents";
  // PowerPoint has no inline objects. The text on either side gets its own measured position.
  const margin = (s, side) => isInline(s) && px(s[`margin${side}`]) > 1;
  const isAtom = (el, s) =>
    raster.has(el) || el.matches("svg,img,video,canvas,iframe,input,button,select,textarea,math,table,meter,progress") ||
    (s.display !== "inline" &&
      s.display.startsWith("inline") &&
      ((!el.hasChildNodes() && el.offsetWidth > 0) ||
        skinned(s) ||
        s.isolation === "isolate" ||
        turned(s) ||
        el.offsetHeight > 1.8 * (px(s.lineHeight) || 1.3 * px(s.fontSize)) ||
        [...el.children].some((child) => {
          const c = getComputedStyle(child);
          return !outOfFlow(c) && !isInline(c);
        })));
  const skinned = (s) =>
    (s.backgroundClip !== "text" && (color(s.backgroundColor) || s.backgroundImage !== "none")) ||
    ["Top", "Right", "Bottom", "Left"].some(
      (side) => s[`border${side}Style`] !== "none" && px(s[`border${side}Width`]),
    );
  const turned = (s) => s.transform !== "none" || s.rotate !== "none";

  // One run of inline content, read letter by letter from the screen into lines, and lines into one paragraph.
  // Words the container cuts off are not on the slide; where the browser ends them with an ellipsis, so does this.
  function trimText(chars, el, s, clip) {
    const middle = (c) => ({ x: (c.left + c.right) / 2, y: c.base - 0.3 * c.t.run.size, w: 0, h: 0 });
    const shown = chars.filter((c) => c.stop || c.boundary || inside(middle(c), clip, 0));
    if (shown.length === chars.length) {
      if (shown.some((c) => c.node && !inside({ x: c.left, y: c.base - c.t.run.size * 0.7,
          w: c.right - c.left, h: c.t.run.size * 0.7 }, clip, 1)))
        note(el, "Partly clipped letters", "PowerPoint draws the letters whole, past the edge");
      return;
    }
    note(el, "Text cut off by its box", "PowerPoint keeps whole letters; the last letter can cross the edge");
    if (s.textOverflow === "ellipsis" || !/none|undefined/.test(s.webkitLineClamp)) {
      ink.font = s.font;
      const ellipsis = ink.measureText("…").width || 0.8 * px(s.fontSize);
      const wide = (c) => c.right + ellipsis > clip.x + clip.w;
      while (shown.length && (!shown.at(-1).node || wide(shown.at(-1)))) shown.pop();
      const last = shown.at(-1);
      if (last) {
        shown.push({ ...last, c: "…", left: last.right, right: last.right + ellipsis, gap: false });
        if (last.node) painted.get(last.node).ellipsis = last.offset;
      }
    }
    // Exempt only the exact letters the box cut off, not the paragraph.
    const kept = new Set(shown);
    for (const c of chars) if (c.node && !kept.has(c)) {
      if (!clippedText.has(c.node)) clippedText.set(c.node, new Set());
      clippedText.get(c.node).add(c.offset);
    }
    chars.splice(0, chars.length, ...shown);
    return true;
  }

  function textBlock(nodes, el, s, ctx, title) {
    const chars = [];
    const behind = [];
    const beside = [];
    const r = box(el);
    const svg = Boolean(el.ownerSVGElement);
    const columns = !svg && ctx.columns;
    const rtl = s.direction === "rtl";
    const scale = svg
      ? Math.hypot(el.getScreenCTM().a, el.getScreenCTM().b)
      : !columns && el.offsetWidth && Math.abs(r.w / el.offsetWidth - 1) > 0.01
        ? r.w / el.offsetWidth
        : 1;
    let gap = false;
    const visit = (node) => {
      if (node.nodeType === 3) {
        const parent = node.parentElement;
        const t = runOf(parent, scale);
        const { data } = node;
        const actual = painted.get(node)?.text;
        if (!svg && actual && !ctx.turning) {
          range.selectNodeContents(node);
          if (![...range.getClientRects()].some((q) => q.right > 0 && q.left < SLIDE.w && q.bottom > 0 && q.top < SLIDE.h)) return;
        }
        let at = 0;
        if (!t.run.size || getComputedStyle(parent).visibility !== "visible" || opacityOf(parent) < 0.004) return;
        for (let i = 0; i < data.length; i = at) {
          let c = String.fromCodePoint(data.codePointAt(i));
          at = i + c.length;
          range.setStart(node, i);
          range.setEnd(node, at);
          const rects = range.getClientRects();
          // A discretionary hyphen shares the next letter's range on its previous line.
          const q = rects.length > 1 && rects[0].top !== rects[rects.length - 1].top ? rects[rects.length - 1] : rects[0];
          if (/[ \t\r\n\f]/.test(c)) {
            if (c === "\n" && t.pre.startsWith("preserve")) chars.push({ stop: true, t });
            else if (q?.width > 0.01)
              chars.push({ c: " ", t, tab: c === "\t" && t.pre.startsWith("preserve"), left: q.left, right: q.right, base: q.bottom - t.descent });
            else gap = true;
            continue;
          }
          if (!q) continue;
          if (t.transform === "lowercase") c = c.toLowerCase();
          else if (t.transform === "capitalize" && actual?.length === data.length) c = actual.slice(i, at);
          const base = svg
            ? new DOMPoint(0, 0).matrixTransform(parent.getScreenCTM()).y + baselineInSvg(node, i)
            : (q.top + q.bottom + t.height) / 2 - t.descent;
          chars.push({ c, t, left: q.left, right: q.right, base, gap, node, offset: i });
          gap = false;
        }
        return;
      }
      if (node.nodeType !== 1 || node.matches("script,style,template,title,desc")) return;
      const cs = getComputedStyle(node);
      if (concealed(node, cs)) return;
      if (node.localName === "br") {
        chars.push({ stop: true, t: runOf(node.parentElement, scale) });
        gap = false;
        return;
      }
      if (outOfFlow(cs) || isAtom(node, cs) || cs.visibility === "hidden") {
        if (!outOfFlow(cs)) chars.push({ boundary: true });
        beside.push(node);
        return;
      }
      if (skinned(cs) && cs.display !== "contents")
        for (const q of node.getClientRects())
          behind.push(
            ...skin(
              node,
              cs,
              { x: q.left, y: q.top, w: q.width, h: q.height },
              (ctx.alpha * opacityOf(node)) / opacityOf(el),
            ),
          );
      if (margin(cs, "Left")) chars.push({ boundary: true });
      for (const child of node.childNodes) visit(child);
      if (margin(cs, "Right")) chars.push({ boundary: true });
    };
    const baselineInSvg = (node, i) => {
      const owner = node.parentElement.closest("text");
      let index = i;
      const walker = document.createTreeWalker(owner, 4);
      for (let n = walker.nextNode(); n && n !== node; n = walker.nextNode()) index += n.data.length;
      try {
        const m = owner.getScreenCTM();
        const p = owner.getStartPositionOfChar(Math.min(index, owner.getNumberOfChars() - 1)).matrixTransform(m);
        return p.y - m.f;
      } catch {
        return 0;
      }
    };
    nodes.forEach(visit);
    const clipped = ctx.clip && !svg && trimText(chars, el, s, ctx.clip);
    // Between words, an object or a margin takes a place of its own. With no words on one side
    // of it before the next typed break, it only moves the line in, which an indent does.
    const edge = (list) => !list.find((c) => c.stop || c.node)?.node;
    const indents = !rtl && /start|left|justify/.test(s.textAlign)
      ? new Set(chars.filter((c, i) => c.boundary && (edge(chars.slice(0, i).reverse()) || edge(chars.slice(i + 1)))))
      : new Set();
    let moved = false; // the space after it is part of the indent
    if (indents.size)
      chars.splice(0, chars.length, ...chars.filter((c) => !(moved = indents.has(c) || (moved && c.c === " "))));
    while (chars.length && (chars.at(-1).stop || chars.at(-1).c === " ")) chars.pop();
    const items = [];
    // A positioned inline drawing still belongs to its own paint layer,
    // not to the paragraph in which we reserved its space.
    for (const node of beside) {
      const layer = painted.get(node);
      for (const item of walk(node, ctx)) {
        item.z ??= layer?.behind ?? layer?.order;
        items.push(item);
      }
    }
    if (!chars.some((c) => c.node)) return [...behind, ...items];

    // A column break moves the next line back UP the page. Divide the measured
    // characters before finding lines; a paragraph can cross a column boundary.
    const fragments = [];
    // Office does not isolate a currency sign from surrounding RTL text.
    // Leave ordinary script changes together so spacing can still reflow.
    const separate = (c, prev) => c.boundary || (c.t && prev?.t && (c.t.currency || prev.t.currency) &&
      c.t.run.direction !== prev.t.run.direction &&
      (c.gap || c.c === " " || prev.c === " "));
    const splitFlow = chars.some((c, i) => separate(c, chars[i - 1]));
    let start = true;
    for (const [i, c] of chars.entries()) {
      if (separate(c, chars[i - 1])) start = true;
      if (c.boundary) continue;
      if (start && splitFlow && !c.node) continue;
      const col = columns && c.c && c.c !== " " ? Math.max(0, Math.min(columns.n - 1, Math.floor(((c.left + c.right) / 2 - columns.x) / columns.step))) : null;
      if (start || (col !== null && fragments.at(-1).col !== col)) fragments.push({ col, chars: [] });
      start = false;
      fragments.at(-1).chars.push(c);
    }
    const boxes = fragments.flatMap(({ chars, col }, i) => {
      if (!chars.some((c) => c.node)) return [];
      if (splitFlow) while (chars.length && !chars.at(-1).node) chars.pop();
      const sides = col === null ? null : { left: columns.x + col * columns.step, right: columns.x + col * columns.step + columns.width };
      return compose(chars, sides, title && !i);
    });
    return [...behind, ...boxes, ...items];

    function compose(chars, column, title) {
      // Lines: a letter whose baseline falls well below the last one starts a new line.
      const lines = [];
      const start = (soft) => {
        const line = { chars: [], base: null, size: 0, soft };
        lines.push(line);
        return line;
      };
      for (const c of chars) {
        let line = lines.at(-1);
        if (!line || line.hard) line = start(false);
        if (c.stop) {
          line.hard = true;
          line.size ||= c.t.run.size;
          continue;
        }
        if (
          line.base !== null &&
          c.c !== " " &&
          c.base - line.base > 0.5 * Math.max(c.t.run.size, line.size)
        ) {
          line.hard = svg;
          line = start(!svg);
        } // lines in a drawing never reflow
        if (line.base === null || c.t.run.size > line.size) {
          line.base = c.base;
          line.size = Math.max(line.size, c.t.run.size);
          line.descent = c.t.descent;
          line.ascent = c.t.height - c.t.descent;
        }
        line.chars.push(c);
      }
      const startOf = (line) => Math.min(...line.chars.map((c) => c.left));
      // Neither a float, the space reserved for an inline object, nor the line it makes taller reflows with editable text.
      const uneven = indents.size && lines.some((l, i) => i && l.soft &&
        !near(l.base - lines[i - 1].base, Math.max(...l.chars.map((c) => c.t.leading)), 0.04 * l.size));
      if (lines.length > 1 && (splitFlow || uneven || floats.some((f) => overlaps(f, r))) &&
          lines.every((l, i) => !i || !l.soft || l.chars[0]?.gap || lines[i-1].chars.at(-1)?.c === " ")) {
        return lines.flatMap((line, i) => line.chars.length ? compose(line.chars, {
          left: startOf(line), right: Math.max(...line.chars.map((c) => c.right)),
        }, title && !i) : []);
      }
      const parts = [];
      const bars = [];
      const say = (text, t, extra) => {
        const run = { ...t.run, ...extra };
        const { runs } = parts.at(-1);
        const last = runs.at(-1);
        const id = key(run);
        if (last?.id === id) last.text += text;
        else runs.push({ text, id, ...run });
      };
      lines.forEach((line, i) => {
        // A paragraph has one line spacing, so a break between lines of different size, or further apart than the rest, starts a new one.
        // So does a break before a line moved in on its own: only the first line of a paragraph can start elsewhere.
        // And so does any break in justified text: PowerPoint spreads the line before a break within a paragraph.
        line.leading = Math.max(0, ...line.chars.map((c) => c.t.leading));
        const own = parts.at(-1)?.lines;
        const next = lines[i + 1];
        if (
          !i ||
          (!line.soft &&
            (s.textAlign === "justify" ||
              (indents.size && own.length > 1 && !near(startOf(line), startOf(own[1]))) ||
              (indents.size && next?.soft && !near(startOf(line), startOf(next))) ||
              !near(line.size, lines[i - 1].size, 0.03 * line.size) ||
              !near(line.base - lines[i - 1].base, line.leading, 0.04 * line.size)))
        )
          parts.push({ runs: [], lines: [] });
        else if (!line.soft)
          parts.at(-1).runs.push({ stop: true, ...(lines[i - 1].chars.at(-1)?.t.run ?? line.chars[0]?.t.run) });
        parts.at(-1).lines.push(line);
        while (line.chars.at(-1)?.c === " ") {
          line.chars.pop();
          line.spaced = true;
        }
        line.left = Math.min(...line.chars.map((c) => c.left));
        line.right = Math.max(...line.chars.map((c) => c.right - Math.min(0, c.t.run.spacing)));
        line.width = line.chars.length ? line.right - line.left : 0;
        // A justified line is as wide as its words before they were spread apart. PowerPoint doesn't spread the last line of a
        // paragraph, so where the browser did (a line on its own, or one that goes on in the next column), its spaces carry the
        // width themselves. After other lines it stops just short of the edge, so that rounding can't move a word down.
        const spread = (c) => (s.textAlign === "justify" && c.c === " " && !c.tab ? Math.max(0, c.right - c.left - c.t.space) : 0);
        const loose = line.chars.reduce((sum, c) => sum + spread(c), 0);
        const kept = loose < 1 || next?.soft ? 0 : lines.length > 1 ? Math.max(0, 1 - (0.004 * line.width) / loose) : 1;
        line.width -= (1 - kept) * loose;
        if (line.soft) {
          const prev = lines[i - 1], endChar = prev.chars.at(-1);
          const hyphen = s.hyphens === "auto" && /\p{L}/u.test(endChar?.c ?? "") && /\p{L}/u.test(line.chars[0].c);
          say(line.chars[0].gap || prev.spaced ? " \u2028" : hyphen ? "\u00ad\u2028" : "\u2028", endChar?.t ?? line.chars[0].t);
          // how much wider the box could be before this line's first word moved up
          const end = line.chars.findIndex((c, j) => j && /[\s\u2010-\u2014-]/.test(c.c));
          const word = line.chars.slice(0, end < 0 ? undefined : end);
          lines[i - 1].next =
            lines[i - 1].width + (line.chars[0].gap || lines[i - 1].spaced ? line.chars[0].t.space : 0) + (Math.max(...word.map((c) => c.right)) - Math.min(...word.map((c) => c.left)));
        }
        line.chars.forEach((c, j) => {
          // Other measured gaps, e.g. padding inside an inline highlight.
          const next = line.chars[j + 1];
          const space = next ? next.left - c.right : 0;
          // Where the reading direction changes, the next letter stands on the other side of a whole phrase.
          if (space > 0.03 * line.size && !rtl && !line.chars.some((o) => o.left > c.right - 1 && o.right < next.left + 1 && o.right > o.left))
            c.room = (c.room ?? c.right - c.left) + space;
        });
        // PowerPoint turns "4B" round in Arabic, and a "98.2%" or "€45" on its own. Mark what the browser leaves as it is.
        for (let from = 0, to; from < line.chars.length; from = to) {
          to = from + 1;
          while (line.chars[to] && !/[\u0590-\u08ff]/u.test(line.chars[to].c) && line.chars[to].left > line.chars[to - 1].left) to++;
          const piece = line.chars.slice(from, to);
          if (/^(?=.*\p{Nd}).*[^\p{Nd}\s.,:/]/u.test(piece.map((c) => c.c).join(""))) for (const c of piece) c.direction = "ltr";
        }
        const tints = new Map();
        const tintOf = ({ ramp }) => {
          if (!tints.has(ramp)) {
            const whole = ribbon(ramp.painter, line.base - 0.35 * line.size);
            const part = { x: line.left, y: line.base - 0.975 * line.size, w: line.right - line.left, h: 1.2 * line.size };
            tints.set(ramp, { ...stretch(ramp.native, whole, part), ramp: { native: ramp.native, whole, part, first: line === parts.at(-1).lines[0] } });
          }
          return tints.get(ramp);
        };
        for (const [j, c] of line.chars.entries()) {
          const { struck } = c.t;
          if (struck?.color && line.chars[j - 1]?.t.struck !== struck) {
            const end = line.chars.findIndex((o, k) => k > j && o.t.struck !== struck);
            const long = line.chars.slice(j, end < 0 ? undefined : end);
            const [left, right] = [Math.min(...long.map((o) => o.left)), Math.max(...long.map((o) => o.right))];
            bars.push({ kind: "shape", preset: "rect", x: left, y: c.base - (c.t.height - c.t.descent) / 3 - struck.w / 2,
              w: right - left, h: struck.w, fill: struck.color });
          }
          const rise = line.base - c.base;
          const space = (c.tab ? c.right - c.left - c.t.space : kept * spread(c)) + (/[ \u00a0]/.test(c.c) ? c.t.word : 0);
          say(c.c, c.t, {
            ...(c.t.ramp ? { color: tintOf(c.t) } : {}),
            ...(space ? { spacing: c.t.run.spacing + space } : {}),
            ...(c.room ? { spacing: c.room - (c.right - c.left) + c.t.run.spacing } : {}),
            ...(Math.abs(rise) > 0.12 * line.size ? { rise } : {}),
            direction: c.direction ?? c.t.run.direction,
          });
        }
      });
      const sides = {
        left: r.x + px(s.paddingLeft) + px(s.borderLeftWidth),
        right: r.x + r.w - px(s.paddingRight) - px(s.borderRightWidth),
        top: r.y,
        bottom: r.y + r.h,
        ...column,
      };
      const full = lines.filter((line) => line.chars.length);
      const one = full.length === 1;
      let align = alignOf(s);
      if (svg) align = { middle: "ctr", end: "r" }[s.textAnchor] ?? "l";
      else if (one && /flex|grid/.test(s.display)) {
        // centered by its container rather than by text-align
        const before = full[0].left - sides.left;
        const after = sides.right - full[0].right;
        if (before > 2) align = near(before, after, 2) ? "ctr" : after < before ? "r" : "l";
      }
      const paragraphs = parts
        .filter((part) => part.lines.some((l) => l.base !== null))
        .map(({ runs, lines: own }) => {
          const [first] = own;
          const last = own.at(-1);
          const base = first.base ?? own.find((l) => l.base !== null).base;
          const [lead, ...rest] = own.filter((l) => l.chars.length).map((l) => l.left);
          const edge = rest.length ? Math.min(...rest) : lead;
          const live = runs.filter((run) => run.text?.trim());
          if (clipped && own.length === 1 && s.whiteSpace === "pre" && first.width > 0) {
            // A clipped code line can end right at the edge. Reserve one
            // character of advance for rounding, without dropping a letter.
            const count = first.chars.length;
            if (count > 20 && ctx.clip.x + ctx.clip.w - first.right < first.size)
              for (const run of runs) run.spacing -= Math.min(first.size * 0.02, first.size * 0.65 / count);
          }
          const bidi = rtl || live.some((run) => run.direction === "rtl" || /[\u0590-\u08ff]/u.test(run.text) ||
            /^(ar|he|fa|ur|ps|yi|dv|syr)(-|$)/i.test(run.lang));
          // A cell containing only a left-to-right isolate keeps the cell's alignment,
          // not the surrounding paragraph direction. Never reorder the source characters.
          const direction = live.every((r) => r.direction === live[0].direction) ? live[0]?.direction : s.direction;
          if (bidi && live.some((r) => r.direction !== direction || (direction === "rtl" && /\p{N}[^\s\p{N}.,:]|[^\s\p{N}.,:]\p{N}/u.test(r.text))))
            note(el, "Mixed reading directions", "Check the order of numbers, signs and punctuation in PowerPoint");
          // Measure the stand-in while the browser is still available. Whether it
          // will actually be used is known only after the font inventory is in.
          let fit;
          if (!bidi && own.length === 1 && live.length && !svg) {
            const width = live.reduce((sum, run) => {
              ink.font = `${run.font.italic ? "italic " : ""}${run.font.weight >= 600 ? 700 : 400} ${run.size}px Arial`;
              const value = run.caps === "all" ? run.text.toUpperCase() : run.text;
              return sum + ink.measureText(value).width + [...value].length * run.spacing;
            }, 0);
            const limit = Math.min(first.width, ctx.clip ? ctx.clip.x + ctx.clip.w - first.left : Infinity);
            if (width > limit + 2 && limit > 0) fit = { width, limit };
          }
          return {
            edge,
            element: describe(el),
            fit,
            rtl: bidi ? direction === "rtl" : undefined,
            runs: runs.map(({ id, ...run }) => run),
            align,
            sizes: own.map((l) => l.size),
            base,
            last: last.base ?? base,
            ascent: first.ascent ?? 0,
            descent: first.descent ?? 0,
            leading: first.leading || last.leading,
            left: 0,
            indent: (align === "l" || align === "just") && !near(lead, edge) ? lead - edge : undefined,
          };
        });
      ramped.push(...paragraphs);
      // A positioned inline can paint above the cell it sits in.
      const letters = chars.filter((c) => c.node);
      for (const p of paragraphs) sourceOf.set(p, letters);
      const orders = new Set(letters.map((c) => painted.get(c.node)?.order));
      const [order] = orders;
      const ends = { l: Math.min(...full.map((l) => l.left)), r: Math.max(...full.map((l) => l.right)) };
      if (svg || splitFlow || /flex|grid/.test(s.display)) Object.assign(sides, { left: ends.l, right: ends.r });
      else if (align === "l" && !near(ends.l, sides.left)) sides.left = ends.l;
      else if (align === "ctr" && !near((ends.l + ends.r) / 2, (sides.left + sides.right) / 2)) {
        const middle = (ends.l + ends.r) / 2;
        const half = Math.max((ends.r - ends.l) / 2, Math.min(middle - sides.left, sides.right - middle));
        Object.assign(sides, { left: middle - half, right: middle + half });
      }
      if (align === "l") for (const p of paragraphs) p.left = near(p.edge, sides.left) ? 0 : p.edge - sides.left;
      // One piece of a divided text is no taller than its own lines.
      if (splitFlow || column) {
        const a = paragraphs[0], b = paragraphs.at(-1);
        sides.top = a.base - (a.leading + a.ascent - a.descent) / 2;
        sides.bottom = b.last + (b.leading - b.ascent + b.descent) / 2;
      }
      const reach = (l) => (align === "l" || align === "just" ? l.left - sides.left : 0); // how far in a line starts
      const top = full[0].base - full[0].size;
      const bottom = full.at(-1).base + full.at(-1).descent;
      return [
        {
          kind: "text",
          paragraphs,
          z: orders.size === 1 && order !== painted.get(el)?.order ? order : undefined,
          sides,
          title: title || undefined,
          x: ends.l,
          y: top,
          w: ends.r - ends.l,
          h: bottom - top,
          least: Math.max(...full.map((l) => reach(l) + l.width)),
          most: Math.min(...full.map((l) => reach(l) + (l.next ?? Infinity))),
          loose: ctx.loose || svg || splitFlow || Boolean(column),
        },
        ...bars,
      ];
    }
  }

  const alignOf = ({ textAlign, direction }) => {
    const [start, end] = direction === "rtl" ? ["r", "l"] : ["l", "r"];
    return { center: "ctr", "-webkit-center": "ctr", left: "l", right: "r", end, justify: "just" }[textAlign] ?? start;
  };

  // What somebody will type into an empty table cell should look like the rest of the table.
  function blankText(cell, s) {
    const { run, leading, height, descent } = runOf(cell, 1);
    const r = box(cell);
    const [top, right, bottom, left] = ["Top", "Right", "Bottom", "Left"].map((side) =>
      px(s[`border${side}Width`]) + px(s[`padding${side}`]));
    // PowerPoint would make a thin row taller. Beside other text a line fits as it does there.
    const beside = [...cell.parentElement.cells].some((c) => c.textContent.trim());
    if (r.h < leading + (beside ? 0 : 3)) return null;
    const sides = { left: r.x + left, right: r.x + r.w - right, top: r.y, bottom: r.y + r.h };
    const align = alignOf(s);
    const over = { middle: (r.h - leading) / 2, bottom: r.h - bottom - leading }[s.verticalAlign] ?? top;
    const base = r.y + over + (leading + height) / 2 - descent;
    return {
      paragraphs: [{
        element: describe(cell), rtl: s.direction === "rtl" || undefined, runs: [{ ...run, text: "" }], align,
        sizes: [run.size], base, last: base, ascent: height - descent, descent, leading, left: 0,
      }],
      sides, x: align === "r" ? sides.right : sides.left, y: base - run.size, w: 0, h: run.size, least: 0, most: Infinity,
    };
  }

  // Stacked paragraphs that share their edges are one text box, as a person would have typed them.
  function joinText(items) {
    const out = [];
    for (const item of items) {
      const last = out.at(-1);
      const a = last?.paragraphs?.at(-1);
      const b = item.paragraphs?.[0];
      if (
        last?.kind === "text" &&
        item.kind === "text" &&
        !last.loose &&
        !item.loose &&
        last.z === item.z && last.title === item.title &&
        near(last.sides.right, item.sides.right) &&
        (near(last.sides.left, item.sides.left) || (b.bullet && Math.abs(item.sides.left - last.sides.left) < 160)) &&
        b.base > a.last &&
        b.base - a.last < a.leading * 0.25 + b.leading * 0.75 + Math.max(a.sizes.at(-1), b.sizes[0]) * 1.6 &&
        !(last.most <= item.least || item.most <= last.least)
      ) {
        if (b.bullet?.number && b.bullet.number === a.bullet?.number && b.bullet.place === a.bullet.place + 1)
          b.bullet.start = a.bullet.start; // one list, numbered by PowerPoint
        const left = Math.min(last.sides.left, item.sides.left);
        for (const [text, shift] of [
          [last, last.sides.left - left],
          [item, item.sides.left - left],
        ]) {
          for (const p of text.paragraphs) p.left += shift;
          text.least += shift;
          text.most += shift;
          text.sides.left = left;
        }
        last.paragraphs.push(...item.paragraphs);
        last.sides.bottom = item.sides.bottom;
        last.least = Math.max(last.least, item.least);
        last.most = Math.min(last.most, item.most);
        Object.assign(last, union([last, item]));
      } else out.push(item);
    }
    return out;
  }

  // The square is Wingdings', as in PowerPoint's own lists: the one of Unicode is an emoji on a Mac, large and shiny.
  const BULLETS = { disc: "•", circle: "◦", square: "§", "disclosure-closed": "▸", "disclosure-open": "▾" };
  const FIGURES = {
    "tabular-nums": '"tnum"',
    "proportional-nums": '"pnum"',
    "lining-nums": '"lnum"',
    "oldstyle-nums": '"onum"',
    "slashed-zero": '"zero"',
  };
  function bulletOf(el, s, items) {
    const text = items.find((item) => item.kind === "text" && !item.paragraphs[0].bullet);
    const p = text?.paragraphs[0];
    const size = p?.sizes[0];
    if (!p) return items;
    const marker = painted.get(el)?.marker;
    const label = marker?.text?.trim();
    if (s.display !== "list-item" || !label) return items;
    if ([...el.children].some((child) => child.matches("ul,ol") && getComputedStyle(child).float !== "none"))
      note(el, "A floating list inside a list item", "The bullet follows the text, not the edge of the inner list");
    // How far the browser sets the mark beside the words. Inside them it is a part of the text.
    const [x, , w] = marker.at;
    const out = p.rtl ? x + w - text.sides.right + p.left : text.sides.left + p.left - x;
    const beside = p.align === (p.rtl ? "r" : "l") || p.align === "just";
    const inside = s.listStylePosition === "inside";
    const kind = s.listStyleType;
    const place = parseInt(label, 10);
    if (!inside && kind === "decimal" && /^\d+\.$/.test(label) && !el.parentElement.reversed && place >= 1 && place <= 32767) {
      p.bullet = { number: "arabicPeriod", start: place, place };
      marker.auto = true;
    } else if (!inside && BULLETS[kind] && getComputedStyle(el, "::marker").content === "normal") {
      p.bullet = { char: BULLETS[kind] };
      marker.text = p.bullet.char;
    } else {
      note(el, "A custom or nonsequential list marker", "The marker is editable text, not automatic numbering");
      const first = p.runs.find((run) => !run.stop);
      p.runs.unshift({ ...first, color: color(getComputedStyle(el, "::marker").color), text: marker.text.replace(/\S$/, "$& ") });
      hang(text, beside ? out : Math.max(1.4, label.length * 0.65) * size, inside);
      return items;
    }
    p.bullet.color = color(getComputedStyle(el, "::marker").color);
    // PowerPoint sets the mark like the first letter after it. Where the item starts in other type, one that nobody sees goes first.
    const first = p.runs.find((run) => !run.stop);
    const own = runOf(el, 1).run;
    const type = ({ font, size }) => JSON.stringify([size, p.bullet.number && font]);
    if (type(own) !== type(first))
      p.runs.unshift({ ...own, text: "\u200b", underline: undefined, strike: undefined });
    hang(text, beside ? out : (p.bullet.number ? 1.4 : 0.95) * size);
    return items;
  }
  // Moves the box's edge out to the marker, with the words indented by as much. A marker inside the text is its first word.
  function hang(text, by, inside) {
    if (text.paragraphs[0].rtl) text.sides.right += by;
    else text.sides.left -= by;
    text.least += by;
    text.most += by;
    text.paragraphs.forEach((p, i) => {
      if (i || !inside) p.left += by;
      if (!i) p.indent = inside ? undefined : -by;
    });
  }

  // ---------- drawings ----------

  const LEAVES = "path,rect,circle,ellipse,line,polyline,polygon,text,image,foreignObject";
  function drawing(svg, ctx) {
    const leaves = [...svg.querySelectorAll(LEAVES)].filter(
      (leaf) =>
        !leaf.closest("defs,clipPath,mask,pattern,marker,symbol") &&
        !leaf.parentElement.closest("text,foreignObject") &&
        leaf.checkVisibility({ visibilityProperty: true, opacityProperty: true }) &&
        ink4(leaf),
    );
    const out = [];
    // A <g role="img"> is a drawing of its own, with its own description.
    for (const leaf of leaves) {
      const owner = leaf.closest("g[role=img],g[aria-label]") ?? svg;
      if (out.at(-1)?.owner !== owner) out.push({ owner, leaves: [] });
      out.at(-1).leaves.push(leaf);
    }
    return out.flatMap(({ owner, leaves }) => group(sketch(svg, leaves, ctx), owner));
  }
  const ink4 = (el) => {
    const s = getComputedStyle(el);
    return el.matches("image,foreignObject") || s.fill !== "none" || (s.stroke !== "none" && px(s.strokeWidth) > 0);
  };

  function sketch(svg, leaves, ctx) {
    const view = box(svg);
    if (inside(SLIDE, view) && leaves.length && leaves.every((leaf) => !leaf.matches("text,foreignObject")) &&
        leaves.some((leaf) => leaf.matches("rect") && inside(SLIDE, box(leaf)) &&
          getComputedStyle(leaf).fill.startsWith("url") && svg.querySelector("pattern image"))) {
      note(svg, "A slide-sized texture", "Kept as a picture with its underlying paint");
      return [{ kind: "picture", ...SLIDE, image: shot(leaves, SLIDE), parts: leaves, alt: altOf(svg) }];
    }
    const clipped = getComputedStyle(svg).overflow !== "visible" && !(view.w >= 1919 && view.h >= 1079);
    const shapes = [];
    const odd = []; // [leaf, why no shape can show it]
    let complex = "";
    for (const leaf of leaves) {
      const item = leaf.localName === "text" ? lettering(leaf, ctx) : trace(leaf);
      if (item === "blended" || item === "group opacity") complex = item; // depends on what lies beneath
      if (typeof item === "string") {
        odd.push([leaf, item]);
        if (shapes.at(-1)?.leaves) shapes.at(-1).leaves.push(leaf);
        else shapes.push({ kind: "picture", leaves: [leaf] });
      } else shapes.push(...item);
    }
    if (clipped && shapes.some((shape) => !shape.leaves && !inside(shape, view, 2 + (shape.line?.w ?? 0))))
      complex ||= "clipped";
    const pieces = shapes.length > PIECES ? fuse(shapes) : shapes;
    const points = pieces.reduce((sum, piece) => sum + (piece.paths?.reduce((n, path) => n + path.length, 0) ?? 1), 0);
    if (pieces.length > PIECES || points > POINTS) complex ||= "detailed";
    if (!complex) {
      // What no shape can show becomes a small picture in its place among the shapes.
      for (const [leaf, why] of odd) {
        if (leaf.matches("text,foreignObject")) exceptions.add(leaf);
        if (!leaf.matches("image")) note(leaf, why, leaf.matches("text,foreignObject") ? "Kept as a picture, including its lettering" : "Kept as a picture");
      }
      return pieces.flatMap((piece) => (piece.leaves ? portrait(piece.leaves) : piece));
    }
    // Otherwise the drawing is one picture, with its plain lettering lifted out as text.
    const lifted = [];
    const kept = [];
    for (const leaf of leaves) {
      const item = leaf.localName === "text" && lettering(leaf, ctx);
      if (Array.isArray(item) && uncovered(leaf)) lifted.push(...item);
      else kept.push(leaf);
    }
    note(
      svg,
      complex === "detailed"
        ? `drawing too intricate for shapes (${shapes.length} pieces, ${points} points)`
        : `drawing too particular for shapes (${complex})`,
      lifted.length ? "Kept as one picture; plain lettering stays editable" : "Kept as one picture",
    );
    for (const leaf of kept)
      if (leaf.matches("text,foreignObject")) {
        exceptions.add(leaf);
        note(leaf, "Slanted, stretched or covered lettering in a drawing", "Drawn as part of the picture, not editable text");
      }
    return [...(kept.length ? portrait(kept) : []), ...lifted];

    function portrait(kept) {
      const edge = (leaf) => {
        const r = box(leaf);
        const s = getComputedStyle(leaf);
        const m = leaf.getScreenCTM();
        // Neither the stroke nor an arrowhead is part of a line's own box.
        const pen = s.stroke === "none" ? 0 : (px(s.strokeWidth) / 2) * (s.strokeLinejoin === "miter" ? 1.5 : 1);
        const heads = ["marker-start", "marker-mid", "marker-end"].map((name) => markerOf(s, name)).filter(Boolean)
          .map((head) => Math.hypot(head.markerWidth.baseVal.value, head.markerHeight.baseVal.value) * unitOf(head, s));
        const by = Math.max(pen, ...heads) * Math.sqrt(Math.abs(m.a * m.d - m.b * m.c)) + 1;
        let area = { x: r.x - by, y: r.y - by, w: r.w + 2 * by, h: r.h + 2 * by };
        for (let up = leaf; up !== svg; up = up.parentElement) area = withFilter(up, area);
        return area;
      };
      let area = union(kept.map(edge));
      area = cut(area, clipped ? cut(view, SLIDE) : SLIDE);
      if (area.w < 1 || area.h < 1) return [];
      return [{ kind: "picture", ...area, image: shot(kept, area), parts: kept }];
    }
  }
  const uncovered = (leaf) => {
    const r = box(leaf);
    const top = document.elementFromPoint(r.x + r.w / 2, r.y + r.h / 2);
    return !top?.ownerSVGElement || leaf.contains(top) || !(leaf.compareDocumentPosition(top) & 4);
  };

  // SVG lettering that is only moved, turned or evenly scaled is text; anything else is a drawing of letters.
  function lettering(el, ctx) {
    if (!el.getNumberOfChars()) return [];
    const m = el.getScreenCTM();
    const s = getComputedStyle(el);
    if (
      Math.abs(m.a * m.c + m.b * m.d) > 1e-3 * Math.abs(m.a * m.d) ||
      !near(Math.hypot(m.a, m.b), Math.hypot(m.c, m.d), 0.01 * Math.hypot(m.a, m.b)) ||
      m.a * m.d - m.b * m.c <= 0
    )
      return "slanted lettering";
    if (el.querySelector("textPath") || el.hasAttribute("rotate") || /url\(/.test(s.fill) || effect(el))
      return "decorated lettering";
    const angle = Math.atan2(m.b, m.a);
    if (Math.abs(angle) < 1e-3) {
      // Words with a place of their own are a text of their own.
      const texts = [];
      for (const node of el.childNodes) {
        if (!texts.length || node.matches?.("[x],[y]")) texts.push([]);
        texts.at(-1).push(node);
      }
      return texts.flatMap((nodes) => nodes.length === 1 && nodes[0].nodeType === 1
        ? textBlock([...nodes[0].childNodes], nodes[0], getComputedStyle(nodes[0]), ctx) : textBlock(nodes, el, s, ctx));
    }
    const home = el.getAttribute("transform");
    const up = el.parentElement.getScreenCTM();
    const start = el.getStartPositionOfChar(0).matrixTransform(m);
    const level = DOMMatrix.fromMatrix(up.inverse())
      .multiply(
        new DOMMatrix()
          .translate(start.x, start.y)
          .rotate((-angle * 180) / Math.PI)
          .translate(-start.x, -start.y),
      )
      .multiply(m);
    el.setAttribute("transform", `matrix(${[level.a, level.b, level.c, level.d, level.e, level.f]})`);
    const items = textBlock([...el.childNodes], el, s, ctx);
    if (home === null) el.removeAttribute("transform");
    else el.setAttribute("transform", home);
    return items.map((item) => ({ ...item, turn: { angle: (angle * 180) / Math.PI, x: start.x, y: start.y } }));
  }
  const effect = (el) => {
    for (let up = el; up && up.localName !== "svg"; up = up.parentElement) {
      const s = getComputedStyle(up);
      if (raster.has(up)) return raster.get(up);
      if (up.matches("g") && +s.opacity < 1 && up.querySelectorAll(`${LEAVES},use`).length > 1) return "group opacity";
      if (s.clipPath !== "none") return "clipped";
      if (s.mask !== "none" && s.maskImage !== "none") return "masked";
      if (s.filter !== "none") return "filtered";
      if (s.mixBlendMode !== "normal") return "blended";
    }
    return "";
  };

  // One SVG element as a shape, or the reason it cannot be one.
  function trace(el) {
    if (el.matches("image,foreignObject")) return "HTML inside a drawing";
    const s = getComputedStyle(el);
    const m = el.getScreenCTM();
    const alpha = opacityOf(el);
    const scale = s.vectorEffect === "non-scaling-stroke" ? 1 : Math.sqrt(Math.abs(m.a * m.d - m.b * m.c));
    const why = effect(el);
    if (why) return why;
    if (/url\(/.test(s.stroke)) return "patterned stroke";
    const straight = Math.abs(m.b) + Math.abs(m.c) < 1e-6 && m.a > 0 && m.d > 0;
    const at = (x, y) => [m.a * x + m.c * y + m.e, m.b * x + m.d * y + m.f];
    if (
      !near(Math.hypot(m.a, m.b), Math.hypot(m.c, m.d), 0.02 * scale) &&
      s.stroke !== "none" &&
      s.vectorEffect === "none"
    ) {
      return "unevenly scaled stroke";
    }
    const v = (name) => el[name]?.baseVal.value ?? 0;
    let shape;
    if (el.localName === "rect" && straight) {
      const [x, y] = at(v("x"), v("y"));
      const rx = getComputedStyle(el).rx;
      const ry = getComputedStyle(el).ry;
      const radius = Math.max(px(rx), px(ry)) * m.a;
      const w = v("width") * m.a;
      const h = v("height") * m.d;
      shape = { x, y, w, h, ...geometry({ x, y, w, h }, [0, 0, 0, 0].fill(Math.min(radius, w / 2, h / 2))) };
    } else if (/circle|ellipse/.test(el.localName) && straight) {
      const rx = (v("r") || v("rx")) * m.a;
      const ry = (v("r") || v("ry")) * m.d;
      const [x, y] = at(v("cx"), v("cy"));
      shape = { x: x - rx, y: y - ry, w: 2 * rx, h: 2 * ry, preset: "ellipse" };
    } else {
      const segments = unloop(
        pathOf(el).map(([c, ...p]) => [c, ...p.flatMap((_, i) => (i % 2 ? [] : at(p[i], p[i + 1])))]),
      );
      if (!segments.length) return [];
      const r = extent(segments);
      if (segments.length === 2 && segments[1][0] === "L" && s.stroke !== "none") {
        const [[, x1, y1], [, x2, y2]] = segments;
        shape = {
          x: Math.min(x1, x2),
          y: Math.min(y1, y2),
          w: Math.abs(x2 - x1),
          h: Math.abs(y2 - y1),
          preset: "line",
          flip: (x2 < x1 ? "h" : "") + (y2 < y1 ? "v" : ""),
        };
      } else shape = { ...r, paths: untangle(segments, s.fillRule) };
    }
    let fill = null;
    if (/url\(/.test(s.fill)) {
      fill = svgGradient(s.fill, shape, m, alpha * +s.fillOpacity);
      if (!fill) return "patterned or gradient fill";
    } else if (s.fill !== "none" && shape.preset !== "line") fill = color(s.fill, alpha * +s.fillOpacity);
    if (fill && shape.paths && s.fillRule === "nonzero" && shape.paths.some((path) => losesInk(path, shape)))
      return "overlapping fill";
    const w = px(s.strokeWidth) * scale;
    const tint = s.stroke === "none" || !w ? null : color(s.stroke, alpha * +s.strokeOpacity);
    const dashes =
      s.strokeDasharray === "none" ? undefined : s.strokeDasharray.split(/[ ,]+/).map((d) => (px(d) * scale) / w);
    if (tint && s.strokeLinecap === "round" && dashes?.[0] < 1) return "round dot pattern";
    const line = tint
      ? {
          color: tint,
          w,
          dash: dashes?.some(Boolean) ? dashes : undefined,
          cap: { round: "rnd", square: "sq" }[s.strokeLinecap],
          join: s.strokeLinejoin === "miter" ? undefined : s.strokeLinejoin,
        }
      : undefined;
    const arrows = tint
      ? ["marker-start", "marker-mid", "marker-end"].flatMap((name) => markers(el, s, name))
      : [];
    if (arrows.includes("complex")) return "marker";
    if (fill) sourceOf.set(fill, el);
    return fill || line ? [{ kind: "shape", ...shape, fill, line }, ...arrows] : arrows;
  }

  // Arrowheads and dots at the ends of a line, traced from the marker's own drawing.
  const markerOf = (s, name) => document.getElementById(/url\("?#([^")]+)/.exec(s.getPropertyValue(name))?.[1]);
  const unitOf = (marker, s) => marker.getAttribute("markerUnits") === "userSpaceOnUse" ? 1 : px(s.strokeWidth);
  function markers(el, s, name) {
    const source = markerOf(s, name);
    if (!source) return [];
    if (name === "marker-mid") return ["complex"];
    const segments = pathOf(el);
    const points = segments.flatMap(([, ...p]) => p.flatMap((_, i) => (i % 2 ? [] : [[p[i], p[i + 1]]])));
    const end = name === "marker-end";
    const list = end ? points.reverse() : points;
    const tip = list[0];
    const from = list.find((p) => Math.hypot(p[0] - tip[0], p[1] - tip[1]) > 1e-3);
    if (!from) return [];
    const orient = source.getAttribute("orient") ?? "0";
    const angle = /auto/.test(orient)
      ? (Math.atan2(tip[1] - from[1], tip[0] - from[0]) * 180) / Math.PI +
        (end || orient === "auto-start-reverse" ? 0 : 180)
      : parseFloat(orient);
    const unit = unitOf(source, s);
    const vb = source.viewBox.baseVal;
    const wide = source.markerWidth.baseVal.value;
    const high = source.markerHeight.baseVal.value;
    const fit = vb?.width ? Math.min(wide / vb.width, high / vb.height) : 1;
    // Drawn for real at the end of the line, then traced like any other element.
    const holder = document.createElementNS("http://www.w3.org/2000/svg", "g");
    const m = el.parentElement.getScreenCTM().inverse().multiply(el.getScreenCTM());
    holder.setAttribute(
      "transform",
      `matrix(${[m.a,m.b,m.c,m.d,m.e,m.f]}) translate(${tip}) rotate(${angle}) scale(${unit * fit}) translate(${-source.refX.baseVal.value} ${-source.refY.baseVal.value})`,
    );
    for (const child of source.children) holder.append(child.cloneNode(true));
    holder.style.cssText = `fill:${getComputedStyle(source).fill};stroke:${getComputedStyle(source).stroke}`;
    el.after(holder);
    if (/context-(fill|stroke)/.test(holder.innerHTML))
      for (const child of holder.querySelectorAll("*"))
        for (const paint of ["fill", "stroke"])
          if (/context-/.test(child.getAttribute(paint))) child.setAttribute(paint, s.stroke);
    const drawn = [...holder.querySelectorAll(LEAVES)].filter(ink4).flatMap((leaf) => {
      const item = trace(leaf);
      return typeof item === "string" ? ["complex"] : item;
    });
    holder.remove();
    return drawn;
  }

  function svgGradient(css, r, m, alpha) {
    const source = document.getElementById(/url\("?#([^")]+)/.exec(css)?.[1]);
    if (
      source?.localName !== "linearGradient" ||
      (source.getAttribute("gradientTransform") || getComputedStyle(source).transform !== "none") ||
      (source.getAttribute("spreadMethod") ?? "pad") !== "pad"
    )
      return null;
    let stopsOf = source;
    const visited = new Set();
    while (!stopsOf.querySelector("stop")) {
      const href = stopsOf.href?.baseVal;
      if (!href?.startsWith("#") || visited.has(href)) return null;
      visited.add(href);
      stopsOf = document.getElementById(href.slice(1));
      if (!stopsOf) return null;
    }
    const [x1, y1, x2, y2] = ["x1", "y1", "x2", "y2"].map((name) => source[name].baseVal);
    const own = source.gradientUnits.baseVal === 1;
    // Object-bounding-box coordinates are local to the untransformed shape,
    // not the axis-aligned bounds of the path we write to DrawingML.
    if (!own && (Math.abs(m.b) + Math.abs(m.c) > 1e-6 || m.a < 0 || m.d < 0)) return null;
    const ends = own
      ? [
          [x1, y1],
          [x2, y2],
        ].map(([x, y]) => {
          const q = new DOMPoint(x.value, y.value).matrixTransform(m);
          return [(q.x - r.x) / r.w, (q.y - r.y) / r.h];
        })
      : [
          [
            x1.valueInSpecifiedUnits / (x1.unitType === 2 ? 100 : 1),
            y1.valueInSpecifiedUnits / (y1.unitType === 2 ? 100 : 1),
          ],
          [
            x2.valueInSpecifiedUnits / (x2.unitType === 2 ? 100 : 1),
            y2.valueInSpecifiedUnits / (y2.unitType === 2 ? 100 : 1),
          ],
        ];
    const across = near(ends[0][1], ends[1][1], 0.01);
    const down = near(ends[0][0], ends[1][0], 0.01);
    if (across === down) return null; // PowerPoint slants a gradient differently, so a slanted one stays SVG
    const [a, b] = ends.map((p) => p[across ? 0 : 1]);
    const stops = [...stopsOf.querySelectorAll("stop")].map((stop) => {
      const s = getComputedStyle(stop);
      const offset = stop.offset.baseVal;
      return {
        at: a + (b - a) * offset,
        ...(color(s.stopColor, alpha * +s.stopOpacity) ?? { hex: color(s.stopColor)?.hex ?? "FFFFFF", a: 0 }),
      };
    });
    if (b < a) stops.reverse();
    if (!stops.length || stops.length + (stops[0].at > 0) + (stops.at(-1).at < 1) > 10 || stops[0].at < -0.001 || stops.at(-1).at > 1.001) return null;
    return { angle: across ? 0 : 90, stops };
  }

  // Neighbors painted alike become one freeform; each keeps its own path, so overlaps stay filled.
  function fuse(shapes) {
    const out = [];
    for (const shape of shapes) {
      const last = out.at(-1);
      const look = key([shape.fill, shape.line, shape.z]);
      const opaque =
        shape.kind === "shape" &&
        !shape.shadow &&
        !shape.turn &&
        !shape.text &&
        (shape.fill?.a ?? 1) === 1 &&
        !shape.fill?.stops &&
        !shape.fill?.shot &&
        (shape.line?.color.a ?? 1) === 1;
      if (opaque && last?.look === look) {
        last.paths.push(...asPaths(shape));
        Object.assign(last, union([last, shape]));
      } else
        out.push(
          opaque
            ? {
                ...shape,
                preset: undefined,
                adjust: undefined,
                flip: undefined,
                paths: asPaths(shape),
                look,
                was: shape,
              }
            : shape,
        );
    }
    return out.map((shape) => (shape.was && shape.paths.length === asPaths(shape.was).length ? shape.was : shape));
  }
  function asPaths({ x, y, w, h, preset, adjust, flip = "", paths }) {
    if (paths) return paths;
    if (preset === "line") {
      const [a, b] = flip.includes("h") ? [x + w, x] : [x, x + w];
      const [c, d] = flip.includes("v") ? [y + h, y] : [y, y + h];
      return [
        [
          ["M", a, c],
          ["L", b, d],
        ],
      ];
    }
    if (preset === "ellipse") return [[["O", x, y, w, h]]];
    return [
      preset === "roundRect"
        ? roundedPath({ x, y, w, h }, [0, 0, 0, 0].fill(adjust * Math.min(w, h)))
        : [["M", x, y], ["L", x + w, y], ["L", x + w, y + h], ["L", x, y + h], ["Z"]],
    ];
  }

  // Any outline as M, L, C and Z in the element's own units.
  function pathOf(el) {
    const v = (name) => el[name].baseVal.value;
    if (el.localName === "line")
      return [
        ["M", v("x1"), v("y1")],
        ["L", v("x2"), v("y2")],
      ];
    if (el.localName === "rect") {
      const r = Math.min(px(getComputedStyle(el).rx), v("width") / 2);
      return roundedPath({ x: v("x"), y: v("y"), w: v("width"), h: v("height") }, [r, r, r, r]);
    }
    if (/circle|ellipse/.test(el.localName)) {
      const rx = v(el.localName === "circle" ? "r" : "rx");
      const ry = v(el.localName === "circle" ? "r" : "ry");
      const x = v("cx");
      const y = v("cy");
      const k = 0.5523;
      return [
        ["M", x + rx, y],
        ["C", x + rx, y + k * ry, x + k * rx, y + ry, x, y + ry],
        ["C", x - k * rx, y + ry, x - rx, y + k * ry, x - rx, y],
        ["C", x - rx, y - k * ry, x - k * rx, y - ry, x, y - ry],
        ["C", x + k * rx, y - ry, x + rx, y - k * ry, x + rx, y],
        ["Z"],
      ];
    }
    if (/poly/.test(el.localName))
      return [...el.points].map((p, i) => [i ? "L" : "M", p.x, p.y]).concat(el.localName === "polygon" ? [["Z"]] : []);
    const d = /^path\("(.*)"\)$/.exec(getComputedStyle(el).d)?.[1] ?? el.getAttribute("d") ?? "";
    const out = [];
    let x = 0;
    let y = 0;
    let sx = 0;
    let sy = 0;
    let cx;
    let cy;
    let last = "";
    for (const [, letter, rest] of d.matchAll(/([a-zA-Z])([^a-zA-Z]*(?:e[-+]?\d+[^a-zA-Z]*)*)/g)) {
      const C = letter.toUpperCase();
      const rel = letter !== C;
      const size = { M: 2, L: 2, H: 1, V: 1, C: 6, S: 4, Q: 4, T: 2, A: 7, Z: 0 }[C];
      const numbers =
        C === "A"
          ? [
              ...rest.matchAll(
                /([-+]?[\d.]+(?:e[-+]?\d+)?)[\s,]*([-+]?[\d.]+(?:e[-+]?\d+)?)[\s,]*([-+]?[\d.]+)[\s,]*([01])[\s,]*([01])[\s,]*([-+]?(?:\d*\.\d+|\d+\.?)(?:e[-+]?\d+)?)[\s,]*([-+]?(?:\d*\.\d+|\d+\.?)(?:e[-+]?\d+)?)/g,
              ),
            ].flatMap((m) => m.slice(1).map(Number))
          : (rest.match(/[-+]?(?:\d*\.\d+|\d+\.?)(?:e[-+]?\d+)?/g) ?? []).map(Number);
      if (C === "Z") {
        out.push(["Z"]);
        [x, y] = [sx, sy];
        last = "Z";
        continue;
      }
      for (let i = 0; i + size <= numbers.length; i += size) {
        const n = numbers.slice(i, i + size);
        const dx = rel ? x : 0;
        const dy = rel ? y : 0;
        const p = n.map((value, j) => value + (j % 2 ? dy : dx));
        if (last === "Z" && C !== "M") out.push(["M", x, y]);
        if (C === "M" && !i) {
          out.push(["M", p[0], p[1]]);
          [sx, sy] = p;
        } else if (C === "M" || C === "L") out.push(["L", p[0], p[1]]);
        else if (C === "H") out.push(["L", n[0] + dx, y]);
        else if (C === "V") out.push(["L", x, n[0] + dy]);
        else if (C === "C") {
          out.push(["C", ...p]);
          [cx, cy] = [p[2], p[3]];
        } else if (C === "S") {
          const near1 = /[CS]/.test(last) ? [2 * x - cx, 2 * y - cy] : [x, y];
          out.push(["C", ...near1, ...p]);
          [cx, cy] = p;
        } else if (C === "Q" || C === "T") {
          [cx, cy] = C === "Q" ? p : /[QT]/.test(last) ? [2 * x - cx, 2 * y - cy] : [x, y];
          const [ex, ey] = p.slice(-2);
          out.push([
            "C",
            x + (2 / 3) * (cx - x),
            y + (2 / 3) * (cy - y),
            ex + (2 / 3) * (cx - ex),
            ey + (2 / 3) * (cy - ey),
            ex,
            ey,
          ]);
        } else out.push(...arc(x, y, n[0], n[1], n[2], n[3], n[4], n[5] + dx, n[6] + dy));
        [x, y] =
          C === "H" ? [n[0] + dx, y] : C === "V" ? [x, n[0] + dy] : C === "A" ? [n[5] + dx, n[6] + dy] : p.slice(-2);
        last = C;
      }
    }
    return out;
  }
  // A curve that ends where it began is halved: LibreOffice, for one, drops it.
  const unloop = (segments) =>
    segments.flatMap((segment, i) => {
      const [c, a, b, d, e, x, y] = segment;
      const [u, v] = segments[i - 1]?.slice(-2) ?? [];
      if (c !== "C" || Math.hypot(u - x, v - y) > 0.01) return [segment];
      const mid = [(u + 3 * a + 3 * d + x) / 8, (v + 3 * b + 3 * e + y) / 8];
      return [
        ["C", (u + a) / 2, (v + b) / 2, (u + 2 * a + d) / 4, (v + 2 * b + e) / 4, ...mid],
        ["C", (a + 2 * d + x) / 4, (b + 2 * e + y) / 4, (d + x) / 2, (e + y) / 2, x, y],
      ];
    });
  function arc(x1, y1, rx, ry, turn, large, sweep, x2, y2) {
    rx = Math.abs(rx);
    ry = Math.abs(ry);
    if (!rx || !ry || (x1 === x2 && y1 === y2)) return [["L", x2, y2]];
    const t = (turn * Math.PI) / 180;
    const cos = Math.cos(t);
    const sin = Math.sin(t);
    const dx = (x1 - x2) / 2;
    const dy = (y1 - y2) / 2;
    const x = cos * dx + sin * dy;
    const y = cos * dy - sin * dx;
    const grow = Math.max(1, Math.sqrt((x / rx) ** 2 + (y / ry) ** 2));
    rx *= grow;
    ry *= grow;
    const root =
      (large === sweep ? -1 : 1) *
      Math.sqrt(Math.max(0, (rx * ry) ** 2 - (rx * y) ** 2 - (ry * x) ** 2) / ((rx * y) ** 2 + (ry * x) ** 2));
    const ox = (root * rx * y) / ry;
    const oy = (-root * ry * x) / rx;
    const from = Math.atan2((y - oy) / ry, (x - ox) / rx);
    let span = Math.atan2((-y - oy) / ry, (-x - ox) / rx) - from;
    if (sweep && span < 0) span += 2 * Math.PI;
    if (!sweep && span > 0) span -= 2 * Math.PI;
    const parts = Math.ceil(Math.abs(span) / (Math.PI / 2) - 1e-6) || 1;
    const step = span / parts;
    const k = (4 / 3) * Math.tan(step / 4);
    const mx = cos * ox - sin * oy + (x1 + x2) / 2;
    const my = sin * ox + cos * oy + (y1 + y2) / 2;
    const at = (u, v) => [cos * rx * u - sin * ry * v + mx, sin * rx * u + cos * ry * v + my];
    return Array.from({ length: parts }, (_, i) => {
      const a = from + i * step;
      const b = a + step;
      return [
        "C",
        ...at(Math.cos(a) - k * Math.sin(a), Math.sin(a) + k * Math.cos(a)),
        ...at(Math.cos(b) + k * Math.sin(b), Math.sin(b) - k * Math.cos(b)),
        ...at(Math.cos(b), Math.sin(b)),
      ];
    });
  }
  function extent(segments) {
    const xs = [];
    const ys = [];
    let at = [0, 0];
    for (const [c, ...p] of segments) {
      if (c === "C")
        for (const [axis, list] of [
          [0, xs],
          [1, ys],
        ]) {
          // where the curve itself turns, not where its handles are
          const [a, b, d, e] = [at[axis], p[axis], p[axis + 2], p[axis + 4]];
          const A = -a + 3 * b - 3 * d + e;
          const B = 2 * (a - 2 * b + d);
          const C = b - a;
          const root = Math.sqrt(B * B - 4 * A * C);
          for (const t of Math.abs(A) < 1e-9 ? [-C / B] : [(-B + root) / (2 * A), (-B - root) / (2 * A)])
            if (t > 0 && t < 1)
              list.push((1 - t) ** 3 * a + 3 * (1 - t) ** 2 * t * b + 3 * (1 - t) * t * t * d + t ** 3 * e);
        }
      if (p.length) {
        at = p.slice(-2);
        xs.push(at[0]);
        ys.push(at[1]);
      }
    }
    const x = Math.min(...xs);
    const y = Math.min(...ys);
    return { x, y, w: Math.max(...xs) - x, h: Math.max(...ys) - y };
  }
  // A single outline can double back over its own ink. Subtract the fill
  // PowerPoint would draw from SVG's; shared antialiased edges leave at
  // most 25% opacity. Bound the probe independently of the size on screen.
  function losesInk(segments, { x, y, w, h }) {
    if (segments.length < 4 || !(w > 0 && h > 0)) return false;
    const scale = Math.min(1, 256 / Math.max(w, h));
    const canvas = new OffscreenCanvas(Math.ceil(w * scale), Math.ceil(h * scale));
    const paint = canvas.getContext("2d", { willReadFrequently: true });
    const path = new Path2D(segments.map((p) => p.join(" ")).join(" "));
    paint.scale(scale, scale);
    paint.translate(-x, -y);
    paint.fill(path);
    paint.globalCompositeOperation = "destination-out";
    paint.fill(path, "evenodd");
    const { data } = paint.getImageData(0, 0, canvas.width, canvas.height);
    for (let i = 3; i < data.length; i += 4) if (data[i] > 160) return true;
    return false;
  }

  // PowerPoint fills a path even-odd. Loops that all run the same way have no holes under SVG's usual rule, so each gets its own path.
  function untangle(segments, rule) {
    const loops = [];
    for (const segment of segments)
      segment[0] === "M" || !loops.length ? loops.push([segment]) : loops.at(-1).push(segment);
    if (loops.length < 2 || rule === "evenodd") return [segments];
    const area = (loop) => {
      const pts = loop.filter((q) => q.length > 1).map((q) => q.slice(-2));
      return pts.reduce((sum, [x, y], i) => {
        const [u, w] = pts[(i + 1) % pts.length];
        return sum + x * w - u * y;
      }, 0);
    };
    const signs = new Set(loops.map((loop) => Math.sign(Math.round(area(loop) * 10))));
    signs.delete(0);
    return signs.size < 2 ? loops : [segments];
  }

  // ---------- pictures ----------

  function image(el, s, ctx) {
    const r = box(el);
    const alpha = ctx.alpha;
    const frame = skin(el, s, r, alpha);
    const edge = (side) => px(s[`border${side}Width`]) + px(s[`padding${side}`]);
    const inner = {
      x: r.x + edge("Left"),
      y: r.y + edge("Top"),
      w: r.w - edge("Left") - edge("Right"),
      h: r.h - edge("Top") - edge("Bottom"),
    };
    if (!el.naturalWidth && el.alt) note(el, "Image without pixels", "The alternative text has no picture to describe");
    if (!el.naturalWidth || inner.w < 1 || inner.h < 1) return frame;
    const nw = el.naturalWidth;
    const nh = el.naturalHeight;
    const fit = s.objectFit;
    const scale =
      fit === "cover"
        ? Math.max(inner.w / nw, inner.h / nh)
        : fit === "contain" || fit === "scale-down"
          ? Math.min(inner.w / nw, inner.h / nh, fit === "scale-down" ? 1 : Infinity)
          : fit === "none"
            ? 1
            : 0;
    const w = scale ? nw * scale : inner.w;
    const h = scale ? nh * scale : inner.h;
    if (/\(/.test(s.objectPosition)) return picture(el, r, `object-position: ${s.objectPosition}`);
    const [ox, oy] = s.objectPosition
      .split(" ")
      .map((v, i) => (v.endsWith("%") ? (px(v) / 100) * (i ? inner.h - h : inner.w - w) : px(v)));
    const whole = { x: inner.x + ox, y: inner.y + oy, w, h };
    const clip = cutout(s.clipPath, r);
    let seen = cut(cut(whole, inner), ctx.clip ?? inner);
    if (clip) {
      if (!inside(clip, seen, 0.1) || frame.length) return picture(el, r, `clip-path: ${s.clipPath}`);
      seen = clip;
    }
    if (seen.w <= 0 || seen.h <= 0) return frame;
    const crop = [
      (seen.x - whole.x) / w,
      (seen.y - whole.y) / h,
      (whole.x + w - seen.x - seen.w) / w,
      (whole.y + h - seen.y - seen.h) / h,
    ].map((v) => (v < 0.0005 ? 0 : v));
    const source = el.currentSrc || el.src;
    const vector = vectorImage(source);
    const round = cornersOf(s, r).map((radius) => Math.max(0, radius - edge("Left")));
    const native = /^data:image\/(png|jpe?g|gif)|\.(png|jpe?g|gif)(?:[?#]|$)/i.test(source);
    if (vector) note(el, "An image PowerPoint cannot use directly", "Kept as a picture of the visible drawing");
    const area = vector ? cut(seen, SLIDE) : seen;
    if (area.w <= 0 || area.h <= 0) return frame;
    const media = vector ? shot([el], area) : { url: source, decode: !native };
    sourceOf.set(media, el);
    const shape = clip ?? geometry(area, isOval(s) ? "ellipse" : trimmed(area, { ...inner, round }, ctx.clip));
    return [
      ...frame,
      {
        kind: "picture",
        ...area,
        ...shape,
        crop: !vector && crop.some(Boolean) ? crop : undefined,
        alpha: vector ? 1 : alpha,
        shadow: frame.some((item) => item.shadow || item.kind === "picture") ? undefined :
          strongest(shadowsOf(s.boxShadow, alpha).filter((one) => !one.ring)),
        alt: altOf(el),
        image: media,
        parts: [el],
      },
    ];
  }

  // ---------- tables ----------

  function table(el, s, ctx) {
    const cells = [...el.rows].flatMap((row) => [...row.cells]).filter((cell) => cell.checkVisibility());
    const gap = s.borderCollapse === "separate" ? s.borderSpacing.split(" ").map(px) : [0, 0];
    const [gx, gy = gx] = gap;
    const over = [];
    const under = [];
    const collapsed = s.borderCollapse === "collapse";
    // At a collapsed section border Chrome can leave half the stroke between
    // the header and the body. It is not a blank row.
    const tolerance = collapsed ? Math.max(1.5, ...cells.map((cell) => {
      const style = getComputedStyle(cell);
      return Math.max(px(style.borderBottomWidth), px(style.borderTopWidth)) / 2;
    })) : 1.5;
    const edges = (values) => values.sort((a, b) => a - b).filter((v, i, all) => !i || v - all[i - 1] > tolerance);
    const rects = cells.map((cell) => {
      const r = box(cell);
      return { x: r.x - gx / 2, y: r.y - gy / 2, w: r.w + gx, h: r.h + gy };
    });
    if (!cells.length) return [];
    const xs = edges(rects.flatMap((r) => [r.x, r.x + r.w]));
    const ys = edges(rects.flatMap((r) => [r.y, r.y + r.h]));
    const index = (list, v) => list.reduce((best, x, i) => (Math.abs(x - v) < Math.abs(list[best] - v) ? i : best), 0);
    // PowerPoint has a rectangular grid. Do not invent rows from the edges
    // of labels that merely happen to be inside a table.
    const occupied = new Set();
    const positions = rects.map((r) => {
      const column = index(xs, r.x);
      const row = index(ys, r.y);
      return { column, row, columns: index(xs, r.x + r.w) - column, rows: index(ys, r.y + r.h) - row };
    });
    const tiles = positions.every(({ column, row, columns, rows }, i) => {
      if (!columns || !rows || columns !== cells[i].colSpan || (cells[i].rowSpan && rows !== cells[i].rowSpan)) return false;
      for (let j = row; j < row + rows; j++) for (let k = column; k < column + columns; k++) {
        const key = j * xs.length + k;
        if (occupied.has(key)) return false;
        occupied.add(key);
      }
      return true;
    });
    const paintedCell = cells.some((cell) => raster.has(cell));
    if (!tiles || paintedCell || occupied.size !== (xs.length - 1) * (ys.length - 1)) {
      note(el, paintedCell ? "A cell needs its own picture" : "The cells do not line up in a grid", "Kept as editable text boxes and shapes instead of a table");
      return [...skin(el, s, box(el), ctx.alpha), ...children(el, s, { ...ctx, asBoxes: true, loose: true })];
    }
    // Collapsed borders belong to the cells' grid. The table's own box paints only its background.
    const own = within(skin(el, s, box(el), ctx.alpha, SLIDE, !collapsed), el, ctx.clip);
    under.push(...own);
    const cutRound = s.overflowX !== "visible" && cornersOf(s, box(el)).some(Boolean);
    const columns = [...el.querySelectorAll(":scope > colgroup")].flatMap((group) =>
      group.children.length ? [...group.children].flatMap((col) => Array(col.span).fill([col, group])) : Array(group.span).fill([group]));
    // What is seen behind the words of a cell: its own paint, then that of its row, section and column.
    const paint = (cell, column) => {
      const seen = [];
      for (const layer of [cell, cell.parentElement, cell.parentElement.parentElement, ...(columns[column] ?? [])]) {
        const ls = getComputedStyle(layer);
        const tint = color(ls.backgroundColor);
        if (ls.backgroundClip === "text" || !tint && ls.backgroundImage === "none") continue;
        seen.push({ layer, ls, tint, plain: ls.backgroundImage === "none" });
        if (tint?.a === 1) break;
      }
      if (!seen.length) return null;
      const [{ layer, ls }] = seen;
      let fill;
      if (seen.every(({ plain }) => plain)) {
        fill = seen.map(({ tint }) => tint).reduce((top, base) => laidOver(top, base));
        fill.a *= ctx.alpha;
      } else if (seen.length === 1) {
        fill = fillOf(layer, ls, box(cell), ctx.alpha, box(layer));
        if (fill?.stops) fill = stretch(fill, box(layer), box(cell));
      } else {
        note(cell, "A patterned or layered background", "The background is a picture; text stays editable");
        fill = { ...shot(seen.map(({ layer }) => layer), box(cell), { bare: true }), alpha: 1 };
      }
      if (fill) sourceOf.set(fill, layer);
      return fill;
    };
    const side = (cell, name, first, last) => {
      // collapsed borders may be set on the cell, its row, its section or the table
      const list = [cell];
      const outer = collapsed && (first || last);
      if (collapsed) {
        const tr = cell.parentElement;
        const section = tr.parentElement;
        const bottom = name === "Bottom";
        const end = cell.rowSpan ? tr.sectionRowIndex + cell.rowSpan - 1 : section.rows.length - 1;
        const row = bottom ? section.rows[Math.min(end, section.rows.length - 1)] : tr;
        if (outer || name === "Top" || bottom) list.push(row);
        if (outer || (name === "Top" && !tr.sectionRowIndex) ||
            (bottom && row.sectionRowIndex === section.rows.length - 1)) list.push(section);
        if (outer) list.push(el);
      }
      const line = list
        .map((layer) => {
          const ls = getComputedStyle(layer);
          const w = ls[`border${name}Style`] === "none" ? 0 : px(ls[`border${name}Width`]);
          return {
            w,
            color: w ? color(ls[`border${name}Color`], ctx.alpha) : null,
            dash: dashOf({ style: ls[`border${name}Style`] }),
          };
        })
        .filter((b) => b.color)
        .sort((a, b) => b.w - a.w)[0];
      // A table that cuts its content to rounded corners also cuts off its own border's width of the line around it.
      if (line && outer && cutRound) line.w -= px(s[`border${name}Width`]);
      return line?.w > 0 ? line : undefined;
    };
    const grid = cells.map((cell, i) => {
      const cs = getComputedStyle(cell);
      const { column, row, columns, rows } = positions[i];
      const inner = joinText(content(cell, cs, { ...ctx, alpha: ctx.alpha * +cs.opacity }));
      const text = inner.filter((item) => item.kind === "text");
      const stacked = text.length < 2 || text.every((t, j) => !j || t.y >= text[j - 1].y + text[j - 1].h - 2);
      // A badge or plate behind cell lettering must not cover the
      // lettering when the other cell objects are lifted out of the table.
      const empty = cs.emptyCells === "hide" && s.borderCollapse === "separate" && !inner.length;
      const fill = empty ? null : paint(cell, column);
      const behind = inner.filter((item, i) => item.kind !== "text" && inner.slice(i + 1).some((t) =>
        t.kind === "text" && overlaps(t, item)));
      const lift = !stacked || (fill && behind.length);
      if (lift) {
        note(cell, "Layered table cell", "Its lettering stays editable above the cell");
        over.push(...inner);
      } else {
        // The text now paints with the table, not the cell's stacking
        // context. Its underlay must move to that same layer as well.
        for (const item of behind) delete item.z;
        under.push(...behind);
        over.push(...inner.filter((item) => item.kind !== "text" && !behind.includes(item)));
      }
      const body =
        !lift && text.length
          ? text.reduce((a, b) => {
              a.paragraphs.push(...b.paragraphs);
              a.least = Math.max(a.least, b.least);
              a.most = Math.min(a.most, b.most);
              return Object.assign(a, union([a, b]));
            })
          : !lift && !empty && !cell.textContent.trim() ? blankText(cell, cs) : null;
      const bounds = { x: xs[column], y: ys[row], w: xs[column + columns] - xs[column], h: ys[row + rows] - ys[row] };
      return {
        row,
        column,
        rows,
        columns,
        ...bounds,
        fill,
        text: body,
        top: empty ? null : side(cell, "Top", row === 0),
        bottom: empty ? null : side(cell, "Bottom", false, row + rows === ys.length - 1),
        left: empty ? null : side(cell, "Left", column === 0),
        right: empty ? null : side(cell, "Right", false, column + columns === xs.length - 1),
      };
    });
    // CSS nowrap can spill across an invisible column divider. PowerPoint
    // wraps every table cell, so move that divider into the gap between words.
    for (let i = 1; i < xs.length - 1; i++) {
      const left = grid.filter((cell) => cell.column + cell.columns === i);
      const right = grid.filter((cell) => cell.column === i);
      if (left.some((c) => c.right || c.fill) || right.some((c) => c.left || c.fill)) continue;
      const lo = Math.max(xs[i - 1] + 1, ...left.filter((c) => c.text?.w).map(({ text: t }) => t.x + t.w * 1.02 + 1));
      const hi = Math.min(xs[i + 1] - 1, ...right.filter((c) => c.text?.w).map(({ text: t }) => t.x - t.w * 0.02 - 1));
      if (lo <= hi) xs[i] = Math.min(hi, Math.max(lo, xs[i]));
    }
    for (const cell of grid) {
      cell.x = xs[cell.column];
      cell.w = xs[cell.column + cell.columns] - cell.x;
    }
    const painted = grid.filter((cell) => cell.fill);
    if ((gx || gy) && painted.length) {
      // PowerPoint cells touch: the space around a painted one becomes a border in the color behind
      const back = behindOf(el);
      note(el, "space between table cells", "drawn as borders in the color behind the table");
      for (const cell of painted) {
        for (const name of ["top", "bottom", "left", "right"]) {
          const horizontal = /top|bottom/.test(name);
          const gap = horizontal ? gy : gx;
          if (!gap) continue;
          const line = cell[name];
          if (line) {
            // The gap occupies the native edge. Keep the actual CSS border just inside it.
            const inset = (gap + line.w) / 2;
            over.push({ kind: "shape", preset: "line", line,
              x: cell.x + (horizontal ? gx / 2 : name === "left" ? inset : cell.w - inset),
              y: cell.y + (!horizontal ? gy / 2 : name === "top" ? inset : cell.h - inset),
              w: horizontal ? cell.w - gx : 0, h: horizontal ? 0 : cell.h - gy });
          }
          cell[name] = { w: gap, color: back };
        }
      }
    }
    const lined = grid.some((cell) => (!cell.row && cell.top) || (!cell.column && cell.left) ||
      (cell.row + cell.rows === ys.length - 1 && cell.bottom) || (cell.column + cell.columns === xs.length - 1 && cell.right));
    if ((painted.length || lined) && (cutRound || (ctx.clip && trimmed(box(el), ctx.clip).some((radius) => radius > 2))))
      note(el, "rounded table corners", "PowerPoint tables have square corners");
    const result = {
      kind: "table",
      x: xs[0],
      y: ys[0],
      w: xs.at(-1) - xs[0],
      h: ys.at(-1) - ys[0],
      columns: xs.slice(1).map((v, i) => v - xs[i]),
      rows: ys.slice(1).map((v, i) => v - ys[i]),
      cells: grid,
      headerRow: [...(el.rows[0]?.cells ?? [])].every((cell) => cell.localName === "th"),
      headerColumn: [...el.rows].slice(1).every((row) => row.cells[0]?.localName === "th"),
      alt: altOf(el),
    };
    const caption = el.caption ? walk(el.caption, ctx) : [];
    return [...under, result, ...over, ...caption];
  }
  function behindOf(el, label = false) {
    let seen = { hex: "FFFFFF", a: 0 };
    for (let up = el.parentElement; up && seen.a < 1; up = up.parentElement) {
      const style = getComputedStyle(up);
      const tint = color(style.backgroundColor);
      if (label && (style.backgroundImage !== "none" || (tint && tint.a < 1)))
        note(el, "Translucent labels over a layered background", "The editable lettering uses a single background color and may change shade");
      if (tint) seen = { ...laidOver(seen, tint), ...(tint.a === 1 && { a: 1 }) };
    }
    return { ...laidOver(seen, { hex: "FFFFFF", a: 1 }), a: 1 };
  }

  // ---------- charts on request ----------

  // <figure data-chart="column"> with its numbers in a <table> asks for a chart that has a data sheet.
  function chart(el, ctx) {
    const data = el.querySelector("table[hidden]");
    const kind = /^(stacked-)?(column|bar|line|pie|doughnut|area)$/.exec(el.dataset.chart);
    const rows = [...(data?.rows ?? [])].map((row) => [...row.cells]);
    if (!kind || (kind[1] && !["column", "bar", "area"].includes(kind[2])) ||
        rows.length < 2 || rows[0].length < 2 || rows[0].length > 26 ||
        rows.some((row) => row.length !== rows[0].length) ||
        (["pie", "doughnut"].includes(kind[2]) && rows[0].length !== 2)) {
      note(el, `data-chart="${el.dataset.chart}" without a usable table`, "drawn as the browser shows it");
      return null;
    }
    // Do not infer a comparison by stripping off the very units being compared.
    const lang = data.closest("[lang]")?.lang || "en";
    const locale = new Intl.NumberFormat(lang);
    const mark = locale.formatToParts(1.5).find((part) => part.type === "decimal").value;
    const separator = locale.formatToParts(123456).find((part) => part.type === "group")?.value;
    const says = (cell) => cell.textContent.trim();
    const values = new Map();
    let unit, places = 0, grouped = false;
    const fallback = (why) => {
      note(el, why, "Kept the drawing instead of making a chart");
      return null;
    };
    // One number as `lang` writes it, with what stands before and after it. “1,125” is 1125 in one language and 1.125 in
    // another, and a table that was translated can still hold the other one's: `seen` keeps the first read either way.
    const seen = {};
    const read = (text) => {
      const match = /^(-?)([^\d+()-]*?)(-?)(\d(?:[\d.,\s’']*\d)?)([^\d+()-]*)$/u.exec(text.trim().replaceAll("−", "-"));
      if (!match || (match[1] && match[3])) return null;
      const [, sign, prefix, minus, digits, suffix] = match;
      if (/[.,]$/.test(prefix) || /^[.,]/.test(suffix) ||
          !/^\s*\p{Sc}?\s*$/u.test(prefix) || !/^\s*[\p{L}\p{Sc}%‰°/²³]*$/u.test(suffix)) return null;
      const [whole, fraction = "", more] = digits.split(mark);
      const groups = separator ? whole.split(separator) : [whole];
      if (more !== undefined || !/^\d*$/.test(fraction) || !/^\d+$/.test(groups[0]) ||
          (groups.length > 1 && (groups[0].length > 3 || groups[0][0] === "0")) ||
          !groups.slice(1).every((g) => /^\d{3}$/.test(g))) return null;
      const value = Number(`${sign}${minus}${groups.join("")}.${fraction}`);
      if (!Number.isFinite(value) || (whole + fraction).replace(/\D/g, "").length > 15) return null;
      if (/^[1-9]\d{0,2}[.,]\d{3}$/.test(digits)) seen[fraction ? "decimal" : "grouped"] ??= [digits, groups.join("") + (fraction && `.${fraction}`)].map((number) => (sign || minus) + number);
      return { value, labels: [prefix, suffix], places: fraction.length, grouped: groups.length > 1 };
    };
    const sameUnit = (labels) => unit.every((s, i) => s.trim() === labels[i].trim());
    if (data.querySelector("[data-value]")) return fallback("The hidden table has separate data-value overrides");
    if (rows.slice(1).some(([label]) => !says(label)) ||
        rows[0].slice(1).some((cell) => !says(cell))) return fallback("A row or column of the hidden table has no name");
    const round = ["pie", "doughnut"].includes(kind[2]);
    for (const cell of rows.slice(1).flatMap((row) => row.slice(1))) {
      if (!says(cell)) continue;
      const number = read(says(cell));
      if (!number) return fallback(`“${says(cell)}” in the hidden table is not one number as “${lang}” writes it`);
      if (number.value < 0 && round) return fallback("Negative slice in a pie or doughnut");
      values.set(cell, number.value);
      if (unit && !sameUnit(number.labels)) return fallback(`“${says(cell)}” in the hidden table has another unit than the values before it`);
      unit = number.labels;
      places = Math.max(places, number.places);
      grouped ||= number.grouped;
    }
    if (!unit || places > 15) return fallback("The hidden table has no values");
    // PowerPoint's scale has the ends that the figure names. Otherwise it starts at 0, unless a value lies below.
    const ends = { min: Math.min(...values.values()) < 0 ? undefined : 0 };
    const named = ["min", "max"].filter((end) => el.dataset[end] !== undefined);
    if (round && named.length) return fallback(`data-${named[0]} on a pie or doughnut, which has no scale`);
    let finest = places;
    for (const end of named) {
      const number = read(el.dataset[end]);
      if (!number || (number.labels.join("").trim() && !sameUnit(number.labels)))
        return fallback(`data-${end}="${el.dataset[end]}" is not a number like those in the hidden table`);
      ends[end] = number.value;
      finest = Math.max(finest, number.places);
    }
    if (ends.min >= ends.max) return fallback(`A scale from ${ends.min} to ${ends.max}`);
    if (named.length) {
      // A stack starts at 0 and reaches the sum of its parts. Counted in the last decimal, 0.1 + 0.2 is no more than 0.3.
      const by = 10 ** finest;
      const count = (value) => Math.round(value * by);
      const reached = !kind[1] ? [...values.values()].map(count) : rows.slice(1).flatMap((row) => [1, -1].map((side) =>
        row.slice(1).reduce((sum, cell) => sum + side * Math.max(0, side * count(values.get(cell) ?? 0)), 0)));
      const [low, high] = [Math.min(...reached), Math.max(...reached)];
      if (low < count(ends.min) || high > count(ends.max))
        return fallback(`${kind[1] ? "Stacks" : "Values"} from ${low / by} to ${high / by}, which the scale of data-min and data-max would cut off`);
    }
    const quote = (s) => s ? `"${s.replaceAll('"', '""')}"` : "";
    const format = quote(unit[0]) + (grouped ? "#,##0" : "0") + (places ? `.${"0".repeat(places)}` : "") + quote(unit[1]);
    // A cell asks for a color by naming one itself or by differing from its part of the table.
    const tint = (cell) => {
      const hue = getComputedStyle(cell).color;
      if (!cell.style.color && hue === getComputedStyle(cell.closest("thead,tbody,tfoot")).color) return null;
      return color(hue);
    };
    const caption = el.querySelector(":scope > figcaption");
    const es = getComputedStyle(el);
    const [top, right, bottom, left] = ["Top", "Right", "Bottom", "Left"].map((side) => px(es[`border${side}Width`]) + px(es[`padding${side}`]));
    const whole = box(el);
    const rect = { x: whole.x + left, y: whole.y + top, w: whole.w - left - right, h: whole.h - top - bottom };
    if (caption?.checkVisibility()) {
      const bounds = box(caption);
      if (bounds.h >= rect.h - 1) return fallback("Caption beside the chart");
      const end = rect.y + rect.h;
      if (bounds.y + bounds.h / 2 < rect.y + rect.h / 2) rect.y = Math.max(rect.y, bounds.y + bounds.h);
      else rect.h = bounds.y - rect.y;
      rect.h = Math.min(rect.h, end - rect.y);
    }
    if (rect.w < 1 || rect.h < 1) return fallback("No room for a chart");
    // The chart takes the size most of the drawing's words have, not the one of a big number in a ring.
    const sizes = Map.groupBy(
      [...el.querySelectorAll("text,tspan,p,span,div")].filter(
        (part) =>
          part.checkVisibility() && !caption?.contains(part) &&
          [...part.childNodes].some((node) => node.nodeType === 3 && node.data.trim()),
      ),
      (part) => px(getComputedStyle(part).fontSize),
    );
    const [most] = [...sizes].sort(([a, few], [b, more]) => more.length - few.length || a - b);
    const label = most?.[1][0] ?? caption ?? el;
    const matrix = label.ownerSVGElement && label.getScreenCTM();
    const scale = matrix ? Math.hypot(matrix.a, matrix.b) : 1;
    const run = { ...runOf(label, scale).run };
    ink.font = getComputedStyle(label).font;
    let widest = 0;
    for (const cell of values.keys()) widest = Math.max(widest, ink.measureText(says(cell)).width * scale);
    // A scale replaces crowded point labels. Only words the chart will actually
    // show can stand in for the figure's lettering, not every cell in its workbook.
    const many = rows[0].length > 2;
    const across = kind[2] === "bar";
    const slot = (across ? rect.h : rect.w) / (rows.length - 1);
    const fits = across ? slot >= 2 * run.size : kind[2] === "column" && slot >= Math.max(4 * run.size, widest + run.size);
    const direct = round || (!many && !kind[1] && fits);
    const categories = rows.slice(1).map((row) => says(row[0]));
    const labels = Map.groupBy([...categories, ...(many ? rows[0].slice(1).map(says) : []),
      ...(direct ? [...values.keys()].map(says) : [])], (word) => word);
    if ([el, ...el.querySelectorAll("*")].some((part) => !caption?.contains(part) &&
        (painted.get(part)?.marker?.text || part.matches("use") && words.has(part))))
      return fallback("Words the chart would not show");
    const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      if (caption?.contains(node)) continue;
      const text = painted.get(node)?.text?.trim();
      if (text && !labels.get(text)?.pop())
        return fallback(`“${text}”, which the chart would not show${!direct && [...values.keys()].some((cell) => says(cell) === text) ? ": it has a scale instead of these numbers" : ""}`);
    }
    exceptions.add(el);
    run.color = { hex: run.color?.hex ?? run.color?.stops?.[0]?.hex ?? "000000", a: 1 };
    if (seen.decimal) note(el, `“${seen.decimal[0]}” for the chart, read as ${seen.decimal[1]}`,
      `The page's language, “${lang}”, writes decimals so. If a thousand times as much is meant, write ${seen.decimal[1].replace(".", "")} here and in every number like it`);
    const [from, to] = [ends.min, ends.max].map((end) => end === undefined ? "where PowerPoint puts it" : `at ${end}`);
    const scaled = round ? "" : `, on a scale that starts ${from} and ends ${to}${named.length === 2 ? "" : ": if the drawing's differs, name its ends in data-min and data-max"}`;
    note(el, "A chart with a data table", `PowerPoint redraws the chart and its labels from the hidden table${scaled}${seen.grouped ? `; “${seen.grouped[0]}” is read as ${seen.grouped[1]}, as “${lang}” writes it` : ""}${places || grouped ? "; its numbers take the decimal and thousands signs of the computer that shows them" : ""}`);
    return [
      {
        kind: "chart",
        element: describe(el),
        ...rect,
        type: kind[2],
        stacked: Boolean(kind[1]),
        format,
        // Tick intervals can be fractional even when every observation is an integer.
        axisFormat: `${quote(unit[0])}General${quote(unit[1])}`,
        ends,
        categories,
        tints: rows.slice(1).map((row) => tint(row[0])),
        alt: altOf(el),
        run,
        direct,
        paper: behindOf(data).hex, // as far as the page tells; the finished slide shows it
        series: rows[0].slice(1).map((head, i) => ({
          name: says(head),
          color: tint(head),
          values: rows.slice(1).map((row) => values.get(row[i + 1]) ?? null),
        })),
      },
      ...(caption ? walk(caption, ctx) : []),
    ];
  }

  // ---------- the walk ----------

  function concealed(el, s) {
    if (s.display === "none" || opacityOf(el) < 0.004) return true;
    if (s.display === "contents") return false;
    const r = box(el);
    if (s.clipPath.startsWith("inset(50%") || (r.w <= 1 && r.h <= 1 && s.overflow !== "visible")) return true;
    if (s.scale !== "none" && s.scale.split(" ").some((v) => px(v) === 0)) return true;
    if (s.transform !== "none") {
      const m = new DOMMatrix(s.transform);
      if (m.is2D && m.a * m.d === m.b * m.c) return true;
    }
    return false;
  }

  const UNKNOWN = "video,canvas,iframe,object,embed,input,select,textarea,meter,progress,math,audio";
  function walk(el, ctx) {
    const s = getComputedStyle(el);
    if (s.display === "none" || el.matches("script,style,template,link,meta,noscript")) return [];
    const alpha = ctx.alpha * +s.opacity;
    if (concealed(el, s)) return [];
    if (s.display === "contents") return children(el, getComputedStyle(el.parentElement), ctx);
    const r = box(el);
    if (blends.has(el)) return blended(el, ctx);
    // Clip the painted object in slide coordinates, before straightening a
    // rotation or dispatching to a drawing, table or text reader. Ordinary
    // fills, images and text lines have their own editable crop below.
    let plate;
    if (ctx.clip) {
      const bounds = boundsOf(el);
      // Uniform zoom is already a reversible picture crop. A circular mask
      // about the centre also commutes with the picture's rotation.
      const m = new DOMMatrix(s.transform);
      const centeredCircle = ctx.clip.round.every((v) => near(v * 2, ctx.clip.w) && near(v * 2, ctx.clip.h)) &&
        near(bounds.x + bounds.w / 2, ctx.clip.x + ctx.clip.w / 2) &&
        near(bounds.y + bounds.h / 2, ctx.clip.y + ctx.clip.h / 2);
      const turnedBox = (turned(s) || s.scale !== "none") &&
        !(el.matches("img") && (centeredCircle || (m.is2D && !m.b && !m.c && s.rotate === "none")));
      const single = words.has(el) && !el.childElementCount && s.textOverflow !== "ellipsis";
      if (!inside(bounds, ctx.clip, 0.5) &&
          (turnedBox || el.matches("svg,table,figure[data-chart]") || el.matches(UNKNOWN) || single)) {
        const clip = cut(cut(bounds, ctx.clip), SLIDE);
        if (clip.w <= 0 || clip.h <= 0) {
          exceptions.add(el);
          return [];
        }
        range.selectNodeContents(el);
        const q = range.getBoundingClientRect();
        if (turnedBox && single && skinned(s) && inside({ x: q.left, y: q.top, w: q.width, h: q.height }, ctx.clip, 0)) {
          plate = { kind: "picture", ...clip, image: shot([el], clip, { bare: "border" }) };
          note(el, "Rotated background cut by its container", "The background is a picture; its label stays editable");
          ctx = { ...ctx, clip: undefined };
        } else return picture(el, clip, "Artwork cut by its container");
      }
    }
    if (raster.has(el)) {
      const area = s.webkitBoxReflect !== "none" ? SLIDE : union([r, ...[...el.querySelectorAll("*")].map(box)]);
      return picture(el, area, raster.get(el));
    }
    if (el.matches(UNKNOWN)) {
      if (el.localName === "audio") return [];
      const items = picture(el, r, `<${el.localName}>`);
      if (items.length && el.matches("canvas")) items[0].canvas = el;
      return items;
    }
    // An effect on something without words is kept in a picture of it. Words stay text, and the effect goes.
    const cast = skinned(s) && /^drop-shadow\([^)]*\)[^)]*\)$/.test(s.filter) && el.textContent.trim(); // carried by the box
    const effects = [
      s.mixBlendMode !== "normal" && `blend mode ${s.mixBlendMode}`,
      s.filter !== "none" && !cast && `filter ${s.filter}`,
      s.maskImage !== "none" && "mask",
      s.backdropFilter && s.backdropFilter !== "none" && "backdrop filter",
    ].filter(Boolean);
    if (effects.length) {
      const what = effects.join(", ");
      if (el.textContent.trim()) note(el, what, "left out, so its text stays text");
      else return picture(el, r, what, /blend|backdrop/.test(what) ? "Kept as a picture without the blending" : undefined);
    }
    const start = shots.length;
    const original = el.getAttribute("style");
    ctx = { ...ctx, alpha };
    const turn = el.localName === "svg" ? null : straighten(el, s);
    if (typeof turn === "string") return picture(el, r, turn);
    if (turn) ctx.turning = true;
    let items;
    try {
      items = plate ? children(el, getComputedStyle(el), ctx) : content(el, getComputedStyle(el), ctx);
    } finally {
      if (el.getAttribute("style") !== original) {
        // Only the shots measured inside this turned box need it level.
        if (shots.length > start) {
          const id = ++shotCount;
          el.setAttribute("data-ds-pptx-level", id);
          const css = ["transform", "rotate", "scale"].map((p) => `${p}:${el.style[p]}!important`).join(";");
          for (const shot of shots.slice(start))
            shot.level = `${shot.level ?? ""}[data-ds-pptx-level="${id}"]{${css}}`;
        }
        if (original === null) el.removeAttribute("style");
        else el.setAttribute("style", original);
      }
    }
    if (el.localName === "a" && items.length) items = items.map((item) => ({ ...item, link: linkOf(el) }));
    if (turn && items.some((item) => item.kind === "table" || item.kind === "chart"))
      note(el, "A rotated table or chart", "Kept level so it remains editable");
    else if (turn && items.length > 1 && items.some(holdsTitle))
      items = items.map((item) => ({ ...item, turn }));
    else if (turn && items.length)
      items = [
        { ...(items.length === 1 ? items[0] : { kind: "group", items, ...union(items), alt: altOf(el) }), turn },
      ];
    return plate ? [plate, ...items] : items;
  }

  // Sets a rotated element level so it can be read, and says how far and around which point to turn it back.
  function straighten(el, s) {
    const vertical =
      /vertical|sideways/.test(s.writingMode) &&
      !/vertical|sideways/.test(getComputedStyle(el.parentElement).writingMode);
    if (!turned(s) && s.scale === "none" && !vertical) return null;
    const list = (v) => (v === "none" ? [] : v.split(" ").map(px));
    const [sx = 1, sy = sx] = list(s.scale);
    const spin = s.rotate === "none" ? 0 : px(s.rotate);
    const m = new DOMMatrix().rotate(spin).scale(sx, sy).multiply(new DOMMatrix(s.transform));
    const angle = (Math.atan2(m.b, m.a) * 180) / Math.PI;
    const [ox, oy] = s.transformOrigin.split(" ").map(px);
    const flat = new DOMMatrix().rotate(-angle).multiply(new DOMMatrix([m.a, m.b, m.c, m.d, 0, 0]));
    const level = () => Object.assign(el.style, { rotate: "none", scale: "none", transform: "none" });
    if (!m.is2D || s.rotate.includes(" ")) return "Artwork in perspective or turned in 3D";
    if (flat.d < 0) return "Mirrored artwork";
    if (Math.abs(flat.c) > 0.002 * Math.abs(flat.a)) return "Slanted artwork";
    if (flat.a <= 0 || flat.d <= 0 || !near(flat.a, flat.d, 0.001)) return "Unevenly scaled artwork";
    el.style.setProperty("transition", "none", "important");
    el.style.setProperty("animation", "none", "important");
    if (vertical) {
      const [top, right, bottom, left] = ["Top", "Right", "Bottom", "Left"].map((k) => s[`padding${k}`]);
      note(el, "Vertical writing", "The text box is turned sideways, including upright characters");
      const r = box(el);
      const back = /lr/.test(s.writingMode) && /sideways/.test(s.writingMode) ? -90 : 90;
      Object.assign(el.style, {
        writingMode: "horizontal-tb",
        padding: (back < 0 ? [left, top, right, bottom] : [right, bottom, left, top]).join(" "),
        width: `${r.h}px`,
        height: `${r.w}px`,
        position: "fixed",
        left: `${r.x + r.w / 2 - r.h / 2}px`,
        top: `${r.y + r.h / 2 - r.w / 2}px`,
        right: "auto",
        bottom: "auto",
        margin: 0,
        transform: "none",
        rotate: "none",
      });
      return { angle: angle + back, x: r.x + r.w / 2, y: r.y + r.h / 2 };
    }
    if (Math.abs(angle) < 0.03) return null;
    level();
    const r = box(el);
    const pivot = { x: r.x + ox + m.e, y: r.y + oy + m.f };
    el.style.transform = `matrix(${flat.a},0,0,${flat.d},${m.e},${m.f})`;
    return { angle, ...pivot };
  }

  function content(el, s, ctx) {
    if (el.matches("figure[data-chart]")) {
      const native = chart(el, ctx);
      // The cards around the drawing stay; only the drawing makes room for the chart.
      if (native) {
        for (const part of el.querySelectorAll(":scope > [data-ds-pptx-pseudo], :has(svg) > [data-ds-pptx-pseudo], svg"))
          if (part.checkVisibility() && skinned(getComputedStyle(part)))
            note(part, "A background that is part of a chart's drawing", "Left out with the drawing. To keep it, give it to the figure or to an element around the drawing");
        return [el, ...el.querySelectorAll(":has(svg)")].flatMap((card) => {
          const cs = getComputedStyle(card);
          return cs.visibility === "visible" ? skin(card, cs, box(card), opacityOf(card)) : [];
        }).concat(native);
      }
    }
    if (el.localName === "svg") {
      const card = within(skin(el, s, box(el), ctx.alpha, ctx.clip && cut(ctx.clip, SLIDE)), el, ctx.clip);
      return card.length ? group([...card, ...drawing(el, ctx)], el) : drawing(el, ctx);
    }
    if (el.localName === "img") return image(el, s, ctx);
    if (el.localName === "table") return table(el, s, ctx);
    const r = box(el);
    const cell = !ctx.asBoxes && el.matches("td,th");
    const shaped = !cell && cutout(s.clipPath, r);
    if (shaped && (el.childElementCount || !inside(shaped, r) || s.backgroundImage !== "none" || px(s.borderWidth)))
      return picture(el, r, `clip-path: ${s.clipPath}`);
    const clips = (s.overflowX !== "visible" || s.overflowY !== "visible") && el !== slide;
    let own =
      s.visibility === "visible" && !cell && r.w && r.h && s.display !== "contents"
        ? skin(el, s, r, ctx.alpha, ctx.clip && cut(ctx.clip, SLIDE))
        : [];
    if (shaped && own.length)
      own = [{ ...own[0], preset: undefined, adjust: undefined, paths: undefined, ...shaped }];
    else if (s.clipPath !== "none" && !cell && !s.clipPath.startsWith("inset(0")) {
      if (!el.textContent.trim()) return picture(el, r, `clip-path ${s.clipPath}`);
      note(el, `clip-path ${s.clipPath}`, "drawn whole, so its text stays text");
    }
    own = within(own, el, ctx.clip);
    if (clips) {
      const [top, right, bottom, left] = ["Top", "Right", "Bottom", "Left"].map((side) => px(s[`border${side}Width`]));
      const hole = { x: r.x + left, y: r.y + top, w: r.w - left - right, h: r.h - top - bottom };
      if (s.overflowX === "visible") Object.assign(hole, { x: 0, w: SLIDE.w });
      if (s.overflowY === "visible") Object.assign(hole, { y: 0, h: SLIDE.h });
      hole.round = cornersOf(s, r).map((radius) => Math.max(0, radius - top));
      const clip = ctx.clip ? cut(ctx.clip, hole) : hole;
      ctx = { ...ctx, clip: { ...clip, round: trimmed(clip, hole, ctx.clip) } };
    }
    if (columned(s)) {
      const left = px(s.paddingLeft) + px(s.borderLeftWidth);
      const inner = r.w - left - px(s.paddingRight) - px(s.borderRightWidth);
      const gap = s.columnGap === "normal" ? px(s.fontSize) : px(s.columnGap);
      const fit = s.columnWidth === "auto" ? Infinity : Math.max(1, Math.floor((inner + gap) / (px(s.columnWidth) + gap)));
      const n = Math.min(fit, px(s.columnCount) || Infinity);
      const step = (inner + gap) / n;
      if (n > 1) {
        if (px(s.textIndent)) note(el, "Text indentation in columns", "The indent follows each measured column");
        ctx = { ...ctx, columns: { n, x: r.x + left, step, width: step - gap } };
        note(el, "Text flows between columns", "Each column has its own editable text box");
      }
    }
    let items = joinText(children(el, s, ctx));
    // The line between two columns, as far as they hold something.
    if (columned(s) && s.columnRuleStyle !== "none") {
      const { n = 1, x, step, width } = ctx.columns ?? {};
      const line = { color: color(s.columnRuleColor, ctx.alpha), w: px(s.columnRuleWidth), dash: dashOf({ style: s.columnRuleStyle }) };
      const top = r.y + px(s.paddingTop) + px(s.borderTopWidth);
      const h = r.y + r.h - px(s.paddingBottom) - px(s.borderBottomWidth) - top;
      for (let i = 1; i < n; i++) if (line.color && items.some((item) => item.x > x + i * step - 2))
        own.push({ kind: "shape", preset: "line", line, x: x + i * step - (step - width) / 2, y: top, w: 0, h });
    }
    if (s.display === "list-item") items = bulletOf(el, s, items);
    // Join the paragraphs inside a list, but never absorb the following block
    // into it just because the two share a margin.
    if (el.matches("ul,ol") && !el.closest("li"))
      for (const item of items) if (item.kind === "text") item.loose = true;
    if (
      own.length === 1 &&
      own[0].kind === "shape" &&
      own[0].preset !== "line" &&
      items.length === 1 &&
      items[0].kind === "text" &&
      items[0].z === undefined && inside(items[0], own[0], 6)
    )
      return [{ ...own[0], text: items[0] }];
    return group([...own, ...items], el);
  }

  // Children in paint order: what sits below, then the flow, then what is positioned over it.
  function children(el, s, ctx) {
    const layers = [];
    let inline = [];
    const loose = ctx.loose && !el.matches("li,ul,ol,p");
    const flush = () => {
      if (inline.length)
        layers.push([undefined, textBlock(inline, el, s, ctx, el === ctx.title || ctx.title?.contains(el))]);
      inline = [];
    };
    for (const node of el.childNodes) {
      if (node.nodeType === 3) {
        if (node.data.trim() || inline.length) inline.push(node);
        if (/flex|grid/.test(s.display)) flush();
        continue;
      }
      if (node.nodeType !== 1) continue;
      const cs = getComputedStyle(node);
      const away = outOfFlow(cs);
      if (cs.display === "none") continue;
      if (!away && isInline(cs) && (cs.display !== "contents" || ![...node.children].some((c) => !isInline(getComputedStyle(c))))) {
        inline.push(node);
        continue;
      }
      if (!away) flush();
      const items = walk(node, { ...ctx, loose: loose || away });
      if (node.matches("svg[aria-hidden=true]") && !node.textContent.trim() && items.length === 1)
        items[0].decoration = node;
      const layer = painted.get(node);
      layers.push([layer?.behind ?? layer?.order, items]);
    }
    flush();
    // Blink assigns one paint order to all the flow content on a layer.
    // Carry descendants on other layers up to their common stacking context.
    const { order, context } = painted.get(el) ?? {};
    return layers
      .flatMap(([level, items]) => items.map(({ z = level ?? order, ...item }) => ({ ...item, z })))
      .sort((a, b) => a.z - b.z)
      .map(({ z, ...item }) => (context || el === slide || z === order ? item : { ...item, z }));
  }

  // What belongs together moves together: a labelled drawing, or a container of nothing but shapes.
  function group(items, el) {
    if (!items.length || items.some((item) => item.z !== items[0].z)) return items;
    const drawn = el.matches("svg,g,figure,[role=img],[role=group]");
    const plain = items.every(
      (item) =>
        item.kind !== "text" && item.kind !== "table" && item.kind !== "chart" && !item.text && !holdsTitle(item),
    );
    if (el === slide || items.some(holdsTitle) || !(drawn || (plain && el.childElementCount > 1))) return items;
    const alt = altOf(el);
    if (items.length > PIECES) items = fuse(items);
    if (items.length === 1) return [{ ...items[0], alt: items[0].alt || alt }];
    if (drawn && items.some((item) => item.kind === "table" || item.kind === "chart")) return items; // PowerPoint cannot group these
    return [{ kind: "group", items, ...union(items), alt, z: items[0].z }];
  }
  // Everything an object touches: its box as turned, and half the thickness of its line.
  const reach = ({ x, y, w, h, line, turn }) => {
    const edge = (line?.w ?? 0) / 2;
    const t = ((turn?.angle ?? 0) * Math.PI) / 180;
    const o = turn ?? { x: 0, y: 0 };
    const at = [
      [x, y],
      [x + w, y],
      [x, y + h],
      [x + w, y + h],
    ].map(([px, py]) => [
      o.x + (px - o.x) * Math.cos(t) - (py - o.y) * Math.sin(t),
      o.y + (px - o.x) * Math.sin(t) + (py - o.y) * Math.cos(t),
    ]);
    const [left, top, right, bottom] = [
      Math.min(...at.map((p) => p[0])),
      Math.min(...at.map((p) => p[1])),
      Math.max(...at.map((p) => p[0])),
      Math.max(...at.map((p) => p[1])),
    ];
    return { x: left - edge, y: top - edge, w: right - left + 2 * edge, h: bottom - top + 2 * edge };
  };
  const overlaps = (a, b) => {
    const c = cut(reach(a), reach(b));
    return c.w > 1 && c.h > 1;
  };

  // A lone label on a shape becomes its text.
  function attach(items) {
    for (const text of items.filter((item) => item.kind === "text" && !item.title && !item.turn && !item.link)) {
      const at = items.indexOf(text);
      const shape = items.slice(0, at).findLast((item) => overlaps(item, text));
      if (
        shape?.kind !== "shape" ||
        shape.text ||
        shape.turn ||
        shape.paths ||
        !shape.fill ||
        shape.w > 3 * text.w ||
        !inside(text, shape, 0) ||
        items.some((item) => item !== text && item.kind === "text" && overlaps(item, shape))
      )
        continue;
      shape.text = text;
      items.splice(at, 1);
    }
    return items;
  }
  const holdsTitle = (item) => item.title || item.text?.title || item.items?.some(holdsTitle);

  // A correct word count cannot see a label painted under a solid panel.
  // Probe intersections, not label centers: a short bar may hide just the first word.
  // Hit testing also distinguishes an empty corner of an oval from its painted middle.
  function buriedText(items, labels = []) {
    for (const item of items) {
      if (item.items && buriedText(item.items, labels)) return true;
      if (item.cells && buriedText(item.cells, labels)) return true;
      const panel = sourceOf.get(item.fill ?? item.image);
      if (panel && (item.alpha ?? item.fill?.a ?? 1) === 1) for (const label of labels) {
        if (!overlaps(label, item)) continue;
        const bounds = cut(item, box(panel));
        for (const p of label.paragraphs) for (const c of sourceOf.get(p) ?? []) {
          const area = cut(bounds, { x: c.left, y: c.base - c.t.run.size, w: c.right - c.left, h: c.t.run.size });
          if (area.w < 1 || area.h < 1) continue;
          const stack = document.elementsFromPoint(area.x + area.w / 2, area.y + area.h / 2);
          const at = stack.indexOf(c.node.parentElement);
          if (at >= 0 && stack.indexOf(panel) > at) return true;
        }
      }
      if (item.kind === "text") labels.push(item);
      if (item.text) labels.push(item.text);
    }
    return false;
  }

  // Computed longhands, not an inventory of author spellings. Only these are accounted for.
  // The first group is measured layout or inert in a still; the second has a reader below or above.
  const accounted = new Set(`
    display position top left right bottom z-index box-sizing aspect-ratio float clear vertical-align
    order align-content align-items align-self justify-content justify-items justify-self row-gap column-gap
    flex-basis flex-direction flex-grow flex-shrink flex-wrap grid-auto-columns grid-auto-flow grid-auto-rows
    grid-column-end grid-column-start grid-row-end grid-row-start grid-template-areas grid-template-columns grid-template-rows
    column-count column-width column-fill column-span break-before break-after break-inside
    contain container-name container-type content-visibility isolation will-change
    app-region text-decoration font-variant -webkit-text-decorations-in-effect
    cursor caret-color pointer-events touch-action user-select -webkit-user-drag -webkit-tap-highlight-color
    transition-behavior transition-delay transition-duration transition-property transition-timing-function
    animation-name animation-delay animation-direction animation-duration animation-fill-mode animation-iteration-count
    animation-play-state animation-timing-function scroll-behavior resize
    white-space-collapse text-wrap-mode text-wrap-style overflow-wrap word-break tab-size line-break hyphens
    shape-outside shape-margin shape-image-threshold text-size-adjust -webkit-locale -webkit-writing-mode
    transform-origin perspective-origin overflow-x overflow-y overflow-inline overflow-block overflow-clip-margin
    visibility transform translate rotate scale opacity mix-blend-mode filter backdrop-filter mask-image
    background-image background-position background-position-x background-position-y background-color background-repeat background-size
    box-shadow outline-offset outline-width outline-color object-fit object-position
    color direction unicode-bidi line-height letter-spacing word-spacing text-align text-indent
    font-family font-size font-weight font-style font-stretch font-feature-settings font-variation-settings
    text-rendering -webkit-font-smoothing font-synthesis-small-caps font-synthesis-style font-synthesis-weight
    font-optical-sizing font-variant-numeric font-kerning -webkit-text-stroke-color -webkit-text-stroke-width
    -webkit-text-fill-color text-decoration-color text-decoration-style text-shadow text-overflow -webkit-line-clamp
    text-emphasis-color column-rule-color row-rule-color content counter-reset counter-increment counter-set quotes -webkit-box-orient
    list-style-type list-style-position border-collapse table-layout caption-side -webkit-border-horizontal-spacing -webkit-border-vertical-spacing
    x y cx cy d r rx ry fill fill-opacity fill-rule stroke stroke-opacity stroke-width stroke-linecap stroke-linejoin
    stroke-dasharray vector-effect marker-start marker-mid marker-end text-anchor dominant-baseline
  `.trim().split(/\s+/));
  for (const axis of ["width", "height", "block-size", "inline-size"])
    for (const prefix of ["", "min-", "max-"]) accounted.add(prefix + axis);
  for (const side of ["top", "bottom", "left", "right", "inline-start", "inline-end", "block-start", "block-end"]) {
    for (const box of ["inset", "padding", "margin"]) accounted.add(`${box}-${side}`);
    for (const part of ["width", "color"]) accounted.add(`border-${side}-${part}`);
    if (side.includes("-")) accounted.add(`border-${side}-style`);
  }
  for (const a of ["start", "end"]) for (const b of ["start", "end"]) {
    accounted.add(`border-${a}-${b}-radius`);
    accounted.add(`corner-${a}-${b}-shape`);
  }
  const accepts = {
    "outline-style": (v) => ["solid", "dashed", "dotted", "double"].includes(v),
    "background-clip": (v, s) => v === "text" || split(s.backgroundImage).length > 1 || v === "padding-box" && !px(s.borderWidth) || !color(s.backgroundColor) && s.backgroundImage === "none",
    "background-origin": (_, s) => s.backgroundImage === "none" || split(s.backgroundImage).length > 1,
    "background-attachment": (v) => split(v).every((a) => a === "scroll"),
    "background-blend-mode": (_, s) => split(s.backgroundImage).length > 1,
    "column-rule-style": (v, s) => columned(s) && accepts["outline-style"](v),
    "column-rule-width": (_, s) => s.columnRuleStyle === "none" || columned(s),
    "row-rule-width": (_, s) => s.rowRuleStyle === "none",
    "clip-path": (v, _, el) => el instanceof SVGElement || Boolean(cutout(v, box(el))),
    "text-transform": (v) => ["uppercase", "lowercase", "capitalize"].includes(v),
    "font-variant-caps": (v) => v === "small-caps",
    "text-decoration-line": (v) => !v.includes("overline"),
    // PowerPoint sets its own underline; so near the one in the page nobody sees the difference.
    "text-underline-offset": (v, s) => px(v) <= 0.2 * px(s.fontSize),
    "text-decoration-thickness": (v, s) => px(v) <= 0.12 * px(s.fontSize),
    // Each line of an inline element gets a box, or a gradient, of its own.
    "box-decoration-break": (v) => v === "clone",
    "-webkit-box-decoration-break": (v) => v === "clone",
    "writing-mode": (v) => v.startsWith("vertical"),
    // The note on vertical writing covers these.
    "text-orientation": (_, s) => s.writingMode.startsWith("vertical"),
    "-webkit-text-orientation": (_, s) => s.writingMode.startsWith("vertical"),
    "empty-cells": (v) => v === "hide",
    "border-image-source": (v) => v === "none",
  };
  for (const side of ["top", "right", "bottom", "left"])
    accepts[`border-${side}-style`] = accepts["outline-style"];
  for (const corner of ["top-left", "top-right", "bottom-left", "bottom-right"])
    accepts[`border-${corner}-radius`] = (_, _s, el) => !el.matches("td,th");

  function cssAudit() {
    const probe = document.createElement("i");
    probe.style.cssText = "all:initial!important;direction:ltr!important;unicode-bidi:normal!important";
    document.body.append(probe);
    const style = getComputedStyle(probe);
    const initial = new Map([...style].filter((k) => !k.startsWith("--")).map((k) => [k, style.getPropertyValue(k)]));
    probe.remove();
    const unknown = [...initial.keys()].filter((k) => !accounted.has(k));
    // A first line or initial has no box of its own. Its ink can differ even for a known property.
    const face = ["font-family", "font-size", "font-weight", "font-style"];
    const initialInk = [...face, "color", "text-transform", "letter-spacing", "word-spacing", "text-shadow", "-webkit-text-fill-color"];
    return (el, s) => {
      const row = painted.get(el);
      const issues = [];
      const check = (style, pseudo, names, inherited = false) => {
        for (const k of names) {
          const value = style.getPropertyValue(k);
          if (!value || (!inherited && value === initial.get(k)) || (pseudo && value === s.getPropertyValue(k))) continue;
          if (!pseudo && accepts[k]?.(value, style, el)) continue;
          issues.push(`${pseudo}${k}: ${value.replace(/url\(.*?\)/g, "url(…)").slice(0, 100)}`);
        }
      };
      check(s, "", unknown);
      if (el instanceof HTMLElement && words.has(el) && !isInline(s)) {
        for (const which of ["first-line", "first-letter", "marker"]) {
          if (which === "marker" ? !row?.marker : which === "first-letter" && "dsPptxInitial" in el.dataset) continue;
          const pseudo = getComputedStyle(el, `::${which}`);
          check(pseudo, `::${which} `, unknown);
          check(pseudo, `::${which} `, which === "marker" ? face : initialInk, true);
          if (which !== "marker") check(pseudo, `::${which} `, ["background-color", "background-image"]);
        }
      }
      if (!issues.length) return;
      const why = [...new Set(issues)].join("; ");
      // This is a request, not evidence that an object reached the file.
      // Pictures report themselves. Check live text only after chart and
      // picture replacements have claimed their descendants.
      if (words.has(el) || el === slide) auditIssues.push([el, why]);
      else if (!raster.has(el)) raster.set(el, why);
    };
  }

  function boundsOf(el) {
    const area = box(el);
    if (!el.matches("svg") || getComputedStyle(el).overflow !== "visible") return area;
    // Fringes, strokes and other visible ink may be outside the SVG viewport.
    const { x, y, width, height } = el.getBBox();
    const m = el.getScreenCTM();
    const corners = [x, x + width].flatMap((a) => [y, y + height].map((b) => new DOMPoint(a, b).matrixTransform(m)));
    return withFilter(el, union([area, ...corners.map((p) => ({ x: p.x - 1, y: p.y - 1, w: 2, h: 2 }))]));
  }

  // Keep the inks together, not a picture of each plate on transparent paper.
  // Leave SVG <use> instances intact: their inherited paints belong to the instance.
  function scanEffects() {
    const layers = new Map();
    const audit = cssAudit();
    for (const node of [slide, ...slide.querySelectorAll("*")]) {
      const style = getComputedStyle(node);
      if (node.closest("defs,symbol,clipPath,mask,marker,pattern") ||
          !node.checkVisibility({ visibilityProperty: true, opacityProperty: true })) continue;
      audit(node, style);
      if (node === slide) continue;
      if (style.float !== "none") floats.push(box(node));
      if (+style.opacity < 1 && node instanceof HTMLElement && !node.matches(UNKNOWN)) {
        const boxes = [...node.children].map(box);
        if ((skinned(style) && (words.has(node) || boxes.length)) ||
            boxes.some((a, i) => boxes.slice(i + 1).some((b) => overlaps(a, b))))
          layers.set(node, { members: [node], area: union([withShadow(node, box(node)), ...boxes]), isolated: true });
      }
      if (node.matches("video,audio")) note(node, `<${node.localName}>`, "does not play in the PowerPoint");
      if (node.matches("legend")) note(node, "A legend on a fieldset", "The border runs above the label instead of through it");
      if (node.matches("ruby")) note(node, "Ruby annotations", "Readings can move away from their base letters and leave a gap");
      if (node.matches("table table")) note(node, "Nested table", "The inner table is a separate object");
      if (style.animationName !== "none") note(node, "Animation", "Only the final appearance is kept");
      if (style.mixBlendMode === "normal" || node.closest("defs")) continue;
      const el = node.closest("svg") ?? node;
      if (layers.has(el)) continue;
      let first = el;
      let area = boundsOf(el);
      const members = [el];
      for (let prev = el.previousElementSibling; prev; prev = prev.previousElementSibling) {
        const bounds = boundsOf(prev);
        if (!overlaps(area, bounds)) break;
        // A painted plate can have a label of its own. Lift that label too,
        // but do not flatten an unrelated block of text or a table behind it.
        if (prev.textContent.trim() && !prev.matches("svg") &&
            (!skinned(getComputedStyle(prev)) || [...prev.children].some((child) => !isInline(getComputedStyle(child))))) break;
        area = union([area, bounds]);
        first = prev;
        members.unshift(prev);
      }
      for (const member of members) layers.set(member, member === first ? { members, area } : null);
    }
    return layers;
  }

  function blended(el, ctx) {
    const layer = blends.get(el);
    if (!layer) return [];
    const { members, area, isolated } = layer;
    const rect = cut(cut(area, ctx.clip ?? SLIDE), SLIDE);
    if (rect.w <= 0 || rect.h <= 0) return [];
    // A masked group composites its own inks in isolation. Blending that
    // picture with the paper again would tint its translucent shadows and
    // veil any editable letters underneath.
    const masked = isolated || members.every((member) => member.matches("svg") &&
      [member, ...member.querySelectorAll("*")].every((node) =>
        getComputedStyle(node).mixBlendMode === "normal" || node.parentElement.closest("[mask]")));
    // Bake the backdrop into the image unless that would cover an earlier live label.
    const beneath = (other) => (other.compareDocumentPosition(el) & 4) && !other.contains(el) && !members.some((member) => member.contains(other)) &&
      !other.closest("defs") && [...other.childNodes].some((node) => node.nodeType === 3 && node.data.trim()) && overlaps(rect, box(other));
    const blend = masked ? "isolated" : [...slide.querySelectorAll("*")].some(beneath) ? "overprint" : "paper";
    const labels = [];
    for (const member of members) {
      note(member, isolated ? "Overlapping translucent objects" : "Overlapping inks",
        blend === "overprint" ? "Kept as one picture; the words under it show through less than in the browser" : "Kept as one picture; labels stay editable above it");
      if (member.matches("svg")) {
        for (const text of member.querySelectorAll("text")) {
          if (text.closest("defs") || !text.checkVisibility()) continue;
          const items = lettering(text, ctx);
          labels.push(...(Array.isArray(items) ? items : textBlock([...text.childNodes], text, getComputedStyle(text), ctx)));
        }
      } else if (member.textContent.trim()) {
        const lift = (item) => item.items ? item.items.flatMap(lift) : item.cells ? item.cells.flatMap(lift) :
          item.text ?? (item.kind === "text" ? item : []);
        labels.push(...children(member, getComputedStyle(member), ctx).flatMap(lift));
      }
    }
    if (isolated && labels.length) {
      // The label replaces the ink underneath *before* group opacity
      // applies. Do not mix it into an already faded background a second time.
      const paper = behindOf(el, true);
      const a = opacityOf(el);
      for (const label of labels) for (const p of label.paragraphs ?? []) for (const run of p.runs) {
        const tint = run.color;
        if (!tint?.hex || !a) continue;
        run.color = { hex: laidOver({ hex: tint.hex, a }, paper).hex, a: Math.min(1, tint.a / a) };
      }
    }
    const alt = [...new Set(members.map(altOf).filter(Boolean))].join("; ");
    return group([{ kind: "picture", ...rect, image: shot(members, rect, { solid: blend === "paper", blend }), alt }, ...labels], el);
  }

  // Read the browser independently of the shape walker. Preserve inline joins
  // (H<sub>2</sub>O), but not joins across cells, boxes, breaks or SVG labels.
  // Keep the nodes so that only explicitly reported artwork can be exempted.
  function visibleText() {
    const pieces = [];
    const floating = [];
    const generated = (el, kind) => {
      const glyphs = painted.get(el)?.[kind];
      if (!glyphs?.text) return;
      const style = getComputedStyle(el, `::${kind}`);
      if (style.visibility !== "visible" || !px(style.fontSize) || +style.opacity < 0.004) return;
      const separate = kind === "marker" || !isInline(style) || outOfFlow(style) ||
        (style.display !== "inline" && skinned(style));
      if (margin(style, "Left")) pieces.push({ text: " " });
      (outOfFlow(style) ? floating : pieces).push({ el, glyphs, separate });
      if (margin(style, "Right")) pieces.push({ text: " " });
    };
    const visit = (node) => {
      if (node.nodeType === Node.TEXT_NODE) {
        const el = node.parentElement;
        const style = getComputedStyle(el);
        if (!px(style.fontSize) || style.visibility !== "visible") return;
        range.selectNodeContents(node);
        if (!node.data.trim() || [...range.getClientRects()].some((r) =>
          r.width > 0 && r.height > 0 && r.right > 0 && r.left < SLIDE.w && r.bottom > 0 && r.top < SLIDE.h)) {
          const initial = initials.get(node);
          if (initial) pieces.push({ el, text: initial.text }, { text: initial.apart ? " " : "" });
          pieces.push({ el, node, text: painted.get(node)?.text ?? (node.data.trim() ? "" : " ") });
        }
        return;
      }
      if (node.nodeType !== Node.ELEMENT_NODE || node.matches("style,script,template,title,desc,defs,symbol,clipPath,mask,pattern,marker")) return;
      const s = getComputedStyle(node);
      if (concealed(node, s) || node.matches(UNKNOWN)) return;
      // Inline blocks can style a letter in a word. An empty spacer, in
      // contrast, is a word boundary. Positioned decorations do not split it.
      if (outOfFlow(s) && (!node.childElementCount || node.localName === "svg") &&
          !node.textContent.trim() && !painted.get(node)?.before && !painted.get(node)?.after) return;
      const start = pieces.length;
      const separate = !isInline(s) || isAtom(node, s) || s.visibility === "hidden" ||
        node.matches("br,text,tspan[x],tspan[y]") ||
        outOfFlow(s) || (!node.hasChildNodes() && node.getBoundingClientRect().width > 0);
      if (separate || margin(s, "Left")) pieces.push({ text: " " });
      generated(node, "marker");
      generated(node, "before");
      for (const child of node.childNodes) visit(child);
      generated(node, "after");
      if (separate || margin(s, "Right")) pieces.push({ text: " " });
      // A positioned annotation above an inline word does not separate its
      // punctuation from it. Check the annotation as its own block.
      if (outOfFlow(s) && node !== slide) floating.push(...pieces.splice(start));
    };
    visit(slide);
    pieces.push(...floating);
    for (const { el, text, glyphs } of pieces) if ((text || glyphs?.text)?.trim()) {
      if (glyphs) words.add(glyphs);
      for (let p = el; p && !words.has(p); p = p.parentElement) words.add(p);
    }
    return () => pieces.map(({ el, node, text, glyphs, separate }) => {
      if (replaced(el)) return " ";
      if (glyphs) {
        if (glyphs.auto || exceptions.has(glyphs.stand)) return " ";
        node = glyphs.stand?.firstChild;
        text = glyphs.text;
      }
      const cut = clippedText.get(node);
      if (cut) text = text.replace(/./gu, (c, i) => cut.has(i) ? " " : i === painted.get(node)?.ellipsis ? `${c}…` : c);
      return separate ? ` ${text} ` : text;
    }).join("");
  }

  // The words that begin with a letter of its own style, by their text node. That letter's record is taken out of theirs.
  function findInitials() {
    const found = new Map();
    for (const el of [slide, ...slide.querySelectorAll("*")]) {
      const row = painted.get(el);
      const text = row?.["first-letter"]?.text;
      if (!text) continue;
      const nodes = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
      let node = nodes.nextNode();
      while (node && !node.data.trim()) node = nodes.nextNode();
      const from = node && node.data.length - node.data.trimStart().length;
      const all = painted.get(node)?.text;
      if (!all?.startsWith(text) || node.data.slice(from, from + text.length).toLowerCase() !== text.toLowerCase()) continue;
      const s = getComputedStyle(el, "::first-letter");
      painted.get(node).text = all.slice(text.length);
      found.set(node, { el, text, from, apart: outOfFlow(s) || margin(s, "Right") });
    }
    return found;
  }

  function replaced(el) {
    for (let p = el; p; p = p.parentElement)
      if (exceptions.has(p) && !(p.matches("figure[data-chart]") && el.closest("figcaption"))) return true;
    return false;
  }

  // ---------- the slide ----------

  function prepare() {
    // ::before and ::after cannot be measured, so each becomes a real element that looks the same and takes its place.
    if (!document.getElementById("ds-pptx-stand-ins"))
      document.head.insertAdjacentHTML(
        "beforeend",
        `<style id=ds-pptx-stand-ins>[data-ds-pptx-before]::before, [data-ds-pptx-after]::after { content: none !important }
          [data-ds-pptx-initial][data-ds-pptx-initial][data-ds-pptx-initial]::first-letter { all: unset !important }</style>`,
      );
    const originals = [slide, ...slide.querySelectorAll("*")];
    const pending = [];
    for (const el of originals) {
      if (el.closest("svg") || el.matches("br,img,video,canvas,iframe,input")) continue;
      for (const which of ["before", "after"]) {
        const s = getComputedStyle(el, `::${which}`);
        if (/^(none|normal)$/.test(s.content) || s.display === "none") continue;
        const stand = document.createElement("span");
        stand.setAttribute("data-ds-pptx-pseudo", which);
        const row = painted.get(el)?.[which];
        if (row) {
          painted.set(stand, row);
          row.stand = stand;
          if (words.has(row)) words.add(stand);
        }
        for (const name of s) stand.style.setProperty(name, s.getPropertyValue(name));
        const text = row?.text || "";
        if (/url\(/.test(s.content)) note(el, `::${which} content: url(…)`, "The generated image is left out");
        stand.textContent = text;
        if (stand.firstChild && row) painted.set(stand.firstChild, row);
        stand.style.content = "normal";
        pending.push({ el, which, stand });
      }
    }
    for (const [node, { el, text, from }] of initials) {
      const s = getComputedStyle(el, "::first-letter");
      const stand = document.createElement("span");
      for (const name of s) stand.style.setProperty(name, s.getPropertyValue(name));
      stand.textContent = node.data.slice(from, from + text.length);
      const row = { ...painted.get(node), text };
      painted.set(stand, row);
      painted.set(stand.firstChild, row);
      words.add(stand);
      pending.push({ el, which: "initial", stand, node, rest: from + text.length });
    }
    if (pending.length) {
      // Stand-ins count as children to selectors like :first-child, nth-child
      // and :has(). Restore only changed declarations, not resolved layout
      // sizes: a flex item with width:auto must still be free to flex.
      const computed = (el) => new Map([...el.computedStyleMap()].map(([k, values]) => [k, values.join(", ")]));
      const before = originals.map(computed);
      for (const { el, which, stand, node, rest } of pending) {
        el.setAttribute(`data-ds-pptx-${which}`, "");
        if (node) {
          node.data = node.data.slice(rest);
          node.before(stand);
        } else which === "before" ? el.prepend(stand) : el.append(stand);
      }
      const after = originals.map(computed);
      originals.forEach((el, i) => {
        for (const [k, value] of before[i])
          if (value !== after[i].get(k)) el.style.setProperty(k, value, "important");
      });
    }
    // Do not unpack instances whose inherited paints are about to be composited.
    const intact = new Set([...slide.querySelectorAll("svg")].filter((svg) =>
      [...svg.querySelectorAll("*")].some((el) => getComputedStyle(el).mixBlendMode !== "normal")));
    for (const use of [...slide.querySelectorAll("use")]) {
      if (intact.has(use.closest("svg"))) continue;
      if (!use.href.baseVal.startsWith("#")) continue;
      const source = document.getElementById(use.href.baseVal.slice(1));
      if (!source) continue;
      if (source.matches("text") || source.querySelector("text")) {
        for (let p = use; p && !words.has(p); p = p.parentElement) words.add(p);
        raster.set(use.closest("svg"), "Lettering repeated by SVG use");
        continue;
      }
      const holder = document.createElementNS(use.namespaceURI, "g");
      const copy = source.cloneNode(true);
      for (const { name, value } of [...use.attributes])
        if (!/^(x|y|width|height|(xlink:)?href)$/.test(name)) holder.setAttribute(name, value);
      holder.setAttribute(
        "transform",
        `${use.getAttribute("transform") ?? ""} translate(${use.x.baseVal.value} ${use.y.baseVal.value})`,
      );
      if (source.localName === "symbol") {
        const view = document.createElementNS(use.namespaceURI, "svg");
        view.append(...copy.childNodes);
        for (const name of ["viewBox", "preserveAspectRatio", "class", "style", "fill", "stroke"])
          if (copy.hasAttribute(name)) view.setAttribute(name, copy.getAttribute(name));
        for (const name of ["width", "height"]) view.setAttribute(name, use.getAttribute(name) ?? "100%");
        holder.append(view);
      } else {
        copy.removeAttribute("id");
        holder.append(copy);
      }
      use.replaceWith(holder);
    }
  }

  globalThis.readSlide = (index, snapshot) => {
    slide = document.querySelectorAll(".slide")[index];
    painted = new WeakMap();
    const walker = document.createTreeWalker(slide, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT);
    const counts = new Map();
    let at = 0;
    for (let node = slide; node; node = walker.nextNode()) {
      const row = snapshot[at++];
      if (row?.name !== node.nodeName) return { error: "layout_changed_during_measurement" };
      if (node !== slide && node.localName) {
        row.ordinal = (counts.get(node.localName) ?? 0) + 1;
        counts.set(node.localName, row.ordinal);
      }
      painted.set(node, row);
    }
    notes = [];
    auditIssues = [];
    shots = [];
    exceptions = new Set();
    clippedText = new WeakMap();
    raster = new WeakMap();
    words = new WeakSet();
    initials = findInitials();
    const visible = visibleText();
    floats = [];
    ramped = [];
    prepare();
    blends = scanEffects();
    const heading = [...slide.querySelectorAll("h1")]
      .concat([...slide.querySelectorAll("h2,h3,[role=heading]")])
      .find((el) => el.checkVisibility({ visibilityProperty: true }) && box(el).w > 1);
    const s = getComputedStyle(slide);
    const r = box(slide);
    const viewport = slide.closest(".deck-viewport");
    if (viewport && !inside(r, box(viewport)) && getComputedStyle(viewport).overflow !== "visible")
      note(viewport, "The browser viewport cuts off the slide", "PowerPoint shows the full slide; check styles on the deck wrapper");
    const ctx = { alpha: 1, title: heading };
    const stage = behindOf(slide);
    let background = fillOf(slide, s, r, 1) ?? stage;
    // PowerPoint has nothing behind a slide that lets light through.
    if (background.stops) background = { ...background, stops: background.stops.map((stop) => ({ ...stop, ...laidOver(stop, stage) })) };
    else if (background.hex) background = laidOver(background, stage);
    const frame = skin(slide, { ...plainStyle(s), backgroundImage: "none", backgroundColor: "rgba(0, 0, 0, 0)" }, r, 1);
    let items = joinText(children(slide, s, ctx));
    // Canvas fields are already pixels. Where they sit directly on the
    // slide, keep the field as one opaque picture rather than dozens of
    // full-resolution alpha planes over a second copy of the same paper.
    const group = items[0]?.turn && items[0]?.items;
    const base = group || items;
    const last = base.findLastIndex((item) => item.canvas);
    const field = base.slice(0, last + 1);
    if (field.filter((item) => item.canvas).length > 1 && field.every((item) =>
        item.canvas || item.decoration || (item.parts && item.fill?.shot && !item.text && !item.line))) {
      const layers = field.flatMap((item) => item.canvas ?? (item.decoration
        ? [item.decoration, ...item.decoration.querySelectorAll("*")] : item.parts));
      const alt = [...new Set(field.map((item) => item.alt).filter(Boolean))].join("; ");
      const image = shot([slide, ...layers], r, { bare: true, solid: true });
      base.splice(0, field.length);
      if (group && !group.length) items.shift();
      if (alt) items.unshift({ kind: "picture", ...r, image, alt });
      else background = image;
      note(slide, "Overlapping canvases on the paper", "The painted field is one picture; text and photos stay separate");
    }
    // A plain full-slide panel or picture at the very back is the background, where it cannot be dragged by accident.
    const first = items[0];
    // A named full-bleed illustration must remain selectable (including
    // its alternative text), but needn't carry a whole alpha plane of paper.
    if (first?.alt && first.image?.shot && !first.turn && inside(r, first, 0.5) && inside(first, r, 0.5) &&
        first.parts?.every((el) => el.ownerSVGElement))
      first.image = shot([slide, ...first.parts], r, { bare: true, solid: true });
    if (first && inside(r, first, 0.5) && !first.alt && !first.text && !first.turn) {
      // One that leaves some of the slide's own color to see stays a picture on top of it.
      if (first.parts && (!first.image?.url || (inside(first, r, 0.5) && !first.crop && first.alpha === 1 && first.preset === "rect" && !seeThrough(sourceOf.get(first.image))))) {
        background =
          first.image?.url && !first.crop && first.alpha === 1
            ? first.image
            : shot([slide, ...first.parts], r, { bare: true, solid: true });
        items.shift();
      } else if (
        first.kind === "shape" &&
        first.preset === "rect" &&
        !first.line &&
        (first.fill?.a === 1 || first.fill?.stops?.every((stop) => stop.a === 1))
      ) {
        background = first.fill;
        items.shift();
      }
    }
    items = attach(items);
    for (const [el, why] of auditIssues)
      if (!replaced(el)) note(el, why, "Not reproduced exactly; check the editable text and its surroundings");
    if (buriedText(items)) return { error: "editable_text_behind_opaque_shape" };
    const strip = (item) => {
      delete item.parts;
      delete item.canvas;
      delete item.decoration;
      item.items?.forEach(strip);
    };
    items.forEach(strip);
    // PowerPoint spreads a gradient over all of the line its words stand on, with the room that is left before the line,
    // and starts it again on the next.
    for (const p of ramped) for (const run of p.runs) if (run.color.ramp) {
      const { native, whole, part, first } = run.color.ramp;
      const lead = p.left + ((first && p.indent) || 0);
      run.color = stretch(native, whole, { ...part, x: part.x - (p.rtl ? 0 : lead), w: part.w + lead });
    }
    const speech = document.createElement("div");
    for (const aside of slide.querySelectorAll("aside.notes[hidden]")) speech.append(aside.cloneNode(true), "\n");
    // Hidden notes have no innerText layout. Keep inline emphasis within its cue.
    for (const block of speech.querySelectorAll("p,div,li,br")) {
      block.before("\n");
      block.after("\n");
    }
    return {
      // biome-ignore lint/performance/useDomNodeTextContent: the title must reflect visible breaks and omit hidden runs.
      title: heading?.innerText.trim().replace(/\s+/g, " ") || slide.dataset.title || document.title,
      titled: items.some(holdsTitle),
      visible: visible(),
      lang: slide.closest("[lang]")?.lang || "en",
      background,
      items: [...frame, ...items],
      shots,
      notes,
      speech: speech.textContent.split("\n").map((text) => text.trim().replace(/\s+/g, " ")).filter(Boolean),
    };
  };
  // The fonts asked for on slide i, element by element, to hold against what Chrome says it used.
  globalThis.typedFonts = () =>
    [...document.querySelectorAll(".slide.active[data-ds-pptx-type], .slide.active [data-ds-pptx-type]")].map((el) => {
      const words = [...el.childNodes].filter((n) => n.nodeType === 3).map((n) => painted.get(n)?.text ?? n.data).join("");
      const deeper = [...el.children].some((child) => child.textContent.trim());
      return {
        chars: words.trim() ? words : (painted.get(el)?.marker?.text ?? ""),
        font: styles.get(el).run.font,
        number: painted.get(el)?.marker?.auto ? painted.get(el).marker.text.trim() : "",
        text: describe(el),
        mixed: words.trim() && deeper,
        markOnly: !words.trim() && deeper,
        blank: el.matches("td,th") && !el.textContent.trim(),
      };
    });
  // These characters in this font and nothing else, for Chrome to say which typeface draws them.
  globalThis.sample = (font, words) => {
    const el = document.querySelector("ds-pptx-sample") ?? document.body.appendChild(document.createElement("ds-pptx-sample"));
    el.textContent = words;
    // Chrome picks a typeface for Chinese characters by the language, which "all" would reset.
    const look = { all: "initial", "-webkit-locale": font.language ? JSON.stringify(font.language) : "auto", position: "fixed",
      "font-family": font.families, "font-weight": font.weight, "font-style": font.italic ? "italic" : "normal",
      "font-stretch": `${font.width}%` };
    for (const [name, value] of Object.entries(look)) el.style.setProperty(name, value, "important");
    el.getBoundingClientRect(); // Chrome names no typeface for text it hasn't laid out
  };
  const plainStyle = (s) =>
    Object.fromEntries(
      [
        ...["Top", "Right", "Bottom", "Left"].flatMap((side) =>
          ["Style", "Width", "Color"].map((part) => `border${side}${part}`),
        ),
        "boxShadow",
        "borderTopLeftRadius",
        "borderTopRightRadius",
        "borderBottomRightRadius",
        "borderBottomLeftRadius",
      ].map((name) => [name, s[name]]),
    );

  // Keep the URL relative to the sheet that declared the face.
  globalThis.readFonts = () => {
    const faces = [];
    const rules = [...document.styleSheets].flatMap((sheet) => {
      try {
        return [...sheet.cssRules];
      } catch {
        return [];
      }
    });
    const expand = (rule) => rule.cssRules ? [...rule.cssRules].flatMap(expand) : [rule];
    for (const rule of rules.flatMap(expand)) {
      if (!(rule instanceof CSSFontFaceRule)) continue;
      const get = (name) => rule.style.getPropertyValue(name).trim();
      const url = /url\(["']?(.*?)["']?\)/s.exec(get("src"))?.[1];
      if (!url) continue;
      const weight = (get("font-weight") || "400")
        .replace("normal", "400")
        .replace("bold", "700")
        .split(/\s+/)
        .map(Number);
      const face = {
        family: get("font-family").replace(/^["']|["']$/g, ""),
        weight: [weight[0], weight.at(-1)],
        italic: /italic|oblique/.test(get("font-style")),
        range: get("unicode-range"),
      };
      faces.push({ ...face, url: new URL(url, rule.parentStyleSheet.href ?? document.baseURI).href });
    }
    return faces;
  };
})();
