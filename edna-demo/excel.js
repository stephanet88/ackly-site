/* Reads and writes Excel files. No page code, no rules about eDNA (those are in logic.js). Needs SheetJS, passed in as X. */
(function (root, make) { if (typeof module === 'object') module.exports = make(require('./logic.js'), require('./lab.js'), require('./book.js')); else root.Excel = make(root.Logic, root.Lab, root.Book); })(typeof self !== 'undefined' ? self : this, function (Logic, Lab, Book) {
'use strict';
const MAX_BYTES = 10 * 1024 * 1024, MAX_OPEN = 80 * 1024 * 1024, MAX_ROWS = 20000;
const HELPERS = ['example', 'lists', 'how to fill this in', 'what to fix', 'about this file'];
const AGAIN = ' and upload again.';

// ---- is the file whole? ----
// Every part of an Excel file carries a checksum. We test all of them before the reader opens the file:
// a damaged file could otherwise give a wrong number, or keep the reader busy for ever.
const CRC = Array.from({ length: 256 }, (_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xEDB88320 ^ (n >>> 1) : n >>> 1; return n >>> 0; });
function crc32(u8) { let c = -1; for (let i = 0; i < u8.length; i++) c = CRC[(c ^ u8[i]) & 255] ^ (c >>> 8); return (c ^ -1) >>> 0; }
async function inflate(u8, limit, X, size0) {
  if (typeof DecompressionStream === 'undefined') { if (size0 > limit) throw new Error('too big'); return X.CFB.utils._inflateRaw(u8, size0); } // iPhones and Macs before Safari 16.4
  const reader = new Blob([u8]).stream().pipeThrough(new DecompressionStream('deflate-raw')).getReader();
  const parts = []; let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.length;
    if (size > limit) { reader.cancel().catch(() => {}); throw new Error('too big'); }
    parts.push(value);
  }
  const out = new Uint8Array(size); let at = 0;
  for (const p of parts) { out.set(p, at); at += p.length; }
  return out;
}
/** Every part by its name, unpacked, or an error when anything is broken. */
async function checkZip(u8, X) {
  const d = new DataView(u8.buffer, u8.byteOffset, u8.byteLength), names = new Map();
  let end = u8.length - 22;
  while (end >= 0 && d.getUint32(end, true) !== 0x06054b50) end--;
  if (end < 0) throw new Error('no end');
  const count = d.getUint16(end + 10, true); let at = d.getUint32(end + 16, true), total = 0;
  if (!count) throw new Error('no parts');
  for (let i = 0; i < count; i++) {
    if (d.getUint32(at, true) !== 0x02014b50) throw new Error('bad list');
    const flags = d.getUint16(at + 8, true), method = d.getUint16(at + 10, true), crc = d.getUint32(at + 16, true), packed = d.getUint32(at + 20, true),
      size = d.getUint32(at + 24, true), nl = d.getUint16(at + 28, true), xl = d.getUint16(at + 30, true), cl = d.getUint16(at + 32, true), local = d.getUint32(at + 42, true);
    const name = u8.subarray(at + 46, at + 46 + nl);
    if (d.getUint32(local, true) !== 0x04034b50 || d.getUint16(local + 6, true) !== flags || d.getUint16(local + 8, true) !== method || d.getUint16(local + 26, true) !== nl) throw new Error('bad part');
    if (!(flags & 8) && (d.getUint32(local + 14, true) !== crc || d.getUint32(local + 18, true) !== packed || d.getUint32(local + 22, true) !== size)) throw new Error('bad part');
    for (let k = 0; k < nl; k++) if (u8[local + 30 + k] !== name[k]) throw new Error('bad name');
    if (flags & 1) throw new Error('locked part');
    const from = local + 30 + nl + d.getUint16(local + 28, true), raw = u8.subarray(from, from + packed);
    if (raw.length !== packed || (method !== 0 && method !== 8)) throw new Error('bad part');
    const open = method ? await inflate(raw, MAX_OPEN - total, X, size) : raw;
    total += open.length;
    if (open.length !== size || crc32(open) !== crc) throw new Error('bad checksum');
    names.set(new TextDecoder().decode(name), open);
    at += 46 + nl + xl + cl;
  }
  return names;
}

// ---- reading ----
function cellOf(X, c, shift) {
  if (!c || c.t === 'z' || c.v == null || c.v === '') return c && c.f ? { kind: 'text', v: '', formula: true, ...(c.t === 'z' && !/^\w+\([^,!]*:[^,!]*\)$/.test(c.f) ? { lost: true } : {}) } : null; // lost: a formula without any stored result. A sum over a row or a column of the same sheet does not count: labs put it beside the numbers, and we never read it
  const out = { v: c.v, kind: 'text' };
  if (c.f) out.formula = true;
  if (c.t === 'n') {
    const date = c.z && c.z !== 'General' && X.SSF.is_date(c.z);
    out.kind = date ? 'date' : 'number';
    if (date) out.v += shift;
    else if (/%/.test(c.z || '')) out.percent = true;
  } else if (c.t === 'b') out.kind = 'yesno';
  else if (c.t === 'e') out.kind = 'error';
  else out.v = String(c.v);
  return out;
}
const tidy = s => String(s).trim().toLowerCase();
/** How do the cells look: struck through, filled with a color, letters in a color? The Excel library does not tell all of it, so we look in the parts of the file.
    Gives a function: cell address → { struck, fill, ink } or undefined. Black, white and “automatic” are no colors. */
function looksOf(parts, sheet) {
  const text = n => parts.has(n) ? new TextDecoder().decode(parts.get(n)) : '', on = /<(?:\w+:)?strike(?:\s*\/?>|\s+val="(?:1|true|on)")/, none = () => undefined;
  const book = text('xl/workbook.xml'), attr = (s, n) => (s.match(new RegExp(`\\s${n}="([^"]*)"`)) || [])[1], plain = s => s.replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(+n)).replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)));
  const tag = [...book.matchAll(/<(?:\w+:)?sheet\s[^>]*>/g)].map(m => m[0]).find(t => plain(attr(t, 'name') || '') === sheet), rid = tag && (tag.match(/\s(?:\w+:)?id="([^"]*)"/) || [])[1];
  const rel = [...text('xl/_rels/workbook.xml.rels').matchAll(/<(?:\w+:)?Relationship\s[^>]*>/g)].map(m => m[0]).find(t => attr(t, 'Id') === rid); if (!rel) return none;
  const target = attr(rel, 'Target'), body = text(target.startsWith('/') ? target.slice(1) : 'xl/' + target), styles = text('xl/styles.xml'), strings = text('xl/sharedStrings.xml');
  const block = (s, n) => (s.match(new RegExp(`<(?:\\w+:)?${n}[\\s>][\\s\\S]*?</(?:\\w+:)?${n}>`)) || [''])[0], each = (s, n) => [...s.matchAll(new RegExp(`<(?:\\w+:)?${n}(?:\\s*/>|(?:\\s[^>]*)?>[\\s\\S]*?</(?:\\w+:)?${n}>)`, 'g'))].map(m => m[0]);
  const color = (s, n, dull) => { const t = (s.match(new RegExp(`<(?:\\w+:)?${n}\\s[^>]*>`)) || [])[0]; if (!t || attr(t, 'auto') === '1') return undefined; const rgb = attr(t, 'rgb'), theme = attr(t, 'theme'), index = attr(t, 'indexed'), tint = +(attr(t, 'tint') || 0); return rgb ? (dull.rgb === rgb.slice(-6).toUpperCase() ? undefined : `rgb="FF${rgb.slice(-6).toUpperCase()}"`) : theme ? (dull.theme.includes(theme) && !tint ? undefined : `theme="${theme}"${tint ? ` tint="${tint}"` : ''}`) : index && !dull.index.includes(+index) ? `indexed="${index}"` : undefined; };
  const fonts = each(block(styles, 'fonts'), 'font').map(f => ({ struck: on.test(f), ink: color(f, 'color', { rgb: '000000', theme: ['0', '1'], index: [0, 8, 64, 32767] }) })), fills = each(block(styles, 'fills'), 'fill').map(f => /patternType="solid"/.test(f) ? color(f, 'fgColor', { rgb: 'FFFFFF', theme: ['0'], index: [1, 9, 64, 65] }) : undefined);
  const looks = [...block(styles, 'cellXfs').matchAll(/<(?:\w+:)?xf\s[^>]*>/g)].map(m => { const f = fonts[+attr(m[0], 'fontId')] || {}, fill = fills[+attr(m[0], 'fillId')]; return f.struck || f.ink || fill ? { struck: f.struck || undefined, ink: f.ink, fill } : undefined; });
  if (!looks.some(Boolean) && ![body, strings].some(t => on.test(t))) return none;
  const shared = each(strings, 'si').map(t => on.test(t)), hit = new Map();
  for (const m of body.matchAll(/<(?:\w+:)?c\s([^>]*?)(?:\/>|>([\s\S]*?)<\/(?:\w+:)?c>)/g)) { const a = ' ' + m[1], inner = m[2] || '', look = looks[+attr(a, 's')], struck = !!inner && (on.test(inner) || (attr(a, 't') === 's' && shared[+(inner.match(/<(?:\w+:)?v>(\d+)</) || [])[1]])); if (look || struck) hit.set(attr(a, 'r'), struck ? { ...look, struck: true } : look); }
  return at => hit.get(at);
}
/** The words of a comment, without the notice Excel puts in front of a newer kind of comment. */
const remark = c => (c || []).map(x => String(x.t || '').replace(/^\[Threaded comment\][\s\S]*?Comment:\s*/, '').replace(x.a ? new RegExp('^' + String(x.a).replace(/[^\w ]/g, '.') + ':\\s*') : /^$/, '').trim()).filter(Boolean).join(' / ');
function gridOf(X, ws, shift, lookAt = () => undefined) {
  if (!ws || !ws['!ref']) return { rows: [], cols: 0 };
  const range = X.utils.decode_range(ws['!ref']), rows = [], looks = new Map();
  for (const [k, c] of Object.entries(ws)) {
    if (k[0] === '!') continue;
    const { r, c: col } = X.utils.decode_cell(k), cell = cellOf(X, c, shift), words = remark(c.c), line = () => rows[r] = rows[r] || { n: r + 1, cells: [] };
    if (words) { line().comment = [line().comment, words].filter(Boolean).join(' / '); (line().said = line().said || []).push({ i: col, text: words }); }
    if (!cell || (cell.kind === 'text' && !cell.formula && !Logic.clean(cell.v))) continue;
    line().cells[col] = cell; const look = lookAt(k); if (look) { looks.set(k, look); Object.assign(cell, look); if (look.struck) line().struck = true; }
  }
  (ws['!rows'] || []).forEach((x, i) => { if (rows[i] && x && (x.hidden || x.hpt === 0)) rows[i].hidden = true; });
  const last = rows.length, merged = new Set();
  for (const m of ws['!merges'] || []) for (let r = m.s.r; r <= Math.min(m.e.r, last); r++) for (let c = m.s.c; c <= Math.min(m.e.c, range.e.c); c++) if (r !== m.s.r || c !== m.s.c) merged.add(`${r + 1}:${c}`);
  return { rows: rows.filter(r => r && (r.cells.length || r.comment)), cols: range.e.c + 1, ...(merged.size ? { merged } : {}), ...(ws['!autofilter'] ? { filter: true } : {}), ...(looks.size ? { looks } : {}) };
}
const no = text => ({ problem: { row: null, code: 'file', text } });
const KIND = [[/^%PDF/, 'a PDF'], [/^\{\\rtf/, 'a text document'], [/^\x89PNG|^\xff\xd8\xff|^GIF8/, 'a picture']];

/** bytes in, { grid, sheet, book, notes } or { problem } out. For a sheet with one column for each sample also { lab }. pick: the name of the sheet to read, when a book has several of those. */
async function readBook(X, u8, name = '', state = null, pick = null) {
  if (!u8.length) return no('This file is empty (0 bytes). Save it in Excel once more' + AGAIN);
  if (u8.length > MAX_BYTES) return no('This file is larger than 10 MB. Split it into smaller files' + AGAIN);
  const start = String.fromCharCode(...u8.subarray(0, 8));
  if (start.startsWith('\xD0\xCF\x11\xE0')) {
    const text = new TextDecoder('utf-16le').decode(u8.subarray(0, u8.length & ~1));
    return no(text.includes('EncryptedPackage') || /\.xlsx$/i.test(name)
      ? 'This file is locked with a password. Open it in Excel, choose File, Info, Protect Workbook, take the password off' + AGAIN
      : 'This is an old type of Excel file (.xls). Open it in Excel, choose Save As, pick “Excel Workbook (.xlsx)”' + AGAIN);
  }
  if (!start.startsWith('PK')) {
    const kind = KIND.find(([r]) => r.test(start));
    const words = !kind && u8.subarray(0, 4000).every(b => b > 31 || b === 9 || b === 10 || b === 13);
    if (!kind && !words && /\.xls[xm]$/i.test(name)) return no('This file is damaged and cannot be opened. Go back to your own copy, save it once more' + AGAIN);
    if (words && /\.xls[xm]?$/i.test(name)) return no('This is a plain text file (CSV) whose name ends like an Excel file. Change the end of its name to .csv, open it in Excel, choose Save As, pick “Excel Workbook (.xlsx)”' + AGAIN);
    return no(`This file is ${kind ? kind[1] : words || /\.(csv|tsv|txt)$/i.test(name) ? 'a plain text file' : 'not an Excel file'}. Open your results in Excel, choose Save As, pick “Excel Workbook (.xlsx)”` + AGAIN);
  }
  let book, parts;
  try {
    parts = await checkZip(u8, X);
    const has = start => [...parts.keys()].some(p => p.startsWith(start));
    if (!parts.has('xl/workbook.xml')) return no((has('word/') ? 'This is a Word document' : has('ppt/') ? 'This is a PowerPoint file' : 'This is not an Excel file') + '. Choose the Excel file (.xlsx) with your results' + AGAIN);
    book = X.read(u8, { type: 'array', cellNF: true, cellFormula: true, cellHTML: false, cellText: false, cellStyles: true });
  } catch (e) {
    return no('This file is damaged and cannot be opened. Go back to your own copy, save it once more' + AGAIN);
  }
  const shift = book.Workbook && book.Workbook.WBProps && book.Workbook.WBProps.date1904 ? 1462 : 0;
  const named = book.SheetNames.find(n => tidy(n) === 'results');
  if (named && book.SheetNames.length === 3 && ['samples', 'about this file'].every(w => book.SheetNames.some(n => tidy(n) === w))) return no('This file was made here, under “Download and share”, to be read or sent to somebody. It cannot be added as new results. To correct a result, open it under “All results”. To move everything to another computer, use the backup under Settings. To add new results, choose the file your lab sent' + AGAIN);
  const all = book.SheetNames.map(n => ({ name: n, grid: gridOf(X, book.Sheets[n], shift) })).filter(s => s.grid.rows.length);
  const mine = all.filter(s => !(named && HELPERS.includes(tidy(s.name))));
  // rows typed on the sheet “Example” of our template
  const example = named && all.find(s => tidy(s.name) === 'example'), strayed = example && Logic.findHeader(example.grid, state).hits >= 3 ? example.grid.rows.filter(r => r.n > Logic.findHeader(example.grid, state).n && r.cells.some(c => c && Logic.clean(c.v) !== '') && !/^example/i.test(Logic.clean((r.cells.find(Boolean) || { v: '' }).v))).map(r => r.n) : [];
  const onExample = strayed.length ? `${Logic.many(strayed.length, 'row')} of yours ${strayed.length === 1 ? 'is' : 'are'} on the sheet “${example.name}” (${Logic.rowsText(strayed)}). We only read the sheet “${named}”. ` : '';
  if (onExample && !(all.find(s => s.name === named) || { grid: { rows: [] } }).grid.rows.some(r => r.n > 1)) return no(`${onExample}Move ${strayed.length === 1 ? 'it' : 'them'} there` + AGAIN);
  if (!mine.length) return no('This file has no rows. Fill in the sheet “Results”' + AGAIN);
  // the lab's whole workbook: reads on one or more sheets, and one line for each sample on another
  const whole = state && Book.recognize(mine, state, n => ((book.Sheets[n] || {})['!cols'] || []).flatMap((c, i) => c && c.hidden ? [i] : []));
  if (whole && whole.problem) return whole;
  if (whole) {
    for (const s of [...whole.results, whole.samples].filter(Boolean)) { // struck through, colored, with a comment
      const look = looksOf(parts, s.name), grid = gridOf(X, book.Sheets[s.name], shift, look); if (!grid.looks && !grid.rows.some(r => r.struck || r.comment)) continue;
      if (s !== whole.samples) { s.looks = grid; continue; }
      const mine = [...whole.lines.values()], at = new Map(grid.rows.map(r => [r.n, r])), odd = Logic.oddLooks(mine.map(r => ({ n: r.n, r, marks: Logic.colorsOf(at.get(r.n).cells) }))).few;
      for (const r of mine) { r.struck = !!at.get(r.n).struck; r.colored = odd.some(x => x.r === r); }
    }
    return { whole, book, sheet: '', grid: null, notes: onExample ? [onExample] : [] };
  }
  // the lab's own sheet, unless a sheet of the usual kind is there too
  if (state) {
    const away = n => ((book.Sheets[n] || {})['!cols'] || []).flatMap((c, i) => c && c.hidden ? [i] : []), seen = mine.map(s => ({ ...s, shape: Lab.shape(s.grid, state, away(s.name)) })).filter(s => s.shape).map(s => ({ ...s, shares: s.shape.side ? null : Lab.shares(s.grid, s.shape, s.name) })), twins = seen.filter(s => s.shape.side), labs = seen.some(s => !s.shares && !s.shape.side) ? seen.filter(s => !s.shares && !s.shape.side) : seen, shared = labs.some(s => s.shares) ? [] : seen.filter(s => s.shares);
    const aside = mine.find(s => !labs.some(l => l.name === s.name) && /^(samples?|sample (list|sheet|info|data)|metadata)$/.test(tidy(s.name)) && /sample|column/i.test(JSON.stringify((Logic.findHeader(s.grid, null).row || { cells: [] }).cells)));
    if (labs.length && !mine.some(s => s !== aside && !labs.some(l => l.name === s.name) && Logic.findHeader(s.grid, state).hits >= 3)) {
      const l = labs.find(s => s.name === pick) || labs[0]; if (l.shape.side) return no(`Two tables side by side on the sheet “${l.name}”: column ${Logic.colLetter(l.shape.side.i)}${l.shape.side.head ? `, “${l.shape.side.head}”,` : ''} has species names again, with numbers after it. Put each one on its own sheet` + AGAIN); if (l.shares) return no(`This sheet has shares or percentages and not reads: ${l.shares}. We need the number of reads, which are counts, for each species and sample. Ask the lab for the table with the reads` + AGAIN);
      const grid = gridOf(X, book.Sheets[l.name], shift, looksOf(parts, l.name)), rest = mine.filter(s => s.name !== l.name && s !== aside && !seen.some(x => x.name === s.name));
      if (((book.Workbook && book.Workbook.Sheets || [])[book.SheetNames.indexOf(l.name)] || {}).Hidden) grid.sheetHidden = true;
      return { grid, sheet: l.name, book, notes: [...(rest.length ? [`Not read: ${rest.length === 1 ? 'the sheet' : 'the sheets'} ${Logic.listed(rest.map(s => `“${s.name}”`))}.`] : []), ...(labs === seen ? [] : twins).map(s => `Not read: the sheet “${s.name}”, because it has two tables side by side. Put each one on its own sheet.`), ...shared.map(s => `Not read: the sheet “${s.name}”, because it has shares or percentages and not reads (${s.shares}).`)], lab: { grid, sheet: l.name, shape: l.shape, sheets: labs.map(s => s.name), samples: aside ? aside.grid : null } };
    }
  }
  const like = mine.filter(s => Logic.findHeader(s.grid, state).hits >= 3), use = like.length ? like : mine.slice(0, 1);
  if (use.length > 1) return no(`This file has results on ${use.length} sheets: ${use.map(s => `“${s.name}”`).join(' and ')}. Put all rows on one sheet, or make one file for each,` + AGAIN);
  if (use[0].grid.rows.length > MAX_ROWS) return no('This file has more than 20,000 rows. Split it into smaller files' + AGAIN);
  const left = mine.filter(s => s !== use[0]), ws = book.Sheets[use[0].name], grid = gridOf(X, ws, shift, looksOf(parts, use[0].name)), notes = left.length ? [`Only the sheet “${use[0].name}” was read. Not read: ${left.map(s => `“${s.name}”`).join(', ')}.`] : [];
  if (((book.Workbook && book.Workbook.Sheets || [])[book.SheetNames.indexOf(use[0].name)] || {}).Hidden) { grid.sheetHidden = true; grid.rows.forEach(r => { r.hidden = true; }); }
  if (onExample) notes.push(`${onExample}If they belong to this file, move them there and upload it again.`);
  const head = Logic.findHeader(grid, state), cells = head.row ? head.row.cells : [], quoted = i => `“${Logic.clean(cells[i].v)}”`, away = (ws['!cols'] || []).flatMap((c, i) => c && c.hidden && cells[i] ? [quoted(i)] : []);
  if (away.length) notes.push(`${away.length === 1 ? `The column ${away[0]} is` : `The columns ${Logic.listed(away)} are`} hidden in Excel. We read ${away.length === 1 ? 'it' : 'them'} all the same.`);
  if (head.row && head.row.comment) notes.push(`There is a comment on the headings: “${head.row.comment.slice(0, 200)}”.`);
  return { grid, sheet: use[0].name, book, notes };
}

// ---- writing ----
const xml = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
/** SheetJS writes plain sheets. This adds what it leaves out: bold headings, a fixed first row and drop down lists. */
function finish(X, bytes, extras) {
  const zip = X.CFB.read(new Uint8Array(bytes), { type: 'array' });
  const part = end => zip.FileIndex[zip.FullPaths.findIndex(p => p.endsWith(end))];
  const edit = (end, fn) => { const f = part(end); f.content = new TextEncoder().encode(fn(new TextDecoder().decode(new Uint8Array(f.content)))); f.size = f.content.length; };
  let bold = 0;
  edit('/docProps/app.xml', s => s.replace(/<Application>[^<]*<\/Application>/, '<Application>eDNA results demo</Application>'));
  edit('/xl/styles.xml', s => {
    const fonts = +s.match(/<fonts count="(\d+)"/)[1], fills = +s.match(/<fills count="(\d+)"/)[1]; bold = +s.match(/<cellXfs count="(\d+)"/)[1];
    return s.replace(/<fonts count="\d+">/, `<fonts count="${fonts + 1}">`).replace('</fonts>', '<font><b/><sz val="12"/><color rgb="FF17384A"/><name val="Calibri"/><family val="2"/></font></fonts>')
      .replace(/<fills count="\d+">/, `<fills count="${fills + 1}">`).replace('</fills>', '<fill><patternFill patternType="solid"><fgColor rgb="FFE3EEF1"/><bgColor indexed="64"/></patternFill></fill></fills>')
      .replace(/<cellXfs count="\d+">/, `<cellXfs count="${bold + 1}">`).replace('</cellXfs>', `<xf numFmtId="0" fontId="${fonts}" fillId="${fills}" borderId="0" xfId="0" applyFont="1" applyFill="1"/></cellXfs>`);
  });
  extras.forEach((e, i) => { // what was struck through or colored stays so, or nobody would ask about it the next time
    if (!e || !e.looks || !(e.looks.size || e.struck.size)) return;
    const looks = new Map(); let next = 0;
    edit('/xl/styles.xml', s => { next = +s.match(/<cellXfs count="(\d+)"/)[1]; return s; });
    edit(`/xl/worksheets/sheet${i + 1}.xml`, s => s.replace(/<c r="([A-Z]+)(\d+)"(?: s="(\d+)")?/g, (was, c, n, k = '0') => { const look = e.looks.get(c + n) || (e.struck.has(+n) ? { struck: true } : null); if (!look) return was; const id = [k, look.struck ? 1 : 0, look.ink || '', look.fill || ''].join('|'); if (!looks.has(id)) looks.set(id, next + looks.size); return `<c r="${c}${n}" s="${looks.get(id)}"`; }));
    edit('/xl/styles.xml', s => { const fonts = +s.match(/<fonts count="(\d+)"/)[1], fills = +s.match(/<fills count="(\d+)"/)[1], all = [...s.match(/<cellXfs[^>]*>(.*?)<\/cellXfs>/s)[1].matchAll(/<xf [^>]*?(?:\/>|>.*?<\/xf>)/gs)].map(m => m[0]), ids = [...looks.keys()].map(k => k.split('|'));
      return s.replace(/<fonts count="\d+">/, `<fonts count="${fonts + ids.length}">`).replace('</fonts>', ids.map(([, struck, ink]) => `<font>${struck === '1' ? '<strike/>' : ''}<sz val="12"/>${ink ? `<color ${ink}/>` : ''}<name val="Calibri"/><family val="2"/></font>`).join('') + '</fonts>')
        .replace(/<fills count="\d+">/, `<fills count="${fills + ids.length}">`).replace('</fills>', ids.map(([, , , fill]) => `<fill><patternFill patternType="${fill ? 'solid' : 'none'}">${fill ? `<fgColor ${fill}/><bgColor indexed="64"/>` : ''}</patternFill></fill>`).join('') + '</fills>')
        .replace(/<cellXfs count="\d+">/, `<cellXfs count="${next + ids.length}">`).replace('</cellXfs>', ids.map(([k], j) => all[+k].replace(/fontId="\d+"/, `fontId="${fonts + j}" applyFont="1"`).replace(/fillId="\d+"/, `fillId="${fills + j}" applyFill="1"`)).join('') + '</cellXfs>'); });
  });
  extras.forEach((e, i) => edit(`/xl/worksheets/sheet${i + 1}.xml`, s => {
    if (!e) return s;
    if (e.plain) return s;
    s = s.replace(/<row r="1"[^>]*>.*?<\/row>/s, row => row.replace(/<c r="([A-Z]+1)"(?: s="\d+")?/g, `<c r="$1" s="${bold}"`));
    s = s.replace(/<sheetView [^>]*?\/>/, '<sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView>');
    if (e.lists && e.lists.length) s = s.replace('</sheetData>', `</sheetData><dataValidations count="${e.lists.length}">` + e.lists.map(l =>
      `<dataValidation type="list" allowBlank="1" showInputMessage="1" showErrorMessage="1" errorTitle="Not in the list" error="${xml(l.error)}" sqref="${l.where}"><formula1>${xml(l.from)}</formula1></dataValidation>`).join('') + '</dataValidations>');
    return s;
  }));
  return new Uint8Array(X.CFB.write(zip, { fileType: 'zip', type: 'array', compression: true }));
}
const serial = iso => Date.parse(iso + 'T00:00:00Z') / 864e5 + 25569;
const isDate = v => typeof v === 'string' && /^\d{4}-\d\d-\d\d$/.test(v);
function sheetOf(X, table) {
  const ws = X.utils.aoa_to_sheet(table.map(r => r.map(v => v === undefined ? null : v)));
  for (const k of Object.keys(ws)) if (k[0] !== '!' && ws[k].t === 's' && isDate(ws[k].v)) ws[k] = { t: 'n', v: serial(ws[k].v), z: 'm/d/yyyy' };
  ws['!cols'] = (table[0] || []).map((_, c) => ({ wch: Math.min(60, Math.max(10, ...table.slice(0, 200).map(r => String(r[c] ?? '').length + 2))) }));
  return ws;
}
/** sheets: [{ name, rows, lists, plain }] */
function writeBook(X, sheets) {
  const book = X.utils.book_new();
  for (const s of sheets) X.utils.book_append_sheet(book, sheetOf(X, s.rows), s.name);
  return finish(X, X.write(book, { type: 'array', bookType: 'xlsx', compression: true }), sheets.map(s => s.plain ? null : s));
}
function template(X, state) {
  const cols = Logic.columns(state), sites = Logic.sorted(state.sites), species = Logic.sorted(state.species), first = sites[0], letter = i => X.utils.encode_col(i);
  const lists = { site: sites.map(s => s.name), marker: Logic.MARKERS, species: species.map(s => s.name), control: ['no', 'yes'] }, ids = Object.keys(lists);
  const longest = Math.max(...ids.map(k => lists[k].length));
  const listRows = [['Sites', 'Markers', 'Species', 'Control sample', 'Common name of the species'], ...Array.from({ length: longest }, (_, i) => [...ids.map(k => lists[k][i]), species[i] && species[i].common])];
  const drops = cols.map((c, i) => ids.includes(c.id) && { where: `${letter(i)}2:${letter(i)}2000`, from: `Lists!$${letter(ids.indexOf(c.id))}$2:$${letter(ids.indexOf(c.id))}$${lists[c.id].length + 1}`, error: `Choose the ${c.say} from the list.` }).filter(Boolean);
  const eg = { sample: 'EXAMPLE-01', site: first && first.name, date: '2026-09-15', lat: first && first.lat, lon: first && first.lon, marker: Logic.MARKERS[0], match: 99.4, coverage: 98, control: 'no' };
  const row = (name, reads, rep, more) => cols.map(c => ({ ...eg, species: name, reads, replicate: rep, ...more })[c.id] ?? null);
  const some = species.filter(s => s.group === 'Fish');
  const usual = ['Anguilla rostrata', 'Fundulus heteroclitus'].map(n => species.find(s => s.name === n)).filter(Boolean), names = [0, 1].map(i => (usual[i] || some[i] || species[i] || {}).name);
  return writeBook(X, [
    { name: 'Results', rows: [cols.map(c => c.head)], lists: drops },
    { name: 'Example', rows: [cols.map(c => c.head), row(names[0], 8420, 1), row(names[0], 7910, 2), row(names[1], 3105, 1), row(names[1], 2874, 2)] },
    { name: 'Lists', rows: listRows },
    { name: 'How to fill this in', rows: [['Column', 'What goes in it'], ...cols.map(c => [c.head, c.help]), ['', ''], ['', 'One row is one species in one replicate of one sample.'], ['', 'Fill in the sheet “Results”. The other sheets are only help and are not read.'], ['', 'ILLUSTRATIVE SAMPLE DATA. The example rows are invented.']] }
  ]);
}
const looksIn = grid => ({ looks: grid.looks || new Map(), struck: new Set(grid.rows.filter(r => r.struck && !r.cells.some(c => c && c.struck)).map(r => r.n)) });
/** Their own file, with one more column that says what to fix, and a list of everything on a second sheet. */
function marked(X, read, problems) {
  const { book, sheet } = read, ws = { ...book.Sheets[sheet] }, range = X.utils.decode_range(ws['!ref']), head = Logic.findHeader(read.grid, null).n;
  const col = Array.from({ length: range.e.c + 1 }, (_, c) => c).find(c => { const x = ws[X.utils.encode_cell({ r: head - 1, c })]; return x && tidy(x.v) === 'what to fix'; }) ?? range.e.c + 1;
  const put = (n, v) => { ws[X.utils.encode_cell({ r: n - 1, c: col })] = { t: 's', v }; };
  for (let r = head; r <= range.e.r; r++) delete ws[X.utils.encode_cell({ r, c: col })];
  put(head, 'What to fix');
  const by = new Map();
  for (const p of problems) if (p.row) by.set(p.row, [...(by.get(p.row) || []), p.text]);
  for (const [n, t] of by) put(n, t.join(' '));
  ws['!ref'] = X.utils.encode_range({ s: range.s, e: { r: range.e.r, c: Math.max(range.e.c, col) } });
  ws['!cols'] = [...(ws['!cols'] || [])]; for (let c = 0; c < col; c++) ws['!cols'][c] = ws['!cols'][c] || { wch: 16 }; ws['!cols'][col] = { wch: 90 };
  const out = X.utils.book_new();
  X.utils.book_append_sheet(out, ws, sheet);
  const list = tidy(sheet) === 'what to fix' ? 'All fixes' : 'What to fix';
  X.utils.book_append_sheet(out, sheetOf(X, [['Row', 'What to fix'], ...problems.map(p => [p.row || 'Whole file', p.text])]), list);
  for (const n of book.SheetNames) if (n !== sheet && tidy(n) !== 'what to fix' && book.Sheets[n]['!ref']) X.utils.book_append_sheet(out, book.Sheets[n], n);
  return finish(X, X.write(out, { type: 'array', bookType: 'xlsx', compression: true }), [{ plain: head !== 1, ...looksIn(read.grid) }, {}]);
}
/** The lab's own file with one more sheet “Samples” to fill in: one line for each column. */
function withSamples(X, read, rows) {
  const out = X.utils.book_new(), { book, sheet } = read; X.utils.book_append_sheet(out, book.Sheets[sheet], sheet); X.utils.book_append_sheet(out, sheetOf(X, rows), 'Samples');
  return finish(X, X.write(out, { type: 'array', bookType: 'xlsx', compression: true }), [{ plain: true, ...looksIn(read.grid) }, {}]);
}
return { withSamples, readBook, writeBook, template, marked, checkZip, gridOf };
});
