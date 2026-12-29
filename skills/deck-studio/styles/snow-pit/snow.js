/* Snow drawn from numbers, always seen against the light: hard snow is dark, loose snow is light, and the weak layer lets the sun in.
   Everything here is plain SVG over four tiles in images/: face, shade, field and hoar. The same numbers always draw the same snow. */
const Snow = (() => {
  const NS = "http://www.w3.org/2000/svg", TW = 1280, TH = 800;
  let ids = 0;
  const el = (parent, tag, at = {}) => { const n = document.createElementNS(NS, tag); for (const k in at) n.setAttribute(k, at[k]); parent.append(n); return n; };
  const dice = seed => { let a = (seed * 2654435761) >>> 0; return () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; };
  const f = n => n.toFixed(1);

  /* A cut edge from a to b: a nearly straight saw line, a grainy tooth, and here and there a bite where it crumbled. */
  function edge([x0, y0], [x1, y1], { seed = 1, tooth = 1.6, bite = 7, every = 120, swell = 0 } = {}) {
    const r = dice(seed), L = Math.hypot(x1 - x0, y1 - y0), ux = (x1 - x0) / L, uy = (y1 - y0) / L, pts = [];
    const ph = [r() * 6.3, r() * 6.3, r() * 6.3]; let s = 0, next = r() * every, b = null;
    while (s < L) {
      let d = tooth * (r() - .5) * 2;
      if (swell) d += swell * (Math.sin(s / 310 + ph[0]) * .6 + Math.sin(s / 137 + ph[1]) * .28 + Math.sin(s / 61 + ph[2]) * .12);
      if (!b && s > next) b = { a: s, w: 10 + r() * 34, h: bite * (.35 + r()), k: .2 + r() * .6 };
      if (b) { const q = (s - b.a) / b.w; if (q >= 1) { b = null; next = s + every * (.25 + 1.5 * r()); } else d += b.h * (q < b.k ? q / b.k : (1 - q) / (1 - b.k)) * (.75 + .5 * r()); }
      pts.push([x0 + ux * s - uy * d, y0 + uy * s + ux * d]); s += 3 + r() * 5;
    }
    pts.push([x1, y1]); return pts;
  }
  const path = pts => "M" + pts.map(p => f(p[0]) + " " + f(p[1])).join("L") + "Z";

  function fade(svg, x1, y1, x2, y2, stops) {
    const id = "sg" + ++ids, g = el(svg, "linearGradient", { id, gradientUnits: "userSpaceOnUse", x1, y1, x2, y2 });
    stops.forEach(([o, c, a]) => el(g, "stop", { offset: o, "stop-color": c, "stop-opacity": a })); return `url(#${id})`;
  }
  const LIGHT = [[0, "#fff", 1], [.05, "#f2faff", .9], [.14, "#cdeaff", .72], [.30, "#8fd0fb", .46], [.55, "#55aef2", .2], [1, "#3f97e6", 0]];

  /* One body of snow. outline: points; hard: 0 loose .. 1 knife; lit: [["top"|"bottom"|"left"|"right", reach px, strength]] where light leaks in.
     air: false inside the pit, deep blue, for white words; true in the open, pale blue, for dark words. */
  function body(svg, outline, { hard = .5, seed = 1, lit = [], air = false } = {}) {
    const xs = outline.map(p => p[0]), ys = outline.map(p => p[1]), x = Math.min(...xs), y = Math.min(...ys), w = Math.max(...xs) - x, h = Math.max(...ys) - y;
    const id = "sc" + ++ids, r = dice(seed * 7 + 3); el(el(svg, "clipPath", { id }), "path", { d: path(outline) });
    const g = el(svg, "g", { "clip-path": `url(#${id})` }), ox = r() * TW, oy = r() * TH;
    for (let ty = y - oy; ty < y + h; ty += TH) for (let tx = x - ox; tx < x + w; tx += TW)
      if (tx + TW > x && ty + TH > y) el(g, "image", { href: air ? "images/shade.jpg" : "images/face.jpg", x: f(tx), y: f(ty), width: TW + 4, height: TH + 4, preserveAspectRatio: "none" });
    const t = hard - .5; if (air) el(g, "rect", { x, y, width: w, height: h, fill: "#2f7cc4", opacity: hard * .30 }); else el(g, "rect", { x, y, width: w, height: h, fill: t > 0 ? "#041a40" : "#bfe2fb", opacity: Math.abs(t) * (t > 0 ? 1.15 : 1.5) });
    for (const [side, reach, a = 1] of lit) {
      const s = LIGHT.map(([o, c, k]) => [o, c, k * a]), v = side === "top" || side === "bottom";
    const at = { top: [x, y, w, reach], bottom: [x, y + h - reach, w, reach], left: [x, y, reach, h], right: [x + w - reach, y, reach, h] }[side];
      const line = { top: [0, y, 0, y + reach], bottom: [0, y + h, 0, y + h - reach], left: [x, 0, x + reach, 0], right: [x + w, 0, x + w - reach, 0] }[side];
      el(g, "rect", { x: at[0], y: at[1], width: at[2], height: at[3], fill: fade(svg, ...line, s) });
    }
    return g;
  }

  /* The weak layer: light, with the cups of depth hoar standing in it. */
  function hoar(svg, x, y, w, h, { seed = 1, outline } = {}) {
    const id = "sh" + ++ids, r = dice(seed), k = Math.max(1, h / 104); el(el(svg, "clipPath", { id }), "path", { d: outline ? path(outline) : `M${x} ${y}h${w}v${h}h${-w}Z` });
    const g = el(svg, "g", { "clip-path": `url(#${id})` }); el(g, "rect", { x, y, width: w, height: h, fill: "#fff" });
    el(g, "image", { href: "images/hoar.jpg", x: f(x - r() * Math.max(0, 1920 * k - w)), y: f(y - (120 * k - h) / 2), width: 1920 * k, height: 120 * k }); return g;
  }

  /* Loose grains along a ledge, heaped where they fell. */
  function crumbs(svg, x0, x1, y, { n = 40, size = 5, seed = 1, fill = ["#fff", "#dcecfb", "#a9cdf2"] } = {}) {
    const r = dice(seed * 13 + 5), heaps = Array.from({ length: 6 }, () => [x0 + r() * (x1 - x0), .35 + r()]);
    for (let i = 0; i < n; i++) {
      const s = size * (.35 + r() * r() * 1.3), loose = r() < .16, hp = heaps[i % 6], u = r() + r() - 1, x = loose ? x0 + r() * (x1 - x0) : hp[0] + u * 70 * hp[1], up = loose ? 0 : r() * (1 - Math.abs(u)) * size * 4.4 * hp[1], t = r() * 6.3, m = 5 + (r() * 2 | 0);
      if (x < x0 || x > x1) continue;
      const p = Array.from({ length: m }, (_, q) => [x + s * Math.cos(t + q * 6.283 / m) * (.75 + .4 * r()), y - up - s * .55 + s * Math.sin(t + q * 6.283 / m) * (.6 + .4 * r())]);
      el(svg, "path", { d: path(p), fill: fill[r() * fill.length | 0] });
    }
  }

  /* A wall seen from inside the light pit. layers: [height px, hard 0..1], top to bottom; hard = null is the weak layer. */
  function wall(svg, layers, { top = 200, left = 0, right = 1920, seed = 1, sky = 210, glow = 170 } = {}) {
    let y = top; const cut = [top], weak = i => layers[i] && layers[i][1] === null;
    layers.forEach(([h], i) => cut.push(y = i < layers.length - 1 ? y + h : Math.max(y + h, 1130)));      // the wall never ends on the slide
    const line = cut.map((c, i) => { const w = weak(i) || weak(i - 1); return edge([left, c], [right, c], { seed: seed * 31 + i, tooth: w ? 1.8 : 1.1, bite: w ? 9 : i ? 1.5 : 4, every: w ? 60 : 200, swell: i === 0 ? 8 : w ? 3 : 13 }); });
    const between = (a, b) => [...a, ...b.slice().reverse()], shift = (l, d) => l.map(([a, b]) => [a, b + d]);
    layers.forEach(([h, hard], i) => { if (hard === null) hoar(svg, left, cut[i] - 16, right - left, h + 32, { seed: seed + i }); });
    layers.forEach(([h, hard], i) => {
      if (hard === null) return;
      body(svg, between(line[i], line[i + 1]), { hard, seed: seed * 17 + i });
      const r = dice(seed * 101 + i);                                      // the thin crusts inside a layer
      for (let k = Math.floor(h / 34); k-- > 0;) {
        const q = .12 + .76 * r(), a = left + r() * (right - left) * .7, l = 300 + r() * 1100, pts = line[i].map(([px, py], j) => [px, py + (line[i + 1][Math.min(j, line[i + 1].length - 1)][1] - py) * q]).filter(p => p[0] > a && p[0] < a + l);
        if (pts.length > 4) el(svg, "path", { d: path(pts).slice(0, -1), fill: "none", stroke: "#04204a", "stroke-width": f(.8 + r() * 2.2), opacity: f(.14 + .26 * r()) });
      }
    });
    // the light does not stop at a boundary: it runs on into whatever lies next to it
    const leak = (l, d, k) => { const ys = l.map(p => p[1]), a = d > 0 ? Math.min(...ys) : Math.max(...ys); el(svg, "path", { d: path(between(l, shift(l, d))), fill: fade(svg, 0, a, 0, a + d, LIGHT.map(([o, c, s]) => [o, c, s * k])) }); };
    leak(line[0], sky, .95);
    layers.forEach(([, hard], i) => { if (hard === null) { leak(line[i], -glow, 1); leak(line[i + 1], glow * .8, 1); crumbs(svg, left, right, cut[i + 1] + 9, { n: 240, size: 3.6, seed: seed + i, fill: ["#fff", "#f2faff", "#d8eeff"] }); } });
  }
  /* The snow surface in low sun, over any outline. calm: 0 all its ripples .. 1 blank white, for text; shade: how deep it lies in shadow. */
  function field(svg, outline, { calm = 0, shade = 0, dark = "#1c5fa8", seed = 1, scale = 1.5 } = {}) {
    const xs = outline.map(p => p[0]), ys = outline.map(p => p[1]), x = Math.min(...xs), y = Math.min(...ys), w = Math.max(...xs) - x, h = Math.max(...ys) - y, r = dice(seed * 5 + 1);
    const id = "sf" + ++ids, W = TW * scale, H = TH * scale, ox = r() * W, oy = r() * H; el(el(svg, "clipPath", { id }), "path", { d: path(outline) });
    const g = el(svg, "g", { "clip-path": `url(#${id})` });
    for (let ty = y - oy; ty < y + h; ty += H) for (let tx = x - ox; tx < x + w; tx += W)
      if (tx + W > x && ty + H > y) el(g, "image", { href: "images/field.jpg", x: f(tx), y: f(ty), width: W + 4, height: H + 4, preserveAspectRatio: "none" });
    if (calm) el(g, "rect", { x, y, width: w, height: h, fill: "#f9fcff", opacity: calm });
    if (shade) el(g, "rect", { x, y, width: w, height: h, fill: dark, opacity: shade });
    return g;
  }
  const box = (x, y, w, h, o = {}) => {                                  // a sawn block; its corners have broken off a little
    const pts = [[x, y, x + w, y], [x + w, y, x + w, y + h], [x + w, y + h, x, y + h], [x, y + h, x, y]].flatMap((l, i) => edge([l[0], l[1]], [l[2], l[3]], { ...o, seed: o.seed + 1 + i })), r = dice(o.seed + 77);
    const R = [0, 1, 2, 3].map(() => Math.min(24, Math.min(w, h) * (.06 + .16 * r()) + 4));
    return pts.map(([a, b]) => { const right = a > x + w / 2, low = b > y + h / 2, q = R[(right ? 1 : 0) + (low ? 2 : 0)], cx = right ? x + w - q : x + q, cy = low ? y + h - q : y + q, dx = a - cx, dy = b - cy;
      if ((right ? dx : -dx) <= 0 || (low ? dy : -dy) <= 0) return [a, b]; const d = Math.hypot(dx, dy); return d > q ? [cx + dx * q / d + (r() - .5) * 2, cy + dy * q / d + (r() - .5) * 2] : [a, b]; });
  };

  /* Blocks standing on one another with the sun straight behind the weak layer. layers: [depth, share 0..100], top to bottom; the smallest share is the weak one.
     k: px per unit of depth, full: px at 100. */
  function stack(svg, layers, { cx = 960, top = 200, k = 3.4, full = 1000, ground = 940, seed = 1 } = {}) {
    const low = Math.min(...layers.map(l => l[1])), W = l => l[1] / 100 * full, at = i => top + layers.slice(0, i).reduce((s, l) => s + l[0] * k, 0), n = layers.findIndex(l => l[1] === low);
    const base = at(layers.length), sy = at(n) + layers[n][0] * k / 2, last = W(layers[layers.length - 1]);
    const glow = (rx, ry, stops) => { const g = el(svg, "radialGradient", { id: "sg" + ++ids }); stops.forEach(([o, c, a]) => el(g, "stop", { offset: o, "stop-color": c, "stop-opacity": a })); el(svg, "ellipse", { cx, cy: sy, rx, ry, fill: `url(#${g.id})` }); };
    glow(1150, 760, [[0, "#fff", 1], [.12, "#fff6dc", 1], [.34, "#ffeccb", .75], [.7, "#fff3df", .25], [1, "#fff", 0]]);
    field(svg, [[0, ground + 4], [500, ground - 4], [1920, ground], [1920, 1080], [0, 1080]], { seed: seed + 1, calm: .15 });
    for (const q of [0, 12, 26, 44]) el(svg, "path", { d: path([...edge([cx - last / 2 + q * .3, base - 6], [cx + last / 2 - q * .3, base - 6], { seed }), ...edge([cx + last / 2 - q * .3, base - 6], [cx + last * .60 - q, 1090], { seed: seed + 1, bite: 10 }), ...edge([cx - last * .60 + q, 1090], [cx - last / 2 + q * .3, base - 6], { seed: seed + 2, bite: 10 })]), fill: fade(svg, 0, base, 0, 1090, [[0, "#2f76bd", .34], [1, "#5b9ad6", .12]]) });
    layers.forEach((l, i) => {
      if (i === n) return;
      const h = l[0] * k, w = W(l), x = cx - w / 2 + (i % 2 ? 7 : -7) * (1 + i % 3), y = at(i), up = layers[i - 1], dn = layers[i + 1], lit = [["left", 58, 1], ["right", 58, 1], ["top", i === n + 1 ? 90 : 40, 1], ["bottom", 22, .45]];
      if (dn && dn[1] === low) lit.push(["bottom", 90, 1]);
      body(svg, box(x, y, w, h, { seed: seed + i * 9, tooth: .9, bite: 9, every: 150 }), { hard: .5 + l[1] / 130, air: true, seed: seed + i * 3, lit });
    });
    // the sun comes through the gap and flares over whatever is in its way; only the crumb stands dark against it
    const w = W(layers[n]), h = layers[n][0] * k, x = cx - w / 2, y = at(n), near = Math.min(...[layers[n - 1], layers[n + 1]].filter(Boolean).map(W)) * .5;
    glow(near, Math.min(110, h * 5), [[0, "#fffef6", 1], [.2, "#fffae8", .92], [.42, "#fff2d3", .5], [1, "#ffe9bd", 0]]);
    el(svg, "path", { d: `M${cx - near} ${y + h / 2}Q${cx} ${y - h * .1} ${cx + near} ${y + h / 2}Q${cx} ${y + h * 1.1} ${cx - near} ${y + h / 2}Z`, fill: fade(svg, cx - near, 0, cx + near, 0, [[0, "#fffef8", 0], [.3, "#fffef8", .9], [.7, "#fffef8", .9], [1, "#fffef8", 0]]) });
    body(svg, box(x, y - 5, w, h + 10, { seed: seed + n * 9, tooth: 2.2, bite: 5, every: 22 }), { hard: .95, seed: seed + n });
    crumbs(svg, x - 34, x + w + 40, y + h + 1, { n: 22, size: 3.6, seed: seed + 3, fill: ["#0f3a72", "#1d5597"] });
  }

  /* The shadow of a hill on the field: from (x0, 0) down to (x1, 1080), everything to its right; its border is soft, as the sun is wide. */
  function shadow(svg, _, { x0 = 1240, x1 = 640, seed = 1 } = {}) {
    const l = edge([x0, -10], [x1, 1090], { seed, tooth: .6, bite: 0, swell: 26 }), to = d => [...l.map(([x, y]) => [x + d, y]), [1930, 1090], [1930, -10]];
    field(svg, to(26), { seed });
    // One mask of opaque steps: many faint layers would add up their rounding to a dark ridge wherever a browser draws without a graphics card.
    const id = "sm" + ++ids, m = el(svg, "mask", { id, maskUnits: "userSpaceOnUse", x: 0, y: 0, width: 1920, height: 1080 });
    const step = (d, dark) => { const v = Math.round(255 * dark); el(m, "path", { d: path(to(d)), fill: `rgb(${v},${v},${v})` }); };
    for (let d = -59, clear = 1; d < 26; d += 3) step(d, 1 - (clear *= d > -10 ? .938 : .97));
    step(26, .76);
    el(svg, "rect", { width: 1920, height: 1080, fill: "#0e4387", mask: `url(#${id})` });
  }

  /* A slope cut open, at its true angle. Along the slope: s from the point (x, y) of the surface, downhill; t: depth, square to it. */
  function slope(svg, _, { x = 560, y = 0, angle = 38, slab = 170, weak = 26, crack = 420, slip = 46, dial = 0, seed = 1 } = {}) {
    const g = el(svg, "g", { transform: `translate(${x} ${y}) rotate(${angle})` }), a = -1100, b = 2300;
    el(g, "rect", { x: a, y: 4, width: b - a, height: slab + weak + 20, fill: "#fdfeff" });
    hoar(g, a + 200, slab - 6, 1920, weak + 12, { seed }); hoar(g, a + 2000, slab - 6, 1400, weak + 12, { seed: seed + 1 });
    const o = { tooth: 1.6, bite: 6, every: 110 };
    body(g, [...edge([a, slab + weak], [b, slab + weak], { ...o, seed: seed + 5 }), [b, 1900], [a, 1900]], { hard: .86, seed: seed + 6, lit: [["top", 130, 1]] });
    const part = (s0, s1, n) => body(g, [...edge([s0, 0], [s1, 0], { ...o, seed: n, swell: 3 }), ...edge([s1, 0], [s1 - 10, slab], { ...o, seed: n + 1, every: 40 }), ...edge([s1 - 10, slab], [s0 - 10, slab], { ...o, seed: n + 2 }), ...edge([s0 - 10, slab], [s0, 0], { ...o, seed: n + 3, every: 40 })],
      { hard: .74, seed: n, lit: [["top", 44, 1], ["bottom", 74, 1]] });
    part(a, crack, seed + 20); part(crack + slip, b, seed + 30);
    [[a, crack - 62, 62, "right"], [0, crack + slip - 10, 62, "left"]].forEach(([, s, w, side]) => el(g, "rect", { x: s, y: 6, width: w, height: slab - 8, fill: fade(g, side === "right" ? s + w : s, 0, side === "right" ? s : s + w, 0, LIGHT) }));
    if (dial) { const q = angle * Math.PI / 180, d = slab + weak, R = 300, c = Math.cos(q), n = Math.sin(q);        // the angle, measured from level
      el(g, "path", { d: `M${f(dial - c * (R + 40))} ${f(d + n * (R + 40))}L${dial} ${d}M${f(dial - R)} ${d + 3}A${R} ${R} 0 0 0 ${f(dial - c * R)} ${f(d + n * R)}`, fill: "none", stroke: "#fff", "stroke-width": 3 }); }
    crumbs(g, crack - 4, crack + slip + 8, slab + 2, { n: 40, size: 7, seed, fill: ["#8cc3ee", "#5fa5e0", "#cfe8fb"] });
  }

  /* Snow stakes on a weak layer: the snow lies as deep at each stake as its number. layers: [[value], ...]; k: px per unit; band: units per painted band. */
  function stakes(svg, layers, { x0 = 180, x1 = 1740, base = 880, k = 3.6, band = 10, tall, weak = 26, seed = 1 } = {}) {
    tall ??= (Math.floor(Math.max(...layers.map(l => l[0])) / band) + 2) * band;          // all stakes are equally long; the snow buries them
    const n = layers.length, X = i => x0 + (x1 - x0) * i / (n - 1), Y = i => base - layers[i][0] * k, r = dice(seed), pts = [];
    for (let x = -20; x <= 1940; x += 6) {
      const q = Math.max(0, Math.min(n - 1, (x - x0) / (x1 - x0) * (n - 1))), i = Math.min(n - 2, q | 0), u = q - i, e = u * u * (3 - 2 * u);
      let y = Y(i) + (Y(i + 1) - Y(i)) * (.45 * u + .55 * e); const d = Math.min(...layers.map((_, j) => Math.abs(X(j) - x)));
      pts.push([x, Math.min(base, y + (y < base - 20 ? 9 * Math.exp(-((d / 26) ** 2)) - 5 * Math.exp(-(((d - 58) / 26) ** 2)) : 0) + (r() - .5) * 2.2)]);
    }
    hoar(svg, 0, base - 4, 1920, weak + 8, { seed });
    body(svg, [...pts, [1940, base], ...edge([1940, base], [-20, base], { seed: seed + 1, bite: 5, every: 70 })], { hard: .95, air: true, seed: seed + 2, lit: [["bottom", 110, 1]] });
    const top = pts.map(([x, y]) => [x, y]), under = d => top.map(([x, y]) => [x, Math.min(base - 1, y + d)]).reverse();
    for (let d = 3; d < 84; d += d < 12 ? 2 : 5) el(svg, "path", { d: path([...top, ...under(d)]), fill: d < 24 ? "#fff" : "#e2f3ff", opacity: d < 6 ? .55 : .1 });
    body(svg, [...edge([-20, base + weak], [1940, base + weak], { seed: seed + 4, bite: 5, every: 70 }), [1940, 1100], [-20, 1100]], { hard: 1.25, air: true, seed: seed + 5, lit: [["top", 60, 1]] });
    const stake = (x, from, to, opacity) => {                            // white with black bands; every band is the same number of units
      const g = el(svg, "g", { opacity }), bar = (a, b, fill) => el(g, "rect", { x: x - 9, y: base - b * k, width: 18, height: (b - a) * k, fill });
      bar(from, to, "#fff");
      for (let b = 0; b < to; b += 2 * band) if (b + band > from) bar(Math.max(b, from), Math.min(b + band, to), b % (10 * band) ? "#0a2348" : "#e23a1c");
      el(g, "rect", { x: x - 9, y: base - to * k, width: 18, height: (to - from) * k, fill: "none", stroke: "#0a2348", "stroke-width": 1.5 });
    };
    layers.forEach(([v], i) => { if (v) stake(X(i), 0, v, .4); stake(X(i), v, tall, 1); });
  }

  /* The tap test: a sawn column, and thirty taps, ten each from the wrist, the elbow and the shoulder.
     layers, if given: [[depth, share %], ...] from top to bottom; they show in the sawn faces, and the smallest share is where it breaks. */
  function column(svg, layers = [], { cx = 400, w = 300, top = 380, base = 1000, at = .6, weak = 24, went = false, taps = 30, tapY = 200, seed = 1 } = {}) {
    const x = cx - w / 2;
    const thin = Math.min(...layers.map(l => l[1])), n = layers.findIndex(l => l[1] === thin), upper = layers.slice(0, Math.max(n, 0)), lower = layers.slice(n + 1), deep = a => a.reduce((s, l) => s + l[0], 0);
    if (n > 0) at = deep(upper) / (deep(upper) + deep(lower));
    const y = top + (base - top) * at, o = { tooth: .9, bite: 9, every: 170 };
    const strata = (g, set, x0, x1, y0, y1, rise, s) => {                // harder layers a little darker, a fine crust where two of them meet
      let a = y0; set.forEach(([d, share], i) => {
        const b = a + d / deep(set) * (y1 - y0), e = i < set.length - 1 ? edge([x0, b], [x1, b + rise], { seed: s + i * 5, tooth: 1.2, bite: 4, every: 70, swell: 2.5 }) : [[x0, b + 60], [x1, b + 60]];
        el(g, "path", { d: path([[x0, a - 6], [x1, a + rise - 6], ...[...e].reverse()]), fill: share > 50 ? "#1a66b4" : "#eef8ff", opacity: Math.abs(share - 50) / 50 * (share > 50 ? .3 : .6) });
        if (i < set.length - 1) { el(g, "path", { d: path(e).replace("Z", ""), fill: "none", stroke: "#1a5ca6", "stroke-width": 2.2, opacity: .5 }); el(g, "path", { d: path(e.map(([p, q]) => [p, q + 2.4])).replace("Z", ""), fill: "none", stroke: "#fff", "stroke-width": 1.8, opacity: .6 }); }
        a = b;
      });
    };
    const side = [["left", 40, 1], ["right", 16, .8]], cut = y + (went ? weak : 0), dx = 62, dy = -26;          // dx, dy: how far the column runs back
    for (let q = 0; q < 60; q += 5) el(svg, "path", { d: `M${x + q * .2} ${base - 5}H${x + w + dx - q * .4}L${x + w * 1.36 - q} 1090H${x - w * .2 + q}Z`, fill: "#020b1f", opacity: .065 });
    const prism = (parent, y0, y1, s, topLit, footLit, set) => {
      const e = { ...o, seed: s }, X1 = x + w;
      const back = body(parent, [...edge([X1 - 6, y0 + 3], [X1 + dx, y0 + dy + 1], { ...e, seed: s + 40, bite: 0 }), ...edge([X1 + dx, y0 + dy], [X1 + dx, y1 + dy], { ...e, seed: s + 41 }), ...edge([X1 + dx, y1 + dy], [X1 - 6, y1], { ...e, seed: s + 42 })], { hard: 2.1, air: true, seed: s + 5, lit: [["right", 26, 1], ["top", topLit * .6, 1], ["bottom", footLit * .6, 1]] });
      strata(back, set, X1, X1 + dx, y0, y1, dy, s + 60);
      field(parent, [...edge([x + 4, y0 + 4], [x + dx + 4, y0 + dy], { ...e, seed: s + 50 }), ...edge([x + dx + 4, y0 + dy], [X1 + dx, y0 + dy], { ...e, seed: s + 51, bite: 5 }), [X1 + dx, y0 + dy + 5], [X1 - 2, y0 + 7]], { seed: s, calm: .5 });
      const front = body(parent, box(x, y0, w, y1 - y0, e), { hard: .8, air: true, seed: s + 1, lit: [...side, ["top", topLit, 1], ["bottom", footLit, footLit > 30 ? 1 : .4]] });
      strata(front, set, x, X1, y0, y1, 0, s + 60);
    };
    const low = el(svg, "g"), up = el(svg, "g", went ? { transform: `translate(66 0) rotate(2.4 ${x + w} ${y})` } : {});
    prism(low, cut, base, seed + 9, went ? 120 : 10, 14, lower);
    if (went) hoar(low, x - 10, cut - weak - 12, w + 80, weak + 22, { seed, outline: [...edge([x + 10, cut - weak + 2], [x + w + 66, cut - weak - 12], { seed, bite: 8, every: 40 }), ...edge([x + w + 40, cut + 4], [x - 6, cut + 5], { seed: seed + 1, bite: 9, every: 36 })] });
    prism(up, top, y, seed + 30, 34, went ? 120 : 10, upper);
    if (went) { const g = el(svg, "radialGradient", { id: "sg" + ++ids }); [[0, 1], [.3, .7], [.6, .22], [1, 0]].forEach(([q, a]) => el(g, "stop", { offset: q, "stop-color": "#fffdf2", "stop-opacity": a })); el(svg, "ellipse", { cx: cx + 26, cy: y + weak / 2, rx: w * .95, ry: 96, fill: `url(#${g.id})` });
      crumbs(svg, x + w - 10, x + w + 120, base + 6, { n: 70, size: 7, seed, fill: ["#e8f5ff", "#b9dcf7", "#8dc2ee"] }); }
    for (let t = 0; t < 30; t++) { const row = t / 10 | 0, R = [7, 10, 13][row] * Math.min(1, w / 300); el(svg, "circle", { cx: f(cx - w / 2 + 15 + (t % 10) * (w - 30) / 9), cy: tapY + row * 44, r: t < taps ? R : R - 1.5, fill: t < taps ? "#ff5a26" : "none", stroke: "#ff5a26", "stroke-width": t < taps ? 0 : 2.5, opacity: t < taps ? 1 : .55 }); }
  }

  /* The profile beside a table: bars as deep as their layer and as long as their share, standing on the right-hand axis; lines fan out from each layer to its row.
     layers: [depth, share 0..100]; rows: [y of the first row, row height]. */
  function profile(svg, layers, { axis = 480, top = 200, k = 3, full = 380, row0 = 200, rowH = 90, fan = 110, right = 1860, seed = 1 } = {}) {
    const low = Math.min(...layers.map(l => l[1])), late = []; let y = top;
    layers.forEach((l, i) => {
      const y0 = y, h = l[0] * k, w = l[1] / 100 * full, weak = l[1] === low, a = row0 + i * rowH, up = layers[i - 1], dn = layers[i + 1];
      body(svg, box(axis - w, y, w + 26, h, { seed: seed + i * 7, tooth: .8, bite: 6, every: 120 }).map(([a, b]) => [Math.min(a, axis), b]), { hard: weak ? 2 : .6 + l[1] / 100, air: true, seed: seed + i, lit: weak ? [] : [["left", 44, 1], ["top", up && up[1] === low ? 70 : 30, 1], ["bottom", dn && dn[1] === low ? 70 : 16, dn && dn[1] === low ? 1 : .4]] });
      late.push(() => {
      el(svg, "path", { d: `M${axis} ${y0}L${axis + fan} ${a}H${right}V${a + rowH}H${axis + fan}L${axis} ${y0 + h}Z`, fill: weak ? "#fff" : i % 2 ? "#c6def4" : "#d6e8f8" });
      el(svg, "path", { d: `M${axis} ${y0}L${axis + fan} ${a}H${right}`, stroke: "#2c6fb4", "stroke-width": 1.6, fill: "none" });
      });
      y += h;
    });
    { const n = layers.findIndex(l => l[1] === low), sy = top + layers.slice(0, n).reduce((s, l) => s + l[0] * k, 0) + layers[n][0] * k / 2, g = el(svg, "radialGradient", { id: "sg" + ++ids });
      [[0, 1], [.25, .85], [.55, .35], [1, 0]].forEach(([o, a]) => el(g, "stop", { offset: o, "stop-color": "#fffaea", "stop-opacity": a })); el(svg, "path", { d: `M${axis - full} ${sy - 46}H${axis}V${sy + 46}H${axis - full}Z`, fill: `url(#${g.id})` });
      body(svg, box(axis - layers[n][1] / 100 * full, sy - layers[n][0] * k / 2, layers[n][1] / 100 * full, layers[n][0] * k, { seed, tooth: 1, bite: 2, every: 20 }), { hard: .95, seed }); }
    late.forEach(d => d());
    el(svg, "path", { d: `M${axis} ${y}L${axis + fan} ${row0 + layers.length * rowH}H${right}`, stroke: "#2c6fb4", "stroke-width": 1.6, fill: "none" });
    el(svg, "path", { d: `M${axis} ${top - 14}V${y + 10}`, stroke: "#0a2348", "stroke-width": 3, fill: "none" });
  }

  /* The hand test, by the hole each thing leaves, all to one scale: fist, four fingers, one finger, pencil, knife. layers: [[step 0..4], ...], one per row. */
  function dents(svg, layers, { x = 1180, y0 = 320, rowH = 100, mm = .8 } = {}) {
    const hole = (cx, cy, w, h) => { const r = Math.min(w, h) / 2; el(svg, "rect", { x: f(cx - w / 2), y: f(cy - h / 2), width: f(w), height: f(h), rx: f(r), fill: fade(svg, 0, cy - h / 2, 0, cy + h / 2, [[0, "#0d3a75", 1], [.55, "#2f78bf", 1], [1, "#8fc3ee", 1]]) });
      if (h > 6) el(svg, "path", { d: `M${f(cx - w / 2 + r)} ${f(cy + h / 2 + 1)}H${f(cx + w / 2 - r)}`, stroke: "#fff", "stroke-width": 2.4, "stroke-linecap": "round" }); };
    layers.forEach(([step], i) => { const y = y0 + i * rowH;
      if (step === 0) hole(x, y, 92 * mm, 64 * mm); if (step === 1) for (const q of [-1.5, -.5, .5, 1.5]) hole(x + q * 20.5 * mm, y + (Math.abs(q) > 1 ? 1.5 : 0), 19 * mm, 21 * mm);
      if (step === 2) hole(x, y, 19 * mm, 21 * mm); if (step === 3) hole(x, y, 8 * mm, 8 * mm); if (step === 4) hole(x, y, 27 * mm, 3 * mm); });
  }

  /* A walking bird's prints along a line of points: three toes forward, one back. */
  function tracks(svg, layers, { step = 58, size = 15, ink = "#5f9fd8", light = "#fff", seed = 1 } = {}) {
    const r = dice(seed); let left = 1, carry = 0;
    for (let i = 0; i < layers.length - 1; i++) {
      const [x0, y0] = layers[i], [x1, y1] = layers[i + 1], L = Math.hypot(x1 - x0, y1 - y0), a = Math.atan2(y1 - y0, x1 - x0);
      let s = carry; for (; s < L; s += step * (.92 + .16 * r())) {
        const x = x0 + Math.cos(a) * s - Math.sin(a) * 9 * left, y = y0 + Math.sin(a) * s + Math.cos(a) * 9 * left, d = (a * 180 / Math.PI + (r() - .5) * 14).toFixed(1); left = -left;
        const foot = `M0 0L${size} ${-size * .62}M0 0L${f(size * 1.25)} 0M0 0L${size} ${size * .62}M0 0L${-size * .75} 0`;
        for (const [dx, dy, c, w] of [[1.6, 2.2, light, 4.2], [0, 0, ink, 3.6]]) el(svg, "path", { d: foot, transform: `translate(${f(x + dx)} ${f(y + dy)}) rotate(${d})`, stroke: c, "stroke-width": w, "stroke-linecap": "round", fill: "none" });
      }
      carry = s - L;
    }
  }
  const api = { el, edge, path, fade, body, box, hoar, crumbs, field, wall, stack, slope, stakes, column, profile, dents, tracks, shadow, dice };
  // One faulty drawing is named in the console and leaves the others alone.
  api.draw = () => document.querySelectorAll("svg[data-snow]").forEach(s => {
    try { for (const d of [].concat(JSON.parse(s.dataset.snow))) api[d.draw](s, d.layers, d); }
    catch (e) { console.error(`Snow, slide "${s.closest("section")?.dataset.title}": ${e.message}`); }
  });
  return api;
})();
