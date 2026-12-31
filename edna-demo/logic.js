/* All rules of the demo: checks, confidence rules, history, diversity numbers, exports, roles. No page code. Nothing in here changes what it is given. */
(function (root, make) { if (typeof module === 'object') module.exports = make(require('./data.js')); else root.Logic = make(root.DATA); })(typeof self !== 'undefined' ? self : this, function (DATA) {
'use strict';

// ---------- small tools ----------
const clean = s => typeof s === 'number' ? String(s) : String(s ?? '').replace(/[\u200B-\u200D\uFEFF]/g, '').replace(/[\s\u00A0]+/g, ' ').trim();
const norm = s => clean(s).toLowerCase();
const headKey = s => norm(s).replace(/%/g, 'percent').replace(/[^a-z0-9]/g, '');
const NUMBERS = new Intl.NumberFormat('en-US', { maximumFractionDigits: 6 }), num = n => NUMBERS.format(Number(n)); // one format for all: a new one for each number took seconds with 20,000 rows
const many = (n, one, more = one + 's') => `${num(n)} ${n === 1 ? one : more}`;
const newId = p => p + Array.from({ length: 3 }, () => Math.random().toString(36).slice(2, 7).padEnd(5, '0')).join('');
const sorted = o => Object.values(o).sort((a, b) => a.name.localeCompare(b.name));
function distance(a, b) { // letters to change to get from a to b
  let row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++) next[j] = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (a[i - 1] !== b[j - 1]));
    row = next;
  }
  return row[b.length];
}
function nearest(text, names, loose = 0.34) {
  const t = norm(text); let best = null, far = Infinity;
  for (const n of names) { const d = distance(t, norm(n)); if (d < far) { far = d; best = n; } }
  return best && far <= Math.max(1, Math.floor(Math.max(t.length, best.length) * loose)) ? best : null;
}
function miles(aLat, aLon, bLat, bLon) {
  const r = Math.PI / 180, h = Math.sin((bLat - aLat) * r / 2) ** 2 + Math.cos(aLat * r) * Math.cos(bLat * r) * Math.sin((bLon - aLon) * r / 2) ** 2;
  return 3958.8 * 2 * Math.asin(Math.min(1, Math.sqrt(h)));
}
const listed = (list, most = 6) => { const a = list.length > most ? [...list.slice(0, most), `${num(list.length - most)} more`] : list; return a.length < 2 ? a.join('') : `${a.slice(0, -1).join(', ')} and ${a.at(-1)}`; };
/** [2, 3, 4, 9] gives "rows 2 to 4 and 9" */
const rowsText = rows => inRows(rows);
function inRows(rows) {
  const runs = []; for (const n of [...new Set(rows)].sort((a, b) => a - b)) { const last = runs.at(-1); if (last && last[1] === n - 1) last[1] = n; else runs.push([n, n]); }
  return (rows.length === 1 ? 'row ' : 'rows ') + listed(runs.flatMap(([a, b]) => a === b ? [num(a)] : b === a + 1 ? [num(a), num(b)] : [`${num(a)} to ${num(b)}`]));
}

// ---------- outlines of the ponds ----------
const PONDS = DATA.ponds, BESIDE = 0.1; // miles: a sample taken from the shore, and our outlines are simplified
const NEAR = 300 / 1609.344; // 300 meters in miles: a new place this near to one we know may be the same
const inRing = (lat, lon, ring) => { let odd = false; for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) { const [a, b] = ring[i], [c, d] = ring[j]; if ((a > lat) !== (c > lat) && lon < (d - b) * (lat - a) / (c - a) + b) odd = !odd; } return odd; };
const pondAt = (lat, lon) => PONDS.find(p => p.rings.reduce((odd, r) => odd !== inRing(lat, lon, r), false)) || null;
/** Miles from a point to the outline of a pond, 0 inside it. */
function milesToPond(pond, lat, lon) {
  if (pondAt(lat, lon) === pond) return 0;
  const ky = 69.09, kx = ky * Math.cos(lat * Math.PI / 180); let best = Infinity;
  for (const ring of pond.rings) for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const ax = (ring[j][1] - lon) * kx, ay = (ring[j][0] - lat) * ky, dx = (ring[i][1] - lon) * kx - ax, dy = (ring[i][0] - lat) * ky - ay, t = Math.max(0, Math.min(1, -(ax * dx + ay * dy) / (dx * dx + dy * dy || 1)));
    best = Math.min(best, Math.hypot(ax + t * dx, ay + t * dy));
  }
  return best;
}
const pad = n => String(n).padStart(2, '0');
const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const dateText = iso => { const [y, m, d] = iso.split('-').map(Number); return `${SHORT[m - 1]}${d ? ' ' + d + ',' : ''} ${y}`; };
const isoOf = (y, m, d) => { const t = new Date(Date.UTC(y, m - 1, d)); return t.getUTCFullYear() === y && t.getUTCMonth() === m - 1 && t.getUTCDate() === d ? `${y}-${pad(m)}-${pad(d)}` : null; };
const serialToIso = v => new Date(Math.round((Math.floor(v) - 25569) * 864e5)).toISOString().slice(0, 10);

// ---------- who may do what ----------
const ROLES = { view: 'View only', entry: 'Data entry', admin: 'Administrator' };
// Data entry removes one result at a time. Many at once is for an administrator.
const ENTRY = ['look', 'export', 'upload', 'edit', 'remove', 'decide', 'save'];
const ALLOWED = { view: ['look', 'export'], entry: ENTRY, admin: [...ENTRY, 'removeMany', 'people', 'sites', 'measures', 'species', 'rules', 'backup', 'exactPlaces'] };
/** The one place that says what each role may do. */
const can = (role, action) => Object.hasOwn(ALLOWED, role) && ALLOWED[role].includes(action);

// ---------- columns ----------
const MARKERS = ['12S MiFish', '12S Riaz', '16S', '18S', 'COI'], NO_MARKER = 'Not known yet'; // a person asks the lab, and the results wait
const GROUPS = ['Fish', 'Bird', 'Mammal', 'Reptile or amphibian', 'Other'];
const BASE = [
  { id: 'sample', head: 'Sample ID', say: 'sample ID', add: 'a sample ID', help: 'Your own name for the water sample. The same name on every row of that sample.', also: ['sample', 'samplename', 'samplenumber', 'samplecode', 'sampleno', 'sampname'] },
  { id: 'site', head: 'Site', say: 'site', add: 'a site', help: 'Choose the place from the list.', also: ['sitename', 'location', 'pond', 'station', 'place', 'siteid'] },
  { id: 'date', head: 'Collection date', say: 'collection date', add: 'a date', help: 'The day the water was taken, like 9/15/2026.', also: ['date', 'datecollected', 'sampledate', 'eventdate', 'collected', 'samplingdate', 'dateofcollection', 'day', 'collectiondate'] },
  { id: 'lat', head: 'Latitude', say: 'latitude', add: 'the latitude', help: 'The north number, like 41.3373.', also: ['lat', 'decimallatitude', 'y'], ask: ['y'] },
  { id: 'lon', head: 'Longitude', say: 'longitude', add: 'the longitude', help: 'The west number, with a minus sign, like -70.7772.', also: ['lon', 'long', 'lng', 'decimallongitude', 'x'], ask: ['x'] },
  { id: 'marker', head: 'Marker', say: 'marker', add: 'a marker', help: 'The piece of DNA the lab looked at. Choose from the list.', also: ['gene', 'targetgene', 'primer', 'markergene', 'assay'] },
  { id: 'species', head: 'Scientific name', say: 'scientific name', add: 'the scientific name', help: 'The Latin name. Choose from the list.', also: ['species', 'taxon', 'taxonomy', 'name', 'speciesname', 'latinname', 'organism'], ask: ['name'] },
  { id: 'reads', head: 'Number of reads', say: 'number of reads', add: 'the number of reads', help: 'How many times the lab read this DNA. A whole number, 1 or more. In a control sample where nothing was found, write 0 and leave the name, the match and the coverage empty.', also: ['reads', 'readcount', 'count', 'counts', 'numreads', 'totalreads', 'noofreads', 'numberofreads', 'organismquantity'], ask: ['totalreads'] },
  { id: 'match', head: 'Percent match', say: 'percent match', add: 'the percent match', help: 'How close the DNA is to the known species, 0 to 100, like 99.4.', also: ['match', 'pident', 'identity', 'percentidentity', 'matchpercent', 'percidentity', 'similarity', 'percentid', 'id'], ask: ['pident', 'identity', 'similarity', 'percentid', 'id'] },
  { id: 'coverage', head: 'Percent coverage', say: 'percent coverage', add: 'the percent coverage', help: 'How much of the DNA piece was compared, 0 to 100, like 98.', also: ['coverage', 'querycoverage', 'percentquerycoverage', 'qcov', 'coveragepercent', 'cover', 'percentcov', 'cov'], ask: ['qcov', 'cover', 'percentcov', 'cov'] },
  { id: 'replicate', head: 'Replicate', say: 'replicate number', add: 'the replicate number', help: 'Which repeat of the same sample this is: 1, 2, 3 and so on.', also: ['rep', 'replicatenumber', 'pcrreplicate', 'repeat', 'replicateno', 'repno'] },
  { id: 'control', head: 'Control sample', say: 'answer under Control sample', add: 'yes or no', help: 'Write “yes” for clean water taken to check for stray DNA, “no” for pond water. For a control, write the site and the day of the samples it belongs to.', also: ['control', 'negativecontrol', 'blank', 'iscontrol', 'negcontrol', 'fieldblank', 'controlsampleyesno'], ask: ['blank', 'fieldblank'] }
];
const measureHead = m => m.unit ? `${m.name} (${m.unit})` : m.name;
/** The columns of the template today: the fixed ones and every measurement an administrator added. */
const columns = state => [...BASE, ...(state ? sorted(state.measures).map(m => ({ id: m.id, head: measureHead(m), say: m.name.toLowerCase(), help: `A number from ${m.min} to ${m.max}. Leave it empty if it was not measured.`, also: [headKey(m.name)], measure: m })) : [])];

// ---------- reading headings ----------
const IGNORED = ['whattofix'];
const COMMON = ['commonname', 'common', 'fish', 'fishname', 'animal', 'vernacularname', 'englishname'];
// headings and words that speak of leaving a row out, or of trouble with it
const TROUBLE = /\b(exclu\w*|flag\w*|omit\w*|drop(ped)?|reject\w*|discard\w*|remov\w*|ignor\w*|invalid|fail\w*|problems?|issues?|warnings?|leak\w*|contam\w*|bad|outliers?|suspect|re-?do|re-?run|void|do not use)\b/i;
const REMARK = /\b(use|usable|keep|valid\w*|qc|qa|qa ?qc|quality|status|pass(ed)?|comments?|remarks?|notes?)\b/i;
const SPEAKS = /\b(exclu\w*|omit\w*|do(n.?t| not) (use|store|count|include|keep)|not (use|usable|valid|ok|good)|reject\w*|discard\w*|ignore\w*|invalid|leak\w*|contam\w*|fail(ed|ure|s)?|bad|spill\w*|broken|problems?|suspect|wrong|error|void|re-?do|re-?run|low (quality|yield|volume)|clogg\w*|mix(ed)?[ -]?up|mislabel\w*|damaged|lost|warning)\b/i;
const aboutRows = head => { const t = clean(head).replace(/([a-z])([A-Z])/g, '$1 $2').replace(/[_./-]+/g, ' '); return TROUBLE.test(t) || REMARK.test(t); };
const wordsOf = t => clean(t).replace(/([a-z])([A-Z])/g, '$1 $2').replace(/[_./-]+/g, ' ');
/** Columns beside the results that say something about them. columns: [{ i, v: heading }]. Gives null, or the texts, the rows, and the rows whose text is not plainly fine. */
function remarks(columns, lines) {
  const parts = [], rows = new Set(), bad = new Set(), told = new Map(), word = c => clean(c.kind === 'yesno' ? (c.v ? 'yes' : 'no') : c.kind === 'date' ? dateText(serialToIso(c.v)) : c.v);
  for (const { i, v } of columns) {
    const head = wordsOf(v), filled = lines.filter(l => !empty(l.cells[i])), against = TROUBLE.test(head); if (!filled.length || !(against || REMARK.test(head) || filled.some(l => l.cells[i].kind === 'text' && SPEAKS.test(wordsOf(l.cells[i].v))))) continue;
    const fine = against ? /^(no|n|0|false|none|ok|okay|clean|-+|n\/?a)$/i : /^(yes|y|1|true|ok|okay|pass|passed|good|fine|valid|keep|use|none|accepted|-+|n\/?a)$/i, by = new Map();
    for (const l of filled) { const t = word(l.cells[i]); rows.add(l.n); if (!fine.test(t)) bad.add(l.n); by.set(t, [...(by.get(t) || []), l.n]); told.set(l.n, [told.get(l.n), `“${clean(v)}” says “${t}”`].filter(Boolean).join(', ')); }
    parts.push(`The column “${clean(v)}” says ${listed([...by].map(([t, ns]) => `“${t.slice(0, 80)}” (${inRows(ns)})`), 4)}.`);
  }
  return parts.length ? { text: parts.join(' '), rows: [...rows].sort((a, b) => a - b), bad, told, choices: bad.size && bad.size < rows.size ? [['keep', 'Yes, store all of them'], ['drop', `No, leave out ${inRows([...bad])}`]] : bad.size ? [['keep', 'Yes, store them'], ['drop', 'No, leave them out']] : [['keep', 'Yes, store them'], ['stop', 'No, I will correct the file']] } : null;
}
/** Colors that only a few rows (or columns) have. items: [{ at: its place, n: its number in Excel, marks: colors }]. A striped table is no sign, and neither is a sheet that is colored all over.
    Gives { few: those items, many: true when most of them have a color of their own }. */
function oddLooks(items) {
  const by = new Map(), all = items.length, few = new Set(); items.forEach((x, at) => { for (const m of x.marks) by.set(m, [...(by.get(m) || []), at]); });
  const striped = at => at.length > 2 && [i => i, i => items[i].n].some(f => [2, 3, 4].some(p => { const rest = f(at[0]) % p, room = items.filter((_, i) => f(i) % p === rest).length; return at.every(i => f(i) % p === rest) && at.length >= .8 * room; }));
  for (const at of by.values()) if (all > 1 && at.length <= all / 2 && !striped(at)) at.forEach(i => few.add(items[i]));
  return few.size > all / 2 && few.size > 1 ? { few: [], many: true } : { few: [...few], many: false };
}
const colorsOf = cells => [...new Set(cells.filter(Boolean).flatMap(c => [c.fill && 'fill ' + c.fill, c.ink && 'ink ' + c.ink]).filter(Boolean))];
function findHeader(grid, state) {
  const keys = new Set(columns(state).flatMap(c => [headKey(c.head), ...c.also])); let best = { hits: -1 };
  for (const row of grid.rows.slice(0, 15)) {
    const hits = new Set(row.cells.filter(Boolean).map(c => headKey(c.v)).filter(k => keys.has(k))).size;
    if (hits > best.hits) best = { hits, n: row.n, row };
  }
  return best;
}
const colLetter = i => { let s = ''; for (i++; i > 0; i = Math.floor((i - 1) / 26)) s = String.fromCharCode(65 + (i - 1) % 26) + s; return s; };
const colsText = cs => cs.at(-1).i - cs[0].i === cs.length - 1 ? `columns ${colLetter(cs[0].i)} to ${colLetter(cs.at(-1).i)}` : `columns ${listed(cs.map(c => colLetter(c.i)))}`;
const isWhole = c => c && !c.formula && (c.kind === 'number' ? Number.isInteger(c.v) && c.v >= 0 : c.kind === 'text' && /^\d{1,3}(,?\d{3})*$/.test(clean(c.v)));
const mostlyNumbers = (grid, n, i) => { const all = grid.rows.filter(r => r.n > n && r.cells[i]).map(r => r.cells[i]); return all.length > 0 && all.filter(c => c.kind === 'number').length >= all.length / 2; };
/** Is this a lab sheet with one column for each sample? Then there is a column with species, no column for the sample or the reads, and two or more columns of whole numbers with headings of their own. */
function wideShape(grid, state) {
  const cols = columns(state), key = c => c ? headKey(c.v) : '', is = (id, c) => { const k = cols.find(x => x.id === id), t = key(c); return !!t && (t === headKey(k.head) || k.also.includes(t)); };
  for (const row of grid.rows.slice(0, 15)) {
    const species = row.cells.findIndex(c => is('species', c)); if (species < 0 || row.cells.some(c => is('sample', c) || is('reads', c))) continue;
    const own = row.cells.map((c, i) => ({ i, c })).filter(({ c, i }) => c && i !== species && clean(c.v) && !cols.some(k => is(k.id, c))), below = grid.rows.filter(r => r.n > row.n);
    const samples = own.filter(({ i }) => { const all = below.map(r => r.cells[i]).filter(Boolean); return all.every(isWhole); }).map(({ i, c }) => ({ i, name: clean(c.kind === 'date' ? dateText(serialToIso(c.v)) : c.v) }));
    if (samples.length >= 2 && samples.some(s => below.some(r => r.cells[s.i]))) return { n: row.n, species, samples };
  }
  return null;
}
function readHeader(grid, state) {
  const cols = columns(state), head = findHeader(grid, state), problems = [], notes = [], at = {}, exact = new Set(), unknown = [];
  const bad = text => problems.push({ row: null, code: 'heading', text });
  if (head.hits < 1) { bad(`No headings were found. The first row must hold the headings of the template: ${cols.filter(c => !c.measure).map(c => c.head).join(', ')}. Copy your rows into the template and upload again.`); return { at, problems, notes, n: grid.rows[0] ? grid.rows[0].n : 1, tidied: [], extra: [] }; }
  const wide = wideShape(grid, state);
  if (wide) { problems.push({ row: null, code: 'wide', text: `This sheet has one column for each sample (${listed(wide.samples.map(c => `“${c.name}”`), 4)}). The template has one row for each species in each replicate of a sample. Copy the numbers into the template and upload again.` }); return { at, problems, notes, n: wide.n, wide, tidied: [], extra: [] }; }
  const cells = Array.from({ length: Math.max(grid.cols, head.row.cells.length) }, (_, i) => ({ i, v: head.row.cells[i] ? clean(head.row.cells[i].v) : '' }));
  const twice = [];
  for (const c of cells) {
    if (!c.v) continue;
    const hit = cols.find(k => headKey(k.head) === headKey(c.v));
    if (!hit) { if (!IGNORED.includes(headKey(c.v))) unknown.push(c); continue; }
    if (hit.id in at) twice.push([hit, c]);
    else { at[hit.id] = c.i; exact.add(c.i); }
  }
  if (twice.length > 2) bad(`${num(twice.length)} headings are there twice, the second time in ${colsText(twice.map(([, c]) => c))}. It looks like a second table beside the first one. Put its rows below the others and upload again.`);
  else for (const [hit, c] of twice) bad(`The heading “${hit.head}” is there twice, in columns ${colLetter(at[hit.id])} and ${colLetter(c.i)}. Keep one of the two columns and upload again.`);
  const open = () => cols.filter(c => !(c.id in at)), tidied = [], took = new Map();
  const renamed = [], rename = (c, hit) => { at[hit.id] = c.i; renamed.push([c, hit]); }, read = (c, hit) => { at[hit.id] = c.i; took.set(hit.id, c); tidied.push(`Heading “${c.v}” read as “${hit.head}”.`); };
  const sayRenamed = () => renamed.length > 2 ? bad(`${num(renamed.length)} headings have other names than in the template. Change ${renamed.map(([c, hit]) => `“${c.v}” to “${hit.head}”`).join(', ')}, and upload again.`) : renamed.forEach(([c, hit]) => bad(`The heading “${c.v}” in column ${colLetter(c.i)} is not one we know. It looks like “${hit.head}”. Change the heading to “${hit.head}” and upload again.`));
  // everyday names (Date, Pond, Reads) are read. Two of them for the same thing need a person
  let rest = unknown.filter(c => { const key = headKey(c.v), k = cols.find(x => x.also.includes(key) && !(x.ask || []).includes(key)); if (!k) return true; if (!(k.id in at)) { read(c, k); return false; } if (!took.has(k.id)) return true; bad(`Both “${took.get(k.id).v}” and “${c.v}” could be “${k.head}”. Give the right one the heading “${k.head}” and upload again.`); return false; });
  let common = rest.findIndex(c => COMMON.includes(headKey(c.v))); if (common >= 0 && !('species' in at)) { read(rest[common], cols.find(c => c.id === 'species')); rest.splice(common, 1); common = rest.findIndex(c => COMMON.includes(headKey(c.v))); }
  common = common < 0 ? null : rest[common]; const genus = rest.find(c => headKey(c.v) === 'genus') || null;
  rest = rest.filter(c => { const hit = c !== common && c !== genus && open().find(k => k.also.includes(headKey(c.v))); if (hit) rename(c, hit); return !hit; });
  rest = rest.filter(c => { const name = c !== common && c !== genus && nearest(headKey(c.v), open().map(k => headKey(k.head)), 0.3), hit = name && open().find(k => headKey(k.head) === name && !(k.id === 'sample' && mostlyNumbers(grid, head.n, c.i))); if (hit) rename(c, hit); return !hit; });
  sayRenamed();
  const lost = open().filter(c => !c.measure), noPlace = ['lat', 'lon'].every(id => lost.some(c => c.id === id)), need = lost.filter(c => !(noPlace && ['lat', 'lon'].includes(c.id)));
  if (need.length > 2) bad(`${num(need.length)} columns are missing: ${need.map(c => `“${c.head}”`).join(', ')}. The template has them all. Add them with these headings and upload again.`);
  else for (const c of need) {
    const maybe = need.length === 1 && rest.length === 1 ? ` Column ${colLetter(rest[0].i)}, “${rest[0].v}”, may be the one.` : '';
    bad(`The column “${c.head}” is missing.${maybe} Add a column with the heading “${c.head}” and upload again.`);
  }
  const more = rest.filter(c => c !== genus);
  if (more.length > 5) notes.push(`${num(more.length)} columns are not part of the template, so they will not be stored: ${listed(more.map(c => `“${c.v}”`), 5)}.`);
  else for (const c of more) notes.push(`The column “${c.v}” is not part of the template, so it will not be stored.${mostlyNumbers(grid, head.n, c.i) ? ' An administrator can add it as a new measurement.' : ''}`);
  const bare = cells.filter(c => !c.v && grid.rows.some(r => r.n > head.n && r.cells[c.i])); if (bare.length > 2) bad(`${num(bare.length)} columns have entries but no heading (${colsText(bare)}). Give them headings, or empty them, and upload again. Is it a second table beside the first one? Then put its rows below the others.`);
  else for (const c of bare) bad(`Column ${colLetter(c.i)} has entries but no heading. Give it a heading or empty the column, and upload again.`);
  return { at, problems, notes, n: head.n, tidied, noPlace, common, genus, extra: rest.filter(c => c !== common && c !== genus) };
}

// ---------- reading one cell ----------
// Each reader gives { value }, with a note when we tidied something, or { what, fix } when a person must act.
const empty = c => !c || (c.kind === 'text' && !c.formula && !clean(c.v));
const show = c => { const s = clean(c.kind === 'date' ? dateText(serialToIso(c.v)) : c.v); return `“${s.length > 40 ? s.slice(0, 40) + '…' : s}”`; };
function readNumber(cell, col, { min = -Infinity, max = Infinity, whole = false, percent = false, eg } = {}) {
  const wrong = `has ${show(cell)} as the ${col.say}, which is not a number`, write = { what: wrong, fix: `Write it with digits only, like ${eg}` };
  let v, note;
  if (cell.kind === 'date') return { what: `has a date where the ${col.say} should be`, fix: `Write a number, like ${eg}` };
  if (cell.kind === 'yesno') return write;
  if (cell.kind === 'number') { v = cell.v; if (percent && cell.percent) { v = +(v * 100).toFixed(6); note = `read as ${v}`; } }
  else {
    let t = clean(cell.v).replace(/[\u2212\u2013]/g, '-');
    if (percent) t = t.replace(/\s*%$/, '');
    if (whole && /^[+-]?\d{1,3}(,\d{3})+$/.test(t)) t = t.replace(/,/g, '');
    if (/^[+-]?\d+,\d+$/.test(t)) return { what: `has ${show(cell)} as the ${col.say}, with a comma`, fix: whole ? `Write it with digits only, like ${eg}` : `Use a point, like ${t.replace(',', '.')}` };
    if (!/^[+-]?(\d+(\.\d*)?|\.\d+)(e[+-]?\d{1,2})?$/i.test(t)) return write;
    v = Number(t); note = `text “${clean(cell.v)}” read as the number ${v}`;
  }
  if (!Number.isFinite(v)) return write;
  if (percent && v > 0 && v <= 1) return { what: `has ${v} as the ${col.say}, which looks like a share and not a percent`, fix: `Write it as a percent, like ${v < 1 ? +(v * 100).toFixed(4) : 100}` };
  if (whole && !Number.isInteger(v)) return { what: `has ${v} as the ${col.say}, which is not a whole number`, fix: v > 0 && Number.isInteger(+(v * 1000).toFixed(6)) ? `Write a whole number, without the point, like ${eg}` : `Write a whole number, like ${eg}` };
  if (v < min || v > max) return { what: v < 0 && min >= 0 ? `has a ${col.say} below zero (${v})` : `has ${num(v)} as the ${col.say}, which cannot be right`, fix: Number.isFinite(min) ? `Write a ${whole ? 'whole ' : ''}number from ${num(min)} to ${num(max)}` : `Write a ${whole ? 'whole ' : ''}number up to ${num(max)}` };
  return { value: v, note };
}
function readDate(cell, today) {
  const asked = 'Write it as month, day and year, like 9/15/2026';
  const wrong = { what: `has ${show(cell)} as the collection date, which is not a date we can read`, fix: asked };
  let iso, note, turned;
  if (cell.kind === 'date') { if (cell.v < 1 || cell.v > 2958465) return { what: 'has a collection date that Excel cannot show', fix: asked }; iso = serialToIso(cell.v); }
  else if (cell.kind === 'number') {
    if (cell.v < 36526 || cell.v > 2958465) return wrong; // 36526 is January 1, 2000
    iso = serialToIso(cell.v); note = `Excel day number ${cell.v} read as ${dateText(iso)}`;
  } else if (cell.kind === 'text') {
    const t = clean(cell.v).replace(/[T ]\d{1,2}:\d{2}(:\d{2}(\.\d+)?)?\s*([ap]\.?m\.?|Z)?$/i, ''); let m, y, mo, d;
    if ((m = t.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/))) [y, mo, d] = [+m[1], +m[2], +m[3]];
    else if ((m = t.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4}|\d{2})$/))) {
      [mo, d, y] = [+m[1], +m[2], +m[3]]; if (m[3].length === 2) y += 2000; turned = isoOf(y, d, mo);
      if (mo > 12 && d <= 12) return { what: `has ${show(cell)} as the collection date, and there is no month ${mo}`, fix: `Write the month first, like ${d}/${mo}/${y}` };
    } else if ((m = t.match(/^([a-z]{3,9})\.? (\d{1,2})(?:st|nd|rd|th)?,? (\d{4})$/i)) || (m = t.match(/^(\d{1,2})(?:st|nd|rd|th)?[ -]([a-z]{3,9})\.?,?[ -](\d{4}|\d{2})$/i))) {
      const word = (/\d/.test(m[1]) ? m[2] : m[1]).toLowerCase(), i = MONTHS.indexOf(word.slice(0, 3)), full = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];
      if (i < 0 || !(word.length === 3 || word === 'sept' || full[i] === word)) return wrong;
      mo = i + 1; d = +(/\d/.test(m[1]) ? m[1] : m[2]); y = +m[3]; if (m[3].length === 2) y += 2000;
    } else return wrong;
    iso = isoOf(y, mo, d);
    if (!iso) return { what: `has ${show(cell)} as the collection date, and that day does not exist`, fix: 'Correct the date' };
    note = `text “${clean(cell.v)}” read as ${dateText(iso)}`;
  } else return wrong;
  // a date typed as text may have the day first. Only a person can know, when both ways give a possible day
  const other = turned && turned !== iso && turned <= today && turned >= '2000-01-01' ? turned : undefined;
  if (iso > today) return { what: `has a collection date in the future (${dateText(iso)})`, fix: other ? `Write the month first, like ${+other.slice(5, 7)}/${+other.slice(8)}/${other.slice(0, 4)}, if you mean ${dateText(other)}` : 'Correct the date' };
  if (iso < '2000-01-01') return { what: `has a collection date long before eDNA sampling began (${dateText(iso)})`, fix: 'Correct the date' };
  return { value: iso, note, other };
}
const HUMAN = /^(homo\b|humans?\b|h\.? ?sapiens\b|hominidae\b|hominoidea\b)/;
const isHuman = c => { if (empty(c)) return false; const t = norm(c.v).replace(/_/g, ' '); return HUMAN.test(t) || distance(t, 'homo sapiens') <= 3; };
function readText(cell, col) {
  if (cell.kind === 'date') return { what: `has a date where the ${col.say} should be. Excel may have changed it by itself`, fix: `Set the cell to Text, type the ${col.say} again` };
  return { value: clean(cell.v) };
}
function readChoice(cell, col, names, where) {
  const t = readText(cell, col); if (t.what) return t;
  const hit = names.find(n => norm(n) === norm(t.value).replace(/_/g, ' '));
  if (hit) return { value: hit, note: hit === String(cell.v) ? undefined : `“${cell.v}” read as “${hit}”` };
  const part = names.filter(n => norm(n).startsWith(norm(t.value))), near = nearest(t.value, names) || (norm(t.value).length > 2 && part.length === 1 ? part[0] : null);
  return { what: `has ${show(cell)} as the ${col.say}, which is not in the list`, fix: near ? `Change it to “${near}” if that is the one` : where };
}
/** Remembers the answer for each name, as long as the species list is the same one. A list is never changed, a new one takes its place. */
const remember = f => { const lists = new WeakMap(); return (state, name) => { let m = lists.get(state.species); if (!m) lists.set(state.species, m = new Map()); if (!m.has(name)) m.set(name, f(state, name)); return m.get(name); }; };
/** Every species with this common name. */
const byCommon = remember((state, name) => { const t = norm(name).replace(/[\u2019`]/g, "'").replace(/[-_]/g, ' '), same = s => norm(s.common).replace(/-/g, ' '); return Object.values(state.species).filter(s => same(s) === t || same(s) + 's' === t); });
/** A scientific name that is missing in the list and may be added: two words, no person, no slip of the pen in a name we have. */
const couldAdd = (state, name) => { const t = clean(name).replace(/_/g, ' '); return /^[A-Z][a-z-]+ [a-z-]{3,}( [a-z-]{3,})?$/.test(t) && !/\b(spp?|cf|aff|unassigned|unknown|unidentified|uncultured|unclassified|environmental|hybrid|group|complex|species|sample|only|note|(sub|grand)?totals?|sums?|mean|average|reads|rows|removed|filtered)\b/i.test(t) && !isHuman({ kind: 'text', v: t }) && !nearest(t, Object.values(state.species).filter(s => !s.rank).flatMap(s => [s.name, ...(s.also || [])]), .1); };
const GROUP_WORDS = [[/actinopter|teleost|chondrichthy|elasmobranch|petromyzont|holocephal|^fish(es)?$|pisces/i, 'Fish'], [/^aves$|^birds?$/i, 'Bird'], [/^mammal/i, 'Mammal'], [/reptil|amphibia|testudin|squamat/i, 'Reptile or amphibian']];
// everyday words for families and genera, only those that are certain. Everything else keeps its Latin name
const KIN = Object.fromEntries(Object.entries({
  Fish: 'Clupeidae herring family,Cottidae sculpin family,Salmonidae salmon and trout family,Gadidae cod family,Pleuronectidae righteye flounder family,Anguillidae freshwater eel family,Moronidae temperate bass family,Sparidae porgy family,Fundulidae killifish family,Cyprinodontidae pupfish family,Atherinopsidae silverside family,Gasterosteidae stickleback family,Syngnathidae pipefish and seahorse family,Scombridae mackerel and tuna family,Labridae wrasse family,Centrarchidae sunfish family,Percidae perch family,Ictaluridae North American catfish family,Esocidae pike family,Ammodytidae sand lance family,Sciaenidae drum family,Triglidae searobin family,Gobiidae goby family,Mugilidae mullet family,Engraulidae anchovy family,Carangidae jack family,Rajidae skate family,Batrachoididae toadfish family,Tetraodontidae puffer family,'
    + 'Salmo salmon or trout,Alosa shad or river herring,Clupea herring,Brevoortia menhaden,Fundulus killifish,Cyprinodon pupfish,Ammodytes sand lance,Anguilla freshwater eel,Morone temperate bass,Lepomis sunfish,Menidia silverside,Syngnathus pipefish,Hippocampus seahorse,Gadus cod,Urophycis hake,Myoxocephalus sculpin,Prionotus searobin,Stenotomus porgy,Perca perch,Scomber mackerel',
  Bird: 'Anatidae duck goose and swan family,Laridae gull and tern family,Ardeidae heron family,Cygnus swan,Branta goose,Larus gull,Anas duck,Aythya duck,Ardea heron,Meleagris turkey,Gallus chicken,Corvus crow or raven',
  Mammal: 'Canidae dog family,Bos cattle,Sus pig,Canis dog or wolf,Ovis sheep,Equus horse,Odocoileus deer,Procyon raccoon,Sylvilagus rabbit,Ondatra muskrat,Rattus rat' })
  .flatMap(([group, list]) => list.split(',').map(t => [t.split(' ')[0].toLowerCase(), { word: t.slice(t.indexOf(' ') + 1), group }])));
const kin = name => Object.hasOwn(KIN, norm(name)) ? KIN[norm(name)] : null;
/** “Clupeidae (herring family)”, for a name that has an everyday word. */
const withWord = name => kin(name) ? `${name} (${kin(name).word})` : name;
/** What to suggest for a new species: the group from the words beside it, from another species of the same genus, or from a genus or family we are sure of. */
const groupFor = (state, name, words = []) => (GROUP_WORDS.find(([r]) => words.some(w => r.test(w))) || [])[1] || (Object.values(state.species).find(s => s.name.split(' ')[0] === name.split(' ')[0]) || {}).group || ([name.split(' ')[0], ...words].map(kin).find(Boolean) || {}).group || '';
/** Adds the species of one file to the list, as one step in the history. list: [{ name, common, group }] */
function addSpecies(state, list, file, who) {
  const items = []; for (const x of list) { const r = readForm(state, 'species', { ...x, common: clean(x.common) || x.name }); if (r.problem) throw new Error(`“${x.name}”: ${r.problem}`); items.push({ c: 'species', id: r.value.id, after: r.value }); }
  const next = commit(state, { needs: 'species', text: `Species: ${items.length === 1 ? `“${items[0].after.name}”` : num(items.length)} added from “${file}”`, items }, who), message = broken(next); if (message) throw new Error(message); return next;
}
// ---------- groups, and results with two names ----------
// A lab can often tell the genus or the family and not the species. Such a result is stored under an entry of the species list that has a rank. It is no species in any number.
const RANKS = { genus: 'a genus', tribe: 'a tribe', subfamily: 'a subfamily', family: 'a family', suborder: 'a suborder', order: 'an order', group: 'a group' };
const groupCommon = (name, rank) => kin(name) ? `${kin(name).word} (${name}), species not known` : `${name}, ${RANKS[rank]}, species not known`;
const isGroup = (state, id) => !!(state.species[id] && state.species[id].rank);
/** The entry of the species list with this scientific or common name, or null. */
const findName = remember((state, name) => { const t = norm(name), hit = Object.values(state.species).find(s => norm(s.name) === t || (s.also || []).some(n => norm(n) === t)); if (hit) return hit; const all = byCommon(state, name); return all.length === 1 ? all[0] : null; });
/** The lab gave one sequence two names, and nobody has chosen yet. */
const isOpen = r => !!(r.names && !r.picked);
/** What this result may be: one entry of the species list, or several while the name is open. */
const mayBe = (state, r) => isOpen(r) ? [...new Set([r.species, ...r.names.map(n => (findName(state, n) || {}).id)])].filter(Boolean) : [r.species];
/** The name of a result as people read it. */
const rowName = (state, r) => isOpen(r) ? r.names.map(withWord).join(' or ') : r.species === '' && r.control === 'no' ? 'sampled, no result' : speciesName(state, r.species);

function readSpecies(cell, col, state) {
  const t = readText(cell, col); if (t.what) return t;
  const every = Object.values(state.species), all = every.filter(s => !s.rank), text = norm(t.value).replace(/_/g, ' '), known = every.find(s => norm(s.name) === text || (s.also || []).some(n => norm(n) === text));
  if (known) return { value: known.id, note: known.name === String(cell.v) ? undefined : `“${cell.v}” read as “${known.name}”` };
  const what = `has ${show(cell)} as the scientific name, which is not in the species list`, named = byCommon(state, t.value);
  if (named.length === 1) return { value: named[0].id, note: `“${clean(cell.v)}” read as “${named[0].name}”` };
  if (named.length) return { what: `has ${show(cell)}, which is the common name of ${named.length} species`, fix: `Write the scientific name: ${named.map(s => `“${s.name}”`).join(' or ')}` };
  const longer = all.find(s => text.startsWith(norm(s.name) + ' '));
  if (longer) return { what, fix: `Write “${longer.name}” (${longer.common})` };
  if (!text.includes(' ') || /\bspp?\b/.test(text)) return { what: `names ${show(cell)}, which is not one single species in the list`, fix: 'Write the full scientific name, or ask an administrator to add it to the species list' };
  const near = nearest(t.value, all.map(s => s.name)), s = near && all.find(x => x.name === near);
  return { what, fix: s ? `The nearest name is “${s.name}” (${s.common}). Correct the name` : 'Correct the name, or ask an administrator to add it to the species list' };
}
/** One cell of one column. Used by the upload and by the edit screen, so both follow the same checks. */
function readCell(col, cell, state, today, isControl = false) {
  if (cell && cell.formula) return { what: `has a formula under “${col.head}”`, fix: 'Put the number or word itself in the cell (in Excel: Copy, then Paste Special, Values)' };
  if (cell && cell.kind === 'error') return { what: `has an Excel error under “${col.head}”`, fix: `Write ${col.add || 'the number'} in that cell` };
  if (empty(cell) && col.id === 'reads' && isControl) return { what: 'has no number of reads', fix: 'Write 0 if nothing was found in this control' };
  if (empty(cell)) return col.measure ? { value: undefined } : { what: `has no ${col.say}`, fix: `Add ${col.add}` };
  if (col.measure) return readNumber(cell, col, { min: col.measure.min, max: col.measure.max, eg: String(col.measure.min) });
  switch (col.id) {
    case 'date': return readDate(cell, today);
    case 'lat': return readNumber(cell, col, { eg: '41.3373' });
    case 'lon': return readNumber(cell, col, { eg: '-70.7772' });
    case 'reads': {
      const r = readNumber(cell, col, { min: -Infinity, max: 1e8, whole: true, eg: '1520' });
      if (r.what) return r;
      if (r.value < 0) return { what: `has a number of reads below zero (${num(r.value)})`, fix: 'Write the right number of reads' };
      return r.value === 0 && !isControl ? { what: 'has 0 reads, so this species was not found', fix: 'Take the row out. If it is a clean control sample, write yes under Control sample' } : r;
    }
    case 'match': case 'coverage': return readNumber(cell, col, { min: 0, max: 100, percent: true, eg: '98.5' });
    case 'replicate': return readNumber(cell, col, { min: 1, max: 99, whole: true, eg: '1' });
    case 'control': {
      const t = cell.kind === 'yesno' ? (cell.v ? 'yes' : 'no') : norm(cell.v), v = { yes: 'yes', y: 'yes', true: 'yes', no: 'no', n: 'no', false: 'no' }[t];
      return v ? { value: v, note: v === cell.v ? undefined : `“${cell.v}” read as “${v}”` } : { what: `has ${show(cell)} under Control sample`, fix: 'Write yes or no' };
    }
    case 'marker': if (norm(cell.v) === norm(NO_MARKER)) return { value: NO_MARKER }; return readChoice(cell, col, MARKERS, `Choose one of these: ${MARKERS.join(', ')}`);
    case 'site': { const r = readChoice(cell, col, Object.values(state.sites).map(s => s.name), 'Choose a site from the list, or ask an administrator to add it'); return r.what ? r : { ...r, value: Object.values(state.sites).find(s => s.name === r.value).id }; }
    case 'species': return readSpecies(cell, col, state);
    default: { const r = readText(cell, col); return r.what ? r : r.value.length > 60 ? { what: 'has a sample ID longer than 60 letters', fix: 'Write a shorter sample ID' } : /^example\b|^example[\s_-]*\d/i.test(r.value) ? { what: `is a row of our example (“${r.value}”)`, fix: 'Take the example rows out' } : { ...r, note: cell.kind === 'text' && r.value !== String(cell.v) ? `an extra space in “${r.value}” was taken out` : undefined }; }
  }
}
const NOTHING = /^(none|nothing|no (dna|species|reads?|detections?)|not detected|nd|n\/?a|negative|-+)$/;
/** One row. In a control where nothing was found (0 reads) the species, the match and the coverage may stay empty. */
/** gaps: what a lab sheet does not say, and may stay empty. none: water in which nothing was found at all, 0 reads and no species. */
function readRow(cols, get, state, today, gaps = new Set(), none = false) {
  const row = { m: {} }, own = [], notes = [], control = cols.find(c => c.id === 'control'), yes = !!control && readCell(control, get('control'), state, today).value === 'yes', n = get('reads');
  const clear = (yes || none) && n && !n.formula && (n.v === 0 || (n.kind === 'text' && clean(n.v) === '0')); let other;
  for (const c of cols) {
    const cell = get(c.id);
    if (clear && ['species', 'match', 'coverage'].includes(c.id) && (empty(cell) || (c.id === 'species' && cell.kind === 'text' && !cell.formula && NOTHING.test(norm(cell.v))))) { row[c.id] = c.id === 'species' ? '' : null; continue; }
    if (gaps.has(c.id) && empty(cell)) { row[c.id] = null; continue; }
    const r = readCell(c, cell, state, today, yes || none);
    if (r.what) { own.push({ col: c.id, code: c.id, what: r.what, fix: r.fix }); continue; }
    if (r.note) notes.push(`${c.head}: ${r.note}.`);
    if (r.other) other = r.other;
    if (c.measure) { if (r.value !== undefined) row.m[c.id] = r.value; } else row[c.id] = r.value;
  }
  const noLat = own.findIndex(p => p.col === 'lat' && p.what === 'has no latitude'), noLon = own.findIndex(p => p.col === 'lon' && p.what === 'has no longitude');
  if (noLat >= 0 && noLon >= 0) { own[noLat] = { ...own[noLat], what: 'has no coordinates', fix: 'Add the latitude and the longitude' }; own.splice(noLon, 1); }
  return { row, own, notes, other };
}
const outlineOf = site => site ? pondAt(site.lat, site.lon) : null;
/** Is this pair of numbers a believable place for this site? same: a person said that a place of the lab is this site, so a point near it is right. */
function checkPlace(lat, lon, site, state, same = false) {
  const far = state.rules.main.farMiles, sites = Object.values(state.sites), to = (la, lo) => Math.min(...(site ? [site] : sites).map(s => miles(la, lo, s.lat, s.lon)));
  const real = Math.abs(lat) <= 90 && Math.abs(lon) <= 180, d = real ? to(lat, lon) : Infinity, own = outlineOf(site), at = real ? pondAt(lat, lon) : null;
  if ((own && at === own) || (same && site && d <= NEAR)) return null;
  const nameOf = pond => (sites.find(s => outlineOf(s) === pond) || pond).name;
  if (d <= far) {
    if (!site) return null;
    if (own && at) return { what: `has a point in ${nameOf(at)}, but the site is ${site.name}`, fix: 'Correct the coordinates or the site' };
    const mine = own ? milesToPond(own, lat, lon) : d, rest = [...PONDS.filter(p => p !== own && (own || sites.some(s => outlineOf(s) === p))).map(p => [nameOf(p), milesToPond(p, lat, lon)]), ...sites.filter(s => s !== site && !outlineOf(s)).map(s => [s.name, miles(lat, lon, s.lat, s.lon)])].sort((a, b) => a[1] - b[1])[0];
    if (rest && rest[1] < mine) return { what: rest[1] ? `has a point that is nearer to ${rest[0]} than to its site ${site.name}` : `has a point in ${rest[0]}, but the site is ${site.name}`, fix: 'Correct the coordinates or the site' };
    return own && mine > BESIDE ? { what: `has a point ${mine < 0.15 ? 'more than 0.1' : mine.toFixed(1)} miles outside ${site.name}`, fix: 'Correct the coordinates or the site' } : null;
  }
  const hint = site || sites[0];
  if (Math.abs(lon) <= 90 && Math.abs(lat) <= 180) {
    if (to(lon, lat) <= 100) return { what: 'has latitude and longitude in the wrong order', fix: `Swap the two numbers (latitude ${lon}, longitude ${lat})` };
    if (to(Math.abs(lon), -Math.abs(lat)) <= 100) return { what: 'has latitude and longitude in the wrong order', fix: `Write latitude ${Math.abs(lon)} and longitude ${-Math.abs(lat)}` };
  }
  if (real && (lat < 0 || lon > 0) && to(Math.abs(lat), -Math.abs(lon)) <= 100) return lon > 0 ? { what: 'has a longitude without its minus sign', fix: `Write ${-lon} in place of ${lon}` } : { what: 'has a latitude below zero', fix: `Write ${Math.abs(lat)} in place of ${lat}` };
  if (!real) return { what: `has coordinates that are not a place on earth (${lat}, ${lon})`, fix: hint ? `Write them like ${hint.lat} and ${hint.lon}` : 'Correct them' };
  const say = d >= 10 ? num(Math.round(d)) : d.toFixed(1);
  return { what: `has a point ${say} miles from ${site ? site.name : 'the nearest site'}`, fix: 'Correct the coordinates or the site' };
}

// ---------- checking a whole file ----------
const sampleKey = s => norm(s), pairOf = r => `${sampleKey(r.sample)}|${r.marker}`;
const keyOf = r => [sampleKey(r.sample), r.marker, r.names ? r.names.map(norm).sort().join(' / ') : r.species, r.replicate].join('|');
const siteName = (state, id) => state.sites[id] ? state.sites[id].name : 'a site that was removed';
// two sample IDs that differ only in dashes, spaces, points or zeros in front: LAB_01, LAB-1, lab 01
const looseKey = s => sampleKey(s).replace(/[\s_.\u2010-\u2015-]+/g, '-').replace(/([a-z])-?(?=\d)/g, '$1-').replace(/(\d)-?(?=[a-z])/g, '$1-').replace(/(^|\D)0+(?=\d)/g, '$1');
const nameWords = s => sampleKey(s).split(/[^a-z]+/);
/** “Po_scontrol1”, “pos 2”, “mock community”: known DNA that must be found. It says nothing about the pond. */
const soundsLikePositive = s => nameWords(s).some(w => /^(po|pos|positives?|pos(itive)?(control|ctrl)s?|mock)$/.test(w));
const soundsLikeControl = s => soundsLikePositive(s) || /(^|[^a-z0-9])h2o/.test(sampleKey(s)) || nameWords(s).some(w => /^([a-z]*blanks?|[a-z]{0,2}controls?|[a-z]{0,2}ctrls?|ntcs?|ebs?|fbs?|ncs?|blks?|negs?|negatives?|(neg|field|lab|pcr|filter)(ative)?(control|ctrl))$/.test(w));
const speciesName = (state, id) => id === '' ? 'nothing found' : state.species[id] ? state.species[id].common : [...state.history].reverse().flatMap(h => h.items).filter(i => i.c === 'species' && i.id === id).map(i => (i.before || i.after || {}).common)[0] || 'a species that was removed';
/** “, replicate 2”, or nothing when the lab gave no replicate numbers: then each bottle counts. */
const repText = r => r.bottles ? '' : `, replicate ${r.replicate}`;
const resultName = (state, r) => `${rowName(state, r)}${repText(r)}, sample ${r.sample}`;
const VALUES = ['marker', 'site', 'date', 'lat', 'lon', 'reads', 'match', 'coverage', 'control'];
const valueText = (state, id, v) => v === undefined || v === null || v === '' ? 'empty' : id === 'site' ? siteName(state, v) : id === 'date' ? dateText(v) : typeof v === 'number' ? num(v) : String(v);
/** What is different between two versions of one result: [{ say, was, now }] */
function differences(state, a, b, only) {
  const out = [];
  for (const c of columns(state)) { if ((!c.measure && !VALUES.includes(c.id)) || (only && !only.has(c.id))) continue; const was = c.measure ? (a.m || {})[c.id] : a[c.id], now = c.measure ? (b.m || {})[c.id] : b[c.id]; if ((was ?? null) !== (now ?? null)) out.push({ id: c.id, say: c.say, was: valueText(state, c.id, was), now: valueText(state, c.id, now) }); }
  return out;
}
/** The same mistake in many rows is said once. */
function groupProblems(problems, where = null) {
  const by = new Map(), flat = s => s.replace(/\b(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)\b/g, 'M').replace(/[-\u2212]?\d[\d.,]*/g, '0');
  problems.forEach((p, i) => { const k = p.kind || (p.row ? `${p.col}|${p.code}|${flat(p.what)}|${flat(p.fix)}` : 'whole' + i); by.set(k, [...(by.get(k) || []), p]); });
  return [...by].flatMap(([k, list]) => {
    const rows = [...new Set(list.map(p => p.row))];
    if (k === 'merged') return [{ rows, text: `Cells are merged in ${rowsText(rows)} (${listed([...new Set(list.map(p => p.head))], 12)}), so only the first row of each block has the value. In Excel take the merged cells apart, fill in every row and upload again.` }];
    return list.length < 3 || !list[0].row ? list.map(p => ({ rows: p.row ? [p.row] : [], text: p.text })) : [{ rows, text: `${many(rows.length, where ? 'result' : 'row')} have the same mistake (${(where || rowsText)(rows)}). The first one: ${list[0].text}` }];
  });
}
const TOTAL = /^(grand |sub[ -]?)?totals?\b|^sum( of reads)?:?$/;
/** Rows that are no result at all: the headings again, a total, a note under the table. */
function notResult(line, head, cols) {
  const at = cols.filter(c => c.id in head.at).map(c => [c, line.cells[head.at[c.id]]]).filter(([, c]) => !empty(c)), text = c => clean(c.kind === 'date' ? dateText(serialToIso(c.v)) : c.v);
  const all = line.cells.filter(c => c && !empty(c)), first = all[0], known = at.filter(([c]) => !c.measure);
  if (at.filter(([c, v]) => v.kind === 'text' && [headKey(c.head), ...c.also].includes(headKey(v.v))).length >= 3) return { code: 'again', what: 'is the row with the headings again', fix: 'Take the row out' };
  if (first && first.kind === 'text' && TOTAL.test(norm(first.v))) return { code: 'total', what: `looks like a total (“${text(first)}”) and not like a result`, fix: 'Take the row out' };
  if (known.length && known.length <= 4 && known.every(([c, v]) => ['reads', 'match', 'coverage'].includes(c.id) && ['number', 'error'].includes(v.kind) || v.formula)) return { code: 'total', what: 'looks like a total and not like a result, because it holds only numbers', fix: 'Take the row out' };
  if (known.length && known.length <= 2 && known.every(([, v]) => v.kind === 'text') && !known.some(([c]) => c.id === 'reads') && Object.keys(head.at).length > 5) return { code: 'note', what: `holds only ${known.map(([, v]) => `“${text(v).slice(0, 60)}”`).join(' and ')}, so it looks like a note and not like a result`, fix: 'Take it out or move it to another sheet' };
  return null;
}
/**
 * grid: { rows: [{ n, cells, hidden, struck, comment }], cols, merged, filter }. Gives back every problem in plain words, the rows that are fine, what we tidied,
 * and the questions only a person can answer. A file is ok when nothing is wrong and every question has an answer: answers = { question: choice }.
 * With { replace: true } rows that are stored already with other values take the place of the stored ones.
 */
function checkGrid(grid, state, { today, replace = false, answers = {} } = {}) {
  const cols = columns(state), head = readHeader(grid, state), problems = [...head.problems], tidied = [...head.tidied], asks = [], missingSpecies = new Map();
  let parsed = [], human = 0, total = 0, left = 0;
  const missing = new Set(cols.filter(c => !(c.id in head.at)).map(c => c.id)), known = new Set([...Object.values(head.at), ...[head.genus, ...head.extra].filter(Boolean).map(c => c.i)]), use = cols.filter(c => !missing.has(c.id));
  const ask = (id, rows, text, choices, lines) => { if (!rows.length) return null; const answer = choices.some(c => c[0] === answers[id]) ? answers[id] : null; asks.push({ id, rows: [...new Set(rows)], text, choices, answer, ...(lines ? { lines } : {}) }); return answer; };
  // rows made from a lab sheet have no row number of their own: they are named by their sample
  const rowsText = grid.where || inRows, label = grid.name || (n => `Row ${n}`);
  const lines = head.wide ? [] : grid.rows.filter(line => line.n > head.n && line.cells.some((c, i) => c && known.has(i)));
  const brief = n => { const line = lines.find(x => x.n === n), t = id => { const c = line && line.cells[head.at[id]]; return empty(c) ? '' : clean(c.kind === 'date' ? dateText(serialToIso(c.v)) : c.v); }; return [t('sample'), t('species'), t('replicate') && `replicate ${t('replicate')}`, t('reads') && `${t('reads')} reads`].filter(Boolean).join(', '); };

  // rows somebody hid, struck through or wrote a comment on
  const isDna = line => !missing.has('species') && isHuman(line.cells[head.at.species]), rowsOf = f => lines.filter(l => f(l) && !isDna(l)), hidden = rowsOf(l => l.hidden), drop = new Set();
  if (ask('hidden', hidden.map(l => l.n), `${many(hidden.length, 'row')} ${hidden.length === 1 ? 'is' : 'are'} hidden ${grid.sheetHidden ? 'in Excel, because the whole sheet is hidden' : grid.filter ? 'by a filter in Excel' : 'in Excel'} (${rowsText(hidden.map(l => l.n))}). Should we store ${hidden.length === 1 ? 'it' : 'them'} too?`, [['keep', 'Yes, store them too'], ['drop', 'No, leave them out']]) === 'drop') hidden.forEach(l => drop.add(l));
  const struck = rowsOf(l => l.struck && !drop.has(l)), said = rowsOf(l => l.comment && !drop.has(l)), marked = [...new Set([...struck, ...said])];
  if (ask('marked', marked.map(l => l.n), [struck.length ? `${many(struck.length, 'row')} ${struck.length === 1 ? 'is' : 'are'} struck through (${rowsText(struck.map(l => l.n))}).` : '', said.length ? `${many(said.length, 'row')} ${said.length === 1 ? 'has' : 'have'} a comment: ${listed(said.map(l => `row ${l.n} “${clean(l.comment).slice(0, 80)}”`), 4)}.` : '', `Should we store ${marked.length === 1 ? 'this row' : 'these rows'}?`].filter(Boolean).join(' '), [['keep', 'Yes, store them'], ['drop', 'No, leave them out']]) === 'drop') marked.forEach(l => drop.add(l));
  // rows in a color that only a few rows have, and what a column beside the results says about its row
  const looks = oddLooks(lines.map(l => ({ n: l.n, l, marks: colorsOf(l.cells) }))), colored = looks.few.map(x => x.l).filter(l => !isDna(l) && !drop.has(l) && !marked.includes(l)), LEAVE = [['keep', `Yes, store ${colored.length === 1 ? 'it' : 'them'}`], ['drop', `No, leave ${colored.length === 1 ? 'it' : 'them'} out`]];
  if (ask('color', colored.map(l => l.n), `${many(colored.length, 'row')} ${colored.length === 1 ? 'has' : 'have'} a color that only a few rows have (${rowsText(colored.map(l => l.n))}). We cannot know what the color means. Should we store ${colored.length === 1 ? 'this row' : 'these rows'}?`, LEAVE) === 'drop') colored.forEach(l => drop.add(l));
  if (looks.many) head.notes.push('The rows have several colors. We do not read colors. If a color means “do not use”, take those rows out.');
  const notes = remarks(head.extra, lines.filter(l => !isDna(l) && !drop.has(l)));
  if (notes && ask('said', notes.rows, `${notes.text} Should we store ${notes.rows.length === 1 ? 'this row' : 'these rows'}? The words are not stored.`, notes.choices, notes.rows.slice(0, 100).map(n => `Row ${n}: ${notes.told.get(n)}. ${brief(n)}`)) === 'drop') lines.forEach(l => { if (notes.bad.has(l.n)) drop.add(l); });
  // genus and species in two columns
  const speciesCell = line => { const c = line.cells[head.at.species], g = head.genus && line.cells[head.genus.i]; return g && c && !c.formula && !g.formula && c.kind === 'text' && g.kind === 'text' && /^[a-z][a-z-]{2,}$/.test(clean(c.v)) && /^[A-Z][a-z-]+$/.test(clean(g.v)) ? { ...c, v: `${clean(g.v)} ${clean(c.v)}` } : c; };
  if (head.genus && lines.some(l => speciesCell(l) !== l.cells[head.at.species])) tidied.push(`The columns “${head.genus.v}” and “Species” were read together, like “${speciesCell(lines.find(l => speciesCell(l) !== l.cells[head.at.species])).v}”.`);

  for (const line of lines) {
    if (isDna(line)) { human++; continue; }
    if (drop.has(line)) { left++; continue; }
    total++;
    const odd = grid.where ? null : notResult(line, head, cols); if (odd) { parsed.push({ n: line.n, row: { m: {} }, own: [{ row: line.n, col: 'sample', ...odd }], odd: true }); continue; }
    const r = readRow(use, id => id === 'species' ? speciesCell(line) : line.cells[head.at[id]], state, today, grid.gaps, !!line.none), own = r.own.map(p => {
      const c = cols.find(k => k.id === p.col), torn = /^has no /.test(p.what) && grid.merged && (p.what === 'has no coordinates' ? ['lat', 'lon'] : [p.col]).some(id => grid.merged.has(line.n + ':' + head.at[id]));
      return { row: line.n, ...p, ...(torn ? { kind: 'merged', head: p.what === 'has no coordinates' ? 'Latitude, Longitude' : c.head, what: `${p.what} of its own, because the cell is merged with the one above`, fix: 'Take the merged cells apart and fill in every row' } : {}) }; });
    if (line.more) Object.assign(r.row, line.more); // what only a lab's workbook says: two names, the closest match
    if (!grid.where) r.notes.forEach(t => tidied.push(`Row ${line.n}, ${t}`));
    const told = head.common && !empty(line.cells[head.common.i]) ? clean(line.cells[head.common.i].v) : '', cell = missing.has('species') ? null : speciesCell(line);
    if (told && r.row.species) { const others = byCommon(state, told), mine = state.species[r.row.species]; if (others.length && !others.includes(mine)) own.push({ row: line.n, col: 'species', code: 'names', what: `has “${told}” as the common name and “${mine.name}” (${mine.common}) as the scientific name. These are two different species`, fix: 'Correct the one that is wrong' }); }
    if (cell && cell.kind === 'text' && own.some(p => p.code === 'species') && couldAdd(state, cell.v)) { const name = clean(cell.v).replace(/_/g, ' '), old = missingSpecies.get(name) || { name, common: told && !byCommon(state, told).length ? told : '', group: groupFor(state, name), rows: [] }; missingSpecies.set(name, { ...old, rows: [...old.rows, line.n] }); }
    parsed.push({ n: line.n, row: r.row, own, other: r.other, raw: r.row.date !== undefined && r.other ? clean(line.cells[head.at.date].v) : null, seen: line.hidden ? ' (hidden in Excel)' : '' });
  }
  const real = () => parsed.filter(p => !p.odd), withSample = () => real().filter(p => p.row.sample !== undefined);
  // no columns with coordinates at all: the point of the site, when a person says so
  if (head.noPlace) {
    const at = real().filter(p => p.row.site !== undefined); if (!at.length && lines.length) problems.push({ row: null, code: 'heading', text: 'The columns “Latitude” and “Longitude” are missing. Add them, or the column “Site” with sites from the list, and upload again.' });
    if (ask('place', at.map(p => p.n), `This file has no coordinates. Use the point of each site, as it is under Settings? ${listed([...new Set(at.map(p => p.row.site))].map(id => `${state.sites[id].name}: ${state.sites[id].lat}, ${state.sites[id].lon}`), 8)}.`, [['site', 'Yes, use the point of each site'], ['stop', 'No, I will add the coordinates']]) === 'site') for (const p of at) { const site = state.sites[p.row.site]; p.row = { ...p.row, lat: site.lat, lon: site.lon }; }
  }

  // a date typed as text that can be read with the month or with the day first
  const two = real().filter(p => p.other);
  if (two.length) {
    const p = two[0], both = ask('dates', two.map(q => q.n), `The collection date in ${rowsText(two.map(q => q.n))} is text that can be read in two ways. Is “${p.raw}” ${dateText(p.row.date)} or ${dateText(p.other)}?`, [['month', `The month comes first: ${dateText(p.row.date)}`], ['day', `The day comes first: ${dateText(p.other)}`]]);
    if (both === 'day') for (const q of two) q.row = { ...q.row, date: q.other };
  }
  // one sample, one spelling: the one that is stored, or else the first in the file
  const spelled = new Map(); for (const r of Object.values(state.rows)) if (!spelled.has(sampleKey(r.sample))) spelled.set(sampleKey(r.sample), r.sample);
  const storedKeys = new Set(spelled.keys());
  for (const p of withSample()) { const k = sampleKey(p.row.sample); if (!spelled.has(k)) spelled.set(k, p.row.sample); else if (spelled.get(k) !== p.row.sample) { tidied.push(`${grid.where ? '' : `Row ${p.n}, `}Sample ID: “${p.row.sample}” read as “${spelled.get(k)}”.`); p.row = { ...p.row, sample: spelled.get(k) }; } }
  // nearly the same sample ID: LAB_01 and LAB-01
  const loose = new Map(), alike = []; for (const k of spelled.keys()) { const l = looseKey(k); if (!loose.has(l)) loose.set(l, k); }
  for (const p of withSample()) { const k = sampleKey(p.row.sample), first = loose.get(looseKey(k)); if (first !== k && !(storedKeys.has(k) && storedKeys.has(first))) alike.push([p, first]); }
  if (alike.length) {
    const pairs = [...new Map(alike.map(([p, first]) => [p.row.sample, spelled.get(first)]))];
    if (ask('spelling', alike.map(([p]) => p.n), `${pairs.length > 1 ? `${num(pairs.length)} sample IDs look` : 'One sample ID looks'} like another way to write one we know: ${pairs.slice(0, 4).map(([a, b]) => `“${a}” for “${b}”${storedKeys.has(sampleKey(b)) ? ', which is stored already' : ''}`).join('; ')}${pairs.length > 4 ? '; and more' : ''} (${rowsText(alike.map(([p]) => p.n))}). Is it the same sample?`, [['same', `Yes, use “${pairs[0][1]}”${pairs.length > 1 ? ' and so on' : ''}`], ['other', 'No, they are different samples']]) === 'same')
      for (const [p, first] of alike) { tidied.push(`${grid.where ? '' : `Row ${p.n}, `}Sample ID: “${p.row.sample}” read as “${spelled.get(first)}”.`); p.row = { ...p.row, sample: spelled.get(first) }; }
  }
  // the name says control, the answer under Control sample says no
  const blank = withSample().filter(p => p.row.control === 'no' && soundsLikeControl(p.row.sample));
  if (blank.length && ask('blank', blank.map(p => p.n), `${listed([...new Set(blank.map(p => `“${p.row.sample}”`))], 4)} ${new Set(blank.map(p => sampleKey(p.row.sample))).size === 1 ? 'sounds like a control sample' : 'sound like control samples'}, but Control sample says “no” (${rowsText(blank.map(p => p.n))}). What is it?`, [['control', 'A control sample that should be empty. Store it as a control'], ['drop', 'A positive control, with known DNA put in. Leave it out'], ['keep', 'Water from the pond. Store it as it is']])) {
    if (answers.blank === 'control') for (const p of blank) p.row = { ...p.row, control: 'yes' };
    if (answers.blank === 'drop') { const gone = new Set(blank); parsed = parsed.filter(p => !gone.has(p)); left += gone.size; }
  }
  // more replicates than the administrator said
  const most = state.rules.main.maxReplicate, many3 = real().filter(p => p.row.replicate > most);
  ask('replicate', many3.map(p => p.n), `The replicate number goes up to ${Math.max(...many3.map(p => p.row.replicate))} (${rowsText(many3.map(p => p.n))}). The highest one you use is ${most}. Is it right?`, [['keep', 'Yes, it is right'], ['stop', 'No, I will correct the file']]);
  // the sample ID counts up by one on every row: Excel does that when a cell is dragged down
  const size = new Map(); for (const p of withSample()) size.set(sampleKey(p.row.sample), (size.get(sampleKey(p.row.sample)) || 0) + 1);
  const runs = []; let last = null;
  for (const p of parsed) { const m = p.row.sample !== undefined && p.row.control !== 'yes' && size.get(sampleKey(p.row.sample)) === 1 && sampleKey(p.row.sample).match(/^(.*?)(\d+)$/); const goes = m && last && m[1] === last.m[1] && +m[2] === +last.m[2] + 1 && p.n === last.p.n + 1; if (goes && last.p.row.site === p.row.site && last.p.row.date === p.row.date) runs.at(-1).push(p); else if (m) runs.push([p]); last = m ? { m, p } : null; }
  const dragged = grid.where ? [] : runs.filter(r => r.length >= 3);
  if (dragged.length) ask('drag', dragged.flat().map(p => p.n), `The sample ID goes up by one on every row, from “${dragged[0][0].row.sample}” to “${dragged.at(-1).at(-1).row.sample}” (${rowsText(dragged.flat().map(p => p.n))}). Excel does that by itself when a cell is dragged down. Is every row a sample of its own?`, [['keep', 'Yes, every row is another sample'], ['stop', 'No, I will correct the file']]);
  // the same numbers as another sample
  const print = list => list.filter(r => r.reads > 0).map(r => [r.marker, r.names ? r.names.join('/') : r.species, r.replicate, r.reads, r.match, r.coverage].join('|')).sort().join('/'), groupBy = (list, f) => { const m = new Map(); for (const x of list) { const k = sampleKey(f(x).sample); if (!m.has(k)) m.set(k, []); m.get(k).push(x); } return m; };
  const mineBy = groupBy(withSample().filter(p => !p.own.length), p => p.row), prints = new Map(), here = new Map(), twins = [];
  for (const [k, list] of groupBy(Object.values(state.rows), r => r)) { const t = print(list); if (t && !prints.has(t)) prints.set(t, { k, r: list[0], n: list.length }); }
  for (const [k, list] of mineBy) {
    if (storedKeys.has(k) || alike.some(([p]) => sampleKey(p.row.sample) === k)) continue;
    const t = print(list.map(p => p.row)), r = list[0].row, day = r.site + r.date, was = prints.get(t), sameDay = here.get(day + t); if (!t) continue;
    if (was && (list.length > 1 || was.r.site + was.r.date === day)) twins.push([list, was.r.sample, true]); else if (sameDay && list.length > 1) twins.push([list, sameDay, false]); else here.set(day + t, r.sample);
  }
  if (twins.length) {
    const rows = twins.flatMap(([l]) => l), [l, name, isStored] = twins[0], one = twins.length === 1;
    if (ask('twin', rows.map(p => p.n), `${one ? `Sample “${l[0].row.sample}” has` : `${num(twins.length)} samples have`} exactly the same numbers as ${one ? '' : 'another sample, like “' + l[0].row.sample + '” and '}${one ? `“${name}”` : `“${name}”`}${isStored ? ', which is stored already' : one ? ' of the same place and day' : ''} (${rowsText(rows.map(p => p.n))}). ${one ? 'Is it really another sample?' : 'Are they really other samples?'}`, [['keep', one ? 'Yes, it is another sample' : 'Yes, they are other samples'], ['drop', one ? 'No, leave it out' : 'No, leave them out']]) === 'drop') { const out = new Set(rows); parsed = parsed.filter(p => !out.has(p)); left += out.size; }
  }

  // places
  for (const p of real()) if (p.row.lat !== undefined && p.row.lon !== undefined) { const bad = checkPlace(p.row.lat, p.row.lon, state.sites[p.row.site], state, !!p.row.spot); if (bad) p.own.push({ row: p.n, col: 'lat', code: 'lat', ...bad }); }
  // the same result twice, in the file or against what is stored
  const stored = new Map(Object.values(state.rows).map(r => [keyOf(r), r])), seen = new Map(), same = 'same sample, marker, species and replicate', fields = new Set(use.map(c => c.id));
  const diffs = [], replaced = new Set(), late = []; let equal = 0;
  // the marker was not known, and is now, or the other way round: it is the same result
  const byMarker = new Map(); for (const r of Object.values(state.rows)) if (r.marker !== NO_MARKER) byMarker.set(sampleKey(r.sample), (byMarker.get(sampleKey(r.sample)) || new Set()).add(r.marker));
  for (const p of withSample()) { const m = p.row.marker === NO_MARKER && byMarker.get(sampleKey(p.row.sample)); if (m && m.size === 1) p.row = { ...p.row, marker: [...m][0] }; }
  const other = (p, old, list) => { p.replaces = old; replaced.add(old.id); diffs.push({ row: p.n, species: old.species, marker: old.marker, name: resultName(state, old), list });
    if (!replace) p.own.push({ row: p.n, col: 'sample', code: 'stored', what: `is stored already with other values: ${list.map(d => `${d.say} ${d.was}, in this file ${d.now}`).join('; ')}`, fix: 'Choose “Replace”, or correct the row' }); };
  for (const p of parsed) {
    if (['sample', 'marker', 'species', 'replicate'].some(k => p.row[k] === undefined)) continue;
    const k = keyOf(p.row), old = stored.get(k) || stored.get(keyOf({ ...p.row, marker: NO_MARKER }));
    if (seen.has(k)) { p.own.push({ row: p.n, col: 'sample', code: 'double', what: `is the same as ${grid.where ? 'another one' : `row ${seen.get(k)}`} (${same})`, fix: 'Take one of the two out' }); continue; }
    seen.set(k, p.n); if (!old || p.own.length) continue;
    const list = differences(state, old, p.row, fields);
    // what this file has no column for stays as it is stored
    const keep = cols.filter(c => missing.has(c.id)); if (keep.length) p.row = { ...p.row, ...(head.noPlace ? { lat: old.lat, lon: old.lon } : {}), m: { ...Object.fromEntries(keep.filter(c => c.measure && old.m[c.id] !== undefined).map(c => [c.id, old.m[c.id]])), ...p.row.m } };
    if (!list.length) { p.equal = true; equal++; if (p.row.rest !== undefined) late.push([p, old]); continue; }
    other(p, old, list);
  }
  // each result is the same, but the bottle has other reads beside them, or another note: said once for the sample
  const moving = new Set(parsed.filter(p => !p.equal).map(p => pairOf(p.row)));
  for (const [p, old] of late) {
    const list = [['reads without a name or left out', num(old.rest || 0), num(p.row.rest)], ['note of the lab', old.note || 'empty', p.row.note || 'empty']].filter(x => x[1] !== x[2]).map(([say, was, now]) => ({ say, was, now }));
    if (!list.length || moving.has(pairOf(p.row))) continue; moving.add(pairOf(p.row)); p.equal = false; equal--; other(p, old, list);
  }
  // one sample is one place, one day, and either a control or not
  const groups = groupBy(withSample(), p => p.row), before = new Map();
  for (const r of Object.values(state.rows)) if (!replaced.has(r.id) && !before.has(sampleKey(r.sample))) before.set(sampleKey(r.sample), r);
  for (const [k, list] of groups) for (const [id, word, say] of [['date', 'date', dateText], ['site', 'site', v => siteName(state, v)], ['control', 'answer under Control sample', String]]) {
    const old = before.get(k), count = new Map();
    for (const p of list) if (p.row[id] !== undefined) count.set(p.row[id], (count.get(p.row[id]) || 0) + 1);
    if (!old && count.size < 2) continue;
    const right = old ? old[id] : [...count].sort((a, b) => b[1] - a[1])[0][0];
    for (const p of list) if (p.row[id] !== undefined && p.row[id] !== right) p.own.push({ row: p.n, col: id, code: 'mixed', what: `gives sample ${p.row.sample} the ${word} ${say(p.row[id])}, but ${old ? 'what is stored' : 'its other rows'} say${old ? 's' : ''} ${say(right)}`, fix: old && id === 'date' ? 'If this is a new visit, give the sample a new ID. If not, correct the date' : `Use one ${word} for one sample` });
  }
  for (const p of parsed) for (const x of p.own) problems.push({ ...x, text: `${label(x.row)}${p.seen || ''} ${x.what}. ${x.fix}${/, like |if that is the one$/.test(x.fix) ? ',' : ''} and upload again.` });
  const bad = new Set(parsed.filter(p => p.own.length).map(p => p.n));
  // days that come first in some rows make the other dates doubtful too
  if (problems.some(p => p.col === 'date' && /there is no month/.test(p.what || '')) && real().some(p => p.row.date && +p.row.date.slice(8) <= 12 && p.row.date.slice(8) !== p.row.date.slice(5, 7))) problems.push({ row: null, code: 'file', text: 'Some dates in this file have the day first. Excel may have swapped day and month in the other dates, so look at all of them before you upload again.' });
  if (!grid.where && !total && !left && !human && !problems.length) problems.push({ row: null, code: 'file', text: 'There are headings but no rows below them. Fill in at least one row and upload again.' });
  // stored for a sample and marker of this file, and not in it any more: a corrected file may have taken a row out, or made it 0
  const covers = new Set([...(grid.covers || []), ...parsed.map(p => p.row).filter(r => r.sample !== undefined && r.marker !== undefined)].flatMap(r => [pairOf(r), pairOf({ ...r, marker: NO_MARKER })]));
  const gone = problems.length ? [] : Object.values(state.rows).filter(r => covers.has(pairOf(r)) && !seen.has(keyOf(r)) && !replaced.has(r.id)), them = gone.length === 1 ? 'it' : 'them';
  const removing = ask('gone', gone.map((_, i) => i + 1), `Stored before, not in this file: ${many(gone.length, 'result')} of ${listed([...new Set(gone.map(r => `“${r.sample}”`))], 4)} (${listed([...new Set(gone.map(r => r.marker))])}). This file has no such row${grid.where ? ', or an empty cell, or a 0' : ''}. ${gone.length === 1 ? 'Is this result' : 'Are these'} still right?`, [['remove', `Remove ${them}`], ['keep', `Keep ${them}`]], gone.map(r => `${rowName(state, r)}, sample ${r.sample}, ${r.marker}${repText(r)}: ${many(r.reads, 'read')}`)) === 'remove';
  const good = parsed.filter(p => !p.own.length && !p.equal).map(p => ({ ...p.row, ...(replace && p.replaces ? { id: p.replaces.id } : {}) }));
  const controls = [...groups.values()].map(l => l.map(p => p.row)).filter(l => l.length && l[0].control === 'yes');
  return {
    gone, removing, ok: !problems.length && (good.length > 0 || removing) && asks.every(a => a.answer && a.answer !== 'stop'), problems, grouped: groupProblems(problems, grid.where).map(g => g.text), good, bad: bad.size, total, human, left, tidied: [...new Set(tidied)], notes: head.notes, asks: !problems.length && !good.length && !left && equal && !gone.length ? [] : asks, diffs, same: equal, // nothing to store, so nothing to ask
    replaced: replace ? replaced.size : 0,
    brief, missing: [...missingSpecies.values()],
    named: n => label(n).replace(/,$/, ''), controls: controls.length, clean: controls.filter(l => l.every(r => r.reads === 0)).length, wide: head.wide || null,
    onlyHuman: !problems.length && !good.length && human > 0 && !equal && !left,
    canReplace: !replace && diffs.length > 0 && problems.every(p => p.code === 'stored' || (p.code === 'mixed' && /what is stored/.test(p.what)))
  };
}

// ---------- changes and history ----------
// A change is a list of { c: which list, id, before, after }. Every change is kept, so every change can be put back.
const LISTS = ['rows', 'sites', 'people', 'measures', 'species', 'views', 'exports', 'labs', 'rules'];
function put(state, items) {
  const next = { ...state }, own = new Set();
  for (const { c, id, after } of items) {
    if (!own.has(c)) { next[c] = { ...state[c] }; own.add(c); }
    if (after == null) delete next[c][id]; else next[c][id] = after;
  }
  return next;
}
const hasAdmin = state => Object.values(state.people).some(p => p.role === 'admin'), LAST_ADMIN = 'This is the last administrator. Make somebody else an administrator first.';
/** The one way to change anything. Checks the role, keeps the old value, writes the history. */
/** Two entries that say the same. Lists inside count as different unless they are the same list. */
const alike = (a, b) => a === b || (!!a && !!b && Object.keys({ ...a, ...b }).every(k => a[k] === b[k]));
function commit(state, { needs, text, items, undoes, more, answers, from, places }, { role, at }) {
  if (!can(role, needs)) throw new Error('Your role cannot do this.');
  const full = items.map(({ c, id, after }) => ({ c, id, before: state[c][id] ?? null, after: after ?? null })).filter(i => !alike(i.before, i.after));
  if (items.length && !full.length) throw new Error('Nothing is different, so nothing was changed.');
  const event = { id: newId('h'), at, who: ROLES[role], needs, text, items: full, ...(undoes ? { undoes } : {}), ...(answers && answers.length ? { answers } : {}), ...(from ? { from } : {}), ...(places && places.length ? { places } : {}) }, next = put(state, full);
  if (hasAdmin(state) && !hasAdmin(next)) throw new Error(LAST_ADMIN);
  return { ...next, history: [...state.history, ...(more || []), event] };
}
function broken(state) { // would this leave a result without its site or species, or the same result twice?
  const keys = new Set();
  for (const r of Object.values(state.rows)) {
    if (!state.sites[r.site]) return 'Some stored results belong to that site. Take those results out first.';
    if (r.species !== '' && !state.species[r.species]) return 'Some stored results name that species. Take those results out first.';
    const k = keyOf(r); if (keys.has(k)) return 'The same results are stored already, from a later upload. Take those out first.';
    keys.add(k);
  }
  if (!state.rules.main) return 'The confidence rules cannot be empty.';
  for (const c of ['sites', 'species', 'measures']) { const names = Object.values(state[c]).map(x => norm(x.name)); if (new Set(names).size < names.length) return 'That name is used again by now. Change the newer one first.'; }
  return null;
}
const undoneBy = (state, id) => { const e = state.history.findLast(h => h.undoes === id); return e && !undoneBy(state, e.id) ? e : null; };
/** What was changed again since then? Going back would undo that too. */
const laterChanges = (state, id) => { const ev = state.history.find(h => h.id === id), is = x => JSON.stringify(x ?? null); return ev ? ev.items.filter(i => is(state[i.c][i.id]) !== is(i.after) && is(state[i.c][i.id]) !== is(i.before)).length : 0; };
/** An administrator may undo everything, data entry only what was done as data entry. */
const mayUndo = (ev, role) => can(role, ev.needs) && (role === 'admin' || ev.who === ROLES[role]);
const dayOf = at => { const d = new Date(at); return Number.isNaN(+d) ? 'an earlier day' : dateText(`${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`); };
/** Would going back bring one piece of something that was taken out later? Then this gives the later step, which must come back first. */
function takenOutLater(state, ev) {
  const own = new Set([ev.id]), later = state.history.slice(state.history.indexOf(ev) + 1).filter(h => { if (h.undoes && own.has(h.undoes)) { own.add(h.id); return false; } return !undoneBy(state, h.id); }).reverse(); // this entry, undone and brought back before, is no other step
  for (const i of ev.items) {
    if (!i.before || state[i.c][i.id]) continue; // it would not come back
    const it = later.find(h => h.items.some(x => x.c === i.c && x.id === i.id && x.after === null)); if (it) return it;
    if (i.c !== 'rows') continue;
    const up = state.history.find(h => h.items.some(x => x.c === 'rows' && x.after && x.after.upload === i.before.upload)), whole = later.find(h => (up && h.undoes === up.id) || (h.needs === 'backup' && h.items.some(x => x.c === 'rows' && x.before && !x.after && x.before.upload === i.before.upload))); if (whole) return whole;
  }
  return null;
}
/** Goes back over one entry. When it cannot, it says why, and what can be done: { first } is the step to bring back first, { rest } the number of results that can come back without the others ({ rest: true } does it). */
function revert(state, id, who, { rest = false } = {}) {
  const ev = state.history.find(h => h.id === id), no = (message, more) => ({ ok: false, message, ...more });
  if (!ev) return no('That entry is not in the history.');
  if (!mayUndo(ev, who.role)) return no('Your role cannot undo this. Ask an administrator.');
  if (undoneBy(state, id)) return no('This was undone already.');
  const first = takenOutLater(state, ev);
  if (first) { const upload = state.history.some(h => h.id === first.undoes && h.needs === 'upload'), may = mayUndo(first, who.role); return no(`${upload ? 'This upload was removed' : `What this entry changed was taken out later (“${first.text}”)`} on ${dayOf(first.at)}. ${may ? `Bring ${upload ? 'the upload' : 'that'} back first.` : 'Ask an administrator to bring it back first.'}`, may ? { first: first.id, upload } : {}); }
  let items = ev.items.map(i => ({ c: i.c, id: i.id, after: i.before })), part = '';
  // results that are stored by now from somewhere else: name that upload, and offer the others
  const back = items.filter(i => i.c === 'rows' && i.after && !state.rows[i.id]), have = new Map(Object.values(put(state, items.filter(i => !back.includes(i))).rows).map(r => [keyOf(r), r])), one = new Map([...have.values()].map(r => [sampleKey(r.sample), r]));
  const held = back.filter(i => have.has(keyOf(i.after))), odd = back.filter(i => { const o = one.get(sampleKey(i.after.sample)); return !held.includes(i) && o && ['site', 'date', 'control'].some(k => o[k] !== i.after[k]); });
  if (held.length || odd.length) {
    const files = [...new Set(held.map(i => { const r = have.get(keyOf(i.after)), up = state.history.find(h => h.items.some(x => x.c === 'rows' && x.after && x.after.upload === r.upload)); return `“${r.file}”${up ? ` of ${dayOf(up.at)}` : ''}`; }))], stay = new Set([...held, ...odd]), n = back.length - stay.size;
    if (!rest || !n) return no([held.length ? `${held.length === back.length ? (back.length === 1 ? 'This result is' : `All ${num(back.length)} results are`) : `${num(held.length)} of these ${num(back.length)} results ${held.length === 1 ? 'is' : 'are'}`} stored already, from the upload ${listed(files, 3)}.` : '', odd.length ? `${many(odd.length, 'result')} ${odd.length === 1 ? 'belongs' : 'belong'} to a sample that has another site, day or kind by now.` : '', n ? `The other ${n === 1 ? 'one' : num(n)} can come back.` : 'So there is nothing to bring back.'].filter(Boolean).join(' '), { rest: n });
    items = items.filter(i => !stay.has(i)); part = ` (${num(n)} of ${many(back.length, 'result')}, the others are stored from another upload)`;
  }
  // a genus or a family that came with this upload stays in the list while other results use it
  const without = put(state, items); items = items.filter(i => !(i.c === 'species' && i.after === null && isGroup(state, i.id) && Object.values(without.rows).some(r => r.species === i.id)));
  // places that were added for this upload go with it, when nothing else uses them
  if (ev.places && can(who.role, 'sites')) { const used = new Set(Object.values(put(state, items).rows).map(r => r.site)); for (const id of ev.places) if (state.sites[id] && !used.has(id)) items.push({ c: 'sites', id, after: null }); }
  const after = put(state, items), message = hasAdmin(state) && !hasAdmin(after) ? LAST_ADMIN : broken(after) || torn(after, new Set(items.filter(i => i.c === 'rows' && i.after).map(i => sampleKey(i.after.sample))));
  if (message) return no(message);
  return { ok: true, state: commit(state, { needs: ev.needs, text: (ev.text.startsWith('Undone: ') ? 'Brought back: ' + ev.text.slice(8) : ev.text.startsWith('Brought back: ') ? 'Undone: ' + ev.text.slice(14) : 'Undone: ' + ev.text) + part, items, undoes: id }, who) };
}
/** One sample has one site, one day and one answer under Control sample. Would these samples still? */
function torn(state, samples) {
  const one = new Map(); if (!samples.size) return null;
  for (const r of Object.values(state.rows)) { const k = sampleKey(r.sample); if (!samples.has(k)) continue; const o = one.get(k); if (!o) one.set(k, r); else if (['site', 'date', 'control'].some(f => o[f] !== r[f])) return `Sample ${r.sample} would then have two different sites, days or kinds, because results were added to it later. Correct the sample under “All results” instead.`; }
  return null;
}
const limitText = l => `${l.reads ? `Limit of ${many(l.reads, 'read')} for a whole sample` : 'No limit on reads'}, chosen for this file by: ${l.who}`;
const REMOVE_MANY = 'Only an administrator can remove many results at once. Keep them, or ask an administrator to upload this file.';
function storeUpload(state, check, file, who) {
  if (!check.ok) throw new Error(check.problems.length ? 'A file with a row in error is never stored.' : 'A file with an open question is never stored.');
  // a limit on reads that a person chose for this file stays with its results. The rule for all others stays as it is
  const own = Number.isInteger(check.limit) ? { limit: { reads: check.limit, who: ROLES[who.role], at: who.at } } : {};
  const batch = newId('u'), items = check.good.map(r => { const id = r.id || newId('r'); return { c: 'rows', id, after: { ...r, ...own, id, upload: batch, file } }; }), stored = items.length;
  if (check.memory) items.push({ c: 'labs', id: check.memory.id, after: check.memory }); // the headings of this lab, for the next time
  for (const g of check.groups || []) if (!state.species[g.id]) items.push({ c: 'species', id: g.id, after: g }); // a genus or a family of this file
  const again = check.good.filter(r => r.id).length, away = check.removing ? check.gone.filter(r => state.rows[r.id]) : [];
  if (away.length && !can(who.role, away.length > 1 ? 'removeMany' : 'remove')) throw new Error(REMOVE_MANY);
  for (const r of away) items.push({ c: 'rows', id: r.id, after: null });
  // the other results of the same bottle: what stands beside them in the file is the same for all
  const beside = new Map(check.good.filter(r => r.rest !== undefined).map(r => [pairOf(r), r])), taken = new Set(items.map(i => i.id));
  if (beside.size) for (const r of Object.values(state.rows)) { const n = beside.get(pairOf(r)); if (n && !taken.has(r.id) && ((r.rest || 0) !== n.rest || (r.note || '') !== (n.note || ''))) items.push({ c: 'rows', id: r.id, after: { ...r, rest: n.rest, note: n.note } }); }
  const places = state.history.filter(h => h.from === file && !undoneBy(state, h.id)).flatMap(h => h.items.map(i => i.id)).filter(id => state.sites[id]), outs = check.book ? check.outs : [];
  const next = commit(state, { needs: 'upload', text: `Upload of “${file}”: ${many(stored, 'result')} stored${again ? `, ${num(again)} of them in place of older ones` : ''}${away.length ? `, ${many(away.length, 'older one')} removed, not in this file any more` : ''}${check.left ? `, ${num(check.left)} left out` : ''}${outs.length ? `. Left out: ${listed(outs.map(t => `“${t}”`), 200)}` : ''}${own.limit ? `. ${limitText(own.limit)}` : ''}`, items, places, answers: [...(check.said || []), ...(check.asks || []).map(a => ({ text: a.text, answer: a.choices.find(c => c[0] === a.answer)[1] + (a.said ? ` ${a.said}` : '') }))] }, who);
  const message = broken(next); if (message) throw new Error(message);
  return next;
}

const removeRows = (state, ids, who) => commit(state, { needs: ids.length > 1 ? 'removeMany' : 'remove', text: ids.length === 1 ? `Removed: ${resultName(state, state.rows[ids[0]])}` : `${many(ids.length, 'result')} removed`, items: ids.map(id => ({ c: 'rows', id, after: null })) }, who);
/** What the edit screen may change. Sample ID, marker, species and replicate stay locked: they say which result this is. */
const EDIT_SAMPLE = ['site', 'date', 'lat', 'lon', 'control'], EDIT_ROW = ['reads', 'match', 'coverage'];
/** input: { column id: text }. Changes to the sample go to every row of that sample. Gives { state } or { problems: [{ id, text }] }. */
function editResult(state, id, input, who, today) {
  const old = state.rows[id], problems = [], v = {}, m = { ...old.m };
  const cols = columns(state).filter(c => c.measure || EDIT_SAMPLE.includes(c.id) || EDIT_ROW.includes(c.id)), r = readRow(cols, k => ({ kind: 'text', v: input[k] ?? '' }), state, today, new Set(['match', 'coverage'].filter(k => old[k] === null)), old.species === '' && old.control === 'no');
  for (const p of r.own) problems.push({ id: p.col, text: `This result ${p.what}. ${p.fix}.` });
  for (const c of cols) if (!c.measure) v[c.id] = r.row[c.id]; else if (r.row.m[c.id] === undefined) delete m[c.id]; else m[c.id] = r.row.m[c.id];
  if (!problems.length && v.reads > 0 && old.species === '') problems.push({ id: 'reads', text: `This ${old.control === 'yes' ? 'control' : 'sample'} has no species, so it cannot have reads. Remove it, and upload the row with its species.` });
  if (!problems.length && v.control === 'no' && Object.values(state.rows).some(x => x.id !== id && sampleKey(x.sample) === sampleKey(old.sample) && x.reads === 0 && x.control === 'yes')) problems.push({ id: 'control', text: 'This sample has a row with 0 reads. Only a control sample may have that. Remove that row first.' });
  if (!problems.length) { const p = checkPlace(v.lat, v.lon, state.sites[v.site], state, !!old.spot); if (p) problems.push({ id: 'lat', text: `This result ${p.what}. ${p.fix}.` }); }
  if (problems.length) return { problems };
  const fresh = ({ decision, ...r }) => r, of = (o, ids) => Object.fromEntries(ids.map(k => [k, o[k]])), same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  const items = [];
  for (const r of Object.values(state.rows)) {
    if (sampleKey(r.sample) !== sampleKey(old.sample)) continue;
    const next = { ...r, ...(EDIT_SAMPLE.some(k => v[k] !== old[k]) ? of(v, EDIT_SAMPLE) : {}), ...(same(m, old.m) ? {} : { m }), ...(r.id === id ? of(v, EDIT_ROW) : {}) };
    if (!same(next, r)) items.push({ c: 'rows', id: r.id, after: fresh(next) });
  }
  if (!items.length) return { problems: [{ id: null, text: 'Nothing was changed.' }] };
  const fromTo = list => list.map(d => `${d.say} from ${d.was} to ${d.now}`).join(', '), mine = items.find(i => i.id === id), list = mine ? differences(state, old, mine.after) : [], whole = list.filter(d => !EDIT_ROW.includes(d.id)), own = list.filter(d => EDIT_ROW.includes(d.id));
  const text = whole.length ? `Sample ${old.sample}, ${many(items.length, 'result')}: ${fromTo(whole)}${own.length ? `. ${speciesName(state, old.species)}${repText(old)}: ${fromTo(own)}` : ''}` : `${resultName(state, old)}: ${fromTo(own)}`;
  return { state: commit(state, { needs: 'edit', text, items }, who), changed: items.length };
}

/** The history in words. A role that may not see the places of a sensitive species does not read its samples here either. */
const PLAIN = { upload: 'An upload was stored', edit: 'A result was changed', remove: 'A result was removed', removeMany: 'Results were removed', decide: 'Somebody took a second look', save: 'A saved view or export was changed', people: 'The list of people was changed', sites: 'The list of sites was changed', measures: 'The list of measurements was changed', rules: 'The confidence rules were changed', backup: 'A backup was put back' };
/** “View only” reads what kind of step it was, and nothing more: a file name, a number or a line about a species could tell where a sensitive one was found. Changes to the species list are not shown at all. */
const mayRead = (ev, role) => !hidesPlaces(role) || (Object.hasOwn(PLAIN, ev.needs) && ev.needs !== 'species');
function eventText(state, ev, role) { if (!hidesPlaces(role)) return ev.text; if (!ev.undoes) return PLAIN[ev.needs] || 'Something was changed'; const back = ev.text.startsWith('Brought back: '); return ev.needs === 'upload' ? `An upload was ${back ? 'brought back' : 'removed'}` : `${back ? 'Brought back' : 'Undone'}: ${(PLAIN[ev.needs] || 'something was changed').replace(/^./, c => c.toLowerCase())}`; }
const FORM_WORDS = { name: 'name', role: 'may do', lat: 'latitude', lon: 'longitude', unit: 'unit', min: 'smallest number', max: 'largest number', common: 'common name', group: 'group', sensitive: 'sensitive' };
/** Which results changed, and how: one line for each, with the old and the new value. */
function eventLines(state, ev, role) {
  if (hidesPlaces(role)) return [];
  const out = [];
  for (const { c, before: a, after: b } of ev.items) {
    if (c === 'rows') {
      const name = resultName(state, a || b), list = a && b ? differences(state, a, b) : [], say = r => r.decision ? (r.decision.say === 'keep' ? 'kept by a person' : 'left out by a person') : 'no decision';
      if (a && b && JSON.stringify(a.decision) !== JSON.stringify(b.decision) && (a.decision || b.decision) && !list.length) out.push(`${name}: from ${say(a)} to ${say(b)}`);
      else if (a && b) { if (list.length) out.push(`${name}: ${list.map(d => `${d.say} from ${d.was} to ${d.now}`).join(', ')}`); }
      else out.push(`${name}: ${many((a || b).reads, 'read')}, ${a ? 'taken out' : 'stored'}`);
    } else if (c === 'rules' && a && b) out.push(...RULE_INFO.filter(r => a[r.id] !== b[r.id]).map(r => `${r.label}: from ${valueText(state, '', a[r.id])} to ${num(b[r.id])}`), ...(a.control !== b.control ? [`Species also found in a control wait: from ${a.control ? 'yes' : 'no'} to ${b.control ? 'yes' : 'no'}`] : []));
    else if (a && b) out.push(...Object.keys(FORM_WORDS).filter(k => (a[k] ?? '') !== (b[k] ?? '')).map(k => { const v = x => k === 'role' ? ROLES[x] : k === 'sensitive' ? (x ? 'yes' : 'no') : valueText(state, k, x); return `${a.name}: ${FORM_WORDS[k]} from ${v(a[k])} to ${v(b[k])}`; }));
  }
  return out;
}

// ---------- species marked sensitive ----------
const hidesPlaces = role => !can(role, 'edit'), isHidden = (state, row) => !!row && mayBe(state, row).some(id => state.species[id] && state.species[id].sensitive);
/** The same data without the results of sensitive species: for “View only”, and for every picture. */
const withoutSensitive = state => ({ ...state, rows: Object.fromEntries(Object.entries(state.rows).filter(([, r]) => !isHidden(state, r))) });
const HIDDEN_SAY = 'An administrator decides who sees the places of species marked sensitive.';

// ---------- confidence rules ----------
const RULES = { match: 97, coverage: 90, sampleReads: 10000, rowReads: 2, replicates: 2, control: true, farMiles: 3, maxReplicate: 3 };
const RULE_INFO = [
  { id: 'match', label: 'Lowest percent match', help: 'A lower match may be another species.', min: 0, max: 100 },
  { id: 'coverage', label: 'Lowest percent coverage', help: 'Below this, too little of the DNA piece was compared.', min: 0, max: 100 },
  { id: 'sampleReads', label: 'Fewest reads in a whole sample', help: 'A sample with fewer reads may have missed species. Every read of the bottle counts, also those without a name. Human DNA does not.', min: 0, max: 1e7, whole: true },
  { id: 'rowReads', label: 'Fewest reads in one row', help: 'With 2, a single read is never trusted by itself.', min: 1, max: 1e5, whole: true },
  { id: 'replicates', label: 'In how many replicates a species must show up', help: 'With 2, a species seen in only one replicate waits.', min: 1, max: 20, whole: true },
  { id: 'maxReplicate', label: 'Highest replicate number you use', help: 'With 3, a file with replicate 4 is not stored before a person says it is right.', min: 1, max: 99, whole: true },
  { id: 'farMiles', label: 'How many miles a point may be from its site', help: 'A row farther away is sent back. For ponds with an outline on the map, the point must also be in the pond or right beside it.', min: 0.1, max: 50 }
];
function readRules(input) {
  const out = { control: !!input.control }, problems = [];
  for (const r of RULE_INFO) {
    const t = clean(input[r.id]).replace(/,/g, ''), v = Number(t);
    if (!t || !Number.isFinite(v) || v < r.min || v > r.max || (r.whole && !Number.isInteger(v))) problems.push({ id: r.id, text: `${r.label}: write a ${r.whole ? 'whole ' : ''}number from ${num(r.min)} to ${num(r.max)}.` });
    else out[r.id] = v;
  }
  return problems.length ? { problems } : { value: out };
}
/** Every read of each sample except human ones: its results, and what the lab found beside them (reads without a name, or left out). One number for the rule, the reasons, the questions and the tables. */
function wholeReads(rows) {
  const sum = new Map(), rest = new Map(); for (const r of rows) { const s = sampleKey(r.sample); sum.set(s, (sum.get(s) || 0) + r.reads); if (r.rest) rest.set(pairOf(r), [s, Math.max(r.rest, (rest.get(pairOf(r)) || [s, 0])[1])]); }
  for (const [s, n] of rest.values()) sum.set(s, sum.get(s) + n); return sum;
}
/** For every row: the reasons why a person should look at it. */
function reasons(state) {
  const R = state.rules.main, rows = Object.values(state.rows), sum = wholeReads(rows), reps = new Map(), ctl = new Set(), out = new Map();
  // the bottles of one place and one day are the replicates, when the lab gave no replicate numbers
  const place = r => `${r.bottles ? `${r.site}|${r.date}` : sampleKey(r.sample)}|${r.marker}|${r.species}`, sure = r => !isOpen(r) && !(r.closest && r.closest.other);
  for (const r of rows) {
    if (r.control === 'yes') { if (r.reads > 0) ctl.add(r.species + '|' + r.date).add(r.species + '|' + r.upload); continue; }
    if (r.species === '') continue;
    const s = sampleKey(r.sample);
    if (sure(r) && (r.match === null || r.match >= R.match) && (r.coverage === null || r.coverage >= R.coverage)) { const k = place(r); if (!reps.has(k)) reps.set(k, new Set()); reps.get(k).add(r.bottles ? s : r.replicate); }
  }
  for (const r of rows) {
    if (r.control === 'yes' || r.species === '') continue;
    const s = sampleKey(r.sample), why = [], n = (reps.get(place(r)) || new Set()).size;
    if (isOpen(r)) why.push({ id: 'names', text: `The lab gave two names: ${r.names.map(t => `“${t}”${kin(t) ? ` (${kin(t).word})` : ''}`).join(' and ')}. Which one is right?${r.closest ? ` The closest match is “${r.closest.name}”, ${num(r.closest.match)} percent.` : ''}` });
    else if (r.closest && r.closest.other) why.push({ id: 'closest', text: `The closest match has another name: “${r.closest.name}”, ${num(r.closest.match)} percent.` });
    if (r.marker === NO_MARKER) why.push({ id: 'marker', text: 'The marker is not known yet. Ask the lab. Then upload the file once more and choose it.' });
    if (r.match === null) why.push({ id: 'match', text: 'The lab sheet did not give a percent match.' });
    else if (r.match < R.match) why.push({ id: 'match', text: `Percent match is ${num(r.match)}. The rule asks for ${num(R.match)} or more.` });
    if (r.coverage === null && !r.noCoverage) why.push({ id: 'coverage', text: 'The lab sheet did not give a percent coverage.' });
    else if (r.coverage !== null && r.coverage < R.coverage) why.push({ id: 'coverage', text: `Percent coverage is ${num(r.coverage)}. The rule asks for ${num(R.coverage)} or more.` });
    const least = r.limit ? r.limit.reads : R.sampleReads; if (sum.get(s) < least) why.push({ id: 'sampleReads', text: `The whole sample has ${many(sum.get(s), 'read')}. ${r.limit ? 'The limit chosen for this file' : 'The rule'} asks for ${num(least)} or more.` });
    if (r.reads < R.rowReads) why.push({ id: 'rowReads', text: r.reads === 1 ? 'Only a single read.' : `Only ${num(r.reads)} reads. The rule asks for ${num(R.rowReads)} or more.` });
    if (n < R.replicates && !why.some(w => ['match', 'coverage', 'names', 'closest'].includes(w.id))) why.push({ id: 'replicates', text: r.bottles ? `Good matches in ${n === 1 ? 'one bottle' : many(n, 'bottle')} of this place and day only. The rule asks for ${num(R.replicates)}.` : `Good matches in ${n === 1 ? 'one replicate only' : many(n, 'replicate')}. The rule asks for ${num(R.replicates)}.` });
    if (R.control && (ctl.has(r.species + '|' + r.date) || ctl.has(r.species + '|' + r.upload))) why.push({ id: 'control', text: 'The same species was also found in a control sample.' });
    if (why.length) out.set(r.id, why);
  }
  return out;
}
/** ok, wait, kept, out or control. Only ok and kept count in maps and charts. */
function statusOf(row, why) {
  if (row.control === 'yes') return row.reads > 0 ? 'control' : 'clean';
  if (row.species === '') return 'none';
  if (row.decision && row.decision.say === 'out') return 'out';
  if (isOpen(row)) return 'wait';
  if (!why || !why.length) return 'ok';
  return row.decision && row.decision.say === 'keep' && why.every(w => row.decision.why.includes(w.id)) ? 'kept' : 'wait';
}
const STATUS = { ok: 'Passed the rules', wait: 'Needs a second look', kept: 'Kept by a person', out: 'Left out by a person', control: 'Control with DNA in it', clean: 'Clean control', none: 'Sampled, no result' };
const known = new WeakMap(); // a state is never changed in place, so the same rows under the same rules have the same answer
function statuses(state) {
  const old = known.get(state.rows); if (old && old.rules === state.rules.main) return old.out;
  const why = reasons(state), out = new Map(); for (const r of Object.values(state.rows)) out.set(r.id, { status: statusOf(r, why.get(r.id)), why: why.get(r.id) || [] });
  known.set(state.rows, { rules: state.rules.main, out }); return out;
}
function decide(state, ids, say, who) {
  if (say === 'keep' && ids.some(id => isOpen(state.rows[id]))) throw new Error('This result has two names. Choose the right one first.');
  const all = statuses(state), items = ids.map(id => ({ c: 'rows', id, after: { ...state.rows[id], decision: { say, why: all.get(id).why.map(w => w.id), at: who.at, who: ROLES[who.role] } } }));
  return commit(state, { needs: 'decide', text: `${many(ids.length, 'result')} ${say === 'keep' ? 'kept' : 'left out'} after a second look`, items }, who);
}

/** A person says which of the two names is right. This keeps the result too, and the page says so. */
function pickName(state, id, species, who) {
  const r = state.rows[id], s = state.species[species]; if (!r || !isOpen(r) || !s || !mayBe(state, r).includes(species)) throw new Error('This name cannot be chosen.');
  const after = { ...r, species, picked: true, decision: { say: 'keep', why: [...new Set([...statuses(state).get(id).why.map(w => w.id), 'replicates'])].filter(w => w !== 'names'), at: who.at, who: ROLES[who.role] } };
  return commit(state, { needs: 'decide', text: `${resultName(state, r)}: a person chose “${s.common}”`, items: [{ c: 'rows', id, after }] }, who);
}

// ---------- what maps and charts count ----------
const COUNTS = ['ok', 'kept'];
function counted(state, { from, to, group, species, site } = {}, all = statuses(state), which = COUNTS) {
  return Object.values(state.rows).filter(r => { const s = all.get(r.id).status, sp = state.species[r.species];
    return which.includes(s) && (!from || r.date >= from) && (!to || r.date <= to) && (!group || (!!sp && sp.group === group)) && (!species || mayBe(state, r).includes(species)) && (!site || r.site === site); });
}
function readsBySpecies(rows) { const m = new Map(); for (const r of rows) m.set(r.species, (m.get(r.species) || 0) + r.reads); return m; }
const total = counts => counts.reduce((a, b) => a + b, 0);
const richness = counts => counts.filter(n => n > 0).length;
const shannon = counts => { const N = total(counts); return N ? Math.abs(counts.reduce((h, n) => n > 0 ? h - n / N * Math.log(n / N) : h, 0)) : null; };
const simpson = counts => { const N = total(counts); return N ? 1 - counts.reduce((s, n) => s + (n / N) ** 2, 0) : null; };
const jaccard = (a, b) => { const A = new Set(a), B = new Set(b), both = [...A].filter(x => B.has(x)).length, any = A.size + B.size - both; return any ? both / any : null; };
const METRICS = {
  richness: { label: 'Number of species', of: richness, digits: 0, plain: 'How many different species were found. More samples usually find more species.' },
  shannon: { label: 'Mix of species (Shannon index)', of: shannon, digits: 2, plain: 'Higher means more species and a more even mix. Zero means one species only.' },
  simpson: { label: 'Evenness of species (Simpson index)', of: simpson, digits: 2, plain: 'The chance that two reads picked at random are from different species. Near 0: one species has almost all reads. Near 1: many species share them.' }
};
function measureMean(rows, id) { // one value for each sample first, so a sample with many species does not weigh more
  const by = new Map(); for (const r of rows) if (r.m && r.m[id] !== undefined) { const k = sampleKey(r.sample); by.set(k, [...(by.get(k) || []), r.m[id]]); }
  const means = [...by.values()].map(v => total(v) / v.length); return means.length ? total(means) / means.length : null;
}
/** With the state, a genus or a family is left out of the numbers about species. */
const metricValue = (rows, metric, state = null) => METRICS[metric] ? (rows.length ? METRICS[metric].of([...readsBySpecies(state ? rows.filter(r => !isGroup(state, r.species)) : rows).values()]) : null) : measureMean(rows, metric);
const samplesIn = rows => new Set(rows.map(r => sampleKey(r.sample))).size;
function bySite(state, rows, metric) { return sorted(state.sites).map(s => { const own = rows.filter(r => r.site === s.id); return { id: s.id, name: s.name, value: metricValue(own, metric, state), samples: samplesIn(own), reads: total(own.map(r => r.reads)) }; }).filter(s => s.samples); }
function overTime(state, rows, metric) {
  return sorted(state.sites).map(s => { const own = rows.filter(r => r.site === s.id), dates = [...new Set(own.map(r => r.date))].sort();
    return { id: s.id, name: s.name, points: dates.map(d => { const at = own.filter(r => r.date === d); return { date: d, value: metricValue(at, metric, state), samples: samplesIn(at) }; }).filter(p => p.value !== null) }; }).filter(s => s.points.length);
}
/** Every site, also one without results. filter.fresh is an upload: how many of its results are at each site? */
function mapPoints(state, filter, all = statuses(state)) { // taken: every sample of the place. held: those with results that all wait. empty: those without a result
  const rows = counted(state, filter, all), sampled = counted(state, { from: filter.from, to: filter.to }, all), wait = counted(state, filter, all, ['wait']), none = counted(state, { from: filter.from, to: filter.to }, all, ['none']), any = counted(state, { from: filter.from, to: filter.to }, all, ['ok', 'kept', 'wait', 'none', 'out']); // results that wait are never “not found”
  return sorted(state.sites).map(s => { const own = rows.filter(r => r.site === s.id), m = readsBySpecies(own), here = any.filter(r => r.site === s.id), sure = new Set(sampled.filter(r => r.site === s.id).map(r => sampleKey(r.sample)));
    return { id: s.id, name: s.name, lat: s.lat, lon: s.lon, reads: total([...m.values()]), species: [...m.keys()].filter(id => !isGroup(state, id)).length, groups: [...m.keys()].filter(id => isGroup(state, id)).length, empty: samplesIn(none.filter(r => r.site === s.id)), list: [...m].sort((a, b) => b[1] - a[1]).map(([id, reads]) => ({ id, reads })), samples: samplesIn(own), sampled: sure.size, taken: samplesIn(here), held: samplesIn(here.filter(r => all.get(r.id).status === 'wait' && !sure.has(sampleKey(r.sample)))), waiting: wait.filter(r => r.site === s.id).length, fresh: filter.fresh ? Object.values(state.rows).filter(r => r.site === s.id && r.upload === filter.fresh).length : 0 }; });
}

// ---------- links ----------
function linksFor(s) {
  const q = encodeURIComponent(s.name), out = [
    ['GBIF', s.gbif ? `https://www.gbif.org/species/${s.gbif}` : `https://www.gbif.org/species/search?q=${q}`],
    ['NCBI Taxonomy', s.ncbi ? `https://www.ncbi.nlm.nih.gov/datasets/taxonomy/${s.ncbi}/` : `https://www.ncbi.nlm.nih.gov/taxonomy/?term=${q}`]];
  if (s.group === 'Fish') { if (s.worms) out.push(['FishBase', `https://www.fishbase.se/summary/${s.name.replace(/ /g, '-')}.html`]); }
  else if (s.worms) out.push(['WoRMS', `https://www.marinespecies.org/aphia.php?p=taxdetails&id=${s.worms}`]);
  return out;
}

// ---------- giving out ----------
const LABEL = 'Illustrative sample data';
// ponytail: our own sample files are known by their name, as a browser may change it. A file of somebody else with this name would get the note too
const isOurs = r => /^(earlier-sample-results|sample-(good-file|broken-file|lab-sheet|lab-workbook))( ?\(\d+\))?(-to-fix|-with-samples)?( ?\(\d+\))?\.xlsx$/.test(r.file);
/** What only the file of a lab says about a sample, and only when one says it. */
const LAB_SAYS = [['spot', 'Place in the lab’s file'], ['note', 'Note of the lab'], ['limit', 'Limit on reads']], labSays = state => LAB_SAYS.filter(([id]) => Object.values(state.rows).some(r => r[id])).map(([id, head]) => ({ id, head }));
const exportColumns = state => [
  { id: 'sample', head: 'Sample ID' }, { id: 'site', head: 'Site' }, { id: 'date', head: 'Collection date' }, { id: 'lat', head: 'Latitude' }, { id: 'lon', head: 'Longitude' }, { id: 'marker', head: 'Marker' },
  { id: 'species', head: 'Scientific name' }, { id: 'common', head: 'Common name' }, { id: 'group', head: 'Group' }, { id: 'reads', head: 'Number of reads' }, { id: 'match', head: 'Percent match' }, { id: 'coverage', head: 'Percent coverage' },
  { id: 'replicate', head: 'Replicate' }, { id: 'status', head: 'Check' }, ...columns(state).filter(c => c.measure).map(c => ({ id: c.id, head: c.head })), ...labSays(state)];
const round1 = v => Math.round(v * 10) / 10;
/**
 * Checked results only. A species marked sensitive leaves with a rounded place, and without anything else that tells the place:
 * site, sample ID, exact day and measurements. Those rows come last, so their neighbours do not tell it either.
 * “View only” gets no rows of these species at all.
 */
function exportTable(state, { cols, from, to, group, species, exact = false }, role, all) {
  if (!can(role, 'export')) throw new Error('Your role cannot do this.');
  const open = exact && can(role, 'exactPlaces'), use = exportColumns(state).filter(c => !cols || cols.includes(c.id)), st = all || statuses(state);
  const lines = counted(state, { from, to, group, species }, st).filter(r => !hidesPlaces(role) || !isHidden(state, r)).map(r => {
    const s = state.species[r.species], hide = s.sensitive && !open;
    const v = { sample: r.sample, site: siteName(state, r.site), date: r.date, lat: r.lat, lon: r.lon, marker: r.marker, species: s.name, common: s.common, group: s.group, reads: r.reads, match: r.match, coverage: r.coverage, replicate: r.bottles ? null : r.replicate, spot: r.spot, note: r.note, limit: r.limit && limitText(r.limit), ours: isOurs(r), status: STATUS[st.get(r.id).status], ...r.m };
    if (hide) { Object.assign(v, { sample: 'Not given (sensitive species)', site: 'Rounded place', date: r.date.slice(0, 7), lat: round1(r.lat), lon: round1(r.lon), spot: null, note: null }); for (const m of Object.keys(r.m || {})) v[m] = null; }
    return { hide, v };
  });
  const by = ({ v }) => [v.date, v.site, v.sample, v.species, v.marker, pad(v.replicate), pad(v.reads)].join('|');
  lines.sort((a, b) => a.hide - b.hide || (by(a) < by(b) ? -1 : 1));
  return { columns: use, rows: lines.map(l => use.map(c => l.v[c.id] ?? null)), hidden: lines.filter(l => l.hide).length, full: lines.map(l => l.v) };
}
/** Every sample, also one without a result: whoever counts how often a fish was found needs them all. Samples and reads of sensitive species follow the same rule as in the results. */
function samplesTable(state, { from, to, exact = false }, role, all = statuses(state)) {
  if (!can(role, 'export')) throw new Error('Your role cannot do this.');
  const open = exact && can(role, 'exactPlaces'), rows = Object.values(state.rows).filter(r => (open || !isHidden(state, r)) && (!from || r.date >= from) && (!to || r.date <= to)), whole = wholeReads(rows), by = new Map();
  for (const r of rows) by.set(sampleKey(r.sample), [...(by.get(sampleKey(r.sample)) || []), r]);
  const more = labSays(state).filter(c => c.id !== 'limit'), list = [...by].map(([k, own]) => { const st = own.map(r => all.get(r.id).status), sure = st.filter(s => COUNTS.includes(s)).length, state1 = ['wait', 'out', 'control', 'clean', 'none'].find(s => st.includes(s));
    return { r: own[0], site: siteName(state, own[0].site), none: !sure && state1 === 'none', say: sure ? 'Has checked results' : STATUS[state1], sure, waits: st.filter(s => s === 'wait').length, reads: whole.get(k) }; });
  list.sort((a, b) => [a.r.date, a.site, a.r.sample].join('|') < [b.r.date, b.site, b.r.sample].join('|') ? -1 : 1);
  return { head: ['Sample ID', 'Site', 'Collection date', 'State', 'Checked results', 'Results that wait', 'Total reads', ...more.map(c => c.head)], rows: list.map(x => [x.r.sample, x.site, x.r.date, x.say, x.sure, x.waits, x.reads, ...more.map(c => x.r[c.id] ?? null)]),
    none: list.filter(x => x.none).length, where: [...list.filter(x => x.none).reduce((m, x) => m.set(x.site, (m.get(x.site) || 0) + 1), new Map())] };
}
const csvCell = v => { if (v == null) return ''; let s = String(v); if (typeof v === 'string' && /^[=+\-@\t\r]/.test(s)) s = "'" + s; return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
/** The note stands on the rows of our own sample files only. */
const withNote = t => t.full.some(v => v.ours) ? [[...t.columns.map(c => c.head), 'Note'], ...t.rows.map((r, i) => [...r, t.full[i].ours ? LABEL : null])] : [t.columns.map(c => c.head), ...t.rows];
const toCsv = t => '\uFEFF' + withNote(t).map(r => r.map(csvCell).join(',')).join('\r\n') + '\r\n';
function toGeoJson(t) {
  const use = t.columns.filter(c => c.id !== 'lat' && c.id !== 'lon');
  return JSON.stringify({ type: 'FeatureCollection', ...(t.full.length && t.full.every(v => v.ours) ? { note: LABEL } : {}), features: t.full.map(v => ({ type: 'Feature', geometry: { type: 'Point', coordinates: [v.lon, v.lat] }, properties: { ...Object.fromEntries(use.map(c => [c.head, v[c.id] ?? null])), ...(v.ours ? { Note: LABEL } : {}) } })) }, null, 1);
}

// ---------- administrator forms ----------
const nameProblem = (name, list, own) => !name ? 'Write a name.' : name.length > 60 ? 'Use a shorter name, 60 letters at most.' : Object.values(list).some(x => x.id !== own && norm(x.name) === norm(name)) ? `“${name}” is there already. Choose another name.` : null;
const numberIn = t => { const s = clean(t).replace(/[\u2212\u2013]/g, '-'); return /^[+-]?(\d+(\.\d*)?|\.\d+)$/.test(s) ? Number(s) : null; };
/** kind: people, sites, measures or species. Gives { value } or { problem }. */
function readForm(state, kind, input) {
  const name = clean(input.name), id = input.id || newId(kind[0]), p = nameProblem(name, state[kind], input.id);
  if (p) return { problem: p };
  if (kind === 'people') return ROLES[input.role] ? { value: { id, name, role: input.role } } : { problem: 'Choose what this person may do.' };
  if (kind === 'sites') {
    const lat = numberIn(input.lat), lon = numberIn(input.lon), others = Object.values(state.sites).filter(s => s.id !== input.id);
    if (lat === null || lon === null) return { problem: 'Write the latitude and the longitude as numbers, like 41.3473 and -70.6947.' };
    const near = (a, b) => Math.abs(a) <= 90 && Math.abs(b) <= 180 && (!others.length || others.some(s => miles(a, b, s.lat, s.lon) <= 60));
    if (near(lat, lon)) return { value: { id, name, lat, lon } };
    if (near(lon, lat)) return { problem: 'Latitude and longitude are in the wrong order. Swap the two numbers.' };
    if (near(lat, -lon)) return { problem: `The longitude needs a minus sign. Write ${-lon}.` };
    return { problem: 'This point is more than 60 miles from your other sites. Check the two numbers.' };
  }
  if (kind === 'measures') {
    const min = numberIn(input.min), max = numberIn(input.max), unit = clean(input.unit), head = headKey(measureHead({ name, unit }));
    if (min === null || max === null || min >= max) return { problem: 'Write the smallest and the largest number that can be right. The largest must be more than the smallest.' };
    if (unit.length > 15) return { problem: 'Use a shorter unit, like °C.' };
    if (IGNORED.includes(head) || BASE.some(c => [headKey(c.head), ...c.also].some(k => k === head || k === headKey(name)))) return { problem: 'The template has a column like this already. Choose another name.' };
    return head ? { value: { id, name, unit, min, max } } : { problem: 'Use letters in the name.' };
  }
  if (isHuman({ kind: 'text', v: name })) return { problem: 'Human DNA is always set aside, so it cannot be in the species list.' };
  const old = state.species[input.id] || {}, rank = old.rank;
  if (rank ? !/^[A-Z][a-z-]+$/.test(name) : !/^[A-Z][a-z-]+( [a-z-]+){1,2}$/.test(name)) return { problem: rank ? 'Write the name of the group in one word, like Salmo.' : 'Write the scientific name in two words, like Anguilla rostrata.' };
  if (!clean(input.common)) return { problem: 'Write the common name too.' };
  if (!GROUPS.includes(input.group)) return { problem: 'Choose a group.' };
  return { value: { ...(old.name === name ? old : rank ? { rank } : {}), id, name, common: clean(input.common), group: input.group, sensitive: !!input.sensitive } };
}

// ---------- backup ----------
function checksum(text) { let a = 0xdeadbeef, b = 0x41c6ce57; for (let i = 0; i < text.length; i++) { const c = text.charCodeAt(i); a = Math.imul(a ^ c, 2654435761); b = Math.imul(b ^ c, 1597334677); } a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909); b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909); return (b >>> 0).toString(16).padStart(8, '0') + (a >>> 0).toString(16).padStart(8, '0'); }
/** Data kept before a rule or a list was added gets the first number of that rule and an empty list. */
const withRules = state => plainObject(state.rules) && plainObject(state.rules.main) ? { labs: {}, ...state, rules: { ...state.rules, main: { ...RULES, ...state.rules.main } } } : state;
const makeBackup = (state, at) => { const body = JSON.stringify(state); return JSON.stringify({ kind: 'edna-demo-backup', version: 1, note: LABEL, at, check: checksum(body), body }); };
const plainObject = x => !!x && typeof x === 'object' && !Array.isArray(x);
const fineNumber = Number.isFinite;
const FINE = {
  rows: r => ['sample', 'site', 'date', 'marker', 'species', 'upload', 'file'].every(k => typeof r[k] === 'string') && (r.species !== '' || r.reads === 0) && (r.names === undefined || (Array.isArray(r.names) && r.names.length > 1 && r.names.every(n => typeof n === 'string'))) && (r.closest === undefined || (plainObject(r.closest) && typeof r.closest.name === 'string' && fineNumber(r.closest.match))) && /^\d{4}-\d\d-\d\d$/.test(r.date) && ['lat', 'lon', 'reads', 'match', 'coverage', 'replicate'].every(k => fineNumber(r[k]) || (r[k] === null && ['match', 'coverage'].includes(k))) && ['yes', 'no'].includes(r.control) && ['spot', 'note'].every(k => r[k] === undefined || typeof r[k] === 'string') && (r.rest === undefined || fineNumber(r.rest)) && (r.limit === undefined || (plainObject(r.limit) && fineNumber(r.limit.reads) && typeof r.limit.who === 'string')) && plainObject(r.m) && Object.values(r.m).every(fineNumber) && (!r.decision || (['keep', 'out'].includes(r.decision.say) && Array.isArray(r.decision.why))),
  sites: s => fineNumber(s.lat) && fineNumber(s.lon), people: p => !!ROLES[p.role], measures: m => fineNumber(m.min) && fineNumber(m.max), species: s => GROUPS.includes(s.group) && (s.rank === undefined || Object.hasOwn(RANKS, s.rank)) && typeof s.common === 'string' && !isHuman({ kind: 'text', v: s.name }),
  views: v => typeof v.hash === 'string' && v.hash.startsWith('#/'), exports: e => Array.isArray(e.cols), labs: l => typeof l.species === 'string', rules: r => !readRules(r).problems
};
function readBackup(text) {
  const bad = why => ({ problem: `${why} Choose a backup file that was made here.` }); let file, state;
  try { file = JSON.parse(text); } catch (e) { return bad('This is not a backup file, or it is damaged.'); }
  if (!plainObject(file) || file.kind !== 'edna-demo-backup' || typeof file.body !== 'string') return bad('This is not a backup file of this tool.');
  if (file.version !== 1) return bad('This backup comes from another version of the tool.');
  if (checksum(file.body) !== file.check) return bad('This backup file is damaged.');
  try { state = JSON.parse(file.body); } catch (e) { return bad('This backup file is damaged.'); }
  if (plainObject(state)) state = withRules(state);
  const fine = plainObject(state) && Array.isArray(state.history) && state.history.every(h => plainObject(h) && typeof h.id === 'string' && typeof h.text === 'string' && typeof h.at === 'string' && Array.isArray(h.items) && h.items.every(i => LISTS.includes(i.c) && typeof i.id === 'string'))
    && LISTS.every(c => plainObject(state[c]) && Object.entries(state[c]).every(([id, x]) => plainObject(x) && (c === 'rules' || (x.id === id && (c === 'rows' || typeof x.name === 'string'))) && FINE[c](x)));
  if (!fine || broken(state)) return bad('This backup file is not complete.');
  return { state, at: file.at };
}
/** Puts a backup back as one more change, so that this too can be undone. */
function restore(state, backup, who, text = '') {
  const items = [];
  for (const c of LISTS) for (const id of new Set([...Object.keys(state[c]), ...Object.keys(backup.state[c])])) {
    const after = backup.state[c][id] ?? null; if (JSON.stringify(after) !== JSON.stringify(state[c][id] ?? null)) items.push({ c, id, after });
  }
  const have = new Set(state.history.map(h => h.id)), more = backup.state.history.filter(h => !have.has(h.id));
  const next = commit(state, { needs: 'backup', text: text || `Backup of ${dateText(String(backup.at).slice(0, 10))} put back`, items, more }, who), last = next.history.at(-1);
  return { ...next, history: [...next.history.slice(0, -1).sort((a, b) => a.at < b.at ? -1 : a.at > b.at ? 1 : 0), last] };
}
const emptyState = ({ sites = [], species = [], people = [] } = {}) => { const by = list => Object.fromEntries(list.map(x => [x.id, x])); return { rows: {}, sites: by(sites), species: by(species), people: by(people), measures: {}, views: {}, exports: {}, labs: {}, rules: { main: { ...RULES } }, history: [] }; };

/** Find: every word must fit. A word that is there as a whole word (tautog) does not also find longer ones (Tautogolabrus). */
function search(state, rows, text, role = 'admin') { // “View only” does not find a result by the name of its file: that name may tell more than it should
  const words = norm(text).split(' ').filter(Boolean); if (!words.length) return rows;
  const all = rows.map(r => { const s = isOpen(r) || !state.species[r.species] ? { name: '', common: rowName(state, r) } : state.species[r.species], t = norm(`${r.sample} ${s.name} ${s.common} ${siteName(state, r.site)} ${r.spot || ''} ${hidesPlaces(role) ? '' : r.file}`); return { r, t, w: new Set(t.split(/[ ,()]+/)) }; });
  const whole = words.map(w => all.some(x => x.w.has(w)));
  return all.filter(x => words.every((w, i) => whole[i] ? x.w.has(w) : x.t.includes(w))).map(x => x.r);
}

return { NO_MARKER, NEAR, withWord, repText, wholeReads, limitText, samplesTable, withNote, RANKS, groupCommon, isGroup, findName, isOpen, mayBe, rowName, pickName, colLetter, clean, norm, num, many, newId, listed, rowsText, pondAt, milesToPond, outlineOf, wideShape, groupProblems, readRow, differences, resultName, speciesName, mayUndo, mayRead, eventText, eventLines, aboutRows, byCommon, couldAdd, groupFor, addSpecies, remarks, oddLooks, colorsOf, COMMON, soundsLikePositive, hidesPlaces, isHidden, withoutSensitive, HIDDEN_SAY, withRules, search, sorted, distance, nearest, miles, dateText, serialToIso, ROLES, can, MARKERS, GROUPS, columns, measureHead, headKey, soundsLikeControl, findHeader, readCell, checkPlace, checkGrid, isHuman, keyOf, sampleKey, siteName,
  commit, revert, undoneBy, laterChanges, broken, storeUpload, removeRows, REMOVE_MANY, editResult, EDIT_SAMPLE, EDIT_ROW, RULES, RULE_INFO, readRules, reasons, statusOf, statuses, STATUS, decide, counted, readsBySpecies, richness, shannon, simpson, jaccard, METRICS, metricValue, samplesIn, bySite, overTime, mapPoints,
  linksFor, LABEL, isOurs, exportColumns, exportTable, toCsv, toGeoJson, readForm, makeBackup, readBackup, restore, emptyState, dayOf };
});
