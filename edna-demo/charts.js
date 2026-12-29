/* Draws the two charts as SVG. Numbers come from logic.js. */
'use strict';
window.Charts = (() => {
const NS = 'http://www.w3.org/2000/svg', FONT = 'system-ui, -apple-system, "Segoe UI", Roboto, "Noto Sans", sans-serif';
const INK = '#1c2b33', SOFT = '#51606a', GRID = '#e4e1d9';
// fixed order, checked for color blind readers; every line and bar also carries its name
const COLORS = ['#1f78a4', '#d06a2c', '#3f9468', '#8d5fb0', '#b88a00', '#c0487a', '#5b6ee0', '#7a8f1e'], REST = '#7d868c'; // ponytail: past 8 sites the rest is grey, still named
const color = i => COLORS[i] || REST;
function el(tag, attrs, ...kids) { const e = document.createElementNS(NS, tag); for (const [k, v] of Object.entries(attrs || {})) if (v != null) e.setAttribute(k, v); e.append(...kids.flat().filter(k => k != null)); return e; }
const text = (x, y, s, more) => el('text', { x, y, fill: INK, 'font-family': FONT, 'font-size': 14, ...more }, String(s));
let ruler; const wide = (s, size = 14, bold) => { ruler = ruler || document.createElement('canvas').getContext('2d'); ruler.font = `${bold ? 600 : 400} ${size}px ${FONT}`; return ruler.measureText(s).width; };
function steps(max, whole) {
  if (!(max > 0)) max = 1;
  const raw = max / 4, p = 10 ** Math.floor(Math.log10(raw)); let step = [1, 2, 2.5, 5, 10].map(k => k * p).find(s => s >= raw * .999); if (whole) step = Math.max(1, Math.ceil(step));
  const out = []; for (let v = 0; ; v += step) { out.push(+v.toFixed(6)); if (v >= max * .999) break; } return out;
}
const shell = (w, h, label) => el('svg', { viewBox: `0 0 ${w} ${h}`, width: w, height: h, role: 'img', 'aria-label': label, xmlns: NS });

function bars(items, { w, label, format, tip }) {
  const row = 46, small = w < 520, left = small ? 0 : Math.min(200, Math.max(...items.map(i => wide(i.name))) + 16), h = items.length * (small ? 58 : row) + 8, max = Math.max(...items.map(i => i.value), 0) || 1, right = 70, s = shell(w, h, label);
  s.append(el('line', { x1: left, x2: left, y1: 0, y2: h, stroke: '#a9b1b5' }));
  items.forEach((it, i) => {
    const y = i * (small ? 58 : row) + 4, len = Math.max(0, it.value / max * (w - left - right)), top = small ? y + 22 : y + 9, r = Math.min(4, len);
    s.append(small ? text(4, y + 14, it.name) : text(left - 12, top + 16, it.name, { 'text-anchor': 'end' }));
    if (len > 0) s.append(el('path', { d: `M${left} ${top}h${len - r}q${r} 0 ${r} ${r}v${22 - 2 * r}q0 ${r} ${-r} ${r}h${r - len}z`, fill: color(it.color) }));
    s.append(text(left + len + 8, top + 16, format(it.value), { 'font-weight': 600 }));
    const hit = el('rect', { x: 0, y, width: w, height: small ? 56 : row, fill: 'transparent' }); tip && tip(hit, it); s.append(hit);
  });
  return s;
}
const day = iso => Date.parse(iso + 'T00:00:00Z') / 864e5;
function lines(series, { w, label, format, whole, dateText, tip }) {
  const small = w < 620, h = small ? 300 : 330, names = small ? 0 : Math.max(...series.map(s => wide(s.name))) + 20, box = { l: 48, r: w - 14 - names, t: 14, b: h - 34 };
  const all = series.flatMap(s => s.points), t0 = Math.min(...all.map(p => day(p.date))), t1 = Math.max(...all.map(p => day(p.date))), ticks = steps(Math.max(...all.map(p => p.value)), whole), top = ticks.at(-1), low = Math.min(0, ...all.map(p => p.value));
  if (low < 0) for (let v = -ticks[1]; ; v -= ticks[1]) { ticks.unshift(+v.toFixed(6)); if (v <= low) break; }
  const X = d => t1 === t0 ? (box.l + box.r) / 2 : box.l + 10 + (day(d) - t0) / (t1 - t0) * (box.r - box.l - 20), Y = v => box.b - (v - ticks[0]) / (top - ticks[0]) * (box.b - box.t), s = shell(w, h, label);
  for (const v of ticks) s.append(el('line', { x1: box.l, x2: box.r, y1: Y(v), y2: Y(v), stroke: v === 0 ? '#a9b1b5' : GRID }), text(box.l - 8, Y(v) + 5, format(v), { 'text-anchor': 'end', fill: SOFT, 'font-size': 13 }));
  let last = -Infinity; const days = [...new Set(all.map(p => p.date))].sort(), close = days.some((d, i) => i && X(d) - X(days[i - 1]) < 96);
  for (const d of days) { const x = X(d), t = small || close ? dateText(d.slice(0, 7)) : dateText(d), half = wide(t, 13) / 2, at = Math.max(half, Math.min(w - half, x)); s.append(el('line', { x1: x, x2: x, y1: box.b, y2: box.b + 5, stroke: '#a9b1b5' })); if (at - half > last + 10) { s.append(text(at, box.b + 22, t, { 'text-anchor': 'middle', fill: SOFT, 'font-size': 13 })); last = at + half; } }
  const ends = [];
  for (const g of series) {
    const c = color(g.color), pts = g.points.map(p => [X(p.date), Y(p.value)]);
    s.append(el('path', { d: 'M' + pts.map(p => p.map(n => n.toFixed(1)).join(' ')).join('L'), fill: 'none', stroke: c, 'stroke-width': 2, 'stroke-linejoin': 'round', 'stroke-linecap': 'round' }));
    pts.forEach(([x, y]) => s.append(el('circle', { cx: x, cy: y, r: 5, fill: c, stroke: '#fff', 'stroke-width': 2 })));
    ends.push({ name: g.name, c, y: pts.at(-1)[1], from: pts.at(-1) });
  }
  if (!small) { // names at the end of the lines, pushed apart when they would touch
    ends.sort((a, b) => a.y - b.y); ends.forEach((e, i) => { e.at = i ? Math.max(e.y, ends[i - 1].at + 19) : Math.max(box.t + 4, e.y); });
    const over = ends.at(-1).at - box.b; if (over > 0) { ends.at(-1).at -= over; for (let i = ends.length - 2; i >= 0; i--) ends[i].at = Math.min(ends[i].at, ends[i + 1].at - 19); }
    for (const e of ends) s.append(el('circle', { cx: box.r + 7, cy: e.at, r: 4, fill: e.c }), text(box.r + 16, e.at + 5, e.name));
  }
  for (const g of series) for (const p of g.points) { const hit = el('circle', { cx: X(p.date), cy: Y(p.value), r: 14, fill: 'transparent' }); tip && tip(hit, { ...p, name: g.name }); s.append(hit); }
  return s;
}
/** A picture of a chart with its title, what it means and the sample data line. */
async function png(svg, { title, legend, note }) {
  const w = +svg.getAttribute('width'), h = +svg.getAttribute('height'), pad = 24, W = w + 2 * pad, wrap = (s, size) => { const out = ['']; for (const word of s.split(' ')) { if (wide(out.at(-1) + ' ' + word, size) > w) out.push(word); else out[out.length - 1] = (out.at(-1) + ' ' + word).trim(); } return out; };
  const heads = wrap(title, 19), notes = wrap(note, 13), keys = []; let kx = 0, ky = 0;
  for (const k of legend || []) { const n = wide(k.name) + 34; if (kx && kx + n > w) { kx = 0; ky += 22; } keys.push({ ...k, x: kx, y: ky }); kx += n; }
  const y0 = pad + heads.length * 25, y1 = y0 + (keys.length ? ky + 32 : 8), H = y1 + h + 14 + notes.length * 18 + 30, copy = svg.cloneNode(true);
  copy.setAttribute('x', pad); copy.setAttribute('y', y1);
  const all = el('svg', { xmlns: NS, width: W * 2, height: H * 2, viewBox: `0 0 ${W} ${H}` }, el('rect', { width: W, height: H, fill: '#fff' }), heads.map((t, i) => text(pad, pad + 14 + i * 25, t, { 'font-size': 19, 'font-weight': 600 })),
    keys.flatMap(k => [el('circle', { cx: pad + k.x + 5, cy: y0 + k.y + 9, r: 5, fill: color(k.color) }), text(pad + k.x + 16, y0 + k.y + 14, k.name)]), copy,
    notes.map((t, i) => text(pad, y1 + h + 18 + i * 18, t, { 'font-size': 13, fill: SOFT })), text(pad, H - 14, 'ILLUSTRATIVE SAMPLE DATA. Invented numbers.', { 'font-size': 13, 'font-weight': 700 }));
  const url = URL.createObjectURL(new Blob([new XMLSerializer().serializeToString(all)], { type: 'image/svg+xml' }));
  try { const img = new Image(); await new Promise((ok, no) => { img.onload = ok; img.onerror = () => no(new Error('picture')); img.src = url; }); const c = document.createElement('canvas'); c.width = W * 2; c.height = H * 2; c.getContext('2d').drawImage(img, 0, 0); return await new Promise(ok => c.toBlob(ok, 'image/png')); } finally { URL.revokeObjectURL(url); }
}
return { bars, lines, png, color, FONT };
})();
