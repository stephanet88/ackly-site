/* The lab's own sheet: one row for each species or sequence, one column for each sample, the numbers are reads.
   Here it is recognized and turned into rows of the template. After that logic.js checks them like every other file. Nothing is guessed in silence:
   what the sheet does not say (place, day, control or not) a person fills in on the screen or on a second sheet “Samples”. */
(function (root, make) { if (typeof module === 'object') module.exports = make(require('./logic.js')); else root.Lab = make(root.Logic); })(typeof self !== 'undefined' ? self : this, function (L) {
'use strict';
const { clean, norm, num, many, listed, rowsText, headKey, readCell, isHuman, MARKERS, NO_MARKER } = L;
const text = c => c ? clean(c.kind === 'date' ? L.dateText(L.serialToIso(c.v)) : c.v) : '';
const has = c => !!c && (c.formula || c.kind !== 'text' || clean(c.v) !== '');
const numeric = c => c.kind === 'number' || (c.kind === 'text' && /^-?\d[\d.,]*$/.test(clean(c.v)));
// Columns that labs put beside the samples. They are shown with the samples, set to “Leave out”. A name we do not know is never left out and never taken without a person: it stays on “Choose”.
const BESIDE = /^(bootstrap.*|posterior.*|probability|confidence|len|(seq(uence)?|asv|otu|aln|align(ment)?|amplicon|query|subject|read|fragment)?len(gth)?|e?values?|bits?|bitscore|score|mismatch(es)?|gaps?(open(s|ings?)?)?|[qs](start|end|len|cov[sd]?|covhsps?|covus)|pident|ppos|(ncbi)?tax(on)?(omy)?(ids?|no|number)|size|abundance|reads?(per)?(otu|asv|taxon|species|row)?|readcounts?|(no|number|num|count)of(reads|hits|asvs?|otus?|sequences)|numreads|howmany|counts?|(asv|otu|zotu|esv|motu|feature|cluster|row|seq(uence)?)s?(ids?|no|nr|num|number|counts?|reads|name|size)?|hits?|rank|order|no|nr|number|index|id|gc|gccontent|q[23]0|(ncbi|genbank)?accession.*)(bp|nt|percent)?$/;
const WORDS = /^(domain|superkingdom|kingdom|phylum|class|subclass|superorder|order|suborder|family|subfamily|genus|subspecies|subgenus|epithet|authority|taxonomy|taxonomicrank|taxonrank|rank|lineage|classification|(rep(resentative)?|dna|asv|otu|consensus)?(seq|sequence)s?|reference(database|sequence)?|database|method|(asv|otu|zotu|esv|motu|feature|cluster|sequence|seq|row)s?(ids?|name|no|number)?|(ncbi|genbank)?accession.*|(best|top|closest|nearest)(blast)?(hit|match|relative)s?)$/;
// columns the lab calculated. A word with a number behind it, like SUM-2 or Total-3, is a name and no calculation
const CALC = /^(totals?[a-z]*|(grand|sub|over)?(all)?(totals?|sums?)(reads?|counts?|of.*|all.*|abundance|samples?|perspecies)?|(mean|average|avg|median|max(imum)?|min(imum)?|combined|pooled|merged|all)(reads?|counts?|of.*|all.*|samples?|coverage|abundance)?|reads?all|sd|se|sem|std(dev|ev|err)?|stdev|variance|cv|prevalence.*|frequency|freq|occurrences?|occupancy|detections?|(no|n|num|number|counts?)(of)?(samples?|sites?|reps?|replicates?|detections?)|.*scores?)(percent)?$/;
/** A column that labs put beside the samples, or that they calculated. */
const aside = head => { const k = headKey(head); return CALC.test(k) || BESIDE.test(k); };
const TOTAL = /^((grand |sub[ -]?)?totals?|sum|reads? ?(\/|per) ?sample|all reads|sample total|column total)\b/;

/** The species name out of a taxonomy text: “k__Animalia;…;s__Anguilla_rostrata”, “Anguilla rostrata 99.2%”. Gives { name, match }. */
function nameOf(v) {
  let t = clean(v), match; const p = t.match(/^(.*?[^\d.\s(])\s*\(?(\d{1,3}(?:\.\d+)?)\s*%\)?$/); if (p) { t = clean(p[1]); match = p[2]; }
  const parts = t.split(/[;|]/).map(clean).filter(Boolean); if (parts.length > 1 || /^[a-z]__/i.test(t)) t = parts.at(-1) || '';
  t = clean(t.replace(/^[a-z]__/i, '').replace(/_/g, ' '));
  if (parts.length > 1 && /^[a-z]/.test(t) && !t.includes(' ')) t = clean(`${parts.at(-2).replace(/^[a-z]__/i, '').replace(/_/g, ' ')} ${t}`); // genus and species in two parts
  return { name: t, match };
}
// what a text says about the marker: “12S” may be two of ours, “16S” is one
const MARKER_WORDS = [[/mi-?fish/i, ['12S MiFish']], [/riaz/i, ['12S Riaz']], [/(^|[^0-9])12s(?![0-9])/i, ['12S MiFish', '12S Riaz']], [/(^|[^0-9])16s(?![0-9])/i, ['16S']], [/(^|[^0-9])18s(?![0-9])/i, ['18S']], [/(^|[^a-z])(coi|co1|cox1)(?![a-z])/i, ['COI']]];
/** The markers a text can mean. [] when it names none, or two different ones. */
function markersIn(t) { const hits = MARKER_WORDS.filter(([r]) => r.test(clean(t))).map(([, m]) => m); return hits.length ? MARKERS.filter(m => hits.every(h => h.includes(m))) : []; }
const BINOMIAL = /^[A-Z][a-z-]{2,} [a-z-]{3,}$/, MAYBE = /^pc[\s_.-]*\d*$/i;
const single = name => name.split(' ').length > 1 && !/\b(spp?|cf|aff|x)\b\.?|\/|\b(unassigned|unknown|unidentified|uncultured|unclassified|environmental|no hit)\b/i.test(name);
const speciesOf = (state, name) => readCell(L.columns(null).find(c => c.id === 'species'), { kind: 'text', v: name }, state, '');
/** Sample and replicate out of a heading: “S1_rep2”, “1300s1-1rep”. */
function splitName(head) {
  const m = head.match(/^(.*?[^\s_.-])[\s_.-]*(?:rep(?:licate)?|pcr)[\s_.-]*(\d{1,2})$/i) || head.match(/^(.*?[^\s_.-])[\s_.-]+r(\d{1,2})$/i) || head.match(/^(.*?[^\s_.-])[\s_.-]+(\d{1,2})rep$/i);
  return m && +m[2] > 0 ? { sample: m[1], replicate: String(+m[2]) } : { sample: head, replicate: '1' };
}

/** Which of these names look like most of the others? P1, P2, P3, or MEN-01, MEN-02, SQB-01, SQB-02. Gives a list of yes and no: all no when there is no clear pattern. */
function alike(heads) {
  const form = heads.map(t => clean(t).replace(/[A-Za-z\u00C0-\u024F]+/g, 'a').replace(/\d+/g, '9')), stem = heads.map(t => (norm(t).match(/^[a-z]+(?=[^a-z])/) || [''])[0]), end = heads.map(t => (norm(t).match(/[-_. ]([a-z]+)$/) || [''])[1] || '');
  const most = list => { const n = new Map(); for (const x of list) if (x) n.set(x, (n.get(x) || 0) + 1); const [x, k] = [...n].sort((a, b) => b[1] - a[1])[0] || ['', 0]; return { x: k > 1 && k > heads.length / 2 ? x : null, n }; };
  const LAB_WORK = /^(batch|plate|lane|run|pool|well|lib|library|tag|barcode|primer|depth|temp|temperature|year|month|week|day|vol|volume|ph|salinity|weight|dilution|cycles?|ct|cq|q|k|x)$/;
  const forms = most(form.map(f => f.includes('9') ? f : '')), stems = most(stem), ends = most(end), again = [...stems.n.values()].some(n => n > 1); // a name without any number says nothing, unless its beginning or its end is shared
  return heads.map((_, i) => (!!stems.x && stem[i] === stems.x) || (!!ends.x && end[i] === ends.x) || (!!forms.x && form[i] === forms.x && (stems.n.get(stem[i]) > 1 || (!again && !LAB_WORK.test(stem[i])))));
}
/** The cell with the species name. Genus and species in two columns are joined when the species cell holds one lower case word. */
function joined(r, i, genus) {
  const c = r.cells[i], g = genus >= 0 && genus !== i ? r.cells[genus] : null; if (!g || !c || c.kind !== 'text' || c.formula || g.kind !== 'text' || g.formula) return c;
  const word = clean(c.v).replace(/^s__/i, ''), top = clean(g.v).replace(/^g__/i, ''); return /^[a-z][a-z-]{2,}$/.test(word) && /^[A-Z][a-z-]+$/.test(top) ? { ...c, v: `${top} ${word}` } : c;
}
/** A cell that stands for an amount, also when it is written so that we cannot take it: “12 000”, “<10”, “1500*”, “ND”, “-”. */
const NONE = /^([-\u2013\u2014.x]+|n\.?\s?[da]\.?|n\/[ad]|nan|null|none|absent|present|trace|not (found|detected))$/i;
const countish = c => numeric(c) || c.formula || (c.kind === 'text' && (/^[<>~\u2248\u2264\u2265=]*\s*-?\d[\d\s.,']*\s*[*+?]*$/.test(clean(c.v)) || NONE.test(clean(c.v))));
/**
 * Is this sheet one of these? Gives { n, cols, species, match, coverage, marker, genus, common, samples, calc } or null. Numbers of columns, -1 for “not there”.
 * Every filled column is one of three: used for the names, the match, the coverage or the marker, or in calc (we know the name, set to “Leave out”), or in samples (a person says what it is).
 * side: a second table beside the first one. Such a sheet is never read.
 */
function shape(grid, state, hidden = []) {
  const base = L.columns(null), key = c => c ? headKey(text(c)) : '', is = (id, c) => { const k = base.find(x => x.id === id), t = key(c); return !!t && (t === headKey(k.head) || k.also.includes(t)); }, isCommon = c => L.COMMON.includes(key(c));
  const listOf = new Set(Object.values(state.species).flatMap(s => [s.name, ...(s.also || [])]).map(norm)), isName = t => listOf.has(norm(t)) || L.byCommon(state, t).length > 0;
  // first a row with a heading we know for the names, then any row above names we know
  for (const known of [true, false]) for (const row of grid.rows.slice(0, 15)) {
    const places = ['site', 'date', 'lat', 'lon'].filter(id => row.cells.some(c => is(id, c))).length;
    if (row.cells.some(c => is('sample', c)) || places > 1) return null; // the usual kind: one row for each result
    const below = grid.rows.filter(r => r.n > row.n); if (!below.length) continue;
    const cols = Array.from({ length: Math.max(grid.cols, row.cells.length) }, (_, i) => { const all = below.map(r => r.cells[i]).filter(has), n = all.filter(c => numeric(c) || c.formula).length; return { i, head: text(row.cells[i]), cell: row.cells[i], filled: all.length, numbers: all.length ? n / all.length : 0, amounts: all.length ? all.filter(countish).length / all.length : 0, sums: all.filter(c => c.formula).length > all.length / 2, hidden: hidden.includes(i) }; }).filter(c => c.head || c.filled);
    const words = cols.filter(c => c.head && c.filled && c.numbers < .5), genus = words.find(c => key(c.cell) === 'genus'), hits = c => below.filter(r => { const x = joined(r, c.i, genus ? genus.i : -1); if (!has(x) || x.kind !== 'text') return false; const n = nameOf(x.v).name; return (single(n) || L.byCommon(state, n).length) && !speciesOf(state, n).what; }).length;
    if (words.some(c => speciesOf(state, nameOf(c.head).name).value)) continue; // a row of results, not of headings
    const exact = words.filter(c => is('species', c.cell)), named = exact.length ? exact : words.filter(c => isCommon(c.cell)), best = (named.length ? named : words).map(c => [c, hits(c)]).sort((a, b) => b[1] - a[1])[0];
    if (!best || (known ? !named.length : best[1] < 2)) continue;
    const share = c => c && c.numbers >= .5, pick = id => { const all = cols.filter(c => is(id, c.cell) && share(c)); return all.find(c => key(c.cell) === headKey(base.find(x => x.id === id).head)) || all[0]; }, match = pick('match'), coverage = pick('coverage'), marker = cols.find(c => is('marker', c.cell) && c.numbers < .5);
    if (!named.length && cols.some(c => c.head && numeric(c.cell))) continue; // numbers in it: a row of results, unless a heading we know stands there
    const calc = [], samples = [], common = words.find(c => c !== best[0] && isCommon(c.cell)), used = [best[0], match, coverage, marker, genus, common];
    for (const c of cols) {
      if (!c.filled && !c.head) continue; if (used.includes(c)) continue;
      const k = key(c.cell), out = why => calc.push({ ...c, why });
      if (c.head && (CALC.test(k))) out('It looks like a column the lab calculated, and not like a sample, so it is set to “Leave out”.');
      else if (c.head && (BESIDE.test(k) || is('match', c.cell) || is('coverage', c.cell) || is('reads', c.cell))) out(`Labs often add this column, so it is set to “Leave out”.${/^qcov/.test(k) && !coverage ? ' If it is the percent coverage, choose it above too.' : ''}`);
      else if (c.head && c.amounts < .5 && c.filled && WORDS.test(k)) out('It says more about the species and holds no reads, so it is set to “Leave out”.');
      else if (c.head && c.amounts < .5 && c.filled && L.aboutRows(c.head)) out('It holds notes and no reads, so it is set to “Leave out”.');
      else samples.push(c);
    }
    // a column that is the sum of all the others is no sample
    const value = (r, c) => { const x = r.cells[c.i]; return has(x) && numeric(x) ? Number(clean(x.v).replace(/,/g, '')) : 0; }, real = samples.filter(c => c.head && c.amounts >= .5);
    if (real.length > 2) for (const c of real) if (below.every(r => { const v = value(r, c); return v === real.reduce((s, x) => x === c ? s : s + value(r, x), 0); }) && below.some(r => value(r, c) > 0)) { samples.splice(samples.indexOf(c), 1); calc.push({ ...c, why: 'It is the sum of the others in every row, so it is set to “Leave out”.' }); break; }
    // which of them look like samples of one lab? Blanks and controls have names of their own
    const pond = samples.filter(c => c.head && (c.amounts >= .5 || !c.filled) && !L.soundsLikeControl(c.head) && !MAYBE.test(clean(c.head))), like = new Set(alike(pond.map(c => c.head)).flatMap((yes, i) => yes ? [pond[i]] : []));
    const whyOf = c => !c.head ? `It has no heading${c.amounts < .5 ? ' and holds words' : ''}. Is it a sample?` : c.filled && c.amounts < .5 ? 'It holds words and not numbers. Is it a sample?' : c.sums ? 'It holds formulas and not numbers. Is it a sample?' : MAYBE.test(clean(c.head)) ? 'The name may stand for a positive control.' : pond.includes(c) && !like.has(c) && pond.length > 1 ? (like.size ? 'Its name is not like the other samples.' : 'The names of the columns have no clear pattern, so please say it for each one.') : '';
    const amounts = samples.filter(c => c.filled && c.amounts >= .5); if (!amounts.some(c => c.head)) continue;
    if (amounts.length < 2 && (places || ['reads', 'replicate', 'control'].some(id => row.cells.some(c => is(id, c) && !/^total/.test(key(c)))))) return null; // one number for each row, and headings of the usual kind
    // a second column of species names, with numbers between the two and numbers after it: two tables side by side
    const about = c => { const all = below.map(r => r.cells[c.i]).filter(x => has(x) && x.kind === 'text' && !x.formula).slice(0, 300).map(x => nameOf(x.v).name); return all.length > 0 && c.numbers < .5 && !(c.head && c !== best[0] && !is('species', c.cell) && !isCommon(c.cell) && (WORDS.test(key(c.cell)) && !/^(best|top|closest|nearest)/.test(key(c.cell)) && key(c.cell) !== 'taxonomy')) && (is('species', c.cell) || isCommon(c.cell) ? all.some(t => isName(t) || BINOMIAL.test(t)) : all.filter(isName).length >= all.length / 2 || all.every(t => BINOMIAL.test(t))); };
    const lists = cols.filter(c => c === best[0] || (c !== genus && about(c))), numbers = [...samples.filter(c => c.filled && c.amounts >= .5), ...calc.filter(c => is('reads', c.cell))], idOf = (r, c) => { const x = joined(r, c.i, genus ? genus.i : -1); if (!has(x)) return ''; const t = nameOf(text(x)).name, one = L.byCommon(state, t); return one.length === 1 ? one[0].id : speciesOf(state, t).value || norm(t); };
    let side = null;
    for (let k = 1; k < lists.length && !side; k++) {
      const [a, b] = [lists[k - 1], lists[k]], between = numbers.some(c => c.i > a.i && c.i < b.i), after = numbers.filter(c => c.i > b.i), before = numbers.some(c => c.i < a.i), same = below.every(r => !has(r.cells[b.i]) || idOf(r, a) === idOf(r, b));
      if (between && (same ? after.some(c => !c.head || like.has(samples.find(s => s.i === c.i)) || is('reads', c.cell) || !like.size) : after.length || before)) side = { i: b.i, head: b.head };
    }
    return { n: row.n, cols: cols.map(({ cell, ...c }) => c), species: best[0].i, match: match ? match.i : -1, coverage: coverage ? coverage.i : -1, marker: marker ? marker.i : -1, genus: genus ? genus.i : -1, common: common ? common.i : -1, side, calc: calc.map(c => ({ i: c.i, head: c.head, hidden: c.hidden, why: c.why })), samples: samples.map(c => ({ i: c.i, head: c.head || `Column ${L.colLetter(c.i)}`, hidden: c.hidden, like: like.has(c), bare: !c.head, why: whyOf(c) })) };
  }
  return null;
}
/** The headings beside the samples say which lab sheet this is. A person matches them once, and we know them the next time. */
const labKey = sh => 'lab-' + sh.cols.filter(c => c.head && !sh.samples.some(s => s.i === c.i)).map(c => headKey(c.head)).sort().join('-').slice(0, 200);
const ROLES = ['species', 'match', 'coverage'], off = kind => kind === 'out' || kind === 'positive';
const amount = c => has(c) && !c.formula && numeric(c) ? Number(clean(c.v).replace(/,/g, '')) || 0 : 0, bodyOf = (grid, sh) => grid.rows.filter(r => r.n > sh.n && r.cells.some(has));
const titleOf = (grid, sh) => grid.rows.filter(r => r.n < sh.n).flatMap(r => r.cells.filter(has).map(text)).join(' ');
/** Shares or percentages where reads should be? Gives the reason, or null. */
function shares(grid, whole, sheet = '') {
  const same = whole.samples.filter(s => s.like), sh = same.length ? { ...whole, samples: same } : whole;
  const says = t => /relative|abundance ?\(?%|proportion|fraction|\bshares?\b|percent|%/i.test(t) && !/identit|match|cover|similar|confiden|threshold/i.test(t);
  const title = [['the name of the sheet', sheet], ...grid.rows.filter(r => r.n < sh.n).flatMap(r => r.cells.filter(has).map(c => ['the title', text(c)])), ...(sh.samples.filter(s => says(s.head)).length >= sh.samples.length / 2 ? sh.samples.map(s => ['a heading', s.head]) : []), // one strange column does not speak for the others
     ...(sh.species >= 0 ? [['a heading', (sh.cols.find(c => c.i === sh.species) || {}).head || '']] : [])].find(([, t]) => says(t));
  // whole numbers that add up to thousands are reads, whatever a remark in the title says about percent
  const reads = sh.samples.map(s => bodyOf(grid, sh).map(r => amount(r.cells[s.i])).filter(v => v > 0)).filter(a => a.length);
  if (title && !(reads.length && reads.flat().every(Number.isInteger) && reads.some(a => a.reduce((x, y) => x + y, 0) > 150))) return `${title[0]} says “${title[1].slice(0, 80)}”`;
  const lines = bodyOf(grid, sh).filter(r => !TOTAL.test(norm(text(r.cells.find(has)))) && !TOTAL.test(norm(text(r.cells[sh.species])))), full = sh.samples.map(s => ({ s, all: lines.map(r => amount(r.cells[s.i])).filter(v => v > 0) })).filter(x => x.all.length).map(x => ({ ...x, sum: x.all.reduce((a, b) => a + b, 0) }));
  const parts = full.some(x => x.all.some(v => !Number.isInteger(v)));
  for (const all of [100, 1]) if (full.length && full.every(x => Math.abs(x.sum - all) <= all * .015) && (parts || (all === 100 && full.length > 1 && full.some(x => x.all.length > 1)))) return `the numbers of ${listed(full.map(x => `“${x.s.head}”`), 3)} add up to ${all}${full.length > 1 ? ' each' : ''}`;
  return null;
}
/** What somebody struck through, colored or commented on, sorted into whole columns, whole lines and single cells: a mark on one sample must never touch another one. */
function marks(grid, sh, speciesAt = sh.species) {
  const lines = bodyOf(grid, sh), head = grid.rows.find(r => r.n === sh.n) || { cells: [] }, of = r => sh.samples.filter(s => has(r.cells[s.i])), columns = new Map(), rows = new Map(), cells = new Map(), notes = [], says = new Map();
  const tell = (m, k, t) => m.set(k, [...(m.get(k) || []), t]), single = (r, s, t) => tell(cells, `${r.n}:${s.i}`, t);
  for (const x of head.said || []) says.set(x.i, x.text);
  // struck through
  const whole = r => { const c = r.cells[speciesAt], mine = of(r); return has(c) ? !!c.struck : mine.length > 0 && mine.every(s => r.cells[s.i].struck); };
  for (const r of lines) if (whole(r)) tell(rows, r.n, 'is struck through');
  for (const s of sh.samples) { const filled = lines.filter(r => !rows.has(r.n) && has(r.cells[s.i])); if ((head.cells[s.i] && head.cells[s.i].struck) || (filled.length && filled.every(r => r.cells[s.i].struck))) columns.set(s.i, 'This column is struck through, so it is set to “Leave out”.'); else for (const r of filled) if (r.cells[s.i].struck) single(r, s, 'struck through'); }
  // colors that only a few columns, lines or cells have
  const colored = sh.samples.map((s, n) => { const filled = lines.filter(r => has(r.cells[s.i])).map(r => L.colorsOf([r.cells[s.i]])), all = filled.length ? filled[0].filter(c => filled.every(f => f.includes(c))) : []; return { n, s, marks: [...new Set([...L.colorsOf([head.cells[s.i]]), ...all])] }; }), odd = L.oddLooks(colored);
  if (sh.samples.length > 1) for (const x of odd.few) if (!columns.has(x.s.i)) columns.set(x.s.i, 'This column has a color that only a few columns have, so it is set to “Leave out”. We cannot know what the color means.');
  if (odd.many) notes.push('The columns have several colors. We do not read colors. If a color means “do not use”, set those columns to “Leave out”.');
  const rowLooks = L.oddLooks(lines.map(r => { const mine = of(r).filter(s => !columns.has(s.i)).map(s => L.colorsOf([r.cells[s.i]])), all = mine.length > 1 ? mine[0].filter(c => mine.every(m => m.includes(c))) : []; return { n: r.n, r, marks: [...new Set([...L.colorsOf(r.cells.filter((c, i) => !sh.samples.some(s => s.i === i))), ...all])] }; })), layout = new Set(colored.flatMap(x => x.marks));
  for (const x of rowLooks.few) tell(rows, x.n, 'has a color that only a few rows have'); if (rowLooks.many) notes.push('The rows have several colors. We do not read colors. If a color means “do not use”, take those rows out.');
  const spots = lines.flatMap(r => { const own = L.colorsOf(r.cells.filter((c, i) => !sh.samples.some(s => s.i === i))); return rows.has(r.n) ? [] : of(r).filter(s => !columns.has(s.i)).map(s => ({ r, s, marks: L.colorsOf([r.cells[s.i]]).filter(c => !own.includes(c) && !layout.has(c)) })); }), hot = spots.filter(x => x.marks.length);
  const stripes = new Set(hot.filter(x => of(x.r).length > 1 && of(x.r).filter(s => !columns.has(s.i)).every(s => L.colorsOf([x.r.cells[s.i]]).some(c => x.marks.includes(c)))).map(x => x.r.n)), few = hot.filter(x => !stripes.has(x.r.n));
  if (few.length && few.length <= Math.max(3, spots.length / 4)) few.forEach(x => single(x.r, x.s, 'in a color of its own')); else if (few.length) notes.push('Many numbers have a color. We do not read colors. If a color means “do not use”, take those numbers out.');
  // comments
  for (const r of lines) for (const x of r.said || []) { const s = sh.samples.find(s => s.i === x.i); if (s) { if (!columns.has(s.i)) single(r, s, `with the comment “${clean(x.text).slice(0, 80)}”`); } else tell(rows, r.n, `has the comment “${clean(x.text).slice(0, 80)}”`); }
  return { columns, rows, cells, notes, says };
}

/** Reads the second sheet “Samples”. Gives { byColumn: Map(i → { site, date, …, errors }), notes }. */
function readSamples(grid, sh, state, today) {
  const cols = L.columns(null), head = L.findHeader(grid, null), at = {}, out = new Map(), notes = [];
  head.row.cells.forEach((c, i) => { const t = c ? headKey(text(c)) : '', k = cols.find(x => t && (t === headKey(x.head) || x.also.includes(t))); if (['column', 'columninthelabsheet', 'columnheading'].includes(t)) at.column = i; else if (k && !(k.id in at)) at[k.id] = i; });
  for (const r of grid.rows) {
    if (r.n <= head.n || !r.cells.some(has)) continue;
    const label = text(r.cells[at.column ?? at.sample]), own = sh.samples.filter(s => norm(s.head) === norm(label)), some = own.length ? own : at.column === undefined ? sh.samples.filter(s => norm(splitName(s.head).sample) === norm(label) && (at.replicate === undefined || splitName(s.head).replicate === text(r.cells[at.replicate]))) : [];
    if (!some.length) { notes.push(`The sheet “Samples” has a row for ${label ? `“${label}”` : 'a sample without a name'} (row ${r.n}), and there is no column with that heading. It was not used.`); continue; }
    for (const s of some) {
      const o = { errors: [] };
      for (const id of ['sample', 'replicate', 'site', 'date', 'control', 'lat', 'lon']) {
        const cell = at[id] === undefined ? null : r.cells[at[id]]; if (!has(cell) || (id === 'sample' && at.column === undefined && !own.length)) continue;
        if (id === 'control' && /^(positive( control)?|leave out|out)$/.test(norm(text(cell)))) { o.kind = /^pos/.test(norm(text(cell))) ? 'positive' : 'out'; continue; }
        const v = readCell(cols.find(c => c.id === id), cell, state, today);
        if (v.what) o.errors.push(`Row ${r.n} of the sheet “Samples” ${v.what}. ${v.fix}.`); else if (v.other) o.errors.push(`Row ${r.n} of the sheet “Samples” has a day that can be read in two ways (${L.dateText(v.value)} or ${L.dateText(v.other)}). Choose the day here.`); else o[id] = v.value;
      }
      if (out.has(s.i)) { out.set(s.i, { errors: [`The sheet “Samples” has two rows for “${s.head}”. Fill in what is right here.`] }); continue; }
      out.set(s.i, o);
    }
  }
  return { byColumn: out, notes };
}

/** Where the sheet itself names a marker: in a column, in its name or in its title. [{ where, text, m: markers it can mean }] */
function markerSaid(lab) {
  const { grid, shape: sh } = lab, told = [...new Set(sh.marker < 0 ? [] : bodyOf(grid, sh).map(r => text(r.cells[sh.marker])).filter(Boolean))];
  return [...(told.length ? [[`The column “${sh.cols.find(c => c.i === sh.marker).head}”`, told.length === 1 ? told[0] : '']] : []), ['The name of the sheet', lab.sheet || ''], ['The title', titleOf(grid, sh)]].map(([where, t]) => ({ where, text: t.slice(0, 80), several: where.startsWith('The column') && told.length > 1, m: markersIn(t) }));
}
/** What the screen shows at first: what we could read, and empty boxes for the rest. */
function begin(lab, state, today) {
  const sh = lab.shape, known = state.labs[labKey(sh)], find = k => { const c = known && known[k] && sh.cols.find(c => headKey(c.head) === known[k]); return c ? c.i : known ? -1 : sh[k]; };
  const more = lab.samples ? readSamples(lab.samples, sh, state, today) : { byColumn: new Map(), notes: [] };
  // the marker is never remembered and never filled in: the sheet may say it plainly, and then a person says yes
  const plain = markerSaid(lab), sure = plain.filter(x => x.m.length === 1), says = sure.length && !plain.some(x => x.several) && plain.every(x => !x.m.length || x.m.includes(sure[0].m[0])) ? { marker: sure[0].m[0], where: sure[0].where, text: sure[0].text } : null;
  const seen = marks(lab.grid, sh, known && find('species') >= 0 ? find('species') : sh.species), all = [...sh.samples, ...sh.calc]; // what a person must answer comes first
  return { known: !!known, notes: [...more.notes, ...seen.notes], marker: '', says, species: known && find('species') >= 0 ? find('species') : sh.species, match: find('match'), coverage: find('coverage'),
    samples: all.map(s => { const o = more.byColumn.get(s.i) || { errors: [] }, own = s.bare ? { sample: '', replicate: '1' } : splitName(s.head), positive = L.soundsLikePositive(s.head), preset = sh.calc.includes(s), marked = seen.columns.get(s.i) || '', taken = ROLES.some(k => (known && known[k] ? find(k) : sh[k]) === s.i);
      const control = !o.control && !positive && L.soundsLikeControl(s.head), kind = taken || preset || marked ? 'out' : o.kind || (positive && o.control !== 'no' ? 'positive' : o.control ? (o.control === 'yes' ? 'control' : 'water') : control ? 'control' : ''), why = taken ? 'It is used above.' : preset ? s.why : marked || (o.kind || o.control ? '' : positive ? 'The name sounds like a positive control, so it is left out.' : control ? 'The name sounds like a blank, so it is set to “Control sample”.' : s.why);
      return { i: s.i, head: s.head, hidden: s.hidden, like: !!s.like, bare: !!s.bare, sample: o.sample || own.sample, replicate: String(o.replicate || own.replicate), site: o.site || '', date: o.date || '', kind, why, said: seen.says.get(s.i) || '', lat: o.lat, lon: o.lon, errors: o.errors }; }) };
}
/** “All columns still at Choose are pond water”: only those whose name looks like most of the others. Gives { samples, took, left } with the names. */
function allWater(set) { const open = set.samples.filter(s => !s.kind), take = open.filter(s => s.like); return { samples: set.samples.map(s => take.includes(s) ? { ...s, kind: 'water' } : s), took: take.map(s => s.head), left: open.filter(s => !s.like).map(s => s.head) }; }
/** What is still missing on the screen: [{ at: number of the line or null, field, text }] */
function missing(lab, set, state, today) {
  const out = [], cols = L.columns(null), col = id => cols.find(c => c.id === id), say = (at, field, t) => out.push({ at, field, text: t });
  if (!lab.shape.cols.some(c => c.i === set.species)) say(null, 'species', 'Choose the column with the species names.');
  const used = ROLES.map(k => set[k]).filter(i => i >= 0); if (new Set(used).size < used.length) say(null, 'species', 'Two choices point to the same column. Choose another one.');
  if (ROLES.some(k => set.samples.some(s => s.i === set[k] && !off(s.kind)))) say(null, 'species', 'One of these columns is also in the list of samples. Choose another one, or leave it out below.');
  if (![...MARKERS, NO_MARKER].includes(set.marker)) say(null, 'marker', 'Choose the marker. If you do not know it, choose “I don’t know, ask the lab”.');
  const seen = new Map();
  set.samples.forEach((s, at) => {
    if (!s.kind) { say(at, 'kind', 'Say what this column is. Not a sample? Choose “Leave out”.'); return; }
    if (off(s.kind)) return;
    const read = (id, v) => { const r = readCell(col(id), { kind: 'text', v }, state, today); if (r.what) say(at, id, `This sample ${r.what}. ${r.fix}.`); return r.value; };
    const id = read('sample', s.sample), rep = read('replicate', s.replicate);
    if (!state.sites[s.site]) say(at, 'site', s.kind === 'control' ? 'Choose the site this control belongs to.' : 'Choose the site.'); if (!s.date) say(at, 'date', 'Choose the day.'); else read('date', s.date);
    if (id !== undefined && rep !== undefined) { const k = `${L.sampleKey(id)}|${rep}`; if (seen.has(k)) say(at, 'replicate', `This is sample “${id}”, replicate ${rep}, like the column “${seen.get(k)}”. Give one of the two another replicate number or sample ID.`); else seen.set(k, s.head); }
  });
  if (set.samples.every(s => off(s.kind))) say(null, 'samples', 'Every column is left out, so there is nothing to store.');
  return out;
}

/** The lab sheet and the answers of the person, checked like every other file. */
function check(lab, set, state, { today, replace = false, answers = {} } = {}) {
  const open = missing(lab, set, state, today); if (open.length) throw new Error('A lab sheet with open boxes is never checked.');
  const { grid, shape: sh } = lab, sp = r => joined(r, set.species, sh.genus), problems = [], asks = [], tidied = [], notes = [], cols = L.columns(null), col = id => cols.find(c => c.id === id), use = set.samples.filter(s => !off(s.kind));
  const bad = (n, what, fix, code) => problems.push({ row: n, col: 'lab', code: code || 'lab', what, fix, text: `Row ${n} ${what}. ${fix} and upload again.` });
  const push = (id, rows, t, choices, lines) => { const answer = choices.some(c => c[0] === answers[id]) ? answers[id] : null; asks.push({ id, rows: [...new Set(rows)], text: t, choices, answer, lines }); return answer; };
  const readsOf = r => use.reduce((s, x) => { const c = r.cells[x.i]; return s + (has(c) && numeric(c) ? Number(clean(c.v).replace(/,/g, '')) || 0 : 0); }, 0);
  const lineOf = r => `Row ${r.n}: ${text(sp(r)) || 'no name'}, ${many(readsOf(r), 'read')}`, ask = (id, rows, t, choices, more = () => '') => rows.length ? push(id, rows.map(r => r.n), t, choices, rows.slice(0, 100).map(r => lineOf(r) + more(r))) : null;
  const body = bodyOf(grid, sh), LEAVE = [['keep', 'Yes, store them too'], ['drop', 'No, leave them out']]; let left = 0, human = 0, blank = 0, cut = 0; const silent = [], none = [], away = [];

  // totals under the table: only when the numbers really are the sums. Without the word it must also stand below all species and hold no words:
  // with few reads, a species that lost its name can have the same numbers as the rows above it
  const sums = new Map(use.map(s => [s.i, 0])), lines = [], total = [], lastNamed = body.reduce((n, r) => has(sp(r)) ? r.n : n, 0);
  const bare = r => r.n > lastNamed && r.cells.every(c => !has(c) || c.formula || numeric(c)) && !(grid.merged && grid.merged.has(`${r.n}:${set.species}`));
  for (const r of body) {
    const name = sp(r), first = text(r.cells.find(has)), looksTotal = TOTAL.test(norm(first)) || TOTAL.test(norm(text(name)));
    if (looksTotal || !has(name)) {
      const own = use.map(s => [r.cells[s.i], sums.get(s.i)]), filled = own.filter(([c]) => has(c));
      if (filled.length && filled.every(([c, sum]) => c.formula || (numeric(c) && Number(clean(c.v).replace(/,/g, '')) === sum)) && (looksTotal || (bare(r) && filled.some(([, sum]) => sum > 0)))) { total.push(r.n); continue; }
      if (looksTotal && filled.length) { bad(r.n, `looks like a total (“${first}”), but its numbers are not the sums of the rows above`, 'Correct it or take the row out', 'total'); continue; }
      if (!filled.length) { notes.push(`Row ${r.n} has no species and no reads (“${first.slice(0, 60)}”), so it was not read.`); continue; }
    }
    lines.push(r); for (const s of use) { const c = r.cells[s.i]; if (has(c) && numeric(c)) sums.set(s.i, sums.get(s.i) + (Number(clean(c.v).replace(/,/g, '')) || 0)); }
  }
  if (total.length) notes.push(`${total.length === 1 ? `Row ${total[0]} holds` : `${rowsText(total)[0].toUpperCase() + rowsText(total).slice(1)} hold`} the sums of the columns, so ${total.length === 1 ? 'it was' : 'they were'} not read as a species.`);

  const drop = new Set(), mine = r => !(has(r.cells[set.species]) && isHuman({ kind: 'text', v: nameOf(text(sp(r))).name })), STOP = ['stop', 'No, I will correct the file'], still = () => lines.filter(r => mine(r) && !drop.has(r));
  const hid = lines.filter(r => (r.hidden || grid.sheetHidden) && mine(r)); if (ask('hidden', hid, `${many(hid.length, 'row')} ${hid.length === 1 ? 'is' : 'are'} hidden ${grid.sheetHidden ? 'in Excel, because the whole sheet is hidden' : grid.filter ? 'by a filter in Excel' : 'in Excel'} (${rowsText(hid.map(r => r.n))}). Should we store ${hid.length === 1 ? 'it' : 'them'} too?`, LEAVE) === 'drop') hid.forEach(r => drop.add(r));
  // what the sheet says about the marker against what was chosen
  const spoken = markerSaid(lab).filter(x => x.m.length), against = set.marker === NO_MARKER ? [] : spoken.filter(x => !x.m.includes(set.marker)); if (against.length) push('marker', [], `${against[0].where} says “${against[0].text}”, and you chose ${set.marker}. Is ${set.marker} right?`, [['keep', `Yes, it is ${set.marker}`], ['stop', 'No, I will go back and choose again']], []);
  const other = sh.marker < 0 || set.marker === NO_MARKER || against.some(x => x.where.startsWith('The column')) ? [] : still().filter(r => has(r.cells[sh.marker]) && !markersIn(text(r.cells[sh.marker])).includes(set.marker));
  if (ask('markers', other, `${many(other.length, 'row')} ${other.length === 1 ? 'names' : 'name'} another marker than ${set.marker}: ${listed([...new Set(other.map(r => `“${text(r.cells[sh.marker])}”`))], 4)} (${rowsText(other.map(r => r.n))}). Go on without ${other.length === 1 ? 'it' : 'them'}? You can upload the file once more for the other marker.`, [['drop', other.length === 1 ? 'Yes, leave it out' : 'Yes, leave them out'], STOP]) === 'drop') other.forEach(r => drop.add(r));

  // struck through, colored or with a comment: whole rows and single numbers are two questions
  const seen = marks(grid, { ...sh, samples: use }, set.species), mark = still().filter(r => seen.rows.has(r.n)), says = r => seen.rows.get(r.n).join(' and ');
  if (ask('marked', mark, `${many(mark.length, 'row')} ${mark.length === 1 ? 'is' : 'are'} marked in the file: ${listed(mark.map(r => `row ${r.n} ${says(r)}`), 4)}. Should we store ${mark.length === 1 ? 'it' : 'them'}?`, LEAVE, r => `, ${says(r)}`) === 'drop') mark.forEach(r => drop.add(r));
  const remark = L.remarks(sh.cols.filter(c => ![sh.genus, sh.common, sh.marker, ...ROLES.map(k => set[k]), ...use.map(s => s.i)].includes(c.i)).map(c => ({ i: c.i, v: c.head || `column ${L.colLetter(c.i)}` })), still());
  if (remark) { const by = lines.filter(r => remark.rows.includes(r.n)); if (push('said', remark.rows, `${remark.text} Should we store ${remark.rows.length === 1 ? 'this row' : 'these rows'}?`, remark.choices, by.slice(0, 100).map(r => `${lineOf(r)}. ${remark.told.get(r.n)}`)) === 'drop') by.filter(r => remark.bad.has(r.n)).forEach(r => drop.add(r)); }
  const spots = still().flatMap(r => use.filter(s => seen.cells.has(`${r.n}:${s.i}`)).map(s => ({ r, s, why: seen.cells.get(`${r.n}:${s.i}`).join(' and ') }))), lost = new Set();
  if (spots.length && push('cells', spots.map(x => x.r.n), `${many(spots.length, 'number')} ${spots.length === 1 ? 'is' : 'are'} marked in the file: ${listed(spots.map(x => `column “${x.s.head}”, row ${x.r.n}, ${x.why}`), 4)}. Should we store ${spots.length === 1 ? 'it' : 'them'}?`, [['keep', spots.length === 1 ? 'Yes, store it' : 'Yes, store them'], ['drop', spots.length === 1 ? 'No, leave out this one number' : `No, leave out these ${num(spots.length)} numbers`]], spots.slice(0, 100).map(x => `Row ${x.r.n}, column “${x.s.head}”: ${text(sp(x.r)) || 'no name'}, ${text(x.r.cells[x.s.i])} reads, ${x.why}`)) === 'drop') spots.forEach(x => lost.add(`${x.r.n}:${x.s.i}`));

  // one line after the other
  const unnamed = [], unlisted = [], fine = [], gaps = new Set(), absent = new Map();
  for (const r of lines) {
    if (!mine(r)) { human++; continue; } if (drop.has(r)) { left++; continue; }
    const cell = sp(r); let ok = true;
    if (grid.merged && grid.merged.has(`${r.n}:${set.species}`)) { bad(r.n, 'has no species of its own, because the cell is merged with the one above', 'Take the merged cells apart, fill in every row'); continue; }
    if (has(cell) && (cell.formula || cell.kind !== 'text')) { bad(r.n, `has ${cell.formula ? 'a formula' : `“${text(cell)}”`} where the species name should be`, 'Write the scientific name'); continue; }
    if (use.length > 1 && use.filter(s => norm(text(r.cells[s.i])) === norm(s.head)).length > 1) { bad(r.n, 'is the row with the headings again', 'Take the row out'); continue; }
    const reads = new Map();
    if (!use.some(s => has(r.cells[s.i]))) { silent.push(r); continue; }
    for (const s of use) {
      const c = r.cells[s.i]; if (!has(c)) { if (grid.merged && grid.merged.has(`${r.n}:${s.i}`)) { ok = false; bad(r.n, `has a merged cell in the column “${s.head}”`, 'Take the merged cells apart, fill in every row'); } else blank++; continue; }
      if (lost.has(`${r.n}:${s.i}`)) { cut++; continue; }
      const v = readCell(col('reads'), c, state, today, true);
      if (v.what && NONE.test(text(c)) && !/present|trace/i.test(text(c))) v.fix = 'If this means “not found”, leave the cell empty or write 0';
      else if (v.what && c.kind === 'number' && !Number.isInteger(c.v)) v.fix = 'If this column is no sample, set it to “Leave out” under “Change the samples”. If it is a sample, write the number of reads as a whole number';
      if (v.what) { ok = false; bad(r.n, `${v.what} in the column “${s.head}”`, v.fix); } else { if (v.value > 0) reads.set(s.i, v.value); if (v.note) tidied.push(`Row ${r.n}, column “${s.head}”: ${v.note}.`); }
    }
    if (!ok) continue; if (!reads.size) continue; // found in none of these samples
    const told = sh.common >= 0 && sh.common !== set.species ? text(r.cells[sh.common]) : '', { name, match } = nameOf(text(cell)), byName = name ? L.byCommon(state, name) : [], hit = name && (single(name) || byName.length) ? speciesOf(state, name) : null;
    if (!hit) { unnamed.push(r); continue; }
    if (hit.what) { if (byName.length) { bad(r.n, hit.what, hit.fix); continue; } const near = L.nearest(name, Object.values(state.species).map(s => s.name), .1), s = near && Object.values(state.species).find(x => x.name === near); if (s) bad(r.n, `has “${name}” as the scientific name, which is not in the species list`, `The nearest name is “${s.name}” (${s.common}). Correct the name`); else { unlisted.push(r); if (L.couldAdd(state, name)) { const old = absent.get(name) || { name, common: told && !L.byCommon(state, told).length ? told : '', group: L.groupFor(state, name), rows: [] }; absent.set(name, { ...old, rows: [...old.rows, r.n] }); } } continue; }
    if (told) { const others = L.byCommon(state, told), mineIs = state.species[hit.value]; if (others.length && !others.includes(mineIs)) { bad(r.n, `has “${told}” as the common name and “${mineIs.name}” (${mineIs.common}) as the scientific name. These are two different species`, 'Correct the one that is wrong', 'names'); continue; } }
    if (norm(text(cell)) !== norm(state.species[hit.value].name)) tidied.push(`Row ${r.n}, Species: “${text(cell).slice(-60)}” read as “${state.species[hit.value].name}”${match ? `, ${match} percent match` : ''}.`);
    const one = {};
    for (const id of ['match', 'coverage']) {
      const c = set[id] >= 0 ? r.cells[set[id]] : id === 'match' && match ? { kind: 'text', v: match } : null; if (set[id] < 0 && !c) { one[id] = null; gaps.add(id); continue; }
      const v = readCell(col(id), c, state, today); if (v.what) { ok = false; bad(r.n, v.what, v.fix); } else one[id] = v.value;
    }
    if (ok) fine.push({ n: r.n, species: hit.value, reads, ...one });
  }
  const names = list => listed([...new Set(list.map(r => text(sp(r)) ? `“${(nameOf(text(sp(r))).name || text(sp(r))).slice(0, 60)}”` : 'no name at all'))], 6), sum = list => many(list.reduce((s, r) => s + readsOf(r), 0), 'read');
  if (ask('unnamed', unnamed, `${many(unnamed.length, 'row')} ${unnamed.length === 1 ? 'does' : 'do'} not name one single species: ${names(unnamed)} (${rowsText(unnamed.map(r => r.n))}, ${sum(unnamed)}). ${unnamed.length === 1 ? 'It' : 'They'} cannot be stored. Go on without ${unnamed.length === 1 ? 'it' : 'them'}?`, [['drop', unnamed.length === 1 ? 'Yes, leave it out' : 'Yes, leave them out'], STOP]) === 'drop') left += unnamed.length;
  if (ask('unlisted', unlisted, `${many(unlisted.length, 'row')} ${unlisted.length === 1 ? 'has a species that is' : 'have species that are'} not in your species list: ${names(unlisted)} (${rowsText(unlisted.map(r => r.n))}, ${sum(unlisted)}). Go on without ${unlisted.length === 1 ? 'it' : 'them'}?`, [['drop', unlisted.length === 1 ? 'Yes, leave it out' : 'Yes, leave them out'], ['stop', `No, first ${unlisted.length === 1 ? 'it has' : 'they have'} to be added to the list`]]) === 'drop') left += unlisted.length;

  // the same species on more than one line: the lab found several pieces of DNA that belong to it
  const rows = [], where = [], totals = [], twice = new Map(), low = (a, b) => a === null || b === null ? null : Math.min(a, b);
  for (const f of fine) twice.set(f.species, [...(twice.get(f.species) || []), f.n]);
  for (const [sp, ns] of twice) if (ns.length > 1) tidied.push(`${rowsText(ns)[0].toUpperCase() + rowsText(ns).slice(1)} are the same species, ${state.species[sp].common}. Their reads were added up for each sample, and the lowest match and coverage were kept.`);
  const put = (s, r) => { const site = state.sites[s.site], vals = { sample: s.sample, site: site.name, date: s.date, lat: s.lat ?? site.lat, lon: s.lon ?? site.lon, marker: set.marker, replicate: Number(s.replicate), control: s.kind === 'control' ? 'yes' : 'no', ...r }; where.push({ sample: clean(s.sample), species: r.species ? L.speciesName(state, r.sp) : 'nothing found', reads: r.reads, replicate: s.replicate }); rows.push({ n: where.length, more: { rest: rest.get(L.sampleKey(s.sample)) }, cells: cols.map(c => vals[c.id] === undefined || vals[c.id] === null || vals[c.id] === '' ? undefined : typeof vals[c.id] === 'number' ? { kind: 'number', v: vals[c.id] } : { kind: 'text', v: String(vals[c.id]) }) }); };
  // every read of the whole sample counts for the rule, also those without a name. Rows of another marker are another test of the water
  const gone = other.length && answers.markers === 'drop' ? new Set(other) : new Set(), every = s => lines.reduce((n, r) => { const c = r.cells[s.i]; return n + (mine(r) && !gone.has(r) && has(c) && numeric(c) ? Number(clean(c.v).replace(/,/g, '')) || 0 : 0); }, 0), whole = new Map(use.map(s => [s.i, every(s)])), rest = new Map();
  for (const s of use) { const k = L.sampleKey(s.sample); rest.set(k, (rest.get(k) || 0) + whole.get(s.i) - fine.reduce((n, f) => n + (f.reads.get(s.i) || 0), 0)); }
  for (const s of use) {
    const all = new Map(); for (const f of fine) if (f.reads.has(s.i)) { const o = all.get(f.species); all.set(f.species, o ? { ...o, reads: o.reads + f.reads.get(s.i), match: low(o.match, f.match), coverage: low(o.coverage, f.coverage) } : { sp: f.species, species: state.species[f.species].name, reads: f.reads.get(s.i), match: f.match, coverage: f.coverage }); }
    for (const r of all.values()) put(s, r);
    totals.push({ head: s.head, sample: clean(s.sample), replicate: s.replicate, site: s.site, date: s.date, kind: s.kind, species: all.size, reads: [...all.values()].reduce((n, x) => n + x.reads, 0), whole: whole.get(s.i) });
    const other = lines.some(r => lost.has(`${r.n}:${s.i}`) || drop.has(r) || unnamed.includes(r) || unlisted.includes(r) ? has(r.cells[s.i]) && text(r.cells[s.i]) !== '0' : false);
    if (!all.size && !problems.length) { if (s.kind === 'control' && !other) put(s, { reads: 0 }); else (other ? away : none).push(`“${s.head}”`); }
  }
  if (silent.length) notes.push(`${rowsText(silent.map(r => r.n))[0].toUpperCase() + rowsText(silent.map(r => r.n)).slice(1)} (${listed(silent.map(r => `“${text(r.cells[set.species]).slice(0, 60)}”`), 4)}) ${silent.length === 1 ? 'has' : 'have'} no reads in any sample, so there is nothing to store.`);
  if (none.length) notes.push(`Nothing is stored for ${listed(none, 5)}: no species has reads in ${none.length === 1 ? 'it' : 'them'}.`);
  if (away.length) notes.push(`Nothing is stored for ${listed(away, 5)}: only rows or numbers that are left out have reads in ${away.length === 1 ? 'it' : 'them'}.`);
  if (cut) notes.push(`${many(cut, 'marked number')} ${cut === 1 ? 'was' : 'were'} left out, as you said.`);
  if (blank) tidied.push(`${many(blank, 'empty cell')} read as “not found”.`);
  if (gaps.size) notes.push(`This sheet has no ${[...gaps].map(g => col(g).say).join(' and no ')}. We do not make one up, so these results wait for a second look.`);
  const out = set.samples.length - use.length; if (out) notes.push(`${many(out, 'column')} ${out === 1 ? 'is' : 'are'} left out: ${listed(set.samples.filter(s => off(s.kind)).map(s => `“${s.head}”`))}.`);

  const samplesOf = ns => { const a = [...new Set(ns.map(n => where[n - 1].sample))]; return `${a.length === 1 ? 'sample' : 'samples'} ${listed(a.map(x => `“${x}”`), 5)}`; };
  const joins = sh.genus < 0 ? 0 : fine.filter(f => { const r = lines.find(x => x.n === f.n); return text(sp(r)) !== text(r.cells[set.species]); }).length; if (joins) tidied.push(`Genus and species stand in two columns. We joined them in ${many(joins, 'row')}.`);
  const made = { covers: use.map(s => ({ sample: clean(s.sample), marker: set.marker })), cols: cols.length, gaps, where: samplesOf, name: n => { const w = where[n - 1]; return `${w.species} in sample “${w.sample}”, replicate ${w.replicate},`; }, rows: [{ n: 0, cells: cols.map(c => ({ kind: 'text', v: c.head })) }, ...rows] };
  const c = L.checkGrid(made, state, { today, replace, answers }), mineToo = c.problems, allAsks = [...asks, ...c.asks], all = [...problems, ...mineToo];
  const key = labKey(sh), headOf = i => { const x = sh.cols.find(c => c.i === i); return x ? headKey(x.head) : ''; }, memory = { id: key, name: 'Lab sheet', ...Object.fromEntries(ROLES.map(k => [k, headOf(set[k])])) };
  return { ...c, missing: [...absent.values()], totals, outs: set.samples.filter(s => off(s.kind)).map(s => s.head), lab: { species: twice.size, samples: use.length }, memory: JSON.stringify(state.labs[key]) === JSON.stringify(memory) ? null : memory, problems: all, grouped: [...L.groupProblems(problems).map(g => g.text), ...c.grouped], asks: !all.length && !c.good.length && c.same && !left && !c.gone.length ? [] : allAsks,
    bad: new Set(problems.map(p => p.row)).size + c.bad, human: human + c.human, left: left + c.left, notes: [...notes, ...c.notes.filter(n => !/^The column/.test(n))], tidied: [...tidied, ...c.tidied], onlyHuman: !all.length && !c.good.length && human > 0 && !c.same && !left && !asks.length,
    canReplace: c.canReplace && !problems.length, ok: c.ok && !all.length && allAsks.every(a => a.answer && a.answer !== 'stop') };
}
/** The rows of a sheet “Samples” to fill in with Excel. */
const samplesSheet = (set, state) => [['Column', 'Sample ID', 'Replicate', 'Site', 'Collection date', 'Control sample'], ...set.samples.map(s => [s.head, s.sample, s.replicate, s.site ? state.sites[s.site].name : '', s.date, { control: 'yes', water: 'no', positive: 'positive', out: 'leave out' }[s.kind] || ''])];
return { aside, TOTAL, shape, shares, marks, markersIn, begin, allWater, alike, missing, check, samplesSheet, nameOf, splitName, labKey };
});
