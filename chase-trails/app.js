'use strict';
(function () {
const D = window.TRAILMAP;
if (!D) return;
const NS = 'http://www.w3.org/2000/svg';
const $ = id => document.getElementById(id);
const calm = matchMedia('(prefers-reduced-motion: reduce)');
const map = $('map');

function el(tag, attrs, parent) {
  const n = document.createElementNS(NS, tag);
  for (const k in attrs) n.setAttribute(k, attrs[k]);
  if (parent) parent.appendChild(n);
  return n;
}
const dOf = a => 'M' + a[0] + ' ' + a[1] + 'L' + a.slice(2).join(' ');
const pairs = a => { const p = []; for (let i = 0; i < a.length; i += 2) p.push([a[i], a[i + 1]]); return p; };

// ---- the drawing that never changes (metres; only its transform moves) -----
document.querySelector('.mapcol').hidden = false;
const svg = el('svg', { role: 'img', 'aria-label': 'Map of the trails around Strong City, Cottonwood Falls and Tallgrass Prairie National Preserve' }, map);
const geo = el('g', { class: 'geo' }, svg);
const labels = el('g', { class: 'labels', 'aria-hidden': 'true' }, svg);       // names and numbers, move with the map
const fixed = el('g', { class: 'labels', 'aria-hidden': 'true' }, svg);        // north arrow and scale bar, stay put

function lines(list, cls, closed) {
  if (list.length) el('path', { class: cls, d: list.map(a => dOf(a) + (closed ? 'Z' : '')).join('') }, geo);
}
const clip = el('clipPath', { id: 'inpreserve' }, el('defs', {}, geo));
for (const r of D.preserve) el('path', { d: dOf(r) + 'Z' }, clip);
lines(D.preserve, 'preserve', true);
lines(D.preserve, 'band', true);
geo.lastChild.setAttribute('clip-path', 'url(#inpreserve)');
lines(D.preserve, 'edge', true);
for (const t of D.towns) lines(t.rings, 'town', true);
lines(D.streets, 'street');
lines(D.rivers.filter(r => r.big).map(r => r.line), 'river');
lines(D.water, 'water', true);
lines(D.rivers.filter(r => !r.big).map(r => r.line), 'stream');
lines(D.rail, 'rail');
lines(D.rail, 'ties');
lines(D.roads.filter(r => !r.main).map(r => r.line), 'minor');
lines(D.roads.filter(r => r.main).map(r => r.line), 'casing');
lines(D.roads.filter(r => r.main).map(r => r.line), 'road');
lines(D.paths, 'path');
for (const t of D.trails) lines(t.lines, 'under');
for (const t of D.trails) lines(t.lines, 'trail');
const hi = el('g', {}, geo);

const trails = D.trails.map(t => {
  const pts = t.lines.map(pairs);
  const all = pts.flat();
  const xs = all.map(p => p[0]), ys = all.map(p => p[1]);
  const length = pts.reduce((s, l) => s + l.reduce((a, p, i) => i ? a + Math.hypot(p[0] - l[i - 1][0], p[1] - l[i - 1][1]) : 0, 0), 0);
  return Object.assign({}, t, { pts, length, box: [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)] });
});
const byId = new Map(trails.map(t => [t.id, t]));
const home = trails.reduce((b, t) => [Math.min(b[0], t.box[0]), Math.min(b[1], t.box[1]), Math.max(b[2], t.box[2]), Math.max(b[3], t.box[3])], [1e9, 1e9, -1e9, -1e9]);

// ---- view ------------------------------------------------------------------
let W = 0, H = 0, view = { x: 0, y: 0, s: 1 }, chosen = null, me = null, anim = 0, queued = false;
const screen = p => [(p[0] - view.x) * view.s + W / 2, (p[1] - view.y) * view.s + H / 2];

const roomy = matchMedia('(min-width: 1100px)');       // same breakpoint as the style sheet
// fits a box into the part of the map that the card and the key leave free
function fit(box, pad, max) {
  const free = roomy.matches ? W * .66 : W;
  let s = Math.min((free - 2 * pad) / Math.max(box[2] - box[0], 1), (H - 2 * pad) / Math.max(box[3] - box[1], 1));
  s = Math.min(s, max || s);
  return { x: (box[0] + box[2]) / 2 + (W - free) / 2 / s, y: (box[1] + box[3]) / 2, s };
}
const homeView = () => fit(home, 22);
function clamp(v) {
  const rest = homeView(), h = rest.s;
  v.s = Math.min(Math.max(v.s, h * 0.7), h * 16);
  // zoomed out the middle stays near the trails, zoomed in it may go anywhere on the map
  const k = Math.min(1, Math.max(0, v.s / h - 1)), at = [rest.x, rest.y];
  const quarter = i => (home[i + 2] - home[i]) / 4;
  const low = i => (at[i] - quarter(i)) * (1 - k) + D.box[i] * k, high = i => (at[i] + quarter(i)) * (1 - k) + D.box[i + 2] * k;
  v.x = Math.min(Math.max(v.x, low(0)), high(0));
  v.y = Math.min(Math.max(v.y, low(1)), high(1));
  return v;
}
function redraw() {
  if (queued) return;
  queued = true;
  requestAnimationFrame(() => { queued = false; move(); });
}
// One cheap frame while the map is moving. Names are placed properly once it rests.
let settle = 0, placed = null;
function move() {
  if (placed && placed.s === view.s) {          // only sliding: the labels ride along
    transform();
    labels.setAttribute('transform', `translate(${(placed.x - view.x) * view.s} ${(placed.y - view.y) * view.s})`);
  } else draw(true);
  clearTimeout(settle);
  settle = setTimeout(draw, 160);
}
const transform = () => geo.setAttribute('transform', `translate(${W / 2 - view.x * view.s} ${H / 2 - view.y * view.s}) scale(${view.s})`);
function go(target, instant) {
  cancelAnimationFrame(anim);
  clamp(target);
  if (instant || calm.matches) { view = target; redraw(); return; }
  const from = view, t0 = performance.now();
  (function step(now) {
    const k = Math.min(1, Math.max(0, (now - t0) / 420)), e = 1 - Math.pow(1 - k, 3);
    view = { x: from.x + (target.x - from.x) * e, y: from.y + (target.y - from.y) * e, s: from.s * Math.pow(target.s / from.s, e) };
    if (k < 1) { move(); anim = requestAnimationFrame(step); } else { clearTimeout(settle); draw(); }
  })(t0);
}
function zoomAt(factor, sx, sy, instant) {
  const s = clamp({ x: view.x, y: view.y, s: view.s * factor }).s;
  const mx = view.x + (sx - W / 2) / view.s, my = view.y + (sy - H / 2) / view.s;
  go({ x: mx - (sx - W / 2) / s, y: my - (sy - H / 2) / s, s }, instant);
}

// ---- labels, placed again on every move so that none sits on another ---------
const meter = document.createElement('canvas').getContext('2d');
const SERIF = getComputedStyle(document.documentElement).getPropertyValue('--serif');
function width(text, weight, spacing) {
  meter.font = (weight || '') + ' 16px ' + SERIF;
  return meter.measureText(text).width + (spacing || 0) * text.length;
}
let taken = [], segs = [], badges = [];
const hits = (a, b) => a[0] < b[2] && b[0] < a[2] && a[1] < b[3] && b[1] < a[3];
const rect = (x, y, w, h) => [x - w / 2, y - h / 2, x + w / 2, y + h / 2];
const onMap = r => r[0] >= 3 && r[1] >= 3 && r[2] <= W - 3 && r[3] <= H - 3;
const free = r => onMap(r) && !taken.some(t => hits(t, r));

function segDist(px, py, s) {
  const dx = s[2] - s[0], dy = s[3] - s[1];
  const k = Math.max(0, Math.min(1, ((px - s[0]) * dx + (py - s[1]) * dy) / (dx * dx + dy * dy || 1)));
  return Math.hypot(px - s[0] - k * dx, py - s[1] - k * dy);
}
// Where lines run on screen, as a grid of 4 px cells: asking about a rectangle then costs almost nothing.
const CELL = 4;
function raster(list) {
  const cols = Math.ceil(W / CELL), rows = Math.ceil(H / CELL), g = new Uint8Array(cols * rows);
  for (const s of list) {
    const n = Math.ceil(Math.hypot(s[2] - s[0], s[3] - s[1]) / CELL) || 1;
    for (let i = 0; i <= n; i++) {
      const x = Math.floor((s[0] + (s[2] - s[0]) * i / n) / CELL), y = Math.floor((s[1] + (s[3] - s[1]) * i / n) / CELL);
      if (x >= 0 && y >= 0 && x < cols && y < rows) g[y * cols + x] = 1;
    }
  }
  // summed areas: entry (x, y) counts the line cells above and left of it
  const sum = new Int32Array((cols + 1) * (rows + 1));
  for (let y = 0; y < rows; y++) for (let x = 0; x < cols; x++)
    sum[(y + 1) * (cols + 1) + x + 1] = g[y * cols + x] + sum[y * (cols + 1) + x + 1] + sum[(y + 1) * (cols + 1) + x] - sum[y * (cols + 1) + x];
  return { sum, cols, rows };
}
let inked = null;
// does any trail (or any line of the grid given) run through this rectangle?
function crossed(r, grid) {
  const { sum, cols, rows } = grid || inked;
  const at = (v, max) => Math.max(0, Math.min(max, v));
  const x0 = at(Math.floor(r[0] / CELL), cols), x1 = at(Math.ceil(r[2] / CELL), cols);
  const y0 = at(Math.floor(r[1] / CELL), rows), y1 = at(Math.ceil(r[3] / CELL), rows);
  return sum[y1 * (cols + 1) + x1] - sum[y0 * (cols + 1) + x1] - sum[y1 * (cols + 1) + x0] + sum[y0 * (cols + 1) + x0] > 0;
}
function pointsAlong(pts, fractions) {
  const parts = [];
  let total = 0;
  for (const l of pts) for (let i = 1; i < l.length; i++) {
    const d = Math.hypot(l[i][0] - l[i - 1][0], l[i][1] - l[i - 1][1]);
    parts.push([l[i - 1], l[i], total, d]);
    total += d;
  }
  return fractions.map(f => {
    const at = f * total;
    const p = parts.find(q => q[2] + q[3] >= at) || parts[parts.length - 1];
    const k = p[3] ? (at - p[2]) / p[3] : 0;
    return [p[0][0] + (p[1][0] - p[0][0]) * k, p[0][1] + (p[1][1] - p[0][1]) * k];
  });
}

function group(cls, rectangle, parent) {
  const g = el('g', { class: cls }, parent || labels);
  if (rectangle) {
    taken.push(rectangle);
    g.dataset.box = rectangle.map(Math.round).join(' ');
  }
  return g;
}
function text(parent, x, y, str, cls, attrs) {
  const t = el('text', Object.assign({ x, y, 'text-anchor': 'middle', 'dominant-baseline': 'central', class: cls || '' }, attrs), parent);
  t.textContent = str;
  return t;
}

function placeBadge(t) {
  const size = 27;
  const spots = pointsAlong(t.pts, [.5, .35, .65, .2, .8, .42, .58, .1, .9, .02, .98]).map(screen);
  const others = segs.filter(s => s[4] !== t.id);
  let at = null, anchor = null, best = 1e9;
  const mine = chosen === t.id;
  spots.forEach((p, i) => {
    const r = rect(p[0], p[1], size, size);
    if (mine || !free(r)) return;
    const near = others.reduce((m, s) => Math.min(m, segDist(p[0], p[1], s)), 1e9);
    const cost = (near < 14 ? 100 - near : 0) + i;
    if (cost < best) { best = cost; at = p; }
  });
  // crowded: step aside and draw a thin line back to the trail
  if (mine || !at || best > 90) {
    search: for (const out of [24, 34, 46, 60, 76, 94]) {
      for (const p of spots) {
        for (let a = 0; a < 16; a++) {
          const q = [p[0] + Math.cos(a * Math.PI / 8) * out, p[1] + Math.sin(a * Math.PI / 8) * out];
          const r = rect(q[0], q[1], size, size);
          if (onMap(rect(p[0], p[1], 2, 2)) && free(r) && !crossed(rect(q[0], q[1], 22, 22))) { at = q; anchor = p; break search; }
        }
      }
    }
  }
  if (!at) at = spots.find(p => free(rect(p[0], p[1], size, size)));
  if (!at) return;
  const g = group('badge' + (chosen === t.id ? ' on' : ''), rect(at[0], at[1], size, size));
  g.dataset.id = t.id;
  if (anchor) {
    el('line', { class: 'leader', x1: anchor[0], y1: anchor[1], x2: at[0] + (anchor[0] - at[0]) * .5, y2: at[1] + (anchor[1] - at[1]) * .5 }, g);
    el('circle', { class: 'anchor', cx: anchor[0], cy: anchor[1], r: 2.5 }, g);
  }
  const c = el('circle', { cx: at[0], cy: at[1], r: 12.5 }, g);
  c.setAttribute('data-badge', '');
  text(g, at[0], at[1] + .5, t.n);
  badges.push([at[0], at[1], t.id]);
}

function furniture() {
  const m = map.getBoundingClientRect();
  for (const o of document.querySelectorAll('.zoom, .cartouche, .key')) {
    const r = o.getBoundingClientRect();
    const box = [r.left - m.left - 2, r.top - m.top - 2, r.right - m.left + 2, r.bottom - m.top + 2];
    if (hits(box, [0, 0, W, H])) taken.push(box);
  }
  const n = group('north', [W - 34, 6, W - 6, 62], fixed);
  el('path', { d: `M${W - 20} 10l8 24-8-6-8 6z` }, n);
  text(n, W - 20, 48, 'N', 'halo');

  const perMile = view.s * 1609.344;
  const miles = [5, 2, 1, .5, .25, .1, .05].find(m => m * perMile <= Math.min(130, W * .36)) || .05;
  const len = miles * perMile, x = 16, y = H - 16;
  const label = miles === 1 ? '1 mile' : miles + (miles > 1 ? ' miles' : ' mile');
  const g = group('bar', [6, y - 30, x + len + width(label) / 2 + 6, H - 6], fixed);
  el('rect', { class: 'plate', x: 6, y: y - 30, width: len + width(label) / 2 + 16, height: 40 }, g);
  for (let i = 0; i < 4; i++) el('rect', { class: i % 2 ? 'open' : '', x: x + len * i / 4, y: y - 5, width: len / 4, height: 6 }, g);
  text(g, x, y - 18, '0');
  text(g, x + len, y - 18, label);
}

function parking() {
  for (const p of D.parking) {
    const s = screen(p);
    for (const [dx, dy] of [[0, 0], [20, 0], [-20, 0], [0, 20], [0, -20]]) {
      const r = rect(s[0] + dx, s[1] + dy, 20, 20);
      if (!free(r)) continue;
      const g = group('park', r);
      el('rect', { x: r[0] + 1, y: r[1] + 1, width: 18, height: 18, rx: 3 }, g);
      text(g, s[0] + dx, s[1] + dy + .5, 'P');
      break;
    }
  }
}

function townNames() {
  for (const t of D.towns) {
    if (t.name === 'Elmdale') continue;
    const s = screen(t.at), w = width(t.name, '700', .3);
    const offsets = [[0, 0], [0, 22], [0, -22], [w / 2 + 8, 0], [-w / 2 - 8, 0], [0, 42], [0, -42], [w / 2 + 14, 24], [-w / 2 - 14, 24], [w / 2 + 14, -24], [-w / 2 - 14, -24]];
    let spot = offsets.find(([dx, dy]) => { const r = rect(s[0] + dx, s[1] + dy, w, 20); return free(r) && !crossed(r); });
    spot = spot || offsets.find(([dx, dy]) => free(rect(s[0] + dx, s[1] + dy, w, 20)));
    if (!spot) continue;
    const x = s[0] + spot[0], y = s[1] + spot[1];
    text(group('town-name', rect(x, y, w, 20)), x, y, t.name, 'place halo');
  }
}

function preserveName() {
  const ring = D.preserve[0] && pairs(D.preserve[0]).map(screen);
  if (!ring) return;
  const inside = (x, y) => ring.reduce((hit, p, i) => {
    const q = ring[(i + 1) % ring.length];
    return (p[1] > y) !== (q[1] > y) && x < p[0] + (y - p[1]) * (q[0] - p[0]) / (q[1] - p[1]) ? !hit : hit;
  }, false);
  const xs = ring.map(p => p[0]), ys = ring.map(p => p[1]);
  const top = Math.min(...ys), right = Math.max(...xs), tall = Math.max(...ys) - top;
  // the right-hand edge of the outline at height y
  const edge = y => Math.max(...ring.map((p, i) => {
    const q = ring[(i + 1) % ring.length];
    return (p[1] > y) !== (q[1] > y) ? p[0] + (y - p[1]) * (q[0] - p[0]) / (q[1] - p[1]) : -1e9;
  }));
  const highway = [];
  for (const road of D.roads) if (road.main) pairs(road.line).map(screen).forEach((p, i, all) => { if (i) highway.push([...all[i - 1], ...p]); });
  const roadGrid = raster(highway);
  // inside the outline if there is room for it (two lines, then four), otherwise right beside it
  for (const [rows, within] of [[['TALLGRASS PRAIRIE', 'NATIONAL PRESERVE'], true], [['TALLGRASS', 'PRAIRIE', 'NATIONAL', 'PRESERVE'], true],
    [['TALLGRASS PRAIRIE', 'NATIONAL PRESERVE'], false], [['TALLGRASS', 'PRAIRIE', 'NATIONAL', 'PRESERVE'], false]]) {
    const w = Math.max(...rows.map(r => width(r, '', 2.3))), h = rows.length * 21;
    const want = within ? [(Math.min(...xs) + right) / 2, top + tall * .45] : [edge(top + tall * .3) + w / 2 + 28, top + tall * .3];
    const spots = [];
    for (let x = w / 2 + 6; x < W - w / 2; x += 8) for (let y = h / 2 + 4; y < H - h / 2; y += 8) spots.push([x, y]);
    spots.sort((a, b) => Math.hypot(a[0] - want[0], a[1] - want[1]) - Math.hypot(b[0] - want[0], b[1] - want[1]));
    const spot = spots.find(([x, y]) => {
      const r = rect(x, y, w, h);
      if (!free(r) || crossed(r) || crossed(r, roadGrid)) return false;
      const corners = [[r[0], r[1]], [r[2], r[1]], [r[0], r[3]], [r[2], r[3]]];
      if (within) return corners.every(c => inside(...c));
      return !corners.some(c => inside(...c)) && Math.hypot(x - want[0], y - want[1]) < 110;
    });
    if (!spot) continue;
    const g = group('preserve-name', rect(spot[0], spot[1], w, h));
    rows.forEach((row, i) => text(g, spot[0] + 1, spot[1] - h / 2 + 11 + i * 21, row, 'area' + (within ? ' halo' : ' out halo')));
    return;
  }
}

function roadShields() {
  const done = {};
  const roads = D.roads.filter(r => r.main && r.ref);
  for (const ref of ['US 50', 'K-177', 'K-150']) {
    meter.font = '600 16px system-ui, sans-serif';  // the signs are drawn in this one, not in the serif
    const w = meter.measureText(ref).width + 16;
    const spots = [];
    for (const r of roads) if (r.ref === ref) {
      const p = pairs(r.line).map(screen);
      for (let i = 1; i < p.length; i++) {
        const n = Math.ceil(Math.hypot(p[i][0] - p[i - 1][0], p[i][1] - p[i - 1][1]) / 12) || 1;
        for (let j = 0; j < n; j++) spots.push([p[i - 1][0] + (p[i][0] - p[i - 1][0]) * j / n, p[i - 1][1] + (p[i][1] - p[i - 1][1]) * j / n]);
      }
    }
    const want = ref === 'US 50' ? [W * .82, H * .8] : [W * .72, H * .2];
    spots.sort((a, b) => Math.hypot(a[0] - want[0], a[1] - want[1]) - Math.hypot(b[0] - want[0], b[1] - want[1]));
    const s = spots.find(p => { const r = rect(p[0], p[1], w, 22); return free(r) && !crossed(r); });
    if (!s || done[ref]) continue;
    done[ref] = true;
    const g = group('shield', rect(s[0], s[1], w, 22));
    el('rect', { x: s[0] - w / 2 + 1, y: s[1] - 10, width: w - 2, height: 20, rx: 5 }, g);
    text(g, s[0], s[1] + .5, ref);
  }
}

function waterNames() {
  const names = {};
  for (const r of D.rivers) if (r.name) (names[r.name] = names[r.name] || []).push(pairs(r.line).map(screen));
  const order = ['Cottonwood River', 'Fox Creek', 'Palmer Creek'];
  const rank = n => { const i = order.indexOf(n); return i < 0 ? 9 : i; };
  const pieces = p => p.slice(1).map((q, i) => [...p[i], ...q]);
  const near = (list, x, y) => list.reduce((m, s) => Math.min(m, segDist(x, y, s)), 1e9);
  const highways = D.roads.filter(r => r.main).flatMap(r => pieces(pairs(r.line).map(screen)));
  for (const name of Object.keys(names).sort((a, b) => rank(a) - rank(b))) {
    const w = width(name, 'italic');
    const mine = names[name].flatMap(pieces), others = Object.keys(names).filter(n => n !== name).flatMap(n => names[n].flatMap(pieces));
    const own = (x, y) => near(mine, x, y) < near(others, x, y);      // never a name that reads as another creek's
    let best = null;
    for (const line of names[name]) {
      const dist = [0];
      for (let i = 1; i < line.length; i++) dist.push(dist[i - 1] + Math.hypot(line[i][0] - line[i - 1][0], line[i][1] - line[i - 1][1]));
      const total = dist[dist.length - 1];
      const at = d => { let i = 1; while (i < line.length - 1 && dist[i] < d) i++; const k = (d - dist[i - 1]) / (dist[i] - dist[i - 1] || 1); return [line[i - 1][0] + (line[i][0] - line[i - 1][0]) * k, line[i - 1][1] + (line[i][1] - line[i - 1][1]) * k]; };
      for (let d = 0; d + w < total; d += 14) {
        const a = at(d), b = at(d + w), mid = at(d + w / 2);
        const chord = Math.hypot(b[0] - a[0], b[1] - a[1]);
        if (chord < w * .8) continue;                           // too twisty for a name
        let angle = Math.atan2(b[1] - a[1], b[0] - a[0]);
        if (angle > Math.PI / 2) angle -= Math.PI;
        if (angle < -Math.PI / 2) angle += Math.PI;
        if (Math.abs(angle) > 1.25) continue;
        // sit beside the water, on the side away from the bends
        const nx = Math.sin(angle), ny = -Math.cos(angle);
        let lo = 0, up = 0;
        for (let k = 0; k <= 8; k++) { const p = at(d + w * k / 8); const off = (p[0] - mid[0]) * nx + (p[1] - mid[1]) * ny; up = Math.max(up, off); lo = Math.min(lo, off); }
        const off = up + 10 <= -lo + 10 ? up + 10 : lo - 10;
        if (Math.abs(off) > 24) continue;
        const x = mid[0] + nx * off, y = mid[1] + ny * off;
        const bw = Math.abs(Math.cos(angle)) * w + Math.abs(Math.sin(angle)) * 18;
        const bh = Math.abs(Math.sin(angle)) * w + Math.abs(Math.cos(angle)) * 18;
        const r = rect(x, y, bw, bh);
        const cost = Math.abs(off) + Math.abs(angle) * 12 + Math.hypot(x - W / 2, y - H / 2) / 60;
        if ((!best || cost < best.cost) && free(r) && !crossed(r) && own(x, y)) best = { x, y, r, angle, cost };
      }
    }
    // no room along the water: beside it, but never on top of another creek or a highway
    const busy = !best && raster(others.concat(highways));
    if (!best) for (const line of names[name]) {
      for (let i = 0; i < line.length; i++) for (const [dx, dy] of [[w / 2 + 9, 0], [-w / 2 - 9, 0], [0, -15], [0, 15]]) {
        const x = line[i][0] + dx, y = line[i][1] + dy, r = rect(x, y, w, 18);
        const cost = Math.hypot(x - W * .3, y - H * .75);
        if ((!best || cost < best.cost) && free(r) && !crossed(r) && !crossed(r, busy) && own(x, y)) best = { x, y, r, angle: 0, cost };
      }
    }
    if (best) text(group('water-name', best.r), best.x, best.y, name, 'wname halo', { transform: `rotate(${best.angle * 180 / Math.PI} ${best.x} ${best.y})` });
  }
}

function draw(moving) {
  transform();
  placed = moving ? null : { x: view.x, y: view.y, s: view.s };
  labels.textContent = fixed.textContent = '';
  labels.removeAttribute('transform');
  taken = []; badges = []; segs = [];
  for (const t of trails) for (const l of t.pts) {
    let a = screen(l[0]);
    for (let i = 1; i < l.length; i++) {
      const b = screen(l[i]);
      if (Math.max(a[0], b[0]) > -20 && Math.min(a[0], b[0]) < W + 20 && Math.max(a[1], b[1]) > -20 && Math.min(a[1], b[1]) < H + 20) segs.push([a[0], a[1], b[0], b[1], t.id]);
      a = b;
    }
  }
  inked = raster(segs);
  furniture();
  if (me) {
    const s = screen(me.at), g = group('me', rect(s[0], s[1], 18, 18));
    el('circle', { class: 'ring', cx: s[0], cy: s[1], r: Math.min(60, Math.max(12, me.accuracy * view.s)) }, g);
    el('circle', { cx: s[0], cy: s[1], r: 7 }, g);
  }
  parking();
  // the chosen trail first, then short ones, which have the fewest places to go
  for (const t of [...trails].sort((a, b) => (b.id === chosen) - (a.id === chosen) || a.length - b.length)) placeBadge(t);
  townNames();
  if (moving) return;                              // the rest waits until the map rests
  preserveName();
  roadShields();
  waterNames();
}

// ---- choosing a trail --------------------------------------------------------
const rows = new Map();
for (const li of document.querySelectorAll('.trails li')) {
  const b = document.createElement('button');
  b.type = 'button';
  b.className = 'row';
  b.setAttribute('aria-pressed', 'false');
  b.append(...li.firstElementChild.childNodes);
  li.firstElementChild.replaceWith(b);
  rows.set(li.dataset.id, b);
  b.addEventListener('click', () => {
    const r = map.getBoundingClientRect();
    const away = r.top < -40 || r.top > innerHeight * .4;
    select(li.dataset.id);
    if (chosen && away && innerWidth < 900) {
      document.querySelector('.sheet').scrollIntoView({ behavior: calm.matches ? 'auto' : 'smooth', block: 'start' });
      back = b;
      $('close').focus({ preventScroll: true });
    } else if (chosen) document.querySelector('.cartouche').scrollIntoView({ behavior: calm.matches ? 'auto' : 'smooth', block: 'nearest' });
  });
}

let back = null;
function select(id) {
  chosen = id === chosen ? null : id;
  const t = byId.get(chosen);
  hi.textContent = '';
  svg.classList.toggle('picked', !!t);
  if (t) for (const cls of ['hi-under', 'hi']) el('path', { class: cls, d: t.lines.map(dOf).join('') }, hi);
  for (const [key, b] of rows) b.setAttribute('aria-pressed', String(key === chosen));
  $('hint').hidden = !!t;
  $('chosen').hidden = !t;
  if (t) {
    $('cnum').textContent = t.n;
    $('cname').textContent = t.name;
    $('cfacts').textContent = 'about ' + t.mi + ' miles' + (t.surface ? ', ' + t.surface : '');
  }
  // the address names the trail, so a sign or a QR code can point straight at it
  history.replaceState(null, '', t ? '#' + t.id : location.pathname + location.search);
  go(viewOf(t));
}
const viewOf = t => t ? fit(t.box, 56, homeView().s * 5) : homeView();
$('close').addEventListener('click', () => {
  select(chosen);
  if (back) { back.focus(); back = null; } else map.focus({ preventScroll: true });
});

function tap(x, y) {
  clearTimeout(settle);
  draw();                                          // be sure the targets match what is on screen
  let id = null, near = 22;
  for (const b of badges) { const d = Math.hypot(b[0] - x, b[1] - y); if (d < near) { near = d; id = b[2]; } }
  if (!id) {
    near = 22;
    for (const s of segs) {
      const d = segDist(x, y, s) - (s[4] === chosen ? 4 : 0);    // tapping the chosen line again lets go of it
      if (d < near) { near = d; id = s[4]; }
    }
  }
  if (id) { back = null; select(id); }
}

// ---- fingers, mouse, keys ----------------------------------------------------
const fingers = new Map();
let moved = 0, many = false;
const local = e => { const r = map.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
map.addEventListener('pointerdown', e => {
  if (e.button > 0) return;
  cancelAnimationFrame(anim);
  try { map.setPointerCapture(e.pointerId); } catch (_) { /* pointer already gone */ }
  if (!fingers.size) { moved = 0; many = false; } else many = true;
  fingers.set(e.pointerId, local(e));
});
map.addEventListener('pointermove', e => {
  const was = fingers.get(e.pointerId);
  if (!was) return;
  const now = local(e);
  const other = [...fingers].find(([k]) => k !== e.pointerId);
  fingers.set(e.pointerId, now);
  moved += Math.hypot(now[0] - was[0], now[1] - was[1]);
  if (other) {
    const o = other[1];
    const before = Math.hypot(was[0] - o[0], was[1] - o[1]), after = Math.hypot(now[0] - o[0], now[1] - o[1]);
    view.x -= (now[0] - was[0]) / 2 / view.s;
    view.y -= (now[1] - was[1]) / 2 / view.s;
    if (before > 10) zoomAt(after / before, (now[0] + o[0]) / 2, (now[1] + o[1]) / 2, true);
  } else if (moved > 6) {
    view.x -= (now[0] - was[0]) / view.s;
    view.y -= (now[1] - was[1]) / view.s;
    clamp(view);
    redraw();
  }
});
function lift(e) {
  if (!fingers.delete(e.pointerId)) return;
  if (e.type === 'pointerup' && !fingers.size && !many && moved <= 8) tap(...local(e));
}
map.addEventListener('pointerup', lift);
map.addEventListener('pointercancel', lift);
map.addEventListener('wheel', e => {            // trackpad pinch and ctrl+wheel; a plain wheel scrolls the page
  if (!e.ctrlKey) return;
  e.preventDefault();
  zoomAt(Math.exp(-e.deltaY / 100), ...local(e), true);
}, { passive: false });
map.addEventListener('keydown', e => {
  const step = { ArrowLeft: [-60, 0], ArrowRight: [60, 0], ArrowUp: [0, -60], ArrowDown: [0, 60] }[e.key];
  if (step) go({ x: view.x + step[0] / view.s, y: view.y + step[1] / view.s, s: view.s }, true);
  else if (e.key === '+' || e.key === '=') zoomAt(1.5, W / 2, H / 2);
  else if (e.key === '-') zoomAt(1 / 1.5, W / 2, H / 2);
  else if (e.key === 'Escape' && chosen) { back = null; select(chosen); }
  else return;
  e.preventDefault();
});
$('in').addEventListener('click', () => zoomAt(1.6, W / 2, H / 2));
$('out').addEventListener('click', () => zoomAt(1 / 1.6, W / 2, H / 2));

// ---- where am I: asked only after the tap, never sent anywhere ----------------
$('where').addEventListener('click', () => {
  const say = s => { $('said').textContent = s; };
  if (!navigator.geolocation) return say('This browser cannot tell where you are.');
  say('Finding you…');
  navigator.geolocation.getCurrentPosition(pos => {
    const [lon0, lat0, kx, ky] = D.origin;
    const at = [(pos.coords.longitude - lon0) * kx, (lat0 - pos.coords.latitude) * ky];
    const out = Math.hypot(Math.max(D.box[0] - at[0], 0, at[0] - D.box[2]), Math.max(D.box[1] - at[1], 0, at[1] - D.box[3])) / 1609.344;
    if (out > 0) {
      me = null;
      redraw();
      return say('You are about ' + (out < 1 ? 'a mile or less' : Math.round(out).toLocaleString('en-US') + (Math.round(out) === 1 ? ' mile' : ' miles')) + ' outside this map, so there is no dot to show.');
    }
    me = { at, accuracy: pos.coords.accuracy || 0 };
    say('The blue dot is where you are. Your position stays on this phone.');
    go({ x: at[0], y: at[1], s: Math.max(view.s, homeView().s * 2) });
    const r = map.getBoundingClientRect();
    if (r.top < -40 || r.bottom > innerHeight + 40) map.scrollIntoView({ behavior: calm.matches ? 'auto' : 'smooth', block: 'nearest' });
  }, err => {
    say(err.code === 1 ? 'Your browser did not share your position. The map works without it.' : 'Your position could not be found just now. Try again outside.');
  }, { enableHighAccuracy: true, timeout: 15000, maximumAge: 30000 });
});

new ResizeObserver(() => {
  const w = map.clientWidth, h = map.clientHeight;
  if (!w || !h || (w === W && h === H)) return;
  const first = !W;
  const wide = Math.abs(w - W) > 2;
  W = w; H = h;
  if (first || wide) view = clamp(viewOf(byId.get(chosen)));
  clearTimeout(settle);
  draw();
  if (first) fromAddress();
}).observe(map);
function fromAddress() {
  const id = location.hash.slice(1);
  if (byId.has(id) && id !== chosen) select(id);
}
addEventListener('hashchange', fromAddress);
if (document.fonts) document.fonts.ready.then(() => { if (W) draw(); });

if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('sw.js').then(() => navigator.serviceWorker.ready)
    .then(() => { $('saved').textContent = 'It is saved now.'; })
    .catch(() => {});
}
})();
