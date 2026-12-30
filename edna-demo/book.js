/* The lab's whole workbook, as it comes: the reads on one or more sheets, one line for each sample on another, the places on a third.
   Sheets are known by what stands in them, never by their name. What the workbook says is taken from there and shown, what it does not say is asked.
   At the end it goes through the same check as every other file (checkGrid in logic.js). */
(function (root, make) { if (typeof module === 'object') module.exports = make(require('./logic.js'), require('./lab.js')); else root.Book = make(root.Logic, root.Lab); })(typeof self !== 'undefined' ? self : this, function (L, Lab) {
'use strict';
const { clean, norm, num, many, listed, headKey, sampleKey, readCell, isHuman, MARKERS, NO_MARKER } = L;
const COLS = L.columns(null), col = id => COLS.find(c => c.id === id), known = (id, k) => { const c = col(id); return k === headKey(c.head) || c.also.includes(k); };
const text = c => c ? clean(c.kind === 'date' ? L.dateText(L.serialToIso(c.v)) : c.v) : '', has = c => !!c && (c.formula || c.kind !== 'text' || clean(c.v) !== '');
const plain = c => c && c.formula && c.kind !== 'error' && clean(c.v) !== '' ? { ...c, formula: undefined } : c; // in the list of samples a formula with its value is as good as the value
const numeric = c => !!c && !c.formula && (c.kind === 'number' || (c.kind === 'text' && /^-?\d[\d.,]*$/.test(clean(c.v)))), amount = c => c && c.kind === 'number' && !c.formula ? c.v || 0 : numeric(c) ? Number(clean(c.v).replace(/,/g, '')) || 0 : 0;
const cellAt = (n, i) => `${L.colLetter(i)}${n}`, sheetName = s => `“${s}”`, away = 100 / 1609.344; // 100 meters in miles
const ID = /^((otu|asv|zotu|esv|motu|feature|cluster|seq|sequence|hash)s?(id|ids|no|number|name)|otus?|asvs?|zotus?|esvs?|features?|hash)$/, DNA = /^[acgturykmswbdhvn-]{30,}$/i;
const NAME = k => known('species', k) && k !== headKey(col('species').head) || L.COMMON.includes(k), LATIN = /^(scientific(name)?|latin(name)?|taxonomy|lineage|classification|taxonomicpath|taxpath)$/;
const NONE = /^(unassigned|unclassified|unknown|unidentified|no ?hits?|no ?match|not assigned|n\/?a|none|null|-*)$/i, PAIR = /^\s*([^|]*?)\s*\|\s*(\d+(?:\.\d+)?)\s*%?\s*$/;
const RANK_END = [[/idae$/, 'family'], [/inae$/, 'subfamily'], [/(iformes|ales)$/, 'order'], [/oidei$/, 'suborder'], [/ini$/, 'tribe']], LATIN_END = /(idae|inae|iformes|ales|oidei|oidea|aceae|acea|morpha|morphi|morphacea|pterygii|ini|ii)$/, PREFIX = { g: 'genus', f: 'family', o: 'order' };
const WORD = /^[A-Z][a-z]+$/, TWO = /^[A-Z][a-z-]{2,} [a-z-]{3,}$/;

// ---------- which sheet is what ----------
const below = (grid, n) => grid.rows.filter(r => r.n > n && r.cells.some(has));
/** Reads for each sequence: a column of IDs or of DNA, a column of names, and columns of numbers. */
function resultsSheet({ name, grid }) {
  for (const row of grid.rows.slice(0, 15)) {
    const keys = Array.from(row.cells, c => c && c.kind === 'text' ? headKey(c.v) : ''), body = below(grid, row.n), some = body.slice(0, 200); if (keys.filter(Boolean).length < 3 || !body.length) continue;
    const share = (i, f) => { const all = some.map(r => r.cells[i]).filter(has); return all.length ? all.filter(f).length / all.length : 0; }, dna = keys.findIndex((k, i) => k && share(i, c => DNA.test(clean(c.v))) > .8), id = keys.findIndex((k, i) => i !== dna && ID.test(k));
    const latin = keys.findIndex(k => LATIN.test(k)), named = keys.findIndex((k, i) => i !== latin && NAME(k) && !(k === 'fish' && share(i, c => /^(yes|no|true|false|0|1)$/i.test(text(c))) > .8)); if ((id < 0 && dna < 0) || (named < 0 && latin < 0)) continue;
    const pair = keys.findIndex((k, i) => i !== latin && i !== named && share(i, c => c.kind === 'text' && PAIR.test(c.v)) > .8), match = keys.findIndex((k, i) => known('match', k) && i !== id && share(i, numeric) > .5), cover = keys.findIndex((k, i) => known('coverage', k) && i !== id && share(i, numeric) > .5), fish = keys.findIndex(k => /^(is)?fish$/.test(k)), genus = keys.findIndex(k => k === 'genus');
    const heads = []; Array.from(row.cells).forEach((c, i) => { if (!has(c) || [id, dna, latin, named, pair, match, cover, genus].includes(i)) return; const all = body.map(r => r.cells[i]).filter(has); heads.push({ i, head: text(c), numbers: all.length ? all.filter(x => numeric(x) || x.formula).length / all.length : 0, filled: all.length }); });
    if (!heads.some(c => c.numbers >= .5 && !Lab.aside(c.head))) continue;
    return { name, grid, n: row.n, body, id, dna, named, latin, pair, match, cover, fish: fish === named ? -1 : fish, genus, heads };
  }
  return null;
}
/** A sheet with one line for each sample: a column that holds the IDs. */
function linesSheet({ name, grid }, ids) {
  for (const row of grid.rows.slice(0, 15)) {
    const body = below(grid, row.n); if (!body.length || body.length > 5000) continue;
    const keys = Array.from(row.cells, c => c && c.kind === 'text' ? headKey(c.v) : ''); if (keys.filter(Boolean).length < 2) continue;
    let best = null; keys.forEach((k, i) => { if (!k) return; const own = new Set(body.map(r => sampleKey(text(r.cells[i]))).filter(Boolean)), hit = [...own].filter(x => ids.has(x)).length; if (hit && hit >= Math.min(own.size, ids.size) / 2 && (!best || hit > best.hit)) best = { i, hit }; });
    if (best) return { name, grid, n: row.n, body, keys, heads: Array.from(row.cells, text), id: best.i };
  }
  return null;
}
const DAY = k => known('date', k) || /(sampl|collect|taken)/.test(k) && /(date|day)/.test(k), OTHER_DAY = /(filter|extract|receiv|ship|deliver|seq|pcr|librar|run|analy|report|process|froze|arriv)/;
const SITE = k => known('site', k) || /^(sample|sampling|collection)?(site|location|place|station|pond)(name|id|code)?$/.test(k);
/** Degrees as a number or as 41°20'14.3"N. */
function degrees(c) {
  if (!has(c)) return null; if (numeric(c)) return amount(c);
  const m = clean(c.v).match(/^([-+]?\d{1,3})\s*[°ºd:\s]\s*(\d{1,2})\s*['’′m:\s]\s*(\d{1,2}(?:\.\d+)?)\s*(?:["”″s]|'')?\s*([NSEW])?$/i); if (!m || +m[2] >= 60 || +m[3] >= 60) return null;
  const v = Math.abs(+m[1]) + m[2] / 60 + m[3] / 3600; return +(/[SW]/i.test(m[4] || '') || m[1].startsWith('-') ? -v : v).toFixed(6);
}
/** A sheet of places: a name, and a latitude beside a longitude, maybe twice. */
function sitesSheet({ name, grid }) {
  for (const row of grid.rows.slice(0, 15)) {
    const keys = Array.from(row.cells, c => c && c.kind === 'text' ? headKey(c.v) : ''), at = keys.findIndex(k => SITE(k) || k === 'name'), lats = keys.flatMap((k, i) => known('lat', k) ? [i] : []), lons = keys.flatMap((k, i) => known('lon', k) ? [i] : []);
    if (at < 0 || !lats.length || lats.length !== lons.length) continue; const list = new Map();
    for (const r of below(grid, row.n)) { const site = text(r.cells[at]); if (site) list.set(norm(site), { name: site, points: lats.map((l, j) => ({ lat: degrees(r.cells[l]), lon: degrees(r.cells[lons[j]]), sheet: name, cell: cellAt(r.n, l) })).filter(p => p.lat !== null && p.lon !== null) }); }
    if ([...list.values()].some(s => s.points.length)) return { name, list };
  }
  return null;
}

// ---------- names ----------
/** What one sheet says a sequence is: [{ kind: species, group or word, name, common }], or none, or human. */
function claims(state, said, latin, prefixes) {
  const strip = t => clean(clean(t).replace(/^[a-z]__/i, '').replace(/_/g, ' ')), t = strip(said), parts = latin.split(/[;|]/).map(strip).filter(Boolean), long = parts.length > 1, end = parts.at(-1) || '', before = parts.at(-2) || '', out = [], none = NONE.test(t);
  if ([t, ...parts].some(x => x && isHuman({ kind: 'text', v: x }))) return { human: true, list: [] };
  const inList = x => L.findName(state, x), isGenus = x => Object.values(state.species).some(s => s.name.split(' ')[0] === x);
  const species = (name, common = '') => { const s = inList(name); out.push({ kind: 'species', id: s && !s.rank ? s.id : null, name: s ? s.name : name, said: common || name, common: common === name ? '' : common }); };
  const group = (name, over) => out.push({ kind: 'group', name, said: name, rank: prefixes.get(norm(name)) || (RANK_END.find(([r]) => r.test(name)) || [])[1] || (isGenus(name) || /(idae|inae|ini)$/.test(over) ? 'genus' : 'group') });
  /** A name that stands alone. Two words may be Latin or English: only the genus beside it, or our list, can tell. */
  const alone = (x, over) => {
    if (NONE.test(x)) return; const s = inList(x);
    if (s) return s.rank ? group(s.name, over) : species(s.name, norm(s.name) === norm(x) ? '' : x);
    if (TWO.test(x) && (over === x.split(' ')[0] || isGenus(x.split(' ')[0]))) return species(x);
    if (WORD.test(x) && !L.byCommon(state, x).length && (prefixes.has(norm(x)) || isGenus(x) || LATIN_END.test(x) || LATIN_END.test(over))) return group(x, over);
    out.push({ kind: 'word', name: x, said: x });
  };
  if (long) { // a whole line of names, from the widest to the closest. The last one may be the common name of the one before it
    if (!NONE.test(end)) { if (TWO.test(before) && before.split(' ')[0] !== end.split(' ')[0] && (!TWO.test(end) || inList(before) || parts.at(-3) === before.split(' ')[0])) species(before, end); else if (WORD.test(end) && WORD.test(before)) group(end, before); else alone(end, before); }
    if (!none && norm(t) !== norm(end) && !(out[0] && norm(t) === norm(out[0].name))) alone(t, '');
  } else if (!end || NONE.test(end)) { if (!none) alone(t, ''); }
  else if (none) alone(end, '');
  else if (TWO.test(end) && !(TWO.test(t) && t.split(' ')[0] === end.split(' ')[0] && norm(t) !== norm(end))) { species(end, t); for (const s of L.byCommon(state, t)) if (s.name !== out[0].name) species(s.name, t); if (TWO.test(t) && inList(t) && inList(t).name !== out[0].name) alone(t, ''); }
  else if (/^[a-z]/.test(t) && !L.byCommon(state, t).length && WORD.test(end)) group(end, ''); // the English name of a whole family
  else alone(t, end); // the lab writes the Latin name first and only its parent beside it: never the parent
  return { human: false, list: out };
}
const claimKey = c => c.kind === 'species' ? 's ' + norm(c.name) : (c.kind === 'group' ? 'g ' : 'w ') + norm(c.name);
/** All sheets together. More than one name stays more than one. */
function together(lists) {
  const all = new Map(); for (const c of lists.flat()) { const k = claimKey(c), old = all.get(k); if (!old || (!old.common && c.common)) all.set(k, c); }
  const out = [...all.values()], said = new Set(out.filter(c => c.kind === 'species').flatMap(c => [norm(c.name), norm(c.said)])); return out.filter(c => c.kind !== 'word' || !said.has(norm(c.name)));
}

/** Did another program save the workbook without the results of its formulas? Only columns we need count: on the sheets with reads, on the list of samples, and, when no list was found, on a sheet that looks like one. */
function lostResults(found, samples, rest) {
  const lost = (s, cols) => s.body.some(r => cols.some(i => i >= 0 && r.cells[i] && r.cells[i].lost));
  if (found.some(s => lost(s, [s.id, s.dna, s.named, s.latin, s.pair, s.match, s.cover, ...s.heads.filter(c => c.numbers >= .5 && !Lab.aside(c.head)).map(c => c.i)]))) return true;
  if (samples) return lost(samples, [samples.id, samples.day, samples.site, samples.lat, samples.lon]);
  return rest.some(({ grid }) => grid.rows.slice(0, 15).some(row => { const keys = Array.from(row.cells, c => c && c.kind === 'text' ? headKey(c.v) : ''), need = keys.flatMap((k, i) => k && (known('sample', k) || SITE(k) || (DAY(k) && !OTHER_DAY.test(k)) || known('lat', k) || known('lon', k)) ? [i] : []); return need.length > 1 && lost({ body: below(grid, row.n) }, need); }));
}
/** What a sheet calls one sequence, with every name beside it, and its percent. */
function calls(state, s, r) {
  const said = text(r.cells[s.named]), latin = text(r.cells[s.latin]), c = claims(state, s.named < 0 ? latin.split(/[;|]/).at(-1) || latin : said, latin, new Map()), p = s.pair >= 0 && has(r.cells[s.pair]) ? String(r.cells[s.pair].v).match(PAIR) : null, plain = t => norm(clean(t).replace(/^[a-z]__/i, '').replace(/_/g, ' '));
  const names = c.list.flatMap(x => [x.name, x.said, x.common, ...(x.kind === 'species' ? [x.name.split(' ')[0]] : [])]).filter(Boolean).map(norm);
  return { human: c.human, names, words: new Set([...names, plain(said), ...latin.split(/[;|]/).map(plain)]), match: p ? Number(p[2]) : s.match >= 0 && numeric(r.cells[s.match]) ? amount(r.cells[s.match]) : null, say: said || latin.split(/[;|]/).at(-1) || 'nothing' };
}
/** Two names for one sequence are usual: a family on one sheet, one of its species on the other, and one of them stands somewhere beside the other. Names that have nothing to do with each other in many rows are not:
    then somebody sorted one sheet, or a part of it, without the other. Gives null or what to say. */
function apart(joined, results, state) {
  const live = joined.filter(o => o.at.some(({ s, r }) => s.samples.some(c => amount(r.cells[c.i]) > 0)));
  for (let i = 0; i < results.length; i++) for (let j = i + 1; j < results.length; j++) {
    const odd = []; for (const o of live) {
      const p = o.at.find(a => a.s === results[i]), q = o.at.find(a => a.s === results[j]); if (!p || !q) continue; const a = calls(state, p.s, p.r), b = calls(state, q.s, q.r);
      const names = a.human || b.human ? a.human === b.human : !a.names.length || !b.names.length ? a.names.length === b.names.length : a.names.some(n => b.words.has(n)) || b.names.some(n => a.words.has(n)), percent = a.match === null || b.match === null || Math.abs(a.match - b.match) <= .5; // a rounded percent is the same percent
      if (!names || !percent) odd.push(`${sheetName(p.s.name)} row ${p.r.n} says “${names ? a.match : a.say}” and ${sheetName(q.s.name)} row ${q.r.n} says “${names ? b.match : b.say}”`);
    }
    if (odd.length > 3 && odd.length > live.length * .05) return `These two sheets no longer line up. One of them was probably sorted without the other. Ask the lab for a new copy. ${num(odd.length)} of ${num(live.length)} sequences with reads have another name or percent on ${sheetName(results[i].name)} than on ${sheetName(results[j].name)}, for example: ${odd.slice(0, 3).join('; ')}.`;
  }
  return null;
}

/**
 * sheets: [{ name, grid }]. Gives null when this is not such a workbook, { problem } when it cannot be used as it is, or what each sheet holds and the joined sequences.
 */
function recognize(sheets, state, hidden = () => []) {
  const found = sheets.map(resultsSheet).filter(Boolean); if (!found.length) return null;
  const heads = new Set(found.flatMap(s => s.heads.filter(c => c.numbers >= .5 || !c.filled).map(c => sampleKey(c.head)))), rest = sheets.filter(s => !found.some(f => f.name === s.name)), lists = rest.map(s => linesSheet(s, heads)).filter(Boolean);
  if (lists.some(s => s.keys.some(k => ['column', 'columninthelabsheet', 'columnheading'].includes(k)))) return null; // our own sheet “Samples”
  const about = s => ({ ...s, day: s.keys.findIndex((k, i) => i !== s.id && DAY(k) && !OTHER_DAY.test(k)), site: s.keys.findIndex((k, i) => i !== s.id && SITE(k)), lat: s.keys.findIndex(k => known('lat', k)), lon: s.keys.findIndex(k => known('lon', k)) });
  const lined = lists.map(about), samples = lined.filter(s => s.day >= 0 || s.site >= 0 || s.lat >= 0).sort((a, b) => [b.day, b.site, b.lat].filter(x => x >= 0).length - [a.day, a.site, a.lat].filter(x => x >= 0).length)[0] || null, stats = lined.find(s => s !== samples && s.keys.some(k => RAW.test(k))) || null;
  if (lostResults(found, samples, rest)) return { problem: { row: null, code: 'file', text: 'This copy lost the results of its formulas. Open it in Excel, save it, and upload it again.' } };
  if (found.length === 1 && samples && samples.keys.some(k => known('control', k))) return null; // one lab sheet with our own list of samples
  // sheets that hold the same sequences belong together. By their ID, or by the DNA when one has no ID
  const by = found.every(s => s.id >= 0) ? 'id' : found.every(s => s.dna >= 0) ? 'dna' : 'id', keyed = found.filter(s => s[by] >= 0).map(s => ({ ...s, key: r => norm(text(r.cells[s[by]])) })); keyed.sort((a, b) => b.body.length - a.body.length);
  const sets = new Map(keyed.map(s => [s, new Set(s.body.map(s.key).filter(Boolean))])), first = keyed[0], results = keyed.filter(s => s === first || [...sets.get(s)].some(k => sets.get(first).has(k))), strangers = found.filter(s => !results.some(r => r.name === s.name));
  if (!samples && results.length < 2) return null;
  if (sheets.some(s => !found.some(f => f.name === s.name) && !(samples && s.name === samples.name) && !(stats && s.name === stats.name) && L.findHeader(s.grid, null).row && ['species', 'reads', 'sample'].every(id => L.findHeader(s.grid, null).row.cells.some(c => known(id, headKey(text(c))))))) return null; // a table of the usual kind is there too
  results.sort((a, b) => sheets.findIndex(s => s.name === a.name) - sheets.findIndex(s => s.name === b.name));
  const no = t => ({ problem: { row: null, code: 'file', text: `${t} and upload again.` } }), lines = new Map(), twice = [], remarks = [];
  const raw = new Map(); if (stats) { const i = stats.keys.findIndex(k => RAW.test(k)); for (const r of stats.body) raw.set(sampleKey(text(r.cells[stats.id])), numeric(plain(r.cells[i])) ? amount(plain(r.cells[i])) : null); }
  const everyHead = new Set(found.flatMap(s => s.heads.map(c => sampleKey(c.head))));
  if (samples) for (const r of samples.body) { const k = sampleKey(text(r.cells[samples.id])); if (!k) continue;
    // a line with an ID that is nowhere else, without a place and without a day, is a remark under the table
    if ((samples.site >= 0 || samples.day >= 0) && !everyHead.has(k) && !raw.has(k) && ![samples.site, samples.day, samples.lat, samples.lon].some(i => i >= 0 && has(r.cells[i])) && !merged(samples, r, samples.site) && !merged(samples, r, samples.day)) { remarks.push({ n: r.n, text: r.cells.filter(has).map(text).join(' ') }); continue; }
    if (lines.has(k)) twice.push(text(r.cells[samples.id])); else lines.set(k, { ...r, key: k, head: text(r.cells[samples.id]), cells: Array.from(r.cells, plain) }); }
  if (twice.length) return no(`The sheet ${sheetName(samples.name)} has two lines for ${listed(twice.map(t => `“${t}”`), 4)}. Keep the right one`);
  // every column of numbers is a sample, or a column we know from labs, or a question
  const isSample = c => lines.has(sampleKey(c.head)) || ((c.numbers >= .5 || !c.filled) && !Lab.aside(c.head)), unused = [];
  for (const s of results) {
    s.samples = s.heads.filter(isSample); unused.push(...s.heads.filter(c => !isSample(c)).map(c => c.head)); const seen = new Set(); s.hiddenCols = hidden(s.name);
    for (const c of s.samples) { const k = sampleKey(c.head); if (seen.has(k)) return no(`The sheet ${sheetName(s.name)} has two columns “${c.head}”. Keep the right one`); seen.add(k); }
  }
  const columns = new Map(); for (const s of results) for (const c of s.samples) { const k = sampleKey(c.head), o = columns.get(k) || { key: k, head: c.head, on: [] }; o.on.push({ s, i: c.i }); columns.set(k, o); }
  // the IDs, joined
  const joined = new Map(), noId = [], totals = [];
  for (const s of results) for (const r of s.body) {
    const k = s.key(r), any = s.samples.some(c => amount(r.cells[c.i]) > 0);
    if (!k || Lab.TOTAL.test(k)) { if (!any) continue; if (r.cells.some(c => c && c.kind === 'text' && Lab.TOTAL.test(norm(c.v)))) { totals.push(`${sheetName(s.name)} row ${r.n}`); continue; } noId.push(`${sheetName(s.name)} row ${r.n}`); continue; }
    if (k === norm(text(s.grid.rows.find(x => x.n === s.n).cells[s[by]]))) return no(`Row ${r.n} of the sheet ${sheetName(s.name)} has the headings again. Take the row out`);
    const o = joined.get(k) || { key: k, at: [] }; if (o.at.some(a => a.s === s)) return no(`On the sheet ${sheetName(s.name)} two rows have the same ID, ${o.at.find(a => a.s === s).r.n} and ${r.n}. Take one of them out, or give it its own ID`);
    o.at.push({ s, r }); joined.set(k, o);
  }
  if (noId.length) return no(`There are reads in a row without a sequence ID: ${listed(noId, 4)}. Give it its ID, or take the row out`);
  const torn = apart([...joined.values()], results, state); if (torn) return { problem: { row: null, code: 'file', text: torn } };
  // two sheets, one sequence, one sample: one number
  const fight = [], dna = []; let fights = 0;
  for (const o of joined.values()) {
    if (o.at.length < 2) continue;
    const letters = o.at.filter(a => a.s.dna >= 0 && has(a.r.cells[a.s.dna])).map(a => [a, norm(text(a.r.cells[a.s.dna]))]); if (letters.some(x => x[1] !== letters[0][1])) dna.push(`${letters.map(([a]) => `${sheetName(a.s.name)} row ${a.r.n}`).join(' and ')}`);
    for (const c of columns.values()) { if (c.on.length < 2) continue; const seen = o.at.flatMap(a => { const on = c.on.find(x => x.s === a.s); return on ? [{ a, on, c: a.r.cells[on.i], v: value(a.r.cells[on.i]) }] : []; }); if (seen.some(x => x.v !== seen[0].v)) { fights++; if (fight.length < 3) { const x = seen[0], y = seen.find(z => z.v !== x.v); fight.push(`sample “${c.head}”: ${say(x)} and ${say(y)}`); } } }
  }
  if (dna.length) return no(`Two sheets have another sequence under the same ID: ${listed(dna, 3)}. Ask the lab which one is right, correct it`);
  if (fights) return no(`The sheets do not agree. ${fights === 1 ? 'One number is' : `${num(fights)} numbers are`} not the same on two of them. ${fights > fight.length ? 'The first ones: ' : ''}${fight.join('; ')}. Ask the lab which one is right, correct it`);
  const places = rest.filter(s => ![samples, stats].some(x => x && x.name === s.name)).map(sitesSheet).filter(Boolean).filter(p => !samples || samples.site < 0 || [...lines.values()].some(r => p.list.has(norm(text(r.cells[samples.site])))))[0] || null;
  const used = [...results, samples, stats, places].filter(Boolean).map(s => s.name);
  return { results, samples, stats, places, raw, remarks, lines, columns, joined: [...joined.values()], totals, unusedCols: [...new Set(unused)], by, strangers: strangers.map(s => s.name), unusedSheets: sheets.filter(s => !used.includes(s.name) && !strangers.some(x => x.name === s.name)).map(s => s.name) };
}
const RAW = /^raw(read|sequence|seq)?s?(count)?s?$/;
const merged = (s, r, i) => i >= 0 && !!s.grid.merged && s.grid.merged.has(`${r.n}:${i}`);
const value = c => !has(c) ? 0 : numeric(c) ? amount(c) : text(c), say = x => `the sheet ${sheetName(x.a.s.name)}, cell ${cellAt(x.a.r.n, x.on.i)}, has ${has(x.c) ? text(x.c) : 'nothing'}`;

// ---------- what the screen shows at first ----------
/** The points of one place: on the list of samples and on the list of places. far: the two are more than 100 m apart. */
function pointsOf(book, name) {
  const s = book.samples, own = !s || s.lat < 0 || s.lon < 0 || s.site < 0 ? [] : [...book.lines.values()].filter(r => norm(text(r.cells[s.site])) === norm(name)).map(r => ({ lat: degrees(r.cells[s.lat]), lon: degrees(r.cells[s.lon]), sheet: s.name, cell: cellAt(r.n, s.lat) })).filter(p => p.lat !== null && p.lon !== null);
  const listed = book.places && book.places.list.get(norm(name)), theirs = listed ? [...listed.points].reverse() : [], gap = (a, b) => L.miles(a.lat, a.lon, b.lat, b.lon); let far = null;
  for (const a of [...own, ...theirs]) for (const b of theirs) if (a !== b && (!far || gap(a, b) > far.miles) && gap(a, b) > away) far = { a, b, miles: gap(a, b) };
  return { own, theirs, far };
}
/** Makes the line of one sample: c is its column, r its line on the list of samples, or null. */
function sampleMaker(book, state, today) {
  const s = book.samples, date = r => s && s.day >= 0 && has(r.cells[s.day]) ? readCell(col('date'), r.cells[s.day], state, today) : null, sheets = book.results.length;
  const kindOf = (head, r) => { const words = r ? [head, ...r.cells.filter((c, i) => c && c.kind === 'text' && /type|control|kind|class/.test(s.keys[i] || '')).map(text)] : [head], pos = words.find(L.soundsLikePositive), neg = words.find(L.soundsLikeControl), told = r ? s.keys.findIndex((k, i) => known('control', k) && has(r.cells[i])) : -1, says = told < 0 ? null : readCell(col('control'), r.cells[told], state, today); if (says && says.what) return neg && !pos ? ['control', `“${neg}” sounds like a blank, so it is set to “Control sample”.`] : ['out', `“${s.heads[told]}” says “${text(r.cells[told])}”. It is left out until you say what it is.`]; if (says && says.value === 'yes') return pos ? ['out', `“${pos}” sounds like a positive control, so it is left out.`] : ['control', `“${s.heads[told]}” says that it is a control sample.`]; return pos ? ['out', `“${pos}” sounds like a positive control, so it is left out.`] : neg ? ['control', `“${neg}” sounds like a blank, so it is set to “Control sample”.`] : ['water', '']; };
  const marked = new Map(); for (const x of book.results) if (x.looks) for (const [i, why] of Lab.marks(x.looks, { n: x.n, samples: x.samples, species: Math.max(x.named, x.latin) }, Math.max(x.named, x.latin)).columns) { const c = x.samples.find(c => c.i === i); if (c && !marked.has(sampleKey(c.head))) marked.set(sampleKey(c.head), why); }
  /** The value of a merged cell stands in the first of its lines. */
  const torn = r => { const from = [['place', s.site], ['day', s.day]].filter(([, i]) => i >= 0 && !has(r.cells[i]) && merged(s, r, i)).map(([word, i]) => { const top = [...book.lines.values()].filter(x => x.n < r.n && !merged(s, x, i)).sort((a, b) => b.n - a.n)[0]; return [word, top && has(top.cells[i]) ? text(top.cells[i]) : '']; }); return from.length ? `Its ${from.map(f => f[0]).join(' and ')} ${from.length > 1 ? 'are' : 'is'} empty because of merged cells in Excel.${from.every(f => f[1]) ? ` The first line of them says ${from.map(f => `“${f[1]}”`).join(' and ')}.` : ''}` : ''; };
  return (c, r) => {
    const d = r && date(r), [kind, why] = kindOf(c.head, r), few = c.on.length < sheets, mark = marked.get(c.key), aside = !r && Lab.aside(c.head);
    const same = few ? [...book.columns.values()].find(o => o !== c && !o.on.some(x => c.on.some(y => y.s === x.s)) && (r && book.lines.has(o.key) || book.joined.some(j => reads(j, o) > 0)) && book.joined.every(j => reads(j, o) === reads(j, c))) : null;
    return { key: c.key, head: c.head, line: r ? r.n : null, place: r && s.site >= 0 ? text(r.cells[s.site]) : '', site: '', date: d && !d.what ? d.value : '', said: d && !d.what ? r.cells[s.day] : null, wrong: d && d.what ? `The day cannot be used: it ${d.what}.` : '', kind: mark || aside || same && r && book.lines.has(same.key) ? 'out' : kind,
      why: [mark, r && r.key !== c.key ? `On the sheet ${sheetName(s.name)} it is “${r.head}”, as you said.` : '', r ? torn(r) : '', r || !book.samples ? '' : `It has reads, and no line on the sheet ${sheetName(book.samples.name)}.`, few ? `It is not on every sheet with reads, only on ${listed(c.on.map(x => sheetName(x.s.name)))}.` : '', same ? `Its numbers are the same as those of “${same.head}”. It may be the same sample with another name.${r && book.lines.has(same.key) ? ' It is left out until you know which one is right.' : ''}` : '', d && d.other ? `“${text(r.cells[s.day])}” can be read in two ways. We ask about it in the next step.` : '', why, c.on.some(x => x.s.hiddenCols.includes(x.i)) ? 'This column is hidden in Excel.' : ''].filter(Boolean).join(' ') };
  };
}
/** One letter added, missing, changed or swapped. */
const oneApart = (a, b) => { if (L.distance(a, b) === 1) return true; if (a.length !== b.length) return false; const at = [...a].flatMap((x, i) => x === b[i] ? [] : [i]); return at.length === 2 && at[1] === at[0] + 1 && a[at[0]] === b[at[1]] && a[at[1]] === b[at[0]]; };
/** Lines of the list of samples that no column has, and nobody said that they are another bottle. */
const absentOf = (book, set) => [...book.lines.values()].filter(r => !book.columns.has(r.key) && !set.samples.some(s => s.twin === r.key));
/** “Is A the same bottle as B?” answer: the key of the line, or “” for no. Place, day and notes are then taken from that line. */
function sameBottle(book, set, at, answer, state, today) { const s = set.samples[at], r = answer ? book.lines.get(answer) : null; Object.assign(s, sampleMaker(book, state, today)(book.columns.get(s.key), r), { twin: answer, maybe: s.maybe }); return s; }
/** The bottles this one may be: not those that another one was said to be. */
const maybeOf = (set, s) => (s.maybe || []).filter(m => !set.samples.some(o => o !== s && o.twin === m.key));
function begin(book, state, today) {
  const s = book.samples, make = sampleMaker(book, state, today), absent = absentOf(book, { samples: [] });
  const rows = [...book.columns.values()].map(c => { const r = book.lines.get(c.key) || null, maybe = r ? [] : absent.filter(a => oneApart(a.key, c.key)).map(a => ({ key: a.key, head: a.head })); return { ...make(c, r), ...(maybe.length ? { maybe } : {}) }; });
  const numbers = !s ? [] : s.heads.flatMap((head, i) => { if (!head || [s.id, s.day, s.site, s.lat, s.lon].includes(i) || /ids?$/.test(s.keys[i]) || DAY(s.keys[i]) || OTHER_DAY.test(s.keys[i]) && /(date|day)/.test(s.keys[i])) return []; const all = [...book.lines.values()].map(r => r.cells[i]).filter(has), nums = all.filter(numeric).map(amount); if (!nums.length || nums.length < all.length / 2 || all.some(c => c.kind === 'date')) return []; const m = head.match(/^(.*?)\s*\(([^()]{1,15})\)$/), top = Math.max(...nums, 1), low = Math.min(...nums); return [{ i, head, name: m ? m[1] : head, unit: m ? m[2] : '', min: low < 0 ? -(10 ** Math.ceil(Math.log10(-low * 2))) : 0, max: 10 ** Math.ceil(Math.log10(top * 2)) }]; });
  return { marker: '', samples: rows.sort((a, b) => !!a.line - !!b.line || (a.line || 0) - (b.line || 0)), numbers, points: {}, same: {}, typed: {}, limit: null, absent: absent.map(r => r.head) };
}
/** The reads of one sequence in one sample. The sheets were found to agree, so the first one that has the row says it. */
function cellOf(j, c) { for (const { s, r } of j.at) { const on = c.on.find(x => x.s === s); if (on) return { cell: r.cells[on.i], s, r, i: on.i }; } return null; }
const reads = (j, c) => { const x = cellOf(j, c); return x ? amount(x.cell) : 0; };
/** Every read of a bottle that is not human: the whole sample. */
const readsOf = (book, key, state) => book.columns.has(key) ? book.joined.reduce((n, j) => { const x = reads(j, book.columns.get(key)); return n + (x > 0 && !readOne(state, j, new Map()).human ? x : 0); }, 0) : 0;
/** Place and day of a line, in the words of the list. */
const lineSays = (book, key, state, today) => { const r = book.lines.get(key), x = sampleMaker(book, state, today)({ key, head: r.head, on: [] }, r); return [x.place, x.date && L.dateText(x.date)].filter(Boolean).join(', '); };
const siteOf = (state, name) => name ? Object.values(state.sites).find(s => norm(s.name) === norm(name)) || null : null, offs = s => s.kind === 'out';
/** as: what aliases() gives, so that a place of the lab can be a place we know. */
const siteId = (state, s, as = new Map()) => s.site || (siteOf(state, s.place) || as.get(norm(s.place)) || {}).id || '';
/** Places of the file whose name is not in our list: [{ key, name, lat, lon, pond, reach, same }]. reach: places we know within 300 m, or whose pond holds the point. same: the one it is, “new”, or “” when a person must say.
    With one place in reach that one is meant until somebody says no, with two nobody knows. A person who chose the list of places gets those points. */
function unknownPlaces(book, set, state) {
  const names = new Map(); for (const s of set.samples) if (s.place && !s.site && !offs(s) && !siteOf(state, s.place)) names.set(norm(s.place), s.place);
  return [...names].map(([key, name]) => { const p = pointsOf(book, name), use = set.points[key], at = (use === 'samples' ? p.own[0] : p.theirs[0] || p.own[0]) || set.typed[key] || null, pond = at && L.pondAt(at.lat, at.lon), said = set.same[key];
    const reach = at ? L.sorted(state.sites).filter(s => L.miles(at.lat, at.lon, s.lat, s.lon) <= L.NEAR || (pond && L.outlineOf(s) === pond)) : [], same = !reach.length ? 'new' : said === 'new' || reach.some(s => s.id === said) ? said : reach.length === 1 ? reach[0].id : '';
    return { key, name, lat: at ? at.lat : null, lon: at ? at.lon : null, sheet: at && at.sheet || '', typed: !!at && at === set.typed[key], pond: pond ? pond.name : '', far: p.far && !use ? p.far : null, reach, same }; });
}
/** Those that have to be added to the list. */
const newPlaces = (book, set, state) => unknownPlaces(book, set, state).filter(p => p.same === 'new');
/** Those that are a place we know: name of the lab → that place. */
const aliases = (book, set, state) => new Map(unknownPlaces(book, set, state).filter(p => p.same && p.same !== 'new').map(p => [p.key, state.sites[p.same]]));
/** Every place whose two lists give points more than 100 m apart. */
function farPlaces(book, set) { const names = new Map(set.samples.filter(s => s.place && !offs(s)).map(s => [norm(s.place), s.place])); return [...names].map(([key, name]) => ({ key, name, ...pointsOf(book, name) })).filter(p => p.far); }
/** Adds the places of a file as one step in the history. */
function addPlaces(state, list, file, who) {
  const items = []; let next = state; for (const p of list) { const r = L.readForm(next, 'sites', { name: p.name, lat: String(p.lat ?? ''), lon: String(p.lon ?? '') }); if (r.problem) throw new Error(`“${p.name}”: ${r.problem}`); items.push({ c: 'sites', id: r.value.id, after: r.value }); }
  return L.commit(state, { needs: 'sites', text: `Sites: ${listed(list.map(p => `“${p.name}”`), 12)} added from “${file}”`, items, from: file }, who);
}
function missing(book, set, state, today) {
  const out = [], tell = (at, field, t) => out.push({ at, field, text: t }), open = unknownPlaces(book, set, state), as = aliases(book, set, state);
  if (![...MARKERS, NO_MARKER].includes(set.marker)) tell(null, 'marker', 'Choose the marker. If you do not know it, choose “I don’t know, ask the lab”.');
  for (const p of farPlaces(book, set)) if (!set.points[p.key]) tell(null, 'points', `Say which point of ${p.name} is right.`);
  for (const p of open) if (!p.same) tell(null, 'same', `Say whether ${p.name} is one of the places you have.`);
  if (open.some(p => p.same === 'new')) tell(null, 'places', 'Add the new places first, or leave their samples out.');
  set.samples.forEach((s, at) => { if (offs(s)) return; if (maybeOf(set, s).length && s.twin === undefined) { tell(at, 'twin', 'Say whether it is the same bottle.'); return; } if (!siteId(state, s, as) && !s.place) tell(at, 'site', 'Choose the place.'); if (!s.date) tell(at, 'date', 'Fill in the day the water was taken.'); else { const r = s.said ? {} : readCell(col('date'), { kind: 'text', v: s.date }, state, today); if (r.what) tell(at, 'date', `This sample ${r.what}. ${r.fix}.`); } });
  if (set.samples.every(offs)) tell(null, 'samples', 'Every sample is left out, so there is nothing to store.');
  return out;
}

// ---------- the check ----------
/** Everything one sequence says about itself: { names, human, match, closest, group }. */
function readOne(state, j, prefixes) {
  const lists = [], words = []; let human = false, match = null, closest = '', fish = false, coverage = null;
  for (const { s, r } of j.at) {
    let said = text(r.cells[s.named]); const latin = text(r.cells[s.latin]); if (s.genus >= 0 && /^[a-z][a-z-]{2,}$/.test(said) && /^[A-Z][a-z-]+$/.test(text(r.cells[s.genus]))) said = `${text(r.cells[s.genus])} ${said}`;
    const c = claims(state, s.named < 0 ? latin.split(/[;|]/).at(-1) || latin : said, latin, prefixes); human = human || c.human; lists.push(c.list); words.push(...latin.split(/[;|]/).map(clean)); if (s.fish >= 0 && /^(yes|true|1)$/i.test(text(r.cells[s.fish]))) fish = true;
    const p = s.pair >= 0 && has(r.cells[s.pair]) ? String(r.cells[s.pair].v).match(PAIR) : null, m = p ? Number(p[2]) : s.match >= 0 && has(r.cells[s.match]) ? readCell(col('match'), r.cells[s.match], state, '').value : undefined;
    if (m !== undefined && (match === null || m < match)) { match = m; if (p) closest = clean(p[1]); }
    const v = s.cover >= 0 && has(r.cells[s.cover]) ? readCell(col('coverage'), r.cells[s.cover], state, '').value : undefined; if (v !== undefined && (coverage === null || v < coverage)) coverage = v;
  }
  return { human, names: together(lists), match, coverage, closest: NONE.test(closest) ? '' : closest, fish, words };
}
/** Does the closest match carry another name than the result? A closest match is always one species, so for a family it can say nothing against it. */
function otherName(state, one, closest) {
  if (!closest) return false; const s = L.findName(state, closest), t = norm(closest).replace(/_/g, ' ');
  if (one.kind === 'group') return one.rank === 'genus' && !!s && !s.rank && s.name.split(' ')[0] !== one.name;
  return s ? norm(s.name) !== norm(one.name) : ![one.name, one.said, one.common].some(x => x && norm(x) === t);
}
const groupEntry = (state, g, one) => ({ id: 'g-' + headKey(g.name), name: g.name, common: L.groupCommon(g.name, g.rank), rank: g.rank, group: L.groupFor(state, g.name, one.words) || (one.fish ? 'Fish' : 'Other'), sensitive: g.rank === 'genus' && Object.values(state.species).some(s => s.sensitive && s.name.split(' ')[0] === g.name) });

function check(book, set, state, { today, replace = false, answers = {} } = {}) {
  if (missing(book, set, state, today).length) throw new Error('A workbook with open boxes is never checked.');
  const use = set.samples.filter(s => !offs(s)).map(s => ({ ...s, col: book.columns.get(s.key), row: book.lines.get(s.twin || s.key) || null })), as = aliases(book, set, state), S = book.samples, problems = [], asks = [], tidied = [], notes = [], bad = t => problems.push({ row: null, code: 'book', text: `${t} and upload again.` });
  const push = (id, rows, t, choices, lines, more = {}) => { const answer = choices.some(c => c[0] === answers[id]) ? answers[id] : null; asks.push({ id, rows, text: t, choices, answer, lines, ...more }); return answer; };
  // “g__Salmo” in any column says that Salmo is a genus
  const prefixes = new Map(); for (const j of book.joined) if (use.some(s => reads(j, s.col) > 0)) for (const { r } of j.at) for (const c of r.cells) { const m = c && c.kind === 'text' && clean(c.v).match(/^([gfo])__([A-Z][a-z]+)$/); if (m) prefixes.set(norm(m[2]), PREFIX[m[1]]); }

  // what the lab wrote about a bottle stays with it
  const notesOf = s => { const r = s.row, words = i => S.heads[i].replace(/([a-z])([A-Z])/g, '$1 $2').replace(/[_./-]+/g, ' '), at = r ? S.heads.flatMap((v, i) => v && ![S.id, S.day, S.site, S.lat, S.lon].includes(i) && has(r.cells[i]) && L.aboutRows(v) ? [i] : []) : [];
    return [...at.map(i => /\b(notes?|comments?|remarks?)\b/i.test(words(i)) ? text(r.cells[i]) : `${S.heads[i]}: ${text(r.cells[i])}`), r && r.comment ? clean(r.comment) : '', s.twin ? `“${r.head}” on the list of samples` : ''].filter(Boolean).join('. ').slice(0, 300); };
  // what somebody wrote about a sample
  const gone = new Set(), leave = (id, rows, t, choices, lines, keys) => { if (push(id, rows, t, choices, lines) === 'drop') keys.forEach(k => gone.add(k)); };
  if (S) {
    const mine = use.filter(s => s.row).map(s => ({ ...s.row, s })), odd = mine.filter(r => r.hidden || r.struck || r.comment || r.colored), taken = [S.id, S.day, S.site, S.lat, S.lon], extra = S.heads.flatMap((v, i) => v && !taken.includes(i) ? [{ i, v }] : []), told = L.remarks(extra, mine);
    const why = r => [told && told.told.get(r.n), r.hidden && 'the row is hidden in Excel', r.struck && 'the row is struck through', r.colored && 'the row has a color that only a few rows have', r.comment && `there is a comment: “${clean(r.comment).slice(0, 80)}”`].filter(Boolean).join(', '), rows = mine.filter(r => odd.includes(r) || (told && told.rows.includes(r.n))), worse = rows.filter(r => odd.includes(r) || told.bad.has(r.n));
    if (worse.length) leave('said', rows.map(r => r.n), `The sheet ${sheetName(S.name)} says something about ${many(rows.length, 'sample')}: ${listed(rows.map(r => `“${r.s.head}” (row ${r.n}): ${why(r)}`), 4)}. Should we store ${rows.length === 1 ? 'it' : 'them'}?${rows.length > 1 ? ' To leave out only some, press “Change the samples”.' : ''}`, [['keep', rows.length === 1 ? 'Yes, store it' : 'Yes, store all of them'], ['drop', `No, leave out ${listed(worse.map(r => `“${r.s.head}”`), 6)}`]], rows.map(r => `Row ${r.n}, “${r.s.head}”: ${why(r)}`), worse.map(r => r.s.key));
  }
  const left = use.filter(s => gone.has(s.key)), mine = use.filter(s => !gone.has(s.key));
  // rows and numbers that somebody hid, struck through, colored or commented on
  const dropped = new Set(), lost = new Set(), marks = [], hid = [];
  for (const s of book.results) {
    const cols = s.samples.filter(c => mine.some(m => m.key === sampleKey(c.head))), live = s.body.filter(r => cols.some(c => amount(r.cells[c.i]) > 0)), at = Math.max(s.named, s.latin), who = r => `${sheetName(s.name)} row ${r.n}, ${text(r.cells[at]) || 'no name'}`;
    for (const r of live) if (r.hidden) hid.push({ key: s.key(r), say: who(r) });
    if (!s.looks) continue;
    const seen = Lab.marks(s.looks, { n: s.n, samples: cols, species: at }, at); notes.push(...seen.notes.map(t => `Sheet ${sheetName(s.name)}: ${t}`));
    for (const r of live) { if (seen.rows.has(r.n)) marks.push({ key: s.key(r), say: `${who(r)}, ${seen.rows.get(r.n).join(' and ')}` }); for (const c of cols) if (amount(r.cells[c.i]) > 0 && seen.cells.has(`${r.n}:${c.i}`)) marks.push({ key: s.key(r), sample: sampleKey(c.head), say: `${who(r)}, sample “${c.head}”, ${seen.cells.get(`${r.n}:${c.i}`).join(' and ')}` }); }
  }
  const LEAVE = [['keep', 'Yes, store them too'], ['drop', 'No, leave them out']];
  if (hid.length && push('hidden', hid.map((_, i) => i + 1), `${many(hid.length, 'row')} with reads ${hid.length === 1 ? 'is' : 'are'} hidden in Excel: ${listed(hid.map(x => x.say), 3)}. Should we store ${hid.length === 1 ? 'it' : 'them'} too?`, LEAVE, hid.slice(0, 100).map(x => x.say)) === 'drop') hid.forEach(x => dropped.add(x.key));
  if (marks.length && push('marked', marks.map((_, i) => i + 1), `${many(marks.length, 'row or number', 'rows or numbers')} ${marks.length === 1 ? 'is' : 'are'} marked in the file: ${listed(marks.map(x => x.say), 3)}. Should we store ${marks.length === 1 ? 'it' : 'them'}?`, LEAVE, marks.slice(0, 100).map(x => x.say)) === 'drop') marks.forEach(x => x.sample ? lost.add(`${x.key}|${x.sample}`) : dropped.add(x.key));

  // sequence by sequence
  const per = new Map(mine.map(s => [s.key, { all: new Map(), none: 0, human: 0, off: 0 }])), groups = new Map(), absent = new Map(), unlisted = [], unnamed = [], wide = new Map(); let human = 0, quiet = 0, blank = 0, formulas = 0;
  for (const j of book.joined) {
    const got = []; let live = false;
    for (const s of mine) { const x = cellOf(j, s.col); if (!x || !has(x.cell)) { blank++; continue; } if (x.cell.kind === 'number' && !x.cell.formula && x.cell.v === 0) continue; const v = readCell(col('reads'), x.cell, state, today, true); if (v.what) { live = true; bad(`The sheet ${sheetName(x.s.name)}, cell ${cellAt(x.r.n, x.i)}, sample “${s.head}”, ${v.what}. ${v.fix}`); if (x.cell.formula) formulas++; } else if (v.value > 0) { live = true; got.push([s, v.value]); } }
    if (!live) { quiet++; continue; } if (!got.length) continue;
    const one = readOne(state, j, prefixes), sum = got.reduce((n, x) => n + x[1], 0), row = `${sheetName(j.at[0].s.name)} row ${j.at[0].r.n}`;
    if (one.human) { human++; for (const [s, n] of got) per.get(s.key).human += n; continue; }
    if (!one.names.length) { for (const [s, n] of got) per.get(s.key).none += n; continue; }
    const cut = got.filter(([s]) => dropped.has(j.key) || lost.has(`${j.key}|${s.key}`)); for (const [s, n] of cut) per.get(s.key).off += n; const rest = got.filter(x => !cut.includes(x)); if (!rest.length) continue;
    const skip = (list, what) => { list.push({ row, what, sum }); for (const [s, n] of rest) per.get(s.key).off += n; };
    const fine = one.names.filter(c => c.kind === 'group' || (c.kind === 'species' && c.id)), first = fine.find(c => c.kind === 'group') || fine[0];
    for (const c of one.names) if (c.kind === 'group' && !L.findName(state, c.name) && !groups.has(norm(c.name))) groups.set(norm(c.name), groupEntry(state, c, one));
    if (!first) { const c = one.names.find(c => c.kind === 'species'); if (!c || one.names.length > 1) { skip(unnamed, one.names.map(x => `“${x.said}”`).join(' or ')); continue; } skip(unlisted, `“${c.name}”`); if (L.couldAdd(state, c.name)) { const old = absent.get(c.name) || { name: c.name, common: c.common, group: L.groupFor(state, c.name, one.words) || (one.fish ? 'Fish' : ''), rows: [] }; absent.set(c.name, { ...old, rows: [...old.rows, row] }); } continue; }
    const two = one.names.length > 1, names = two ? one.names.map(c => c.said).sort((a, b) => a.localeCompare(b)) : null, key = two ? names.map(norm).join(' / ') : norm(first.name), other = !two && otherName(state, first, one.closest), near = one.closest && (two || other) ? { name: one.closest, match: one.match ?? 0, ...(other ? { other: true } : {}) } : null;
    wide.set(key, [...(wide.get(key) || []), row]);
    for (const [s, n] of rest) { const all = per.get(s.key).all, o = all.get(key); all.set(key, o ? { ...o, reads: o.reads + n, match: o.match === null || one.match === null ? null : Math.min(o.match, one.match), coverage: o.coverage === null || one.coverage === null ? null : Math.min(o.coverage, one.coverage), closest: o.closest || near } : { name: first.name, names, group: first.kind === 'group', reads: n, match: one.match, coverage: one.coverage, closest: near }); }
  }
  const noCover = !book.results.some(s => s.cover >= 0);
  for (const [key, rows] of wide) if (rows.length > 1) tidied.push(`${many(rows.length, 'sequence')} are “${key}” (${listed(rows, 4)}). Their reads were added up for each sample, and the lowest match ${noCover ? 'was' : 'and coverage were'} kept.`);
  const sumOf = list => many(list.reduce((n, x) => n + x.sum, 0), 'read'), whatOf = list => listed([...new Set(list.map(x => x.what))], 6), STOP = 'No, I will correct the file'; let out = 0;
  if (unnamed.length && push('unnamed', unnamed.map((_, i) => i + 1), `${many(unnamed.length, 'sequence')} ${unnamed.length === 1 ? 'has a name' : 'have names'} we do not know, not as a species and not as a group: ${whatOf(unnamed)} (${sumOf(unnamed)}). Go on without ${unnamed.length === 1 ? 'it' : 'them'}?`, [['drop', unnamed.length === 1 ? 'Yes, leave it out' : 'Yes, leave them out'], ['stop', STOP]], unnamed.map(x => `${x.row}: ${x.what}`)) === 'drop') out += unnamed.length;
  if (unlisted.length && push('unlisted', unlisted.map((_, i) => i + 1), `${many(unlisted.length, 'sequence')} ${unlisted.length === 1 ? 'belongs' : 'belong'} to species that are not in your species list: ${whatOf(unlisted)} (${sumOf(unlisted)}). Go on without ${unlisted.length === 1 ? 'it' : 'them'}?`, [['drop', unlisted.length === 1 ? 'Yes, leave it out' : 'Yes, leave them out'], ['stop', 'No, first they have to be added to the list']], unlisted.map(x => `${x.row}: ${x.what}`)) === 'drop') out += unlisted.length;

  // one row for each species and bottle, in the words of the template
  const extra = Object.fromEntries([...groups.values()].map(g => [g.id, g])), full = { ...state, species: { ...state.species, ...extra } }, cols = L.columns(state), measures = S ? cols.filter(c => c.measure).flatMap(c => { const i = S.keys.findIndex(k => k && (k === headKey(c.head) || c.also.includes(k))); return i < 0 ? [] : [{ c, i }]; }) : [], rows = [], where = [], totals = [], empties = [], silent = [], odd = [];
  const rep = S ? S.keys.findIndex(k => known('replicate', k)) : -1, raw = book.raw;
  for (const s of mine) {
    const site = state.sites[siteId(state, s, as)], p = per.get(s.key), note = notesOf(s), said = { rest: p.none + p.off, ...(s.place && norm(s.place) !== norm(site.name) ? { spot: s.place } : {}), ...(note ? { note } : {}) }, points = s.place ? pointsOf(book, s.place) : null, own = s.row && S.lat >= 0 && S.lon >= 0 ? [degrees(s.row.cells[S.lat]), degrees(s.row.cells[S.lon])] : [null, null], listedAt = points && set.points[norm(s.place)] === 'places' ? points.theirs[0] : null, at = listedAt ? [listedAt.lat, listedAt.lon] : own[0] !== null && own[1] !== null ? own : points && points.theirs[0] ? [points.theirs[0].lat, points.theirs[0].lon] : [site.lat, site.lon];
    const m = {}; for (const { c, i } of measures) { const cell = s.row && s.row.cells[i]; if (!has(cell)) continue; const v = readCell(c, cell, state, today); if (v.what || v.value === undefined) odd.push(`“${s.head}”, ${c.head}: “${text(cell)}”`); else m[c.id] = v.value; }
    const base = { sample: s.head, site: site.name, date: s.said || s.date, lat: at[0], lon: at[1], marker: set.marker, replicate: rep >= 0 && s.row && has(s.row.cells[rep]) ? s.row.cells[rep] : 1, control: s.kind === 'control' ? 'yes' : 'no', ...m };
    const put = (r, more) => { const v = { ...base, ...r }; where.push({ sample: s.head, species: more.say, replicate: 1 }); rows.push({ n: where.length, none: more.none, more: { ...said, ...(rep < 0 ? { bottles: true } : {}), ...more.row }, cells: cols.map(c => { const x = v[c.id]; return x === undefined || x === null || x === '' ? undefined : typeof x === 'object' ? x : typeof x === 'number' ? { kind: 'number', v: x } : { kind: 'text', v: String(x) }; }) }); };
    for (const r of p.all.values()) put({ species: r.name, reads: r.reads, match: r.match, coverage: r.coverage }, { say: r.names ? r.names.join(' or ') : L.findName(full, r.name).common, row: { ...(noCover ? { noCoverage: true } : {}), ...(r.names ? { names: r.names } : {}), ...(r.closest ? { closest: r.closest } : {}) } });
    if (!p.all.size && !p.off) { put({ reads: 0 }, { say: 'nothing', none: s.kind !== 'control' }); if (s.kind !== 'control') empties.push(s.head); } else if (!p.all.size) silent.push(s.head);
    const mineAll = [...p.all.values()]; totals.push({ head: s.head, sample: s.head, replicate: '1', site: site.id, date: (answers.dates === 'day' && s.said && readCell(col('date'), s.said, state, today).other) || s.date, kind: s.kind, species: mineAll.filter(r => !r.names && !r.group).length, groups: mineAll.filter(r => !r.names && r.group).length, open: mineAll.filter(r => r.names).length, reads: mineAll.reduce((n, r) => n + r.reads, 0), none: p.none, off: p.off, raw: raw.get(s.key) ?? raw.get(s.twin) ?? null });
  }
  const samplesOf = ns => { const a = [...new Set(ns.map(n => where[n - 1].sample))]; return `${a.length === 1 ? 'sample' : 'samples'} ${listed(a.map(x => `“${x}”`), 5)}`; };
  const covers = mine.map(s => ({ sample: s.head, marker: set.marker })), noMatch = !book.results.some(s => s.pair >= 0 || s.match >= 0);
  const made = { covers, cols: cols.length, gaps: new Set(['coverage', 'match']), where: samplesOf, name: n => { const w = where[n - 1]; return `${w.species} in sample “${w.sample}”,`; }, rows: [{ n: 0, cells: cols.map(c => ({ kind: 'text', v: c.head })) }, ...rows] };
  const c = L.checkGrid(made, full, { today, replace, answers }), all = [...problems, ...c.problems];

  // would the rule about reads hold back every result of this file?
  const pond = c.good.filter(r => r.control === 'no' && r.reads > 0), ids = new Set(c.good.map(r => r.id)), whole = L.wholeReads([...Object.values(state.rows).filter(r => !ids.has(r.id)), ...c.good]);
  const limit = state.rules.main.sampleReads, few = [...new Set(pond.map(r => sampleKey(r.sample)))].map(k => whole.get(k)).sort((a, b) => a - b); let next = null;
  if (few.length && !all.length && few.at(-1) < limit) {
    const own = set.limit, ok = Number.isInteger(own) && own >= 1 && own <= 1e7, a = push('limit', [], `Fewer than ${num(limit)} reads in a whole sample would hold back all of these. They have ${few[0] === few.at(-1) ? num(few[0]) : `${num(few[0])} to ${num(few.at(-1))}`}, with the reads that have no name. Human DNA is not counted. What should we do?`,
      [['keep', `Keep ${num(limit)}. All of these wait.`], ['none', 'No limit on reads for this file. The other checks still apply.'], ['other', 'Another limit for this file only:']], [], { number: own, said: '' });
    if (a === 'none') next = 0; if (a === 'other') { if (ok) { next = own; asks.at(-1).said = num(own); } else asks.at(-1).answer = null; }
  }
  // what a person should know before “Store”
  if (empties.length) notes.push(`${listed(empties.map(t => `“${t}”`), 8)}: no DNA with a name was found. ${empties.length === 1 ? 'It is' : 'They are'} stored as “sampled, no result”.`);
  if (silent.length) notes.push(`Nothing is stored for ${listed(silent.map(t => `“${t}”`), 5)}: only rows that are left out have reads there.`);
  const alone = [...groups.values()].filter(g => mine.some(s => [...per.get(s.key).all.values()].some(r => !r.names && r.name === g.name))), open = totals.reduce((n, t) => n + t.open, 0);
  if (open) notes.push(`${many(open, 'result')} ${open === 1 ? 'has' : 'have'} two names, because the lab gave one sequence two of them. You choose the right one under “Needs a second look”. Until then ${open === 1 ? 'it waits' : 'they wait'}.`);
  if (alone.length) notes.push(`Stored as a group, because the lab could not tell the species: ${listed(alone.map(g => `${g.name} (${L.RANKS[g.rank]})`), 8)}. A group is on the map and in lists, and it is not counted as a species.`);
  if (totals.some(t => t.none)) notes.push(`Reads without a name are not stored: ${num(totals.reduce((n, t) => n + t.none, 0))}. The table shows how many in each sample.`);
  if (set.marker === NO_MARKER) notes.push('The marker is not known yet, so all results wait. When the lab has told you, upload the workbook once more and choose it.');
  if (noMatch) notes.push('This workbook has no percent match. We do not make one up, so its results wait for a second look.');
  if (noCover) notes.push('This workbook has no percent coverage. We do not make one up, and the rule about coverage is not used for these results.');
  if (rep < 0) notes.push('It has no replicate numbers. The bottles of one place and one day are the replicates.');
  if (odd.length) notes.push(`Not stored, because it is not a number we can use: ${listed(odd, 5)}.`);
  if (blank) tidied.push(`${many(blank, 'empty cell')} read as “not found”.`); if (quiet) tidied.push(`${many(quiet, 'sequence')} ${quiet === 1 ? 'has' : 'have'} no reads in these samples.`); if (book.totals.length) tidied.push(`Not read as a sequence, because ${book.totals.length === 1 ? 'it holds' : 'they hold'} totals: ${listed(book.totals, 4)}.`);
  const every = [...asks, ...c.asks], species = new Set(mine.flatMap(s => [...per.get(s.key).all.keys()])).size, needed = [...groups.values()].filter(g => c.good.some(r => r.species === g.id || (r.names || []).some(n => norm(n) === norm(g.name))));
  // answers from the screen before this one, for the history
  const said = [...unknownPlaces(book, set, state).filter(p => p.reach.length && p.same !== 'new').map(p => ({ text: `Is the place “${p.name}” of the lab one of yours?`, answer: `It is ${state.sites[p.same].name}` })), ...set.samples.filter(s => maybeOf(set, s).length && s.twin !== undefined).map(s => ({ text: `Is “${s.head}” the same bottle as ${maybeOf(set, s).map(m => `“${m.head}”`).join(' or ')}?`, answer: s.twin ? `Yes, it is “${book.lines.get(s.twin).head}”` : 'No' }))];
  return { ...c, groups: needed, limit: next, said, book: true, missing: [...absent.values()], totals, outs: [...set.samples.filter(offs), ...left].map(s => s.head), lab: { species, samples: mine.length }, memory: null, problems: all, grouped: [...(problems.length > 5 ? [...problems.slice(0, 5).map(p => p.text), `And ${num(problems.length - 5)} more numbers that cannot be used.`] : problems.map(p => p.text)), ...c.grouped],
    asks: !all.length && !c.good.length && c.same && !left.length && !c.gone.length ? [] : every, bad: problems.length + c.bad, human: human + c.human, left: left.length + out + dropped.size + lost.size + c.left, notes: [...notes, ...c.notes.filter(n => !/^The column/.test(n))], tidied: [...tidied, ...c.tidied], onlyHuman: false,
    canReplace: c.canReplace && !problems.length, ok: c.ok && !all.length && every.every(a => a.answer && a.answer !== 'stop') };
}
return { recognize, begin, missing, check, newPlaces, unknownPlaces, aliases, sameBottle, readsOf, lineSays, maybeOf, absentOf, farPlaces, addPlaces, siteId, degrees, claims, together };
});
