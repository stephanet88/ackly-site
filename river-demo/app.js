'use strict';
const $ = id => document.getElementById(id), NS = 'http://www.w3.org/2000/svg';
const READ = BASIN.read, UNITS = BASIN.units, ORGS = SITES.orgs, BY = Object.fromEntries(UNITS.map(u => [u.id, u]));
const WHO = { usgs: 'US Geological Survey', state: BASIN.state, fed: 'Other federal', local: 'Local and volunteer groups' };
const ALL = allTopics(UNITS, SITES.sites, ORGS, READ);
const state = { topic: 'all', who: Object.keys(WHO), since: 0, id: null, zoom: false, more: false, moreSites: false };
let sum, order, focusId;

/* Small element builders. Text always goes in as text, never as HTML. */
function el(tag, attrs, ...kids) { const e = document.createElement(tag); for (const k in attrs) if (attrs[k] !== undefined) e.setAttribute(k, attrs[k]); e.append(...kids); return e; }
function svg(tag, attrs, ...kids) { const e = document.createElementNS(NS, tag); for (const k in attrs) e.setAttribute(k, attrs[k]); e.append(...kids); return e; }
/* One shape per group, so color is never the only sign. */
function mark(who, x, y, r) {
  const a = { class: who, 'stroke-width': r * .28 };
  if (who === 'state') return svg('circle', { ...a, cx: x, cy: y, r });
  if (who === 'usgs') return svg('rect', { ...a, x: x - r * .9, y: y - r * .9, width: r * 1.8, height: r * 1.8 });
  if (who === 'fed') return svg('path', { ...a, d: `M${x} ${y - r * 1.15}L${x + r * 1.1} ${y + r * .85}H${x - r * 1.1}Z` });
  return svg('path', { ...a, d: `M${x} ${y - r * 1.3}L${x + r * 1.3} ${y}L${x} ${y + r * 1.3}L${x - r * 1.3} ${y}Z` });
}
const icon = who => svg('svg', { viewBox: '-7 -7 14 14', 'aria-hidden': 'true' }, mark(who, 0, 0, 4.6));
const swatch = n => svg('svg', { viewBox: '0 0 26 18', preserveAspectRatio: 'none', 'aria-hidden': 'true' }, n < 5 ? svg('rect', { width: 26, height: 18, class: 'f' + n }) : svg('path', { d: 'M-4 18L14 0M5 18L23 0M14 18L32 0', stroke: '#2b2b2b', 'stroke-width': 3 }));

/* ---- map ---- */
const root = svg('svg', { viewBox: `0 0 ${BASIN.w} ${BASIN.h}`, role: 'group', 'aria-label': `Subwatersheds of ${BASIN.title}`, 'aria-describedby': 'maphelp' });
const defs = svg('defs', {}, svg('pattern', { id: 'hatch', width: 9, height: 9, patternUnits: 'userSpaceOnUse', patternTransform: 'rotate(45)' }, svg('rect', { width: 9, height: 9, fill: '#fff' }), svg('rect', { width: 3.4, height: 9, fill: '#2b2b2b' })));
const clip = svg('clipPath', { id: 'edge' }, ...UNITS.map(u => svg('path', { d: u.d }))); defs.append(clip);
const shapes = {}, gUnits = svg('g'), gLand = svg('g', { 'aria-hidden': 'true' }), gRing = svg('g', { 'aria-hidden': 'true' }), gDots = svg('g', { class: 'dots', 'aria-hidden': 'true' }), gText = svg('g', { class: 'text', 'aria-hidden': 'true' });
for (const u of UNITS) { gUnits.append(shapes[u.id] = svg('path', { class: 'u', d: u.d, role: 'button', tabindex: -1, 'data-id': u.id }, svg('title'))); }
for (const [n, d] of Object.entries(BASIN.rivers)) gLand.append(svg('path', { d, class: 'casing', 'stroke-width': n === BASIN.main ? 5.5 : 3.6 }));
for (const [n, d] of Object.entries(BASIN.rivers)) gLand.append(svg('path', { d, class: 'river', 'stroke-width': n === BASIN.main ? 3.2 : 1.7 }));
for (const l of BASIN.lakes) gLand.append(svg('path', { d: l.d, class: 'lake', 'clip-path': 'url(#edge)' }));
/* The group's own partners and work areas, when it sent a list. */
const PLACES = BASIN.places || [], gPlaces = svg('g', { class: 'places', 'aria-hidden': 'true' }), badge = (p, x, y, r) => svg('g', { class: p.kind }, p.kind === 'partner' ? svg('rect', { x: x - r, y: y - r, width: 2 * r, height: 2 * r }) : svg('circle', { cx: x, cy: y, r: r * 1.1 }), svg('text', { x, y: y + r * .45, 'font-size': r * 1.4 }, String(p.no)));
root.append(defs, gUnits, gLand, gRing, gDots, gText, gPlaces); $('map').append(root);

let box = [0, 0, BASIN.w, BASIN.h];
const scale = () => ($('map').clientWidth || 700) / box[2];       // screen pixels per drawing unit
function drawView() {
  box = [0, 0, BASIN.w, BASIN.h];
  if (state.zoom && state.id) {
    const b = shapes[state.id].getBBox(), w = Math.max(b.width * 1.5, b.height * 1.5 * BASIN.w / BASIN.h, 90), h = w * BASIN.h / BASIN.w;
    box = [b.x + b.width / 2 - w / 2, b.y + b.height / 2 - h / 2, w, h];
  }
  root.setAttribute('viewBox', box.map(v => v.toFixed(1)).join(' '));
  const k = scale(), small = $('map').clientWidth < 520, r = (state.zoom ? 5.5 : small ? 2.6 : 3.9) / k;
  defs.firstChild.setAttribute('patternTransform', `rotate(45) scale(${(small ? .6 : .85) / k})`);
  gDots.replaceChildren(...shown.map(s => mark(ORGS[s.o][1], s.x, s.y, r)));
  const taken = [], R = (small ? 7 : 8.5) / k;
  gPlaces.replaceChildren(...PLACES.filter(p => p.h).map(p => svg('path', { d: BY[p.h].d, class: 'area' })), ...PLACES.map(p => {
    let [x, y] = p.c; for (let i = 0; i < 160 && taken.some(t => Math.abs(t[0] - x) < 2.3 * R && Math.abs(t[1] - y) < 2.3 * R); i++) { const a = i * .8, d = R * (2.3 + i * .12); x = p.c[0] + d * Math.cos(a); y = p.c[1] + d * Math.sin(a); }
    taken.push([x, y]); return svg('g', {}, svg('path', { class: 'lead', d: `M${p.c}L${x} ${y}` }), badge(p, x, y, R));
  }));
  const px = (small ? 11 : 13) / k, text = [];
  const label = (c, n, cls) => {      // a name moves up or down when a numbered mark sits on it, and stays away when there is no room
    const w = n.length * px * .29, free = [0, -1, 1].map(i => c[1] + i * (R * 1.2 + px)).find(y => !taken.some(t => Math.abs(t[0] - c[0]) < w + R * 1.1 && Math.abs(t[1] - y + px * .35) < R * 1.1 + px * .5));
    if (free !== undefined) text.push(svg('text', { ...cls, x: c[0], y: free, 'font-size': px }, n));
  };
  if (!small || state.zoom) for (const l of BASIN.labels) label(l.c, l.n, { class: 'rv' });
  for (const t of BASIN.towns) if (!small || state.zoom || t.big) label(t.c, t.n, {});
  gText.replaceChildren(...text);
}
function drawRing() {
  const on = document.activeElement && document.activeElement.dataset.id && document.activeElement.classList.contains('u') ? document.activeElement.dataset.id : null, r = [];
  if (state.id) r.push(svg('path', { d: BY[state.id].d, class: 'ring' }), svg('path', { d: BY[state.id].d, class: 'ring2' }));
  if (on && on !== state.id) r.push(svg('path', { d: BY[on].d, class: 'ring' }), svg('path', { d: BY[on].d, class: 'ring2 focus' }));
  gRing.replaceChildren(...r);
}
let shown = [];

/* ---- words ---- */
function answer() {
  if (!state.who.length) return 'Choose at least one group to see its sites.';
  const v = Object.values(sum), fresh = v.filter(s => s.shade < 2).length, never = v.filter(s => !s.last).length, old = v.filter(s => s.last && !s.counts).length, t = TOPICS[state.topic][1];
  const what = state.topic === 'all' ? 'a public record of any kind' : `a public record of ${t}`;
  const tail = [];
  if (old) tail.push(`${old} ${old === 1 ? 'has' : 'have'} only older records`);
  tail.push(never ? `${never} ${never === 1 ? 'has' : 'have'} none at all` : 'None is fully blank');
  return `${fresh} of ${UNITS.length} subwatersheds have ${what} from the last 5 years. ${tail.join(' and ')}.`;
}
function timeline(s) {
  const y1 = +READ.slice(0, 4), keys = Object.keys(s.years).map(Number), rec = s.recFrom ? [Math.max(+s.recFrom.slice(0, 4), state.since), +s.recTo.slice(0, 4)] : null;
  if (!keys.length && !rec) return '';
  const y0 = Math.min(Math.floor(Math.min(...keys, rec ? rec[0] : y1) / 10) * 10, y1 - 16), top = Math.max(1, ...Object.values(s.years)), W = 380, x = y => (y - y0) / (y1 + 1 - y0) * W, w = Math.max(W / (y1 + 1 - y0) - 1, 1.2), g = svg('svg', { viewBox: `0 0 ${W} 92`, 'aria-hidden': 'true' });
  for (const y of keys) { const h = Math.max(s.years[y] / top * 56, 2); g.append(svg('rect', { class: 'b', x: x(y), y: 58 - h, width: w, height: h })); }
  g.append(svg('line', { x1: 0, x2: W, y1: 58.5, y2: 58.5 }));
  for (const [a, b] of s.runs) g.append(svg('rect', { class: 'r', x: x(a), y: 63, width: Math.max(x(b + 1) - x(a), 2), height: 5 }));
  const step = y1 - y0 > 60 ? 20 : y1 - y0 > 25 ? 10 : 5;
  for (let y = Math.ceil(y0 / step) * step; y <= y1 - step * .4; y += step) g.append(svg('text', { x: Math.max(x(y), 0), y: 86, 'text-anchor': x(y) < 12 ? 'start' : 'middle' }, String(y)));
  g.append(svg('text', { x: W, y: 86, 'text-anchor': 'end' }, String(y1)));
  const best = keys.sort((a, b) => s.years[b] - s.years[a])[0], cap = [];
  if (keys.length) cap.push(`Blue bars: sampling days per year. Busiest year: ${best}, with ${plural(s.years[best], 'day')}.`);
  if (rec) cap.push(`Green line: ${s.live ? 'instruments that record by themselves, still running' : `instruments that recorded by themselves, last in ${rec[1]}`}.`);
  return el('figure', { class: 'time' }, g, el('figcaption', {}, cap.join(' ')));
}
/* Who measures: one row per organization for the chosen question. */
function whoTable() {
  const o = {};
  for (const s of shown) { const p = pick(s, state, ORGS), r = o[s.o] || (o[s.o] = { sites: 0, days: 0, last: '' }); r.sites++; r.days += p.days; if (p.last > r.last) r.last = p.last; }
  const body = Object.entries(o).sort((a, b) => b[1].days - a[1].days).map(([k, r]) => el('tr', {}, el('td', {}, icon(ORGS[k][1]), ORGS[k][0]), ...[r.sites, r.days, +r.last.slice(0, 4)].map((n, i) => el('td', {}, i < 2 ? n.toLocaleString('en-US') : String(n)))));
  return el('table', { class: 'who' }, el('thead', {}, el('tr', {}, ...['Who', 'Sites', 'Sampling days', 'Newest'].map(h => el('th', { scope: 'col' }, h)))), el('tbody', {}, ...body));
}
function drawDetail() {
  const d = $('detail');
  $('picked').textContent = state.id ? `${BY[state.id].n}. ${headline(sum[state.id], state, READ)}.` : 'Pick a subwatershed to see its sites.';
  $('zoom').disabled = !state.id; $('zoom').textContent = state.zoom ? 'Show the whole basin' : 'Zoom in';
  if (!state.id) {
    d.replaceChildren(el('h2', {}, 'Who measures the river'), el('p', {}, `${TOPICS[state.topic][0]}, whole basin${state.since ? `, since ${state.since}` : ''}. Pick a place on the map to see its own sites.`), whoTable(),
      el('p', {}, `Behind this map: ${plural(SITES.sites.length, 'site')} with public records on streams, lakes, canals and wetlands. Another ${SITES.empty} places are registered, yet hold no sample we could count.`));
    return;
  }
  const s = sum[state.id], u = s.unit, f = state, facts = [];
  const fact = (a, b) => facts.push(el('div', {}, el('dt', {}, a), el('dd', {}, b)));
  if (s.days) { fact('First sample', day(s.first)); fact('Last sample', day(s.lastSample)); }
  if (s.sites.length) { fact(f.since ? `Sampling days since ${f.since}` : 'Sampling days', s.days.toLocaleString('en-US')); fact('Sites', String(s.sites.length)); }
  const kids = [el('h2', {}, u.n), el('p', { class: 'code' }, `Subwatershed ${u.id}, ${sqmi(u.km)} square miles. ${TOPICS[f.topic][0]}.`), el('p', { class: 'age' }, headline(s, f, READ) + '.')];
  if (f.since && s.last && !s.counts) kids.push(el('p', {}, `Nothing since ${f.since}.`));
  if (s.live && s.lastSample) kids.push(el('p', {}, `Last sample by hand ${ago(s.lastSample, READ)}.`));
  kids.push(el('p', {}, missing(s, f, ALL, READ)));
  if (facts.length) kids.push(el('dl', { class: 'facts' }, ...facts));
  const t = timeline(s); if (t) kids.push(t);
  if (s.sites.length) {
    const max = state.moreSites ? 1e9 : 6, ul = el('ul', { class: 'sites' });
    for (const p of s.sites.slice(0, max)) {
      const o = ORGS[p.site.o], other = p.site.h.filter(h => h !== u.id).map(h => BY[h].n), bits = [];
      if (p.lastSample) bits.push(p.first === p.lastSample ? `Sampled once, on ${day(p.first)}.` : `${day(p.first)} to ${day(p.lastSample)}, ${plural(p.days, 'sampling day')}${f.since ? ` since ${f.since}` : ''}.`);
      if (p.rec) bits.push(daysBetween(p.rec[1], READ) <= 45 ? `Instrument recording since ${p.rec[2][p.rec[2].length - 1][0]}.` : `Instrument record ${p.rec[0].slice(0, 4)} to ${p.rec[1].slice(0, 4)}.`);
      if (other.length) bits.push(`On the border, so it also counts for ${other.join(' and ')}.`);
      ul.append(el('li', {}, icon(o[1]), el('div', {}, el('b', {}, p.site.n), el('span', {}, `${o[0]}, ${p.site.t}`), el('span', {}, bits.join(' ')))));
    }
    kids.push(el('h3', {}, 'Sites, newest first'), ul);
    if (s.sites.length > 6) { const b = el('button', { type: 'button', id: 'allsites' }, state.moreSites ? 'Show fewer sites' : `Show all ${s.sites.length} sites`); b.addEventListener('click', () => { state.moreSites = !state.moreSites; drawDetail(); $('allsites').focus(); }); kids.push(b); }
  }
  const x = Object.entries(u.x).map(([k, n]) => `${k} (${n})`);
  if (x.length) kids.push(el('p', { class: 'code' }, `Registered here but not counted as river sites: ${x.join(', ')}.`));
  d.replaceChildren(...kids); d.scrollTop = 0;
}
function drawList() {
  const max = state.more ? order.length : 10;
  $('rank').replaceChildren(...order.slice(0, max).map((s, i) => {
    const b = el('button', { type: 'button', 'data-id': s.unit.id, 'aria-pressed': String(s.unit.id === state.id) }, el('span', { class: 'no' }, String(i + 1)), swatch(s.shade), el('span', { class: 'nm' }, s.unit.n), el('span', { class: 'ag' }, headline(s, state, READ)), el('span', { class: 'ms' }, missing(s, state, ALL, READ)));
    return el('li', {}, b);
  }));
  $('more').textContent = state.more ? 'Show only the first 10' : `Show all ${UNITS.length} subwatersheds`; $('more').setAttribute('aria-expanded', String(state.more));
  $('blindnote').textContent = `The longest silences for ${state.topic === 'all' ? 'any measurement' : TOPICS[state.topic][1]}, from the groups chosen above. Places without any record come first, larger ones on top.`;
}
function update() {
  sum = summarize(UNITS, SITES.sites, ORGS, state, READ); order = rank(sum);
  shown = SITES.sites.filter(s => { const p = pick(s, state, ORGS); return p && p.on; });
  for (const u of UNITS) { const s = sum[u.id], e = shapes[u.id], say = `${u.n}. ${headline(s, state, READ)}.`; e.setAttribute('class', 'u f' + s.shade); e.setAttribute('aria-label', say); e.setAttribute('aria-pressed', String(u.id === state.id)); e.firstChild.textContent = say; }
  $('answer').textContent = answer();
  $('legend').replaceChildren(...[...AGES, state.since ? `Nothing since ${state.since}` : 'No public record'].map((t, i) => el('li', {}, swatch(i), t)));
  drawView(); drawDetail(); drawList(); drawRing();
}
function choose(id, move) {
  state.id = id; state.moreSites = false; if (!id) state.zoom = false;
  if (id) rove(id);
  for (const u of UNITS) shapes[u.id].setAttribute('aria-pressed', String(u.id === id));
  for (const b of $('rank').querySelectorAll('button')) b.setAttribute('aria-pressed', String(b.dataset.id === id));
  drawView(); drawDetail(); drawRing();
  if (move) $('detail').focus({ preventScroll: true });
  if (move === 'scroll' || (move && innerWidth < 941)) (innerWidth < 941 ? $('detail') : document.querySelector('.board')).scrollIntoView({ block: 'start' });
}
function rove(id) { if (focusId) shapes[focusId].setAttribute('tabindex', -1); focusId = id; shapes[id].setAttribute('tabindex', 0); }

/* ---- controls ---- */
for (const [k, [label]] of Object.entries(TOPICS)) { const i = el('input', { type: 'radio', name: 'topic', value: k }); i.checked = k === state.topic; $('topic').append(el('label', {}, i, label)); }
for (const [k, label] of Object.entries(WHO)) { const i = el('input', { type: 'checkbox', name: 'who', value: k }); i.checked = true; $('who').append(el('label', {}, i, icon(k), label)); }
$('since').value = '0';
$('filters').addEventListener('change', () => {
  state.topic = document.querySelector('[name=topic]:checked').value; state.who = [...document.querySelectorAll('[name=who]:checked')].map(i => i.value); state.since = +$('since').value; update();
});
$('filters').addEventListener('submit', e => e.preventDefault());
gUnits.addEventListener('click', e => { const p = e.target.closest('.u'); if (p) { choose(p.dataset.id === state.id && !state.zoom ? null : p.dataset.id); p.focus({ preventScroll: true }); } });
gUnits.addEventListener('focusin', drawRing); gUnits.addEventListener('focusout', () => setTimeout(drawRing));
const DIR = { ArrowRight: [1, 0], ArrowLeft: [-1, 0], ArrowDown: [0, 1], ArrowUp: [0, -1] };
gUnits.addEventListener('keydown', e => {
  const id = e.target.dataset.id;
  if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); choose(id); }
  else if (e.key === 'Escape') choose(null);
  else if (DIR[e.key]) {
    e.preventDefault(); const [dx, dy] = DIR[e.key], c = BY[id].c; let best = null, low = Infinity;
    for (const u of UNITS) { const x = u.c[0] - c[0], y = u.c[1] - c[1], along = x * dx + y * dy, off = Math.abs(x * dy) + Math.abs(y * dx); if (u.id !== id && along > 2 && along + off * 2 < low) { low = along + off * 2; best = u.id; } }
    if (best) { rove(best); shapes[best].focus({ preventScroll: true }); }
  }
});
$('rank').addEventListener('click', e => { const b = e.target.closest('button'); if (b) choose(b.dataset.id, 'scroll'); });
$('more').addEventListener('click', () => { state.more = !state.more; drawList(); });
$('zoom').addEventListener('click', () => { state.zoom = !state.zoom; drawView(); drawRing(); $('zoom').textContent = state.zoom ? 'Show the whole basin' : 'Zoom in'; });
$('csv').addEventListener('click', () => {
  const a = el('a', { href: URL.createObjectURL(new Blob([toCSV(order, state, ALL, READ)], { type: 'text/csv;charset=utf-8' })), download: `${BASIN.slug}-blind-spots-${state.topic}.csv` });
  a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
});
let wait; new ResizeObserver(() => { clearTimeout(wait); wait = setTimeout(drawView, 80); }).observe($('map'));
if (PLACES.length) document.querySelector('.mapbox').append(el('section', { id: 'places', 'aria-label': 'Partners and work areas' }, el('p', { class: 'legendhead' }, 'Partners (square) and work areas (round), from the list of the group'),
  el('ol', {}, ...PLACES.map(p => el('li', {}, svg('svg', { viewBox: '-9 -9 18 18', class: 'places', 'aria-hidden': 'true' }, badge(p, 0, 0, 7.5)), el('span', {}, el('b', {}, p.n), (p.note ? `, ${p.note}` : '') + (p.h ? ` (${BY[p.h].n})` : '')))))));
rove(UNITS[0].id); update();
