/* bed.js: plants a bed. Every <canvas data-crop> is filled with loose things seen from above, whole ones only, so an
   edge is always an edge of flowers. The bed is the canvas's CSS box: set left, top, width and height to scale and it
   is painted to that size. data-crop    red orange yellow pink magenta white night | cut | bulbs | prints (where bulbs lay) | grass | petals
   data-tint    any CSS colour, for white flowers and for petals          data-bare  loose heads: no leaves under them
   data-size    width of one thing in px (default 20)      data-gap   distance between plants, in sizes (default .76)
   data-count   plant exactly this many                    data-seed  another arrangement
   data-shape   an SVG path in the canvas's own px, for a bed that isn't a rectangle      data-shadow  length in sizes */
(() => {
  const DIR = new URL("images/", document.currentScript.src).href, SUN = [0.79, 0.62], sheets = {};
  const load = (name) => (sheets[name] ??= new Promise((ok, no) => {
    const i = new Image(); i.onload = () => ok(i); i.onerror = no; i.src = `${DIR}${name}.webp`; }));
  const dice = (n) => () => { n = (n + 0x6d2b79f5) | 0; let t = Math.imul(n ^ (n >>> 15), 1 | n);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  const tinted = (sheet, tint) => { if (!tint) return sheet; // a white sheet takes any colour
    const t = document.createElement("canvas"), g = t.getContext("2d"); t.width = sheet.width; t.height = sheet.height; g.drawImage(sheet, 0, 0);
    g.globalCompositeOperation = "multiply"; g.fillStyle = tint; g.fillRect(0, 0, t.width, t.height); g.globalCompositeOperation = "destination-in"; g.drawImage(sheet, 0, 0); return t; };
  const SPAN = { cut: 5.6, leaves: 5.6, bulbs: 2.75, grass: 4.4, petals: 2.2 }, WIDE = { cut: 2, leaves: 2, bulbs: 2, grass: 2, petals: 1.5 };
  async function plant(c) {
    c.style.position = "absolute";
    c.style.maxWidth = c.style.maxHeight = "none";
    const d = c.dataset, kind = d.crop, loose = kind === "petals", flower = !(kind in SPAN) && !loose && kind !== "prints";
    const size = +(d.size ?? 20), gap = size * +(d.gap ?? (kind === "bulbs" ? 0.72 : kind === "prints" ? 0.95 : loose ? 1.6 : 0.76)), k = 2;
    const W = c.offsetWidth, H = c.offsetHeight, M = Math.ceil(size * 1.8), R = dice(+(d.seed ?? 1) * 7919 + W * 31 + H);
    const prints = kind === "prints", art = prints ? null : tinted(await load(loose ? "petals" : kind), d.tint), under = (flower && !("bare" in d)) || kind === "cut" ? await load("leaves") : null;
    const cv = document.createElement("canvas"), g = cv.getContext("2d");
    cv.width = (W + 2 * M) * k; cv.height = (H + 2 * M) * k; g.scale(k, k); g.translate(M, M); g.imageSmoothingQuality = "high";
    const shape = d.shape && new Path2D(d.shape), test = document.createElement("canvas").getContext("2d");
    const half = size * (flower ? 0.36 : kind === "bulbs" || prints ? 0.42 : 0.3), spots = [];
    const inside = (x, y) => (shape ? test.isPointInPath(shape, x, y) : x > half && x < W - half && y > half && y < H - half);
    if (d.count) { // exact number: best of several throws keeps them apart
      while (spots.length < +d.count) { let best, far = -1;
        for (let n = 0, m = 0; n < 12 && m < 4000; m++) { const x = R() * W, y = R() * H; if (!inside(x, y)) continue; n++;
          let near = 1e9; for (const s of spots) near = Math.min(near, (s[0] - x) ** 2 + (s[1] - y) ** 2);
          if (near > far) { far = near; best = [x, y]; } }
        if (!best) break; spots.push(best); }
    } else { // rows with a loose hand; the outer rows stand on the edge
      const rows = Math.max(1, Math.round((H - 2 * half) / gap) + 1), step = rows > 1 ? (H - 2 * half) / (rows - 1) : 0;
      for (let r = 0; r < rows; r++) for (let x = half + R() * gap * 0.9; x < W - half * 0.6; x += gap * (0.72 + R() * 0.56)) {
        const y = (rows > 1 ? half + r * step : H / 2) + (R() - 0.5) * gap * 0.62;
        if (shape ? inside(x, y) : true) if (!loose || R() < 0.7) spots.push([x, Math.min(H - half * 0.8, Math.max(half * 0.8, y))]); }
    }
    const put = (sheet, name, x, y, w, turn) => { // w: width of the thing itself
      const cell = sheet.height, n = sheet.width / cell, i = Math.floor(R() * n), s = (w * (SPAN[name] ?? 2.8)) / (WIDE[name] ?? 1.75);
      g.drawImage(sheet, i * cell, 0, cell, cell, x - s / 2, y - s / 2, s, s); };
    const len = size * +(d.shadow ?? (kind === "grass" ? 0.7 : loose ? 0.15 : kind === "bulbs" ? 0.35 : "bare" in d ? 0.3 : 1.1)), blob = (x, y, r, a) => {
      g.fillStyle = `rgba(14,9,12,${a})`; g.beginPath(); g.arc(x, y, r, 0, 7); g.fill(); };
    if (prints) for (const [x, y] of spots) { // a hollow: the wall nearest the sun is in shade, the far wall catches the light
      const r = size * (0.37 + R() * 0.09), a = R() * 3.1, u = SUN[0] * r, v = SUN[1] * r, t = g.createLinearGradient(x - u, y - v, x + u, y + v);
      t.addColorStop(0, "rgba(58,40,28,.78)"); t.addColorStop(0.45, "rgba(98,76,58,.5)"); t.addColorStop(0.8, "rgba(150,128,106,.3)"); t.addColorStop(1, "rgba(255,248,236,.6)");
      g.fillStyle = t; g.beginPath(); g.ellipse(x, y, r * 1.16, r * 0.9, a, 0, 7); g.fill(); }
    // the shadow of the whole bed, one tone however many plants overlap
    const sh = document.createElement("canvas"), q = sh.getContext("2d"); sh.width = cv.width; sh.height = cv.height; q.scale(k, k); q.translate(M, M);
    q.lineCap = "round"; q.strokeStyle = "#0e090c"; q.lineWidth = size * (kind === "bulbs" ? 0.86 : loose ? 0.4 : 0.6);
    if (!prints) { q.beginPath(); for (const [x, y] of spots) { q.moveTo(x, y); q.lineTo(x + SUN[0] * len, y + SUN[1] * len); } q.stroke(); }
    g.save(); g.setTransform(1, 0, 0, 1, 0, 0); g.globalAlpha = 0.62; g.drawImage(sh, 0, 0); g.restore(); sh.width = sh.height = 0; // free it now: iPhones cap canvas memory
    const mix = prints ? [] : spots.map((s) => [R(), s]).sort((a, b) => a[0] - b[0]).map((s) => s[1]);
    if (under) { for (const [x, y] of mix) blob(x, y, size * 0.55, 0.5); for (const [x, y] of mix) put(under, "leaves", x, y, size * 0.92);
      if (flower && under) for (const [x, y] of mix) blob(x, y, size * 0.5, 0.18); }
    for (const [x, y] of mix) { const w = size * (0.95 + R() * 0.28);
      if (flower || kind === "bulbs") blob(x + SUN[0] * size * 0.13, y + SUN[1] * size * 0.13, w * 0.44, kind === "bulbs" ? 0.34 : 0.26);
      put(art, loose ? "petals" : kind, x, y, w * (kind === "cut" ? 0.92 : 1)); }
    // hand the picture over: the visible canvas is the bed plus a margin for what hangs over its edge
    c.width = cv.width; c.height = cv.height;
    c.style.width = `${W + 2 * M}px`; c.style.height = `${H + 2 * M}px`; c.style.margin = `${-M}px 0 0 ${-M}px`;
    c.getContext("2d").drawImage(cv, 0, 0); cv.width = cv.height = 0; c.dataset.bleed = ""; c.setAttribute("role", "img"); if (!c.ariaLabel) c.setAttribute("aria-hidden", "true");
  }
  const go = () => Promise.all([...document.querySelectorAll("canvas[data-crop]")].map(plant)).then(() => (document.documentElement.dataset.planted = "1"));
  document.readyState === "loading" ? addEventListener("DOMContentLoaded", go) : go();
})();
