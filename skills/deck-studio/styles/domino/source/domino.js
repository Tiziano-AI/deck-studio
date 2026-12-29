/* Domino floor. Lays blocks and pieces from lists written in the page. No network, no canvas, no 3D program.
   A named block is one thing. A small piece is one unit of time (here a minute). A painted arrow says which way a run falls.
   Floor: x right, y away from you, z up. A point is drawn at (x + KX*y, -KY*y - KZ*z), so names stay straight and every piece shows a side. */
(() => {
  const KX = .26, KY = .66, KZ = .76, NS = 'http://www.w3.org/2000/svg';
  const L = unit([-.36, -.64, .68]), VIEW = unit([KX * KZ, -KZ, KY]);          // to the light, to the viewer
  function unit(v) { const n = Math.hypot(...v); return v.map(c => c / n); }
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], f1 = v => (Math.round(v * 10) / 10).toString();
  const scr = p => [p[0] + KX * p[1], -KY * p[1] - KZ * p[2]], floor = (sx, sy) => [sx + KX * sy / KY, -sy / KY];
  const pts = P => P.map(p => f1(p[0]) + ',' + f1(p[1])).join(' ');
  const css = (el, n) => getComputedStyle(el).getPropertyValue(n).trim();
  const rgb = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16));
  const mix = (a, b, k) => '#' + rgb(a).map((v, i) => Math.round(v + (rgb(b)[i] - v) * k).toString(16).padStart(2, '0')).join('');
  let uid = 0;

  function hull(P) {
    P = P.map(p => p.map(v => Math.round(v * 100) / 100)).sort((a, b) => a[0] - b[0] || a[1] - b[1]);
    const half = Q => { const h = []; for (const p of Q) { while (h.length > 1) { const [a, b] = h.slice(-2); if ((b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0]) <= 0) h.pop(); else break; } h.push(p); } return h.slice(0, -1); };
    return half(P).concat(half(P.reverse()));
  }

  /* How far a piece leans over before it rests on the next one (th = the next one's tilt, null = nothing there). */
  function rest(h, t, p, th) {
    if (th === null) return Math.PI / 2;
    const rect = (x, a) => { const s = Math.sin(a), c = Math.cos(a); return [[x, 0], [x + h * s, h * c], [x + h * s - t * c, h * c + t * s], [x - t * c, t * s]]; };
    const B = rect(p, th), axes = a => [[Math.cos(a), -Math.sin(a)], [Math.sin(a), Math.cos(a)]];
    const hit = a => { const A = rect(0, a); return axes(a).concat(axes(th)).every(n => { const q = R => R.map(v => v[0] * n[0] + v[1] * n[1]), u = q(A), v = q(B); return Math.max(...u) > Math.min(...v) + .01 && Math.max(...v) > Math.min(...u) + .01; }); };
    let lo = 0, hi = Math.PI / 2; for (let i = 0; i < 22; i++) { const m = (lo + hi) / 2; hit(m) ? hi = m : lo = m; }
    return lo;
  }

  class Scene {
    constructor(el) {
      this.items = []; this.cast = []; this.near = []; this.paint = ''; this.defs = new Map(); this.id = 'dm' + (++uid);
      this.c = { up: css(el, '--up') || '#ffffff', down: css(el, '--down') || '#ff4f1f', shade: css(el, '--shade') || '#2c1a78', lane: css(el, '--lane') || '#8d82ea', gap: css(el, '--gap') || '#ffe23d', shadow: css(el, '--shadow') || '#2a1a80' };
    }
    fill(c, k) { // each face runs a little darker towards the floor
      const a = mix(c, this.c.shade, k), b = mix(c, this.c.shade, Math.min(.8, k + .07)), key = a + b;
      if (!this.defs.has(key)) this.defs.set(key, [this.id + 'g' + this.defs.size, a, b]);
      return `url(#${this.defs.get(key)[0]})`;
    }
    /* o: floor point under the middle; d: direction of fall; w h t: size; a: tilt; run/k: place in a run */
    box(o, d, w, h, t, a, col, run = null, k = 0, under = 0) {
      const s = Math.sin(a), c = Math.cos(a), r0 = Math.min(t * .16, 7), f = [d[0], d[1], 0], r = [d[1], -d[0], 0];
      const up = [s * f[0], s * f[1], c], fw = [c * f[0], c * f[1], -s], piv = [o[0] + f[0] * t / 2, o[1] + f[1] * t / 2, 0];
      const V = (e => (x, y, z) => [0, 1, 2].map(i => piv[i] + r[i] * x * (w / 2 - e) + up[i] * (y ? h - e : e) - fw[i] * (z ? t - e : e)))(r0);
      const F = [[fw, [[-1, 0, 0], [1, 0, 0], [1, 1, 0], [-1, 1, 0]]], [fw.map(v => -v), [[-1, 0, 1], [1, 0, 1], [1, 1, 1], [-1, 1, 1]]], [r, [[1, 0, 0], [1, 1, 0], [1, 1, 1], [1, 0, 1]]], [r.map(v => -v), [[-1, 0, 0], [-1, 1, 0], [-1, 1, 1], [-1, 0, 1]]], [up, [[-1, 1, 0], [1, 1, 0], [1, 1, 1], [-1, 1, 1]]], [up.map(v => -v), [[-1, 0, 0], [1, 0, 0], [1, 0, 1], [-1, 0, 1]]]];
      const dark = n => .54 * Math.pow(1 - Math.min(1, Math.max(0, dot(n, L)) / .74), 1.5);
      const seen = F.filter(([n]) => dot(n, VIEW) > .02).sort((a, b) => dark(b[0]) - dark(a[0])), g = seen.map(([n, ix]) => { // darkest first, so light faces own the edges
        const q = this.fill(col, dark(n));
        return `<polygon points="${pts(ix.map(i => scr(V(...i))))}" fill="${q}" stroke="${q}" stroke-width="${f1(2 * r0)}"/>`;
      });
      let lit = ''; // the worn, bright edges between two faces you can see
      for (let i = 0; i < seen.length; i++) for (let j = 0; j < i; j++) { const E = seen[i][1].filter(p => seen[j][1].some(q => q.join() === p.join())); if (E.length === 2) lit += `M${E.map(p => scr(V(...p)).map(f1).join(' ')).join('L')}`; }
      const all = [-1, 1].flatMap(x => [0, 1].flatMap(y => [0, 1].map(z => V(x, y, z))));
      this.cast.push(`<polygon points="${pts(hull(all.map(v => scr([v[0] - L[0] / L[2] * v[2] * .6, v[1] - L[1] / L[2] * v[2] * .6, 0]))))}"/>`);
      this.near.push(`<polygon points="${pts(hull(all.map(v => scr([v[0], v[1], 0]))))}"/>`);
      const S = all.map(scr), X = S.map(p => p[0]), Y = S.map(p => p[1]);
      let shade = '';
      if (under > 0 && under < 1) { const e = Math.min(1, under + .3), q = [[-1, under], [1, under], [1, e], [-1, e]].map(([x, y]) => { const m = V(x, 0, 1), n = V(x, 1, 1); return scr(m.map((v, i) => v + (n[i] - v) * y)); }), id = this.id + 's' + this.items.length, A = [0, 1].map(i => (q[0][i] + q[1][i]) / 2), D = scr(d.concat(0).map(v => v * h * (e - under) * s)).map((v, i) => f1(A[i] + v)); // straight down the fall
        this.soften = (this.soften || '') + `<linearGradient id="${id}" gradientUnits="userSpaceOnUse" x1="${f1(A[0])}" y1="${f1(A[1])}" x2="${D[0]}" y2="${D[1]}"><stop offset="0" stop-color="${this.c.shade}" stop-opacity=".3"/><stop offset="1" stop-color="${this.c.shade}" stop-opacity="0"/></linearGradient>`; shade = `<polygon points="${pts(q)}" fill="url(#${id})"/>`; }
      const it = { run, k, h: hull(S), n: [fw, r, up], v: all, bb: [Math.min(...X), Math.min(...Y), Math.max(...X), Math.max(...Y)], z: dot([0, 1, 2].map(i => all.reduce((q, v) => q + v[i], 0) / 8), VIEW), g: g.join('') + shade + `<path d="${lit}" fill="none" stroke="${mix(col, '#ffffff', .5)}" stroke-width="${f1(Math.max(1, r0 * .9))}" stroke-opacity="${col === this.c.up ? 1 : .8}"/>` };
      this.items.push(it); it.top = V; return it;
    }
    /* floor polyline P, list of tilts per piece (undefined = piece left out) */
    line(P, n, p, lead, size, tilts, run) {
      const at = walk(P), q = k => at(lead + (k + .5) * p);
      for (let k = 0; k < n; k++) {
        if (tilts[k] === undefined) continue;
        const [o, d] = q(k); let under = 0; // how far up this piece the one before it reaches
        if (tilts[k - 1] && tilts[k]) { const [a, e] = q(k - 1), l = size.h * Math.sin(tilts[k - 1]); if (e[0] * d[0] + e[1] * d[1] > .9) under = ((a[0] + e[0] * l - o[0]) * d[0] + (a[1] + e[1] * l - o[1]) * d[1]) / (size.h * Math.sin(tilts[k])); }
        this.box(o, d, size.w, size.h, size.t, tilts[k], tilts[k] ? this.c.down : this.c.up, run, k, under);
      }
    }
    lane(P, w, a, b, head, col) { // a painted strip from a to b along P, ending in an arrowhead when head > 0
      const at = walk(P), l = [], r = [], e = b - head, side = (q, s, o) => { const [p, d] = at(q); return scr([p[0] - d[1] * s + 0, p[1] + d[0] * s, 0]); }, m = Math.max(2, Math.ceil((e - a) / 14));
      for (let i = 0; i <= m; i++) { const q = a + (e - a) * i / m; l.push(side(q, w / 2)); r.unshift(side(q, -w / 2)); }
      this.paint += `<polygon points="${pts(head ? l.concat([side(e, w), side(b, 0), side(e, -w)], r) : l.concat(r))}" fill="${col}"/>`;
    }
    svg() { // exact order: two boxes that overlap on screen are parted by one of their own planes
      const I = this.items.sort((a, b) => a.z - b.z), n = I.length, before = I.map(() => []), deg = I.map(() => 0);
      const front = (a, b) => { // 1: a covers b, -1: b covers a, 0: planes disagree, so neither covers the other
        const says = new Set();
        for (const [p, q, s] of [[a, b, 1], [b, a, -1]]) for (const m of p.n) for (const g of [1, -1]) { const c = g * dot(m, VIEW); if (Math.abs(c) > .01 && Math.min(...q.v.map(v => g * dot(v, m))) >= Math.max(...p.v.map(v => g * dot(v, m))) - .5) says.add((c > 0 ? -1 : 1) * s); }
        if (says.size) return says.size === 1 ? [...says][0] : 0;
        if (a.run === null || a.run !== b.run) return a.z > b.z ? 1 : -1;
        return (dot((a.k > b.k ? a : b).n[0], VIEW) < 0) === (a.k < b.k) ? 1 : -1; // touching in a tight bend: the earlier piece rests on the later one
      };
      const apart = (P, Q) => [P, Q].some(R => R.some((p, i) => { const e = R[(i + 1) % R.length], m = [p[1] - e[1], e[0] - p[0]], l = Math.hypot(...m) || 1, on = S => S.map(v => (v[0] * m[0] + v[1] * m[1]) / l), u = on(P), v = on(Q); return Math.min(...u) > Math.max(...v) - 1 || Math.min(...v) > Math.max(...u) - 1; })); // outlines that don't overlap need no order
      for (let i = 0; i < n; i++) for (let j = 0; j < i; j++) { const a = I[i], b = I[j]; if (a.bb[0] > b.bb[2] + 4 || b.bb[0] > a.bb[2] + 4 || a.bb[1] > b.bb[3] + 4 || b.bb[1] > a.bb[3] + 4 || apart(a.h, b.h)) continue; const c = front(a, b); if (c) c > 0 ? (before[j].push(i), deg[i]++) : (before[i].push(j), deg[j]++); }
      const out = [], open = I.map((_, i) => i).filter(i => !deg[i]), left = new Set(I.keys());
      while (left.size) { const i = open.length ? open.shift() : [...left].reduce((a, b) => deg[b] < deg[a] ? b : a); if (!left.delete(i)) continue; out.push(I[i].g); for (const j of before[i]) if (!--deg[j]) open.push(j); }
      const soft = (k, b) => `<filter id="${this.id + k}" filterUnits="userSpaceOnUse" x="-200" y="-300" width="2400" height="1700"><feGaussianBlur stdDeviation="${b}"/></filter>`, z = this.soft || 1;
      return `<defs>${soft('a', 7 * z)}${soft('b', 2.6 * z)}${[...this.defs.values()].map(([i, a, b]) => `<linearGradient id="${i}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${a}"/><stop offset="1" stop-color="${b}"/></linearGradient>`).join('')}${this.soften || ''}</defs>${this.paint}`
        + `<g fill="${this.c.shadow}" opacity=".26" filter="url(#${this.id}a)">${this.near.join('')}</g><g fill="${this.c.shadow}" opacity=".3" filter="url(#${this.id}b)">${this.cast.join('')}</g><g stroke-linejoin="round" stroke-linecap="round">${out.join('')}</g>`;
    }
  }

  function walk(P) { // place and direction at a distance along a floor polyline; runs straight on past both ends
    const S = [0]; for (let i = 1; i < P.length; i++) S.push(S[i - 1] + Math.hypot(P[i][0] - P[i - 1][0], P[i][1] - P[i - 1][1]));
    const f = q => { let i = 1; while (i < P.length - 1 && S[i] < q) i++; const a = P[i - 1], b = P[i], l = S[i] - S[i - 1] || 1, u = (q - S[i - 1]) / l; return [[a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u], [(b[0] - a[0]) / l, (b[1] - a[1]) / l]]; };
    f.len = S.at(-1); return f;
  }
  const size = u => ({ w: u * 1.5, h: u * 2.4, t: u * .44 });
  /* tilts for n pieces: the first m have fallen; gap [from, to) is empty floor; stop = something still standing after piece m */
  function tilts(n, m, p, s, gap) {
    const a = []; for (let k = n - 1; k >= 0; k--) { if (gap && k >= gap[0] && k < gap[1]) continue; const next = k + 1 < n && !(gap && k + 1 >= gap[0] && k + 1 < gap[1]) ? a[k + 1] : null; a[k] = k < m ? rest(s.h, s.t, p, next) : 0; }
    return a;
  }

  function lay() {
  /* ---------- a whole floor: <div class="floor" data-links="A > B 6; B > C 9 bl" data-falls="A" data-at="15" data-gaps="A > B 2-5"><b style="left:..;top:..">A</b>…</div> ---------- */
  document.querySelectorAll('.floor').forEach(el => {
    el.querySelectorAll(':scope > svg, :scope > p.count').forEach(o => o.remove());
    const d = el.dataset, u = +d.minute || 26, bh = +d.block || 100, bt = bh * .27, s = size(u), sc = new Scene(el), nodes = {}, bad = [];
    sc.soft = u / 26;
    el.querySelectorAll(':scope > b').forEach(b => { const [x, y] = (b.dataset.at ||= parseFloat(b.style.left) + ' ' + parseFloat(b.style.top)).split(' ').map(Number); nodes[b.textContent.trim()] = { b, x, y, w: +b.dataset.w || Math.round(b.offsetWidth + bh * .44), t: Infinity }; });
    const links = (d.links || '').split(';').filter(q => q.trim()).map(q => { const m = q.trim().match(/^(.+?)\s*>\s*(.+?)\s+(\d+)(?:\s+([lrtb])([lrtb]))?(?:\s+(-?\d+)\s+(-?\d+))?$/); if (!m || !nodes[m[1]] || !nodes[m[2]]) { bad.push('cannot read “' + q.trim() + '”'); return null; } return { a: nodes[m[1]], b: nodes[m[2]], name: m[1] + ' > ' + m[2], n: +m[3], from: m[4], to: m[5], oa: +m[6] || 0, ob: +m[7] || 0 }; }).filter(Boolean);
    (d.gaps || '').split(';').filter(q => q.trim()).forEach(q => { const m = q.trim().match(/^(.+?\s*>\s*.+?)(?:\s+(\d+)-(\d+))?$/), l = m && links.find(l => l.name === m[1].replace(/\s*>\s*/, ' > ')); if (!l) return bad.push('no run for gap “' + q.trim() + '”'); const g = Math.min(5, l.n - 1), i = Math.ceil((l.n - g) / 2); l.gap = m[2] ? [+m[2] - 1, +m[3]] : [i, i + g]; });
    /* when does each block fall? shortest way over unbroken runs */
    const at = d.at === undefined ? Infinity : +d.at;
    (d.falls || '').split(';').filter(q => q.trim()).forEach(q => { const n = nodes[q.trim()]; n ? n.t = 0 : bad.push('no block “' + q.trim() + '”'); });
    for (let go = true; go;) { go = false; links.forEach(l => { if (!l.gap && l.a.t + l.n < l.b.t) { l.b.t = l.a.t + l.n; go = true; } }); }
    const list = Object.entries(nodes), down = n => n.t < Infinity && n.t <= at;
    list.forEach(([name, n]) => { // blocks
      const o = floor(n.x, n.y), f = down(n), it = sc.box([o[0], o[1] + bt / 2 - (f ? bt : 0)], [0, 1], n.w, bh, bt, f ? Math.PI / 2 : 0, f ? sc.c.down : sc.c.up);
      const q = [[-1, 0, 1], [1, 1, 1]].map(i => scr(it.top(...i))), W = n.b.offsetWidth, H = n.b.offsetHeight;
      n.o = o; n.b.style.left = f1((q[0][0] + q[1][0] - W) / 2) + 'px'; n.b.style.top = f1((q[0][1] + q[1][1] - H) / 2) + 'px'; n.b.classList.add('set', f ? 'fell' : 'stands');
    });
    const port = (n, side, off) => { const m = bh * .16, y = n.o[1] + bh * .38 - off / KY; return { l: [n.o[0] - n.w / 2 - m, y], r: [n.o[0] + n.w / 2 + m, y], t: [n.o[0] + off, n.o[1] + bh * 1.25], b: [n.o[0] + off, n.o[1] - s.h * .72] }[side]; /* room for the first piece to stand below the name */ };
    const out = { l: [-1, 0], r: [1, 0], t: [0, 1], b: [0, -1] };
    links.forEach((l, i) => {
      const dx = l.b.x - l.a.x, dy = l.b.y - l.a.y, side = Math.abs(dx) > (l.a.w + l.b.w) / 2 ? (dx > 0 ? 'rl' : 'lr') : (dy > 0 ? 'bt' : 'tb');
      const sa = l.from || side[0], sb = l.to || side[1], A = port(l.a, sa, l.oa), B = port(l.b, sb, l.ob), head = s.h - u / 2 + 4, want = l.n * u + head, D = Math.hypot(B[0] - A[0], B[1] - A[1]);
      const curve = k => { const c = out[sa].map((v, j) => A[j] + v * k), e = out[sb].map((v, j) => B[j] + v * k), P = []; for (let j = 0; j <= 80; j++) { const q = j / 80, r = 1 - q, w = [r * r * r, 3 * r * r * q, 3 * r * q * q, q * q * q]; P.push([0, 1].map(z => w[0] * A[z] + w[1] * c[z] + w[2] * e[z] + w[3] * B[z])); } return P; };
      const facing = out[sa][0] === -out[sb][0] && out[sa][1] === -out[sb][1]; let lo = D * .3, hi = D * (facing ? .52 : 1.1); // more would fold a straight run back on itself
      for (let j = 0; j < 24; j++) { const m = (lo + hi) / 2; walk(curve(m)).len < want ? lo = m : hi = m; }
      const P = curve(lo), len = walk(P).len, p = (len - head) / l.n; // the run bends until its pieces fit; what is left is shared out between them
      if (p < u * .86 || p > u * 1.16) bad.push(`${l.name}: ${Math.round(p / u * 100)}% of the usual spacing, move them ${p > u ? 'closer' : 'apart'} by ${Math.round(Math.abs(len - want))}`);
      const m = Math.max(0, Math.min(l.n, at - l.a.t)), fell = l.a.t === Infinity ? 0 : l.gap ? Math.min(m, l.gap[0]) : m;
      const w = s.w * 1.24; sc.lane(P, w, -6, len, s.h * .62, sc.c.lane);
      if (l.gap) sc.lane(P, w, l.gap[0] * p + 2, l.gap[1] * p - 2, 0, sc.c.gap);
      sc.line(P, l.n, p, 0, s, tilts(l.n, fell, p, s, l.gap), i);
    });
    const v = document.createElementNS(NS, 'svg'); v.setAttribute('viewBox', `0 0 ${el.clientWidth} ${el.clientHeight}`); v.setAttribute('aria-hidden', 'true'); if ('bleed' in d) v.dataset.bleed = ''; v.innerHTML = sc.svg(); el.prepend(v);
    d.down = list.filter(([, n]) => down(n)).length; d.up = list.length - d.down; d.blocks = list.length; d.last = Math.max(0, ...list.map(([, n]) => n.t).filter(t => t <= at && t < Infinity));
    d.order = list.filter(([, n]) => down(n)).sort((a, b) => a[1].t - b[1].t).map(([k, n]) => k + ' ' + n.t).join(', ');
    el.setAttribute('role', 'group'); el.setAttribute('aria-label', `${d.down} fallen, ${d.up} standing${d.order ? '. In order: ' + d.order : ''}`);
    if (bad.length) d.problems = bad.join(' · '); else delete d.problems;
  });

  const mount = (e, sc) => { e.innerHTML = sc.svg(); };
  /* ---------- one run: <svg data-run="19" data-of="31" data-minute="30" [data-fell="19"] [data-gap="4-8"] [data-path="M0 100C…"]> ---------- */
  document.querySelectorAll('svg[data-run]').forEach(e => {
    const d = e.dataset, n = +d.run, u = +d.minute || 26, s = size(+d.size || u), sc = new Scene(e), H = e.height.baseVal.value, gap = d.gap && d.gap.split('-').map((v, i) => +v - (i ? 0 : 1)); let P;
    if (d.path) { const q = document.createElementNS(NS, 'path'); q.setAttribute('d', d.path); P = []; const l = q.getTotalLength(); for (let i = 0; i <= 160; i++) { const p = q.getPointAtLength(l * i / 160); P.push(floor(p.x, p.y)); } }
    else { const y = +d.y || H * .8; P = [floor(0, y), floor(4000, y)]; }
    sc.soft = u / 26; const lead = +d.lead || 0, w = s.w * 1.24, p = d.path ? (walk(P).len - lead - s.h) / (n - .5) : u, end = lead + (+d.of || n) * p;
    if (!('bare' in d)) sc.lane(P, w, lead, 'arrow' in d ? end + s.h : end, 'arrow' in d ? s.h * .62 : 0, sc.c.lane);
    if (gap) sc.lane(P, w, lead + gap[0] * p + 2, lead + gap[1] * p - 2, 0, sc.c.gap);
    sc.line(P, n, p, lead, s, tilts(n, d.fell === undefined ? n : +d.fell, p, s, gap), 0); mount(e, sc);
  });
  /* ---------- blocks to count: <svg data-tally="4 down, 7 up" data-step="46"> ---------- */
  document.querySelectorAll('svg[data-tally]').forEach(e => {
    const d = e.dataset, st = +d.step || 46, h = +d.tall || st * .72, t = h * .27, sc = new Scene(e), y = e.height.baseVal.value * .74; let k = 0; sc.soft = .6; const all = d.tally.match(/\d+/g).reduce((a, b) => a + +b, 0), mid = floor(0, y)[1] + h / 2; if (!('bare' in d)) sc.lane([[-KX * mid, mid], [9999, mid]], h * 1.5, -st * .1, all * st + st * .1, 0, sc.c.lane);
    d.tally.split(',').forEach(q => { const [n, how] = q.trim().split(/\s+/); for (let i = 0; i < +n; i++, k++) { const o = floor(st * (k + .5), y); how === 'down' ? sc.box([o[0], o[1] - t / 2], [0, 1], st * .82, h, t, Math.PI / 2, sc.c.down) : sc.box(o, [0, 1], st * .82, h, t, 0, sc.c.up); } });
    mount(e, sc);
  });
  /* ---------- a number that must follow from a floor: <span data-n="down thursday">Eleven</span> ---------- */
  const words = 'none one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen twenty'.split(' ');
  document.querySelectorAll('[data-n]').forEach(e => { const [k, id, less] = e.dataset.n.split(' '), f = document.getElementById(id), v = +f.dataset[k] - (+less || 0), old = e.textContent.trim(), w = words[v]; e.textContent = /\d/.test(old) || !w ? v : /^[A-Z]/.test(old) ? w[0].toUpperCase() + w.slice(1) : w; });
  /* ---------- <body data-check> writes what each floor counted across its top while you work ---------- */
  if ('check' in document.body.dataset) document.querySelectorAll('.floor').forEach(f => { const p = document.createElement('p'); p.className = 'count'; p.style.cssText = 'position:absolute;left:0;right:0;top:0;z-index:9;margin:0;padding:10px 20px;background:#000;color:#fff;white-space:normal;font:26px/34px monospace'; p.textContent = `${f.dataset.down} down, ${f.dataset.up} up, last at ${f.dataset.last}: ${f.dataset.order}. ${f.dataset.problems || 'All runs fit.'}`; f.append(p); });
  }
  lay(); document.fonts.ready.then(lay); // names are measured, so once more when the font is in
})();
