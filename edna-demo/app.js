/* The pages. Text always goes in as text, never as markup. Rules live in logic.js, Excel in excel.js, drawings in charts.js. */
'use strict';
const R = window.Logic, Lab = window.Lab, Book = window.Book, D = window.DATA, X = window.XLSX, $ = id => document.getElementById(id);
const { many, num, dateText } = R;
let S = null, role = 'admin', rev = 0, db = null, kept = true;
const ui = { up: null, ticked: new Set(), limit: 60, looks: 120, map: null, form: {}, moreProblems: false, done: {} };
const can = a => R.can(role, a);
const now = () => new Date().toISOString();
const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const who = () => ({ role, at: now() });

// ---------- small helpers ----------
function h(tag, props, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (v == null || v === false) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (['checked', 'open', 'selected'].includes(k)) el[k] = v;
    else el.setAttribute(k === 'cls' ? 'class' : k, v === true ? '' : v);
  }
  el.append(...kids.flat(9).filter(x => x != null && x !== false));
  if (props && props.value != null && tag !== 'button' && tag !== 'option') el.value = props.value;
  return el;
}
const btn = (id, text, onclick, cls = 'second', more = {}) => h('button', { type: 'button', id, cls, onclick, ...more }, text);
const link = (href, text, cls) => h('a', { href, cls }, text);
const out = (href, text) => h('a', { href, target: '_blank', rel: 'noopener noreferrer' }, text, h('span', { cls: 'sr' }, ' (opens a new tab)'));
function field(id, label, input, help) { const hid = help && id + '-help'; if (hid) input.setAttribute('aria-describedby', hid); input.id = id; return h('div', { cls: 'field' }, h('label', { for: id }, label), input, help && h('p', { id: hid, cls: 'help' }, help)); }
const select = (options, value, onchange) => h('select', { onchange }, options.map(([v, t]) => h('option', { value: v, selected: v === value }, t)));
const title = (text, ...rest) => h('div', { cls: 'title' }, h('h1', { tabindex: '-1' }, text), rest);
/** A real table on wide screens, one card for each row on small ones. */
function table(caption, heads, rows, cls = '') {
  return h('table', { cls: 'grid ' + cls, role: 'table' }, h('caption', { cls: 'sr' }, caption),
    h('thead', { role: 'rowgroup' }, h('tr', { role: 'row' }, heads.map(t => h('th', { scope: 'col', role: 'columnheader' }, t)))),
    h('tbody', { role: 'rowgroup' }, rows.map(r => h('tr', { role: 'row', ...(r.attrs || {}) }, (r.cells || r).map((c, i) => h('td', { role: 'cell', 'data-l': heads[i] }, h('div', {}, c)))))));
}
function save(name, data, type) {
  const a = h('a', { href: URL.createObjectURL(data instanceof Blob ? data : new Blob([data], { type })), download: name });
  document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 20000);
}
const XLSX_TYPE = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
const fileName = s => 'sample-data-' + R.clean(s).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 50);
let toastTimer;
function say(text, action) {
  clearTimeout(toastTimer);
  document.body.classList.add('told'); $('toast').replaceChildren(h('p', {}, text), ...(action ? [btn('toast-act', action[0], action[1], 'light')] : []), btn('toast-x', 'Close', hush, 'light'));
  toastTimer = setTimeout(hush, action ? 25000 : 8000); // after that, Undo is still in the history
}
const hush = () => { document.body.classList.remove('told'); $('toast').replaceChildren(); };
/** Asks before something is taken away. Gives true or false. */
function ask(heading, text, yes, cls = 'danger') {
  const d = $('ask');
  return new Promise(done => {
    d.className = '';
    d.replaceChildren(h('h2', { id: 'ask-title' }, heading), ...[text].flat().map(t => h('p', {}, t)), h('div', { cls: 'row' }, btn('ask-yes', yes, () => d.close('yes'), cls), btn('ask-no', 'Cancel', () => d.close('no'))));
    d.returnValue = 'no'; d.onclose = () => done(d.returnValue === 'yes'); d.showModal(); $('ask-no').focus();
  });
}
const speciesText = id => { const s = S.species[id]; return s ? h('span', {}, h('b', {}, s.common), ' ', s.rank ? null : h('i', {}, s.name)) : h('b', {}, 'Nothing found'); };
/** The name of one result: also when the lab gave two names, or when a bottle had no result. */
const rowText = r => R.isOpen(r) || (!r.species && r.control === 'no') ? h('b', {}, commonOf(r).replace(/^./, c => c.toUpperCase())) : speciesText(r.species);
const commonOf = r => R.rowName(S, r), show = v => v == null ? 'none' : num(v);
const STATUS_CLASS = { ok: 'good', kept: 'good', wait: 'look', out: 'off', control: 'look', clean: 'good', none: 'off' };
const SEND = 'To send it to somebody, attach the saved picture to your email.';
/** Shows the new page. The box a person types in is never taken away and built again: everything around it is. */
function fill(main, kids) {
  const act = document.activeElement, box = act && act.id && main.contains(act) && act.matches('input:not([type=checkbox]):not([type=radio]):not([type=file]), select, textarea') ? act : null;
  const halves = [...main.querySelectorAll('input[type=date]')].filter(i => i !== box && halfDay(i)).map(i => i.closest('.field'));
  (function put(parent, kids) {
    const old = box && [...parent.childNodes].find(n => n.contains(box)), now = old && kids.find(k => k.nodeType === 1 && (k.id === box.id || k.querySelector('#' + CSS.escape(box.id))));
    if (!old || !now) return parent.replaceChildren(...kids);
    const i = kids.indexOf(now), inner = [...now.childNodes];
    while (old.previousSibling) old.previousSibling.remove(); while (old.nextSibling) old.nextSibling.remove();
    old.before(...kids.slice(0, i)); old.after(...kids.slice(i + 1));
    if (old !== box && !old.classList.contains('field')) put(old, inner);
  })(main, kids);
  for (const f of halves) { const i = $(f.querySelector('input').id); if (i && !i.value) i.closest('.field').replaceWith(f); } // half a date in another box stays there too, with its message
}
const halfDay = i => i.validity.badInput || (i.value !== '' && !isDay(i.value));
const clearDays = () => { for (const i of document.querySelectorAll('main input[type=date]')) i.value = ''; };

// ---------- keeping the data in this browser ----------
const tx = (mode, fn) => new Promise((ok, no) => { const t = db.transaction('kv', mode), s = t.objectStore('kv'); let r; fn(s, v => { r = v; }); t.oncomplete = () => ok(r); t.onerror = t.onabort = () => no(t.error || new Error('not kept')); });
const readStored = () => tx('readonly', (s, set) => { s.get('all').onsuccess = e => set(e.target.result); });
async function openStore() {
  try {
    db = await new Promise((ok, no) => { const q = indexedDB.open('edna-demo', 1); q.onupgradeneeded = () => q.result.createObjectStore('kv'); q.onsuccess = () => ok(q.result); q.onerror = q.onblocked = () => no(q.error); });
    return await readStored();
  } catch (e) { db = null; kept = false; }
}
/** Writes only when nobody else (another tab) wrote since we read. */
async function writeStored(next) {
  if (!db) return true;
  return tx('readwrite', (s, set) => { s.get('all').onsuccess = e => { const old = e.target.result; if (old && old.rev !== rev) return set(false); s.put({ rev: rev + 1, state: next }, 'all'); set(true); }; });
}
async function refresh() { if (!db || !S) return false; const o = await readStored(); if (!o || o.rev === rev) return false; S = R.withRules(o.state); rev = o.rev; return true; }
let busy = null;
/** Every change goes through here. make(state) gives the next state. A second click while the first is being kept is the same change, not one more. */
function change(make, done, { undo = true } = {}) {
  return busy = busy || (async () => {
    let next;
    try { next = make(S); } catch (e) { say(e.message); return false; }
    try { if (!await writeStored(next)) { await refresh(); render(); say('Something was changed in another tab, so nothing was saved here. This page now shows the newest. Please do it once more.'); return false; } }
    catch (e) { say('This browser has no room left to keep this, so nothing was changed. Make a backup file under Settings, then free some space.'); return false; }
    S = next; rev++;
    const last = S.history.at(-1).id; render();
    if (done) say(done, undo ? ['Undo', () => goBack(last)] : null);
    return true;
  })().finally(() => { busy = null; });
}
const revert = (id, opts, done = 'Done. It is back as it was.') => change(s => { const r = R.revert(s, id, who(), opts); if (!r.ok) throw new Error(r.message); return r.state; }, done, { undo: false });
/** Undo. When a later step is in the way, or a part is stored again by now, a person decides what comes back. */
async function goBack(id) {
  const r = R.revert(S, id, who());
  if (r.first) { if (await ask('Not yet', r.message, r.upload ? 'Bring the upload back' : 'Bring that back', 'main')) return revert(r.first, {}, `${r.upload ? 'The upload is back' : 'That is back'}. The other step can be undone now.`); return; }
  if (r.rest) { if (await ask('Some of it is stored already', r.message, `Bring back the other ${r.rest === 1 ? 'one' : num(r.rest)}`, 'main')) return revert(id, { rest: true }, `${many(r.rest, 'result')} brought back.`); return; }
  return r.ok ? revert(id) : say(r.message);
}

// ---------- address: page and choices ----------
// “constructor” and its like are names that every object has: in an address they are no page, place or species
function route() { const [path, s] = location.hash.replace(/^#\/?/, '').split('?'), [page, sub] = path.split('/').map(x => x in {} ? '' : x), q = new URLSearchParams(s || ''); for (const [k, v] of [...q]) if (k in {} || v in {}) q.delete(k); return { page, sub, q }; }
function setQuery(changes) {
  const { page, sub, q } = route(); for (const [k, v] of Object.entries(changes)) v ? q.set(k, v) : q.delete(k);
  history.replaceState(null, '', `#/${page}${sub ? '/' + sub : ''}${[...q].length ? '?' + q : ''}`); render();
}
const isDay = s => /^20\d\d-\d\d-\d\d$/.test(s || '') ? s : ''; // while a year is typed the browser reports the years 2, 20 and 202
function pick(q) { const sp = q.get('show') || ''; return { from: isDay(q.get('from')), to: isDay(q.get('to')), group: R.GROUPS.includes(sp) ? sp : '', species: S.species[sp] ? sp : '', show: R.GROUPS.includes(sp) || S.species[sp] ? sp : '' }; }
const groupWord = { Fish: 'All fish', Bird: 'All birds', Mammal: 'All mammals', 'Reptile or amphibian': 'All reptiles and amphibians', Other: 'All others' };
/** On a phone only the first choice is open, so that the map or the chart is on the first screen. On a wide screen all of them stand side by side. */
const filters = (first, rest, clear) => { const open = ui.more || !!clear; return h('div', { cls: 'filters fold' + (open ? ' open' : '') }, first, clear ? null : btn('f-more', open ? 'Fewer choices' : 'More choices', () => { ui.more = !ui.more; render(); }, 'quiet', { 'aria-expanded': String(open) }), rest, clear); };
const usedGroups = () => R.GROUPS.filter(g => Object.values(S.species).some(s => s.group === g));
function dayField(id, label, v, key) {
  const err = h('p', { cls: 'error', id: id + '-err', role: 'alert' });
  const use = e => { const day = isDay(e.target.value); if (!halfDay(e.target)) err.textContent = ''; if (isDay(route().q.get(key)) !== day) setQuery({ [key]: day }); };
  const box = field(id, label, h('input', { type: 'date', value: v, min: '2000-01-01', max: today(), oninput: use, onchange: use, onblur: e => { err.textContent = halfDay(e.target) ? 'This date is not finished, so it is not used. Fill in month, day and year.' : ''; } }));
  box.append(err); return box;
}
const rangeText = f => f.from && f.to ? `${dateText(f.from)} to ${dateText(f.to)}` : f.from ? `since ${dateText(f.from)}` : f.to ? `up to ${dateText(f.to)}` : 'all dates';
const wrongRange = f => f.from && f.to && f.from > f.to && h('p', { cls: 'error', role: 'alert', id: 'range-err' }, 'The first day is after the last day. Change one of the two.');

function savedViews(page) {
  const mine = R.sorted(S.views).filter(v => v.hash.startsWith(`#/${page}`));
  const add = e => { e.preventDefault(); const name = R.clean($('view-name').value); if (!name) { $('view-err').textContent = 'Write a name first.'; $('view-name').focus(); return; }
    if (mine.some(v => R.norm(v.name) === R.norm(name))) { $('view-err').textContent = 'You have a view with this name. Choose another one.'; return; }
    const id = R.newId('v'); change(s => R.commit(s, { needs: 'save', text: `View “${name}” saved`, items: [{ c: 'views', id, after: { id, name, hash: location.hash.replace(/([?&])new=[^&]*&?/, '$1') } }] }, who()), `View “${name}” saved.`).then(ok => { if (ok && $('view-name')) $('view-name').value = ''; }); };
  return h('section', { cls: 'views' }, h('h2', {}, 'Saved views'),
    mine.length ? h('ul', {}, mine.map(v => h('li', {}, link(v.hash, v.name), can('save') && btn('vx-' + v.id, 'Remove', async () => { if (await ask(`Remove the view “${v.name}”?`, 'The results stay as they are. You can undo this.', 'Remove view')) change(s => R.commit(s, { needs: 'save', text: `View “${v.name}” removed`, items: [{ c: 'views', id: v.id, after: null }] }, who()), 'View removed.'); }, 'quiet', { 'aria-label': `Remove the view ${v.name}` })))) : h('p', { cls: 'soft' }, 'None yet. A saved view brings back the choices you made above.'),
    can('save') && h('form', { cls: 'inline', onsubmit: add, novalidate: true }, field('view-name', 'Name for this view', h('input', { type: 'text', maxlength: 60, autocomplete: 'off' })), h('button', { cls: 'second', id: 'view-save' }, 'Save this view'), h('p', { id: 'view-err', cls: 'error', role: 'alert' })));
}

// ---------- page: add results ----------
const bytesOf = k => Uint8Array.from(atob(window.FILES[k].data), c => c.charCodeAt(0));
async function takeFile(name, bytes, pick = null) {
  ui.up = { stage: 'busy', name }; ui.moreProblems = false; if (route().page) location.hash = '#/'; render();
  await new Promise(r => setTimeout(r, 30));
  const read = await Excel.readBook(X, bytes, name, S, pick);
  ui.up = { stage: 'checked', name, read, bytes: read.lab && read.lab.sheets.length > 1 ? bytes : null, key: name + bytes.length, set: read.lab ? Lab.begin(read.lab, S, today()) : read.whole ? Book.begin(read.whole, S, today()) : null, ready: false, replace: false, answers: {} }; checkUp(); render(); top1();
}
const top1 = () => { scrollTo(0, 0); $('main').querySelector('h1').focus({ preventScroll: true }); };
function checkUp() {
  const u = ui.up; if (!u || u.stage !== 'checked') return;
  if (u.read.lab) { if (u.ready && Lab.missing(u.read.lab, u.set, S, today()).length) u.ready = false; if (!u.ready) { u.check = { ok: false }; return; } } // a site may be gone by now
  if (u.read.whole) { if (u.ready && Book.missing(u.read.whole, u.set, S, today()).length) u.ready = false; if (!u.ready) { u.check = { ok: false }; u.rev = rev; return; } }
  u.check = u.read.problem ? { ok: false, problems: [u.read.problem], grouped: [u.read.problem.text], good: [], bad: 0, total: 0, human: 0, left: 0, same: 0, tidied: [], notes: [], asks: [], diffs: [] } : u.read.whole ? Book.check(u.read.whole, u.set, S, { today: today(), replace: u.replace, answers: u.answers }) : u.read.lab ? Lab.check(u.read.lab, u.set, S, { today: today(), replace: u.replace, answers: u.answers }) : R.checkGrid(u.read.grid, S, { today: today(), replace: u.replace, answers: u.answers });
  u.waits = 0; u.moved = 0; u.rules = {}; u.rev = rev; u.controls = u.check.good.filter(r => r.control === 'yes').length; u.empties = u.check.good.filter(r => r.control === 'no' && r.species === '').length;
  if (u.check.ok) {
    const next = R.storeUpload(S, u.check, u.name, { role: 'admin', at: now() }), was = R.statuses(S), is = R.statuses(next); // only to look ahead, nothing is kept
    for (const [id, s] of is) if (s.status === 'wait') { if (!was.has(id) || next.rows[id].upload !== S.rows[id].upload) { u.waits++; for (const w of s.why) u.rules[w.id] = (u.rules[w.id] || 0) + 1; } else if (was.get(id).status !== 'wait') u.moved++; } 
  }
}
async function takeList(files) {
  if (!can('upload')) return say('With “View only” you cannot add files.');
  if (files.length > 1) return say('One file at a time, please. Nothing was read.');
  if (!files[0]) return;
  try { await takeFile(files[0].name, new Uint8Array(await files[0].arrayBuffer())); } catch (e) { ui.up = null; render(); say('This file could not be read. If it is open in Excel, close it there and try once more.'); }
}
function chooser(id, text, cls) { const input = h('input', { type: 'file', id: id + '-in', cls: 'hidden-file', tabindex: '-1', 'aria-hidden': 'true', accept: '.xlsx,' + XLSX_TYPE, onchange: e => { const f = [...e.target.files]; e.target.value = ''; takeList(f); } }); return [btn(id, text, () => input.click(), cls), input]; }
const getTemplate = () => save('eDNA-template.xlsx', Excel.template(X, S), XLSX_TYPE);
function pageAdd() {
  const u = ui.up; if (u && u.stage === 'checked' && u.rev !== rev) checkUp(); // a species, a site or a rule may be new since the file was read
  if (u && u.stage === 'busy') return [title('Checking your file'), h('p', { role: 'status' }, `Reading ${u.name}. Nothing is stored yet.`)];
  const batch = u && u.stage === 'stored' && ((S.history.at(-1) || { items: [] }).items.map(i => i.after && i.after.upload).find(Boolean) || '');
  if (u && u.stage === 'stored') {
    const all = u.count > 0 && u.waits === u.count - u.empties, map = u.count - u.waits - u.controls - u.empties > 0, todo = stillToDo(u), leave = () => { ui.up = null; };
    const see = map ? h('a', { cls: 'main large', href: '#/map' + (batch ? '?new=' + batch : ''), id: 'see-map', onclick: leave }, 'See them on the map') : null, look = u.waits ? h('a', { cls: (map ? 'second' : 'main') + ' large', href: '#/look', id: map ? 'see-look' : 'go-first', onclick: leave }, 'Take the second look') : null;
    return [title(u.count ? `${many(u.count, 'result')} stored` : 'Stored'), h('section', { cls: 'card done', id: 'result', tabindex: '-1' },
      u.count ? facts(whereTo(u.count, u.waits, u.controls, true, u.rules, u.empties, u.limit)) : null, u.gone ? h('p', {}, `${many(u.gone, 'older result')} removed. You can bring ${u.gone === 1 ? 'it' : 'them'} back under “History”.`) : null, all && !can('decide') ? h('p', {}, 'Data entry or an administrator decides about them.') : null,
      todo.length ? h('p', { cls: 'callout', id: 'todo' }, todoText(todo), ' ', u.bytes ? btn('next-sheet', `Read the sheet “${todo[0]}” now`, () => takeFile(u.name, u.bytes, todo[0])) : null) : null,
      h('div', { cls: 'row' }, see, look, !map && !u.waits ? h('a', { cls: 'main large', href: '#/results', id: 'go-first', onclick: leave }, 'See all results') : null, btn('another', 'Add another file', () => { ui.up = null; render(); top1(); }, 'quiet')))];
  }
  if (u) return u.read.lab && !u.ready ? pageLab(u) : u.read.whole && !u.ready ? pageBook(u) : pageChecked(u);
  const n = Object.keys(S.rows).length;
  return [title('Add new results', n ? link('#/map', `See the map: ${many(n, 'result')} are here already`, 'second') : null),
    h('section', { cls: 'drop', id: 'drop' }, h('p', { cls: 'lead' }, 'Drop your Excel file here'), h('p', { cls: 'or' }, 'or'), chooser('choose', 'Choose an Excel file', 'main large'), h('p', { cls: 'soft' }, 'We check every row first. Nothing is stored until you say so.')),
    h('section', {}, h('h2', {}, 'No file at hand? Try one of ours'),
      h('ul', { cls: 'files' },
        h('li', {}, h('h3', {}, 'A lab workbook'), h('p', {}, 'Start here. Reads, samples and places on several sheets, as they come from the lab.'), h('div', { cls: 'row' }, btn('try-book', 'Use the lab workbook', () => takeFile(FILES.book.name, bytesOf('book')), 'main'), btn('dl-book', 'Download', () => save(FILES.book.name, bytesOf('book'), XLSX_TYPE), 'quiet', { 'aria-label': 'Download the lab workbook' }))),
        h('li', {}, h('h3', {}, 'A good file'), h('p', {}, 'Our template, filled in. Every row can be stored, and a few results wait for a second look.'), h('div', { cls: 'row' }, btn('try-good', 'Use the good file', () => takeFile(FILES.good.name, bytesOf('good'))), btn('dl-good', 'Download', () => save(FILES.good.name, bytesOf('good'), XLSX_TYPE), 'quiet', { 'aria-label': 'Download the good file' }))),
        h('li', {}, h('h3', {}, 'A broken file'), h('p', {}, 'Our template with ten mistakes, to see how each one is explained.'), h('div', { cls: 'row' }, btn('try-broken', 'Use the broken file', () => takeFile(FILES.broken.name, bytesOf('broken'))), btn('dl-broken', 'Download', () => save(FILES.broken.name, bytesOf('broken'), XLSX_TYPE), 'quiet', { 'aria-label': 'Download the broken file' }))),
        h('li', {}, h('h3', {}, 'A single lab sheet'), h('p', {}, 'Only the reads, with one column for each sample. We ask for what is missing.'), h('div', { cls: 'row' }, btn('try-lab', 'Use the lab sheet', () => takeFile(FILES.lab.name, bytesOf('lab'))), btn('dl-lab', 'Download', () => save(FILES.lab.name, bytesOf('lab'), XLSX_TYPE), 'quiet', { 'aria-label': 'Download the lab sheet' }))),
        h('li', {}, h('h3', {}, 'The empty template'), h('p', {}, 'Ready to fill in, with an example and lists to choose from.'), h('div', { cls: 'row' }, btn('dl-template', 'Download it', getTemplate, 'second', { 'aria-label': 'Download the template' })))))];
}
const DONT_KNOW = 'I don’t know, ask the lab';
/** The lab's own sheet: what it does not say is asked here, one line for each sample. */
/** Goes to the first thing that is missing. A screen reader reads the box and the error together. */
function toError(root) {
  const el = [...document.querySelectorAll(root + ' .error')].find(e => e.textContent), box = el && el.closest('.field, .kinds, td, section'), to = box && box.querySelector('input, select, button'); if (!box) return;
  if (to) { el.id = 'first-error'; to.setAttribute('aria-describedby', [to.getAttribute('aria-describedby'), el.id].filter(Boolean).join(' ')); if (to.matches('select, input:not([type=radio])')) to.setAttribute('aria-invalid', 'true'); to.focus({ preventScroll: true }); }
  box.scrollIntoView({ block: 'center' });
}
function pageLab(u) {
  const { lab } = u.read, sh = lab.shape, set = u.set, sites = R.sorted(S.sites), open = u.tried ? Lab.missing(lab, set, S, today()) : [], err = (at, f) => open.filter(m => m.at === at && m.field === f).map(m => m.text).join(' ');
  const colName = c => c.head ? `“${c.head}”` : `Column ${String.fromCharCode(65 + c.i % 26)} without a heading`, near = sh.cols.filter(c => !sh.samples.some(s => s.i === c.i && s.like)), choice = (id, label, key, none, help) => { const cols = near.some(c => c.i === set[key]) || set[key] < 0 ? near : [...near, sh.cols.find(c => c.i === set[key])]; const f = field(id, label, select([...(none ? [['-1', none]] : []), ...cols.map(c => [String(c.i), colName(c)])], String(set[key]), e => { set[key] = Number(e.target.value); const s = set.samples.find(x => x.i === set[key]); if (s && !s.kind) { s.kind = 'out'; s.why = 'It is used above.'; render(); } }), help); return f; };
  const wrong = t => t ? h('p', { cls: 'error' }, t) : null, bad = t => t ? 'true' : null;
  const go = () => { u.tried = true; const m = Lab.missing(lab, set, S, today()); if (!m.length) { u.ready = true; u.tried = false; checkUp(); render(); top1(); return; }
    render(); toError('#lab'); };
  const cell = (at, f, label, input) => { const t = err(at, f), id = `l-${f}-${at}`; if (t) { input.setAttribute('aria-invalid', 'true'); } input.setAttribute('aria-label', `${label} of the column ${set.samples[at].head}`); input.id = id; return h('div', { cls: 'field' }, input, wrong(t)); };
  const water = () => { const w = Lab.allWater(set); set.samples = w.samples; ui.up.pond = w; render(); };
  const isOff = k => k === 'out' || k === 'positive', line = (s, at) => { const off = isOff(s.kind); return [
    h('div', {}, h('b', {}, s.head), s.hidden ? h('p', { cls: 'soft' }, 'This column is hidden in Excel.') : null, s.why ? h('p', { cls: 'soft why-out' }, s.why) : null, s.said ? h('p', { cls: 'soft' }, `Comment on it: “${s.said.slice(0, 200)}”.`) : null, s.errors.map(t => h('p', { cls: 'soft' }, t))),
    cell(at, 'kind', 'What is it', select([['', 'Choose'], ['water', 'Pond water'], ['control', 'Control sample'], ['positive', 'Positive control (leave out)'], ['out', 'Leave out']], s.kind, e => { const was = s.kind; s.kind = e.target.value; if (isOff(was) !== isOff(s.kind) || u.tried) render(); })),
    off ? '' : cell(at, 'site', 'Site', select([['', 'Choose'], ...sites.map(x => [x.id, x.name])], s.site, e => { s.site = e.target.value; })),
    off ? '' : cell(at, 'date', 'Collection date', h('input', { type: 'date', min: '2000-01-01', max: today(), value: s.date, oninput: e => { s.date = isDay(e.target.value); } })),
    off ? '' : cell(at, 'sample', 'Sample ID', h('input', { type: 'text', maxlength: 60, autocomplete: 'off', value: s.sample, oninput: e => { s.sample = e.target.value; } })),
    off ? '' : cell(at, 'replicate', 'Replicate', h('input', { type: 'text', inputmode: 'numeric', maxlength: 2, autocomplete: 'off', value: s.replicate, oninput: e => { s.replicate = e.target.value; } }))]; };
  const copy = () => { const a = set.samples.find(s => !isOff(s.kind) && s.site && s.date); if (!a) return say('Fill in the site and the day of one sample first.'); for (const s of set.samples) if (!isOff(s.kind)) { s.site = s.site || a.site; s.date = s.date || a.date; } render(); say('Site and day are filled in, and nothing else. Look at every line before you go on.'); };
  const says = set.says, pond = u.pond;
  return [title('This is a lab sheet'), h('section', { cls: 'card', id: 'result', tabindex: '-1' }, h('p', { cls: 'soft file' }, u.name),
    h('p', { cls: 'lead' }, `One row for each species, one column for each sample. We found ${many(sh.samples.length, 'column')} that may be ${sh.samples.length === 1 ? 'a sample' : 'samples'}.`), h('p', {}, 'We turn it into results for you. The sheet does not say everything we need, so please fill in what is missing. Nothing is stored yet.'),
    lab.sheets.length > 1 ? field('l-sheet', `This file has ${lab.sheets.length} lab sheets. Which one?`, select(lab.sheets.map(n => [n, n]), u.read.sheet, async e => { const name = e.target.value, read = await Excel.readBook(X, u.bytes, u.name, S, name); ui.up = { ...u, read, set: Lab.begin(read.lab, S, today()), pond: null, ready: false, tried: false, answers: {}, replace: false }; render(); }), 'One sheet at a time. We tell you afterwards which one is still to do.') : null,
    [...(u.read.notes || []), ...set.notes].map(t => h('p', { cls: 'callout' }, t))),
  h('section', { cls: 'card', id: 'lab', 'aria-labelledby': 'l-h1' }, h('h2', { id: 'l-h1' }, '1. Names, match and marker'), set.known ? h('p', { cls: 'soft', id: 'l-known' }, 'Filled in as you did the last time for a sheet with these headings.') : h('p', { cls: 'soft' }, 'Look if we understood them. The next time we remember it, but never the marker.'),
    h('div', { cls: 'two' }, choice('l-species', 'Species names', 'species'), choice('l-match', 'Percent match', 'match', 'Not in this sheet', 'If the sheet does not have it, every result waits for a second look.'), choice('l-coverage', 'Percent coverage', 'coverage', 'Not in this sheet', 'If the sheet does not have it, every result waits for a second look.'),
      h('div', {}, field('l-marker', 'Marker', select([['', 'Choose'], ...R.MARKERS.map(m => [m, m]), [R.NO_MARKER, DONT_KNOW]], set.marker, e => { set.marker = e.target.value; if (says) render(); }), says ? null : 'The sheet does not say it plainly. Ask the lab if you are not sure.'), says && set.marker !== says.marker ? h('div', { id: 'l-says' }, h('p', { cls: 'soft' }, `${says.where} says “${says.text}”.`), btn('l-yes', `Yes, it is ${says.marker}`, () => { set.marker = says.marker; render(); $('l-marker').focus(); })) : null)), ['species', 'marker', 'samples'].map(f => { const t = err(null, f); return t ? h('div', { cls: 'kinds' }, wrong(t), f === 'marker' ? btn('l-to-marker', 'Go to it', () => $('l-marker').focus(), 'quiet') : null) : null; }),),
  h('section', { cls: 'card', id: 'lab-samples', 'aria-labelledby': 'l-h2' }, h('h2', { id: 'l-h2' }, '2. All other columns'), h('p', {}, 'Say for each column what it is, and where and when the water was taken. Blanks, calculated columns and columns labs often add are set already, with the reason. Look at them too. The point on the map is the one of the site under Settings, unless your sheet “Samples” gives another. For a control, choose the site and the day it belongs to.'),
    sh.samples.length > 1 ? h('div', { cls: 'row' }, btn('l-copy', 'Copy site and day into the empty lines', copy), set.samples.some(s => !s.kind) ? btn('l-water', 'All columns still at “Choose” are pond water', water) : null, btn('l-excel', 'Fill this in with Excel instead', () => { save(u.name.replace(/\.xls[xm]$/i, '') + '-with-samples.xlsx', Excel.withSamples(X, u.read, Lab.samplesSheet(set, S)), XLSX_TYPE); say('Your file is in your Downloads folder, with one more sheet “Samples”. Fill it in and upload the file here.'); }, 'quiet')) : null,
    pond ? h('p', { cls: 'callout', id: 'l-pond', role: 'status' }, [pond.took.length ? `Set to “Pond water”: ${R.listed(pond.took.map(t => `“${t}”`), 12)}. Is one of them a control? Then change it.` : 'No column was set, because the names have no clear pattern. Please say it for each one.', pond.took.length && pond.left.length ? ` Not set, because the name is not like the others: ${R.listed(pond.left.map(t => `“${t}”`), 12)}. Say what ${pond.left.length === 1 ? 'it is' : 'they are'}.` : ''].join('')) : null,
    table('The columns', ['Column', 'What is it', 'Site', 'Day', 'Sample ID', 'Replicate'], set.samples.map(line), 'lab'),
    open.length ? h('p', { cls: 'error', role: 'alert' }, `${many(open.length, 'box', 'boxes')} still ${open.length === 1 ? 'needs' : 'need'} an answer.`) : null,
    h('div', { cls: 'row' }, btn('l-go', 'Check these results', go, 'main large'), chooser('choose', 'Choose another file', 'second large'), btn('forget', 'Forget this file', () => { ui.up = null; render(); top1(); }, 'quiet')))];
}
/** The lab's whole workbook: what each sheet gave, and only the things it does not say. */
function pageBook(u) {
  const w = u.read.whole, set = u.set, miss = u.tried ? Book.missing(w, set, S, today()) : [], err = (at, f) => miss.filter(m => m.at === at && m.field === f).map(m => m.text).join(' '), wrong = t => t ? h('p', { cls: 'error' }, t) : null, q = t => `“${t}”`;
  const strange = Book.unknownPlaces(w, set, S), as = Book.aliases(w, set, S), near = strange.filter(p => p.reach.length), fresh = strange.filter(p => p.same === 'new'), ready = fresh.filter(p => p.lat !== null && !p.typed), bare = fresh.filter(p => p.lat === null || p.typed), absent = Book.absentOf(w, set), silent = absent.filter(r => !(w.raw.get(r.key) > 0)), some = absent.filter(r => w.raw.get(r.key) > 0), far = Book.farPlaces(w, set), admin = can('sites'), s = w.samples, head = i => q(s.heads[i]), own = new Set(set.samples.map(x => Book.siteId(S, x, as))), sites = R.sorted(S.sites).sort((a, b) => own.has(b.id) - own.has(a.id));
  const redo = (id, more) => { render(); const el = $(id); if (el) el.focus({ preventScroll: true }); if (more) more(); };
  const go = () => { u.tried = true; if (!Book.missing(w, set, S, today()).length) { u.ready = true; u.tried = false; checkUp(); render(); top1(); return; }
    render(); toError('main'); };
  // what each sheet gave, in one short list
  const live = w.joined.filter(j => j.at.some(({ s, r }) => s.samples.some(c => { const x = r.cells[c.i]; return x && Number(x.v) > 0; }))).length, res = w.results.map(x => x.name), pairs = w.results.filter(x => x.pair >= 0 || x.match >= 0).map(x => x.name), gave = [];
  const names = list => h('div', {}, list.map(t => h('div', {}, t)));
  const both = pairs.filter(x => res.includes(x)); gave.push([names(res), `How often the lab read each piece of DNA in ${many(w.columns.size, 'sample')}. The list has ${many(w.joined.length, 'piece')} of DNA, and ${num(live)} of them ${live === 1 ? 'was' : 'were'} found in these samples.${res.length > 1 ? ' These sheets say the same in different ways, so we put them together. Their numbers agree.' : ''}${both.length ? ` ${R.listed(both.map(q))} also ${both.length === 1 ? 'says' : 'say'} how well each piece matches a known species, and the closest match.` : ''}`]);
  if (pairs.length > both.length) gave.push([names(pairs.filter(x => !both.includes(x))), 'How well each piece of DNA matches a known species, and the closest match.']);
  if (s) gave.push([names([s.name]), R.listed([s.site >= 0 && `the place (${head(s.site)})`, s.lat >= 0 && 'the coordinates', s.day >= 0 && `the day the water was taken (${head(s.day)})`].filter(Boolean)).replace(/^./, c => c.toUpperCase()) + ' of each sample, and the notes.']);
  if (w.places) gave.push([names([w.places.name]), 'The points of the places.']);
  if (w.stats) gave.push([names([w.stats.name]), 'The raw reads of each sample, to compare with. They are not stored.']);
  if (w.unusedSheets.length) gave.push([names(w.unusedSheets), 'Not used.']);
  if (w.strangers.length) gave.push([names(w.strangers), 'Not read, because it holds other sequences. Put it into a file of its own and upload that too.']);
  // samples the workbook says too little about come first, each with buttons for the place
  const poor = x => !x.place || !x.said, needs = set.samples.map((x, at) => [x, at]).filter(([x]) => (poor(x) || x.maybe) && (x.kind !== 'out' || x.asked)), few = needs.length <= 3, kinds = [['water', 'Pond water'], ['control', 'Control sample'], ['out', 'Leave out']];
  const dayBox = (x, at) => h('input', { type: 'date', id: `b-date-${at}`, min: '2000-01-01', max: today(), value: x.date, 'aria-label': `Day sample ${x.head} was taken`, 'aria-invalid': err(at, 'date') ? 'true' : null, oninput: e => { x.date = isDay(e.target.value); } });
  const leave = (x, at) => btn(`b-out-${at}`, x.kind === 'out' ? '✓ Leave it out' : 'Leave it out', () => { x.asked = true; x.kind = x.kind === 'out' ? 'water' : 'out'; redo(`b-out-${at}`); }, x.kind === 'out' ? 'main small' : 'second small', { 'aria-pressed': String(x.kind === 'out') });
  // a bottle with reads and a line without reads, one letter apart: only a person can say whether they are the same
  const twins = (x, at) => { const maybe = Book.maybeOf(set, x), say = v => { x.asked = true; Book.sameBottle(w, set, at, v, S, today()); redo(v ? `b-same-${at}-${v}` : `b-other-${at}`); }; return maybe.length ? [h('p', { cls: 'strong' }, maybe.length === 1 ? `Is ${x.head} the same bottle as ${maybe[0].head}?` : `Is ${x.head} the same bottle as one of these?`),
    h('p', { cls: 'soft' }, `${x.head} has ${many(Book.readsOf(w, x.key, S), 'read')} and is not on the list of samples. ${maybe.map(m => { const n = w.raw.get(m.key); return `${m.head} is on the list (${Book.lineSays(w, m.key, S, today())}) and has no reads on the sheets with results${n > 0 ? `. The sheet ${q(w.stats.name)} gives it ${many(n, 'raw read')}` : ''}.`; }).join(' ')} If you do not know, ask the lab.`),
    h('div', { cls: 'row' }, maybe.map(m => btn(`b-same-${at}-${m.key}`, `${x.twin === m.key ? '✓ ' : ''}${maybe.length === 1 ? 'Yes, same bottle' : `Yes, it is ${m.head}`}`, () => say(m.key), x.twin === m.key ? 'main small' : 'second small', { 'aria-pressed': String(x.twin === m.key) })), btn(`b-other-${at}`, x.twin === '' ? '✓ No' : 'No', () => say(''), x.twin === '' ? 'main small' : 'second small', { 'aria-pressed': String(x.twin === '') })), wrong(err(at, 'twin'))] : null; };
  const one = ([x, at]) => { const same = x.kind === 'out' ? null : twins(x, at), wait = same && !x.twin && x.twin !== ''; return h('fieldset', { cls: 'question kinds', id: `b-ask-${at}` }, h('legend', {}, h('b', {}, `Sample ${x.head}. `), same && x.twin !== '' ? (x.twin ? `${x.place}${x.date ? `, ${dateText(x.date)}` : ''}. ${x.wrong}` : '') : [x.why, x.wrong, x.place ? '' : 'Where was the water taken, and when?'].filter(Boolean).join(' ')), same,
    x.kind === 'out' || wait || !poor(x) ? null : [x.place ? null : h('div', { cls: 'row tight places' }, sites.map(p => btn(`b-site-${at}-${p.id}`, x.site === p.id ? `✓ ${p.name}` : p.name, () => { x.site = p.id; redo(`b-date-${at}`); }, x.site === p.id ? 'main small' : 'second small', { 'aria-pressed': String(x.site === p.id) }))), wrong(err(at, 'site')), h('div', { cls: 'field' }, h('label', { for: `b-date-${at}` }, 'Day the water was taken'), dayBox(x, at)), wrong(err(at, 'date'))],
    h('div', { cls: 'row' }, h('span', {}, x.kind === 'out' ? 'This sample is not stored.' : 'Not sure?'), leave(x, at))); };
  const copy = () => { const a = set.samples.find(x => x.kind !== 'out' && (x.site || x.place) && x.date); if (!a) return say('Fill in the place and the day of one sample first.'); for (const x of set.samples) if (x.kind !== 'out') { if (!x.place && !x.site) x.site = Book.siteId(S, a, as); if (!x.date) x.date = a.date; } render(); say('Place and day are filled in, and nothing else. Look at every line before you go on.'); };
  const line = (x, at) => [h('b', {}, x.head), x.kind === 'out' ? '' : x.place || !needs.length || few ? (x.place ? (as.has(R.norm(x.place)) && !x.site ? `${as.get(R.norm(x.place)).name} (${x.place})` : x.place) : x.site ? S.sites[x.site].name : 'Say it above') : h('div', {}, h('select', { id: `b-place-${at}`, 'aria-label': `Place of sample ${x.head}`, onchange: e => { x.site = e.target.value; } }, [['', 'Choose'], ...sites.map(p => [p.id, p.name])].map(([v, t]) => h('option', { value: v, selected: x.site === v }, t))), wrong(err(at, 'site'))),
    x.kind === 'out' ? '' : x.said || few ? (x.date ? dateText(x.date) : 'Say it above') : h('div', {}, dayBox(x, at), wrong(err(at, 'date'))), h('select', { id: `b-kind-${at}`, 'aria-label': `What is sample ${x.head}`, onchange: e => { x.kind = e.target.value; x.asked = true; redo(`b-kind-${at}`); } }, kinds.map(([v, t]) => h('option', { value: v, selected: x.kind === v }, t))), [x.why, x.wrong].filter(Boolean).join(' ')];
  const meters = m => `${num(Math.round(m * 1609.344))} m`, have = R.columns(S).filter(c => c.measure), taken = n => have.find(c => R.headKey(c.head) === R.headKey(n.head) || c.also.includes(R.headKey(n.head)));
  const addMeasure = n => { const r = R.readForm(S, 'measures', { name: n.name, unit: n.unit, min: String(n.min), max: String(n.max) }); if (r.problem) return say(r.problem); change(st => R.commit(st, { needs: 'measures', text: `Measurements: “${r.value.name}” added from “${u.name}”`, items: [{ c: 'measures', id: r.value.id, after: r.value }] }, who()), `“${n.head}” is a measurement now. Its numbers are stored with the samples.`); };
  const addPlaces = list => { if (far.some(p => !set.points[p.key])) return say('Say first which point is right.'); return change(st => Book.addPlaces(st, list, u.name, who()), `${many(list.length, 'place')} added to your list.`).then(ok => { if (ok) $('b-h3').focus({ preventScroll: true }); }); };
  /** The point of a place the file has none for. It may turn out to be in a pond we know: then that is asked first. */
  const putPoint = p => { const [lat, lon] = ['lat', 'lon'].map(k => (u.points || {})[p.key + k] || ''), r = R.readForm(S, 'sites', { name: p.name, lat, lon }); u.bad = r.problem ? { key: p.key, text: r.problem } : null; if (r.problem) { redo(`b-lat-${p.key}`); return; }
    set.typed[p.key] = { lat: r.value.lat, lon: r.value.lon }; const now = Book.unknownPlaces(w, set, S).find(x => x.key === p.key); if (now.same === 'new') return addPlaces([now]); redo(now.same ? `b-place-${p.key}-${now.same}` : 'b-h2'); };
  return [title('This is a lab workbook'),
    h('section', { cls: 'card', id: 'result', tabindex: '-1' }, h('p', { cls: 'soft file' }, u.name), h('p', { cls: 'lead' }, 'We took what it says from its sheets. Nothing is stored yet.'), table('What we took from each sheet', ['Sheet', 'What it gives'], gave, 'gave'),
      w.unusedCols.length ? h('p', { cls: 'soft', id: 'b-unused' }, `Columns not used: ${R.listed(w.unusedCols.map(q), 40)}.`) : null, [[silent, () => 'no reads anywhere in this workbook'], [some, () => `no reads on the sheets with results, but the sheet ${q(w.stats.name)} gives ${R.listed(some.map(r => `${q(r.head)} ${many(w.raw.get(r.key), 'raw read')}`), 12)}`]].map(([list, t], i) => list.length ? h('p', { cls: 'callout', id: i ? 'b-some' : 'b-absent' }, `${R.listed(list.map(r => q(r.head)), 12)} ${list.length === 1 ? 'has a line' : 'have lines'} on the sheet ${q(s.name)} and ${t()}. Nothing is stored for ${list.length === 1 ? 'it' : 'them'}. Is that right? Ask the lab.`) : null),
      w.remarks.length ? h('p', { cls: 'callout', id: 'b-remarks' }, `Not read as a sample, because it has no place, no day and no reads: ${R.listed(w.remarks.map(r => `row ${r.n} of the sheet ${q(s.name)}, ${q(r.text.slice(0, 120))}`), 6)}.`) : null, (u.read.notes || []).map(t => h('p', { cls: 'callout' }, t))),
    h('section', { cls: 'card kinds', 'aria-labelledby': 'b-h1' }, h('h2', { id: 'b-h1' }, '1. Which marker did the lab use?'), h('p', { cls: 'soft' }, 'The workbook does not decide this. Ask the lab if you are not sure.'), h('div', { cls: 'row', role: 'radiogroup', 'aria-labelledby': 'b-h1' }, [...R.MARKERS, R.NO_MARKER].map((m, i) => h('p', { cls: 'check' }, h('input', { type: 'radio', name: 'b-marker', id: 'b-marker-' + i, checked: set.marker === m, onchange: () => { set.marker = m; redo('b-marker-' + i); } }), h('label', { for: 'b-marker-' + i }, m === R.NO_MARKER ? DONT_KNOW : m)))), set.marker === R.NO_MARKER ? h('p', { cls: 'soft', id: 'b-no-marker' }, 'The results are stored and wait. When the lab has told you, upload this workbook once more and choose the marker.') : null, wrong(err(null, 'marker'))),
    far.length ? h('section', { cls: 'card kinds', 'aria-labelledby': 'b-h4' }, h('h2', { id: 'b-h4' }, '2. Two points for one place'), far.map(p => h('fieldset', { cls: 'question', id: 'b-far-' + p.key }, h('legend', {}, `${p.name}: ${q(p.far.a.sheet)}, cell ${p.far.a.cell}, says ${p.far.a.lat}, ${p.far.a.lon}, and ${q(p.far.b.sheet)}, cell ${p.far.b.cell}, says ${p.far.b.lat}, ${p.far.b.lon}. They are ${meters(p.far.miles)} apart. Which one is right?`),
      (p.own.length ? [['samples', `Each sample keeps its point from ${q(s.name)}`, p.own[0]], ['places', `The point from ${q(w.places.name)}: ${p.theirs[0].lat}, ${p.theirs[0].lon}`, p.theirs[0]]] : [['places', `${p.theirs[0].lat}, ${p.theirs[0].lon}`, p.theirs[0]]]).map(([v, t]) => h('p', { cls: 'check' }, h('input', { type: 'radio', name: 'b-far-' + p.key, id: `b-far-${p.key}-${v}`, checked: set.points[p.key] === v, onchange: () => { set.points[p.key] = v; redo(`b-far-${p.key}-${v}`); } }), h('label', { for: `b-far-${p.key}-${v}` }, t))))), wrong(err(null, 'points'))) : null,
    strange.length ? h('section', { cls: 'card kinds', id: 'b-places', 'aria-labelledby': 'b-h2' }, h('h2', { id: 'b-h2' }, `${far.length ? 3 : 2}. Place names that are not in your list (${num(strange.length)})`),
      near.length ? h('p', {}, 'These points are in a pond you have, or very near to one. The results then go to that pond, and the lab’s name stays on each sample.') : null,
      near.map(p => h('fieldset', { cls: 'question same', id: 'b-same-place-' + p.key }, h('legend', {}, h('b', {}, p.name), ` (${p.lat}, ${p.lon})${p.reach.length > 1 ? '. Which place is it?' : ''}`), [...p.reach.map(k => [k.id, `${p.name} is ${k.name}`]), ['new', 'No, a new place']].map(([v, t]) => h('p', { cls: 'check' }, h('input', { type: 'radio', name: 'b-place-' + p.key, id: `b-place-${p.key}-${v}`, checked: p.same === v, onchange: () => { set.same[p.key] = v; redo(`b-place-${p.key}-${v}`); } }), h('label', { for: `b-place-${p.key}-${v}` }, t))))), wrong(err(null, 'same')),
      ready.length ? table('New places', ['New place', 'Latitude', 'Longitude', 'Where it is'], ready.map(p => [h('b', {}, p.name), String(p.lat), String(p.lon), p.pond ? `In ${p.pond}` : 'Not in a pond we have an outline of'])) : null,
      fresh.length && !admin ? h('p', {}, 'Only an administrator can add places. Ask one to open this file, or leave these samples out.') : ready.length ? h('div', { cls: 'row' }, btn('b-add', `Add ${ready.length === 1 ? 'this place' : `these ${ready.length} places`}`, () => addPlaces(ready), 'main')) : null,
      admin ? bare.map(p => h('fieldset', { cls: 'question', id: 'b-bare-' + p.key }, h('legend', {}, h('b', {}, p.name), ' has no point in this file. Where is it?'), h('div', { cls: 'two' }, [['lat', 'Latitude', 'The north number, like 41.3373'], ['lon', 'Longitude', 'The west number with a minus sign, like -70.7772']].map(([k, t, help]) => field(`b-${k}-${p.key}`, t, h('input', { type: 'text', inputmode: 'text', autocomplete: 'off', maxlength: 20, value: (u.points || {})[p.key + k] || '', oninput: e => { u.points = { ...u.points, [p.key + k]: e.target.value }; } }), help))),
        u.bad && u.bad.key === p.key ? h('p', { cls: 'error', role: 'alert' }, u.bad.text) : null, h('div', { cls: 'row' }, btn('b-put-' + p.key, 'Add this place', () => putPoint(p), 'main')))) : bare.length ? h('p', {}, `${R.listed(bare.map(p => q(p.name)), 6)} ${bare.length === 1 ? 'has' : 'have'} no point in this file.`) : null, wrong(err(null, 'places'))) : null,
    h('section', { cls: 'card', id: 'b-samples', 'aria-labelledby': 'b-h3' }, h('h2', { id: 'b-h3', tabindex: '-1' }, `${2 + !!far.length + !!strange.length}. The samples`), needs.length && few ? needs.map(one) : needs.length ? [h('p', {}, `The workbook does not say place and day for ${many(needs.length, 'sample')}. Please fill them in.`), h('div', { cls: 'row' }, btn('b-copy', 'Copy place and day into the empty lines', copy))] : null, wrong(err(null, 'samples')),
      (list => needs.length && !few ? list : folding(u, 'b-list', `All ${many(set.samples.length, 'sample')}: ${R.listed(kinds.map(([v, t]) => [set.samples.filter(x => x.kind === v).length, t.toLowerCase()]).filter(([n]) => n).map(([n, t]) => `${n} ${t}${t === 'control sample' && n > 1 ? 's' : ''}`))}`, list))([h('p', { cls: 'soft' }, 'This is what we read for each sample. Change what a sample is, if we are wrong.'), table('The samples', ['Sample', 'Place', 'Day', 'What it is', 'Why'], set.samples.map(line), 'lab bottles')])),
    set.numbers.length ? h('details', { cls: 'card', id: 'b-more' }, h('summary', {}, `${many(set.numbers.length, 'more column')} with numbers on the sheet ${q(s.name)}`), h('p', {}, 'They are not needed. An administrator can add one as a measurement. Then its numbers are stored with each sample.'), h('ul', { cls: 'list' }, set.numbers.map((n, i) => { const m = taken(n); return h('li', {}, h('div', {}, h('b', {}, n.head), h('p', { cls: 'soft' }, m ? `Stored as a measurement, from ${num(m.measure.min)} to ${num(m.measure.max)}.` : `Numbers from ${num(n.min)} to ${num(n.max)} would be allowed. You can change that under Settings.`)), m || !can('measures') ? null : btn('b-measure-' + i, 'Add as a measurement', () => addMeasure(n), 'second', { 'aria-label': `Add ${n.head} as a measurement` })); }))) : null,
    h('div', { cls: 'row' }, btn('b-go', 'Check these results', go, 'main large'), chooser('choose', 'Choose another file', 'second large'), btn('forget', 'Forget this file', () => { ui.up = null; render(); top1(); }, 'quiet'))];
}
/** A long table: open on a computer, folded on a phone, and as the person left it after that. */
const folding = (u, id, say, ...kids) => h('details', { id, open: u['open ' + id] ?? innerWidth > 600, ontoggle: e => { u['open ' + id] = e.target.open; } }, h('summary', { onclick: e => { u['open ' + id] = !e.target.closest('details').open; } }, say), ...kids);
/** One line for each column that is stored, to hold beside the sheet, and the columns that are not stored. */
function totalsTable(u) { const c = u.check;
  if (!c.lab || !c.totals.length) return null; const KIND = { water: 'Pond water', control: 'Control sample' };
  if (c.book) { const raw = c.totals.some(t => t.raw !== null), off = c.totals.some(t => t.off); return [folding(u, 'totals', `Compare the totals of ${many(c.totals.length, 'sample')} with your workbook`, h('p', { cls: 'soft' }, 'The whole sample is every read of the bottle, also those without a name. The rule about reads looks at that number. Human DNA is not in this table.'),
    table('Totals of each sample', ['Sample', 'Site', 'Day', 'What it is', 'Species', 'Groups', 'Two names', 'Identified reads', 'Other reads', ...(off ? ['Reads left out'] : []), 'Whole sample', ...(raw ? ['Raw reads'] : [])], c.totals.map(t => [t.head, R.siteName(S, t.site), dateText(t.date), KIND[t.kind], num(t.species), num(t.groups), num(t.open), num(t.reads), num(t.none), ...(off ? [num(t.off)] : []), num(t.reads + t.none + t.off), ...(raw ? [t.raw === null ? 'not given' : num(t.raw)] : [])]), 'totals')), c.outs.length ? h('p', { id: 'outs' }, `Samples left out: ${R.listed(c.outs.map(t => `“${t}”`), 200)}.`) : null]; }
  return [folding(u, 'totals', `Compare the totals of ${many(c.totals.length, 'column')} with your sheet`, c.left || c.human || c.notes.some(t => /marked numbers? w/.test(t)) ? h('p', { cls: 'soft' }, 'Rows and numbers that are left out are not under “Identified reads”. Human DNA is in no total.') : null,
    table('Totals of each column', ['Column', 'Sample', 'Site', 'Day', 'What it is', 'Species', 'Identified reads', 'All reads'], c.totals.map(t => [t.head, t.sample + (t.replicate === '1' ? '' : `, replicate ${t.replicate}`), R.siteName(S, t.site), dateText(t.date), KIND[t.kind], num(t.species), num(t.reads), num(t.whole)]), 'totals')),
    c.outs.length ? h('p', { id: 'outs' }, `Columns left out: ${R.listed(c.outs.map(t => `“${t}”`), 200)}.`) : null];
}
/** Lab sheets of the same file that are not stored yet. */
const stillToDo = u => (u.sheets || []).filter(n => !(ui.done[u.key] || []).includes(n) && n !== u.sheet), todoText = list => `The ${list.length === 1 ? 'sheet' : 'sheets'} ${R.listed(list.map(n => `“${n}”`))} ${list.length === 1 ? 'is' : 'are'} still to do.`;
const markersOf = c => [...new Set(c.diffs.map(d => d.marker === R.NO_MARKER ? 'a marker not known yet' : d.marker))].sort();
/** What the file changes: old and new value beside each other. */
function diffTable(c) { const all = c.diffs.flatMap(d => d.list.map((l, i) => [...(c.lab ? [] : [i ? '' : String(d.row)]), i ? '' : d.name, d.marker, l.say, l.was, l.now])), shown = ui.moreProblems ? all : all.slice(0, 25); return [table('What is different', [...(c.lab ? [] : ['Row']), 'Result', 'Marker', 'What', 'Stored now', 'In your file'], shown, 'diffs'), all.length > shown.length ? btn('more-problems', `Show all ${num(all.length)}`, () => { ui.moreProblems = true; render(); }, 'quiet') : null]; }
/** Stored before, not in this file: a list to read, and two buttons. */
function goneList(u, a) {
  const n = a.lines.length, may = can(n > 1 ? 'removeMany' : 'remove'), all = ui.moreProblems ? a.lines : a.lines.slice(0, 25), set = v => { u.answers = { ...u.answers, gone: v }; checkUp(); render(); const b = $('gone-' + v); if (b) b.focus(); };
  return h('section', { cls: 'question', id: 'ask-gone', 'aria-labelledby': 'gone-h' }, h('h2', { id: 'gone-h' }, 'Stored before, not in this file'), h('p', {}, a.text.replace(/^Stored before, not in this file: /, '')), h('ul', { cls: 'plain' }, all.map(t => h('li', {}, t))), n > all.length ? btn('gone-all', `Show all ${num(n)}`, () => { ui.moreProblems = true; render(); }, 'quiet') : null,
    h('div', { cls: 'row' }, a.choices.map(([v, t]) => btn('gone-' + v, a.answer === v ? `✓ ${t}` : t, () => set(v), a.answer === v ? 'main' : 'second', { 'aria-pressed': String(a.answer === v), disabled: v === 'remove' && !may }))), may ? h('p', { cls: 'soft' }, 'What you remove stays in the history, and you can undo it.') : h('p', { cls: 'soft' }, R.REMOVE_MANY));
}
/** A limit for this file only: an empty box, and no number is proposed. The rule for all other results stays as it is. */
const limitBox = (u, a) => [u.answers.limit === 'other' ? h('div', { cls: 'field' }, h('label', { for: 'q-limit-n' }, 'Fewest reads in a whole sample, for this file only'), h('input', { type: 'text', id: 'q-limit-n', inputmode: 'numeric', maxlength: 10, autocomplete: 'off', value: u.limitText || '', oninput: e => { u.limitText = e.target.value; const t = e.target.value.replace(/,/g, '').trim(); u.set.limit = /^\d+$/.test(t) ? Number(t) : null; checkUp(); render(); } })) : null,
  u.answers.limit === 'other' && !a.answer && u.limitText ? h('p', { cls: 'error', role: 'alert' }, 'Write a whole number, 1 or more.') : null, h('p', { cls: 'help' }, 'What you choose here is for this file only. It is written in the history and on each result. An administrator changes the rule for all results under Settings.')];
/** Things only a person can know. Nothing is stored before each one has an answer. */
function questions(u) {
  const lab = !!u.check.lab;
  return u.check.asks.map(a => a.id === 'gone' ? goneList(u, a) : h('fieldset', { cls: 'question', id: 'ask-' + a.id }, h('legend', {}, a.text),
    a.choices.map(([v, t]) => h('p', { cls: 'check' }, h('input', { type: 'radio', name: 'q-' + a.id, id: `q-${a.id}-${v}`, checked: a.answer === v || (a.id === 'limit' && u.answers.limit === v), onchange: () => { u.answers = { ...u.answers, [a.id]: v }; checkUp(); render(); if (a.id === 'limit' && v === 'other') $('q-limit-n').focus(); } }), h('label', { for: `q-${a.id}-${v}` }, t))),
    a.id === 'limit' ? limitBox(u, a) : null,
    a.rows.length > 0 && h('details', {}, h('summary', {}, `See ${a.rows.length === 1 ? (lab && !a.lines ? 'it' : 'the row') : `the ${num(a.rows.length)} ${lab && !a.lines ? 'results' : 'rows'}`}`), h('ul', { cls: 'plain' }, (a.lines || a.rows.slice(0, 100).map(n => lab ? u.check.brief(n) : `Row ${n}: ${u.check.brief(n)}`)).map(t => h('li', {}, t)), a.rows.length > 100 && h('li', {}, `And ${num(a.rows.length - 100)} more.`)))));
}
/** Species of this file that are not in the list yet. An administrator sees them and adds them with one button; the file is checked again at once. */
function missingSpecies(u) {
  const list = u.check.missing || []; if (!list.length || u.read.problem) return null;
  if (!can('species')) return h('div', { cls: 'callout', id: 'ms' }, h('p', {}, `Not in your species list: ${R.listed(list.map(m => m.name), 12)}. If the names are right, ask an administrator to open this file and add them.`));
  const names = Object.values(S.species).map(s => s.name), add = u.add = u.add || {};
  for (const m of list) if (!add[m.name]) { const near = R.nearest(m.name, names); add[m.name] = { on: !near, near, common: m.common, group: m.group || 'Other' }; }
  const on = list.filter(m => add[m.name].on), groups = R.GROUPS.map(g => [g, g]);
  return h('section', { cls: 'card', id: 'ms', 'aria-labelledby': 'ms-h' }, h('h2', { id: 'ms-h' }, `${many(list.length, 'species', 'species')} not in your list`), h('p', {}, 'Are these names right? Then add them here. The file is checked again at once.'),
    list.length > 1 ? h('div', { cls: 'inline' }, field('ms-all', 'Group for all of them', select([['', 'Choose'], ...groups], '', e => { if (e.target.value) for (const m of list) add[m.name].group = e.target.value; render(); }))) : null,
    table('Species that are not in the list', ['Add', 'Scientific name', 'Common name', 'Group'], list.map((m, i) => { const a = add[m.name]; return [h('input', { type: 'checkbox', id: 'ms-on-' + i, checked: a.on, 'aria-label': `Add ${m.name}`, onchange: e => { a.on = e.target.checked; render(); } }),
      h('div', {}, h('i', {}, m.name), a.near ? h('p', { cls: 'soft' }, `Close to “${a.near}”. The same animal? Then correct the file.`) : null), h('input', { type: 'text', id: 'ms-common-' + i, value: a.common, maxlength: 80, autocomplete: 'off', 'aria-label': `Common name of ${m.name}`, oninput: e => { a.common = e.target.value; } }), h('select', { id: 'ms-group-' + i, 'aria-label': `Group of ${m.name}`, onchange: e => { a.group = e.target.value; } }, groups.map(([v, t]) => h('option', { value: v, selected: v === a.group }, t)))]; }), 'fresh'),
    h('div', { cls: 'row' }, btn('ms-add', on.length ? `Add ${on.length === 1 ? 'this species' : `these ${num(on.length)} species`}` : 'Add these species', () => change(s => R.addSpecies(s, on.map(m => ({ name: m.name, common: add[m.name].common, group: add[m.name].group })), u.name, who()), `${many(on.length, 'species', 'species')} added to your list. The file was checked again.`), 'main', { disabled: !on.length })), h('p', { cls: 'soft' }, 'Without a common name, the scientific name is shown. You can change all of this later under Settings, Species.'));
}
function pageChecked(u) {
  const c = u.check, forget = btn('forget', c.ok ? 'Do not store it' : 'Forget this file', () => { ui.up = null; render(); top1(); }, 'quiet'), n = c.good.length;
  const things0 = c.lab ? 'result' : 'row', human = c.human ? h('p', {}, `${many(c.human, c.book ? 'sequence' : 'row')} ${c.human === 1 ? 'is' : 'are'} human DNA. We set ${c.human === 1 ? 'it' : 'them'} aside. ${c.human === 1 ? 'It is' : 'They are'} not stored and not shown.`) : null;
  const told = [...(u.read.notes || []), ...c.notes.filter(t => c.problems.length || !/^[\d,]+ columns? (is|are) left out:/.test(t))]; const notes = c.book && told.length > 1 ? h('div', { cls: 'callout', id: 'know' }, folding(u, 'know-list', `Good to know (${told.length})`, h('ul', { cls: 'plain' }, told.map(t => h('li', {}, t))))) : told.map(t => h('p', { cls: 'callout' }, t));
  const tidied = c.tidied.length ? h('details', {}, h('summary', {}, `What we tidied (${num(c.tidied.length)})`), h('ul', { cls: 'plain' }, c.tidied.slice(0, 300).map(t => h('li', {}, t)), c.tidied.length > 300 && h('li', {}, `And ${num(c.tidied.length - 300)} more of the same kind.`))) : null;
  const same = c.same ? h('p', {}, `${many(c.same, things0)} ${c.same === 1 ? 'is' : 'are'} stored already with the same values. ${c.same === 1 ? 'It stays as it is' : 'They stay as they are'}.`) : null, left = c.left ? h('p', {}, `${c.book ? many(c.left, 'sample, sequence or number', 'samples, sequences or numbers') : many(c.left, 'row')} ${c.left === 1 ? 'is' : 'are'} left out, as you said.`) : null;
  const controls = c.controls ? h('p', { id: 'controls' }, c.clean === c.controls ? (c.controls === 1 ? 'The control sample is clean: nothing was found in it.' : `All ${c.controls} control samples are clean: nothing was found in them.`) : `${many(c.controls, 'control sample')}: ${c.clean ? `${c.clean} clean, ` : ''}${c.controls - c.clean} with DNA in ${c.controls - c.clean === 1 ? 'it' : 'them'}.`) : null;
  const things = c.lab ? 'result' : 'row', again = c.lab ? btn('lab-back', 'Change the samples', () => { u.ready = false; u.replace = false; render(); top1(); }, 'quiet') : null, made = c.book && n + c.same ? h('p', {}, `From ${many(c.lab.samples, 'sample')} we made ${many(n + c.same, 'result')}.`) : c.lab && n + c.same ? h('p', {}, `From ${many(c.lab.species, 'species', 'species')} and ${many(c.lab.samples, 'sample column')} we made ${many(n + c.same, 'result')}.`) : null;
  if (c.onlyHuman) return [title('Nothing to store in this file'), h('section', { cls: 'card', id: 'result', tabindex: '-1' }, human, h('div', { cls: 'row' }, forget))];
  if (!c.problems.length) {
    const todo = stillToDo({ ...u, sheets: u.read.lab && u.read.lab.sheets, sheet: u.read.sheet }), open = c.asks.filter(a => !a.answer).length, stop = c.asks.some(a => a.answer === 'stop'), head = open ? `${many(open, 'question')} before we store this` : stop ? 'This file needs a correction first' : !n && c.removing ? `${many(c.gone.length, 'stored result')} will be removed` : !n ? (c.same ? 'These results are stored already' : 'Nothing is left to store') : n === 1 ? `The ${things} is fine` : c.book ? `${num(n)} results are ready to store` : `All ${num(n)} ${things}s are fine`;
    return [title(head), h('section', { cls: 'card' + (c.ok ? ' done' : ''), id: 'result', tabindex: '-1' },
      h('p', { cls: 'soft file' }, u.name), made, questions(u), missingSpecies(u), human, left, same, controls, open || !n && !c.same ? null : totalsTable(u), todo.length ? h('p', { cls: 'callout', id: 'todo' }, todoText(todo)) : null,
      c.ok && n ? facts(whereTo(n, u.waits, u.controls, false, u.rules, u.empties, c.limit)) : null, c.ok && c.removing ? h('p', {}, `${many(c.gone.length, 'stored result')} will be removed.`) : null,
      c.ok && u.moved ? h('p', { cls: 'callout' }, `This file also changes how ${many(u.moved, 'stored result')} should be seen. ${u.moved === 1 ? 'It moves' : 'They move'} to “Needs a second look”.`) : null,
      c.replaced ? h('div', { cls: 'callout' }, h('p', {}, `${many(c.replaced, 'stored result')} will get new values. The old ones stay in the history.`), h('details', {}, h('summary', {}, 'See what changes'), diffTable(c))) : null,
      notes, tidied, !n && c.same && !c.left && !c.gone.length ? h('p', { cls: 'lead' }, 'There is nothing to do. Every value in this file is the same as what is stored.') : h('p', { cls: 'strong' }, 'Nothing is stored yet.'),
      h('div', { cls: 'row' }, n || !c.same || c.removing ? btn('store', open || stop ? 'Store these results' : !n && c.removing ? 'Store this change' : `Store ${n === 1 ? 'this result' : `these ${num(n)} results`}`, storeUp, 'main large', { disabled: !c.ok, 'aria-describedby': c.ok ? null : 'why-not' }) : null, stop || !n ? chooser('choose', stop ? 'Upload the corrected file' : 'Choose another file', 'second large') : null, again, forget),
      !c.ok && (n || !c.same || open) ? h('p', { cls: 'soft', id: 'why-not' }, open ? `Answer the ${open === 1 ? 'question' : 'questions'} above first. ${c.book ? 'To change what a sample is, press “Change the samples”.' : 'If it is yes for some rows and no for others, correct the file and upload it again.'}` : stop ? 'Correct the file in Excel first. Then upload it here again.' : 'No row is left after your answers.') : null)];
  }
  const rows = c.problems.filter(p => p.row), whole = c.problems.length - rows.length, only = c.canReplace, lines = ui.moreProblems ? c.problems.map(p => p.text) : c.grouped.slice(0, 25), folded = c.problems.length > c.grouped.length;
  const head = u.read.problem ? 'This file cannot be used yet' : only ? `${many(c.diffs.length, 'stored result')} ${c.diffs.length === 1 ? 'has' : 'have'} other values in this file` : c.bad ? `${many(c.bad, 'row')} ${c.bad === 1 ? 'needs' : 'need'} a fix` : c.problems.some(p => p.code === 'heading') ? 'The headings need a fix' : 'This file needs a fix';
  if (only) return [title(head), h('section', { cls: 'card', id: 'result', tabindex: '-1' }, h('p', { cls: 'soft file' }, u.name),
    h('p', { cls: 'lead' }, `Did you correct this file? Look at the old and the new values first. ${c.diffs.length === 1 ? 'The result is' : 'These results are'} from the marker ${R.listed(markersOf(c))}.`), c.lab ? h('p', {}, `Is this sheet from another marker? Then choose “Change the samples” and set the right one. The results of ${R.listed(markersOf(c))} stay as they are.`) : null, diffTable(c), same, n ? h('p', {}, `${many(n, things)} ${n === 1 ? 'is' : 'are'} new.`) : null, human, notes, h('p', { cls: 'soft' }, 'If something was stored before and is not in this file any more, we ask about it in the next step.'),
    h('p', { cls: 'strong' }, 'Nothing was stored.'), h('p', {}, 'If this is a new visit to the pond and not a correction, give its samples new IDs and upload the file again.'),
    h('div', { cls: 'row' }, btn('replace', `Replace ${c.diffs.length === 1 ? 'the old result' : `the ${num(c.diffs.length)} old results`} of ${R.listed(markersOf(c))}`, () => { u.replace = true; ui.moreProblems = false; checkUp(); render(); top1(); }, 'main'), chooser('choose', 'Upload another file', 'second'), again, forget), h('p', { cls: 'soft' }, 'The old results stay in the history, and you can undo it.'))];
  return [title(head), h('section', { cls: 'card', id: 'result', tabindex: '-1' }, h('p', { cls: 'soft file' }, u.name),
    u.read.problem || c.wide || c.lab ? null : h('p', { cls: 'lead' }, whole ? `${many(whole, 'thing')} to fix for the whole file${c.bad ? `, and ${many(c.bad, 'row')}` : ''}.` : `${many(n, 'row')} ${n === 1 ? 'is' : 'are'} fine. ${many(c.bad, 'row')} ${c.bad === 1 ? 'needs' : 'need'} a fix.`),
    h('p', { cls: 'strong' }, 'Nothing was stored.'), human, notes,
    h('ol', { cls: 'problems', 'aria-label': 'What to fix' }, lines.map(t => h('li', {}, t))), missingSpecies(u),
    !ui.moreProblems && (folded || c.grouped.length > lines.length) ? btn('more-problems', `Show each of the ${num(c.problems.length)}`, () => { ui.moreProblems = true; render(); }, 'quiet') : null,
    h('div', { cls: 'row' }, u.read.problem || c.wide || c.lab ? null : btn('marked', 'Download my file with the fixes marked', () => save(u.name.replace(/\.xls[xm]$/i, '') + '-to-fix.xlsx', Excel.marked(X, u.read, c.problems), XLSX_TYPE), 'main'), chooser('choose', 'Upload the corrected file', u.read.problem || c.lab ? 'main' : 'second'), again, forget),
    u.read.problem || c.wide ? h('p', { cls: 'soft' }, 'Not sure how the file should look? ', btn('dl-template', 'Download the template', getTemplate, 'quiet')) : tidied)];
}
const RULE_SAYS = { names: () => 'two names for one sequence', closest: () => 'a closest match with another name', marker: () => 'the marker is not known yet', match: () => `no percent match in the file, or one under ${num(S.rules.main.match)}`, coverage: () => `no percent coverage in the file, or one under ${num(S.rules.main.coverage)}`, sampleReads: limit => `fewer than ${num(limit || S.rules.main.sampleReads)} reads in the whole sample`, rowReads: () => `fewer than ${num(S.rules.main.rowReads)} reads in the row`, replicates: () => `good matches in fewer than ${num(S.rules.main.replicates)} replicates or bottles`, control: () => 'the same species in a control sample' };
/** Where the results of a file go, or went: map, second look, or only the list. rules: how many wait because of which rule */
function whereTo(n, waits, controls, done, rules = {}, empties = 0, limit = null) {
  const go = n - waits - controls - empties, all = go === n, is = (k, one, more) => k === 1 ? one : more, list = Object.entries(rules).sort((a, b) => b[1] - a[1]);
  return [go && `${all ? is(n, 'It', 'All of them') : many(go, 'result')} ${done ? is(go, 'counts', 'count') + ' on the map and in the charts now' : is(go, 'goes', 'go') + ' straight to the map and charts'}.`,
    waits && `${waits === n ? is(n, 'It', `All ${num(n)}`) : many(waits, 'result')} ${done ? is(waits, 'waits', 'wait') : 'will wait'} in “Needs a second look”${list.length ? `, because of ${list.length === 1 ? 'this rule' : 'these rules'}: ${R.listed(list.map(([id, k]) => `${RULE_SAYS[id](limit)} (${many(k, 'result')})`))}` : ', because a confidence rule asks for it'}.${list.reduce((t, [, k]) => t + k, 0) > waits ? ' Some miss more than one rule.' : ''}${done && waits === n ? ' Until then the map does not show them.' : ''}`,
    empties && `${many(empties, 'sample')} had no result. The map page ${done ? 'counts' : 'will count'} ${empties === 1 ? 'it' : 'them'} as taken, without a result.`,
    controls && `${many(controls, 'result')} ${is(controls, 'is from a control sample. It is kept in “All results” and never counts', 'are from control samples. They are kept in “All results” and never count')} on the map.`].filter(Boolean);
}
/** One sentence stays a sentence, more of them become a list that is quick to read. */
const facts = list => list.length > 1 ? h('ul', { cls: 'facts' }, list.map(t => h('li', {}, t))) : h('p', {}, list);
async function storeUp() {
  const u = ui.up; if (!u || u.stage !== 'checked') return; if (u.rev !== rev) checkUp(); if (!u.check.ok) return render();
  const count = u.check.good.length, { waits, controls, rules, empties } = u, gone = u.check.removing ? u.check.gone.length : 0, sheet = u.read.sheet, before = ui.done[u.key]; if (u.read.lab) ui.done[u.key] = [...(before || []), sheet];
  ui.up = { stage: 'stored', count, waits, controls, rules, empties, limit: u.check.limit, gone, name: u.name, bytes: u.bytes, key: u.key, sheet, sheets: u.read.lab ? u.read.lab.sheets : [] };
  if (await change(s => R.storeUpload(s, u.check, u.name, who()), 'Stored.')) top1();
  else { ui.up = u; ui.done[u.key] = before; render(); }
}

// ---------- page: second look ----------
/** Two names for one sequence: one button for each. A name that is not in the list cannot be stored, and the page says what to do. */
function nameButtons(r) {
  return r.names.map((n, i) => { const s = R.findName(S, n); return s ? btn(`n-${i}-${r.id}`, s.rank ? s.common[0].toUpperCase() + s.common.slice(1) : `It is ${s.common}`, () => change(st => R.pickName(st, r.id, s.id, who()), `Stored as ${s.common}. It counts on the map now.`), 'second small', { 'aria-label': `Sample ${r.sample}: it is ${s.common}. This keeps the result.` }) : h('p', { cls: 'soft' }, `“${n}” is not in your species list. If it is right, an administrator adds it under Settings, Species, with this common name. Then its button is here.`); });
}
function pageLook() {
  const st = R.statuses(S), rows = Object.values(S.rows).filter(r => st.get(r.id).status === 'wait');
  if (!rows.length) return [title('Nothing needs a second look'), h('p', {}, 'No result waits. Each one passed the confidence rules, was looked at by a person, or is from a control sample.'), h('p', {}, link('#/map', 'See the map'))];
  const by = new Map(); for (const r of rows.sort((a, b) => a.date < b.date ? 1 : a.date > b.date ? -1 : a.sample.localeCompare(b.sample))) by.set(r.sample, [...(by.get(r.sample) || []), r]);
  const act = (ids, say) => change(s => R.decide(s, ids, say, who()), say === 'keep' ? `${many(ids.length, 'result')} kept. ${ids.length === 1 ? 'It counts' : 'They count'} in maps and charts now.` : `${many(ids.length, 'result')} left out of maps and charts. ${ids.length === 1 ? 'It stays' : 'They stay'} in “All results”.`);
  let room = ui.looks; const groups = []; for (const [sample, list] of by) { if (room <= 0) break; groups.push([sample, list, list.slice(0, room)]); room -= list.length; } const after = rows.length - groups.reduce((n, g) => n + g[2].length, 0);
  return [title(`${many(rows.length, 'result')} ${rows.length === 1 ? 'needs' : 'need'} a second look`), h('p', {}, 'These rows were stored, but a confidence rule says a person should decide. Until then they do not count in maps and charts. ', can('rules') ? link('#/settings/rules', 'See or change the rules') : null),
    groups.map(([sample, list, shown], i) => { const ids = list.map(r => r.id), sure = list.filter(r => !R.isOpen(r)).map(r => r.id), reps = list.some(r => !r.bottles), why = r => st.get(r.id).why.map(w => w.text).join(' '), all = list.length > 1 && list.every(r => why(r) === why(list[0])); return h('section', { cls: 'card', 'aria-labelledby': 'g' + i }, h('div', { cls: 'split' }, h('div', {}, h('h2', { id: 'g' + i }, `Sample ${sample}`), h('p', { cls: 'soft' }, `${R.siteName(S, list[0].site)}${list[0].spot ? ` (${list[0].spot} in the lab’s file)` : ''}, ${dateText(list[0].date)}`), list[0].note ? h('p', { cls: 'soft' }, `Note of the lab: ${list[0].note}`) : null),
      can('decide') && list.length > 1 && h('div', { cls: 'row' }, sure.length > 1 ? btn('ka-' + i, sure.length < list.length ? `Keep the ${sure.length} with one name` : `Keep all ${list.length}`, () => act(sure, 'keep')) : null, btn('oa-' + i, `Leave out all ${list.length}`, () => act(ids, 'out'))) ),
      all ? h('p', { cls: 'means' }, `All ${num(list.length)} wait for the same reason: ${why(list[0])}`) : null,
      table(`Results of sample ${sample} that wait`, ['Species', 'Reads', ...(reps ? ['Replicate'] : []), ...(all ? [] : ['Why']), 'Your decision'], shown.map(r => {
        return [rowText(r), num(r.reads), ...(reps ? [r.bottles ? '' : String(r.replicate)] : []), ...(all ? [] : [h('span', {}, why(r))]), can('decide') ? h('div', { cls: 'row tight' + (R.isOpen(r) ? ' names' : '') }, R.isOpen(r) ? nameButtons(r) : btn('k-' + r.id, 'Keep', () => act([r.id], 'keep'), 'second small', { 'aria-label': `Keep ${commonOf(r)}, sample ${r.sample}${R.repText(r)}` }), btn('o-' + r.id, 'Leave out', () => act([r.id], 'out'), 'second small', { 'aria-label': `Leave out ${commonOf(r)}, sample ${r.sample}${R.repText(r)}` })) : 'Data entry or administrator decides']; }), 'looks'), shown.length < list.length ? h('p', { cls: 'soft' }, `And ${num(list.length - shown.length)} more of this sample.`) : null); }),
    after ? btn('more-looks', `Show more (${num(after)} left)`, () => { ui.looks += 200; render(); }) : null];
}

// ---------- page: map ----------
const DARK = ['#a9cddb', '#6fa9c0', '#3b829f', '#1d5b73', '#0f3646'];
function circleOf(p, points, by) {
  const v = by === 'species' ? p.species : p.reads, max = Math.max(...points.map(q => by === 'species' ? q.species : q.reads), 1), share = v / max;
  return p.waiting && !p.samples ? { radius: 9, wait: true, fill: '#fbeecb', v: 0 } : !p.sampled ? { radius: 4, dot: true, v: 0 } : v ? { radius: by === 'colour' ? 15 : 8 + 20 * Math.sqrt(share), fill: by === 'colour' ? DARK[Math.min(4, Math.floor(share * 4.999))] : '#1d5b73', v } : { radius: 7, fill: null, v: 0 };
}
const WAITS = 'waiting for a second look', labelOf = p => circleOf(p, [p], 'reads').wait ? [p.name, WAITS] : [p.name];
/** Puts each name beside its circle where it covers no other name, no other circle and no map button. */
function placeNames(points, by, w, height, font) {
  const g = document.createElement('canvas').getContext('2d'), { map } = ui.map, shared = (a, b) => Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x)) * Math.max(0, Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y)); g.font = font;
  const spots = points.map(p => { const a = map.latLngToContainerPoint([p.lat, p.lon]), r = circleOf(p, points, by).radius + 2; return { p, r, cx: a.x, cy: a.y, x: a.x - r, y: a.y - r, w: 2 * r, h: 2 * r }; }), taken = [{ x: 0, y: 0, w: 50, h: 82 }, { x: w - 330, y: height - 24, w: 330, h: 24 }], out = new Map();
  for (const s of [...spots].sort((a, b) => b.cx - a.cx)) {
    const label = labelOf(s.p), tw = Math.max(...label.map(t => g.measureText(t).width)) + 18, h = 26 + 18 * (label.length - 1), sides = { right: [s.cx + s.r + 4, s.cy - h / 2], left: [s.cx - s.r - 4 - tw, s.cy - h / 2], bottom: [s.cx - tw / 2, s.cy + s.r + 4], top: [s.cx - tw / 2, s.cy - s.r - 4 - h] };
    const cost = ([x, y]) => { const b = { x, y, w: tw, h }; return (x < 2 || y < 2 || x + tw > w - 2 || y + h > height - 2 ? 1e5 : 0) + [...taken, ...spots.filter(t => t !== s)].reduce((n, t) => n + shared(b, t), 0); };
    const best = Object.keys(sides).reduce((a, b) => cost(sides[b]) < cost(sides[a]) ? b : a), [x, y] = sides[best]; taken.push({ x, y, w: tw, h }); out.set(s.p.id, { side: best, x, y, w: tw, h, r: s.r });
  }
  return out;
}
function pageMap(q) {
  const f = { ...pick(q), fresh: q.get('new') || '' }, by = ['reads', 'colour', 'species'].includes(q.get('by')) ? q.get('by') : 'reads', st = R.statuses(S), one = f.species && S.species[f.species];
  const secret = s => s.sensitive && R.hidesPlaces(role), shut = one && secret(one), away = R.hidesPlaces(role) && Object.values(S.species).some(s => s.sensitive && (!f.show || s.group === f.group)), wrong = wrongRange(f);
  const view = R.hidesPlaces(role) ? R.withoutSensitive(S) : S, points = R.mapPoints(view, f, st), found = points.filter(p => p.samples), what = one ? one.common : f.group ? groupWord[f.group] : 'All species';
  const fresh = points.filter(p => p.fresh), news = f.fresh ? Object.values(view.rows).filter(r => r.upload === f.fresh) : [], waiting = news.filter(r => st.get(r.id).status === 'wait').length;
  const mapBox = ui.map ? ui.map.box : h('div', { id: 'map', role: 'region', 'aria-label': 'Map. The list next to it says the same.' });
  ui.drawMap = () => drawMap(points, by, away);
  const all = [...R.readsBySpecies(found.length ? R.counted(view, f, st) : [])].sort((a, b) => b[1] - a[1]);
  const top = [title('Map'),
    filters(field('m-show', 'Show', h('select', { onchange: e => setQuery({ show: e.target.value }) }, h('option', { value: '', selected: !f.show }, 'All species'), h('optgroup', { label: 'A group' }, usedGroups().map(g => h('option', { value: g, selected: f.group === g }, groupWord[g]))), h('optgroup', { label: 'One species' }, Object.values(S.species).filter(s => !secret(s)).sort((a, b) => a.common.localeCompare(b.common)).map(s => h('option', { value: s.id, selected: f.species === s.id }, s.rank ? s.common : `${s.common} (${s.name})`))))),
      [dayField('m-from', 'From', f.from, 'from'), dayField('m-to', 'To', f.to, 'to'),
      field('m-by', 'Circles', select([['reads', 'Bigger: more reads'], ['colour', 'Darker: more reads'], ['species', 'Bigger: more species']], by, e => setQuery({ by: e.target.value === 'reads' ? '' : e.target.value })))],
      (f.show || f.from || f.to) && btn('m-clear', 'Show everything', () => { clearDays(); setQuery({ show: '', from: '', to: '' }); }, 'quiet')), wrong];
  // somebody who may not see a species gets no map, no table and no “not found”: each of them would say something
  if (shut) return [...top, h('p', { cls: 'callout', id: 'shut' }, `This species is not shown here. ${R.HIDDEN_SAY}`)];
  if (wrong) return top;
  return [...top,
    away && h('p', { cls: 'callout' }, `Species marked sensitive are not on this map. ${R.HIDDEN_SAY}`),
    news.length ? h('div', { cls: 'callout news' }, h('p', {}, `${many(news.length, 'new result')} from ${R.hidesPlaces(role) ? 'one upload' : `“${news[0].file}”`}: ${fresh.map(p => p.name).join(', ')}. A gold ring on the map shows where.${waiting ? ` ${num(waiting)} of them ${waiting === 1 ? 'waits' : 'wait'} for a second look and ${waiting === 1 ? 'does' : 'do'} not count yet.` : ''}`), btn('m-news', 'Hide the gold rings', () => setQuery({ new: '' }), 'quiet')) : null,
    h('div', { cls: 'mapside' }, h('div', {}, mapBox, h('p', { cls: 'soft', id: 'map-note' }, `A filled circle: found there. ${points.some(p => p.sampled && !p.samples && !p.waiting) ? (away ? 'A ring: samples were taken, and nothing that this map shows was found. ' : 'A ring: samples were taken, not found. ') : ''}${points.some(p => p.waiting && !p.samples) ? 'A dashed ring: there are results, and they wait for a second look. ' : ''}${points.some(p => !p.sampled && !p.waiting) ? `A small gray dot: no checked results ${f.from || f.to ? 'in this time' : 'yet'}${points.some(p => p.empty && !p.sampled && !p.waiting) ? ', or sampled and no result' : ''}. ` : ''}Reads are not animals.`), btn('m-all', 'Show all sites again', showAll, 'quiet')),
      h('section', { 'aria-labelledby': 'list-h' }, h('h2', { id: 'list-h', 'data-say': true }, `${what}, ${rangeText(f)}`),
        !points.some(p => p.sampled) && h('p', {}, points.some(p => p.waiting) ? 'No checked results. All of them wait for a second look.' : f.from || f.to ? 'No checked results in this time. Choose other dates.' : 'No checked results yet.'),
        points.length ? table(`${what} at each site`, ['Site', one ? 'Found' : 'Species', 'Identified reads', 'Samples'], points.map(p => [h('span', {}, btn('at-' + p.id, p.name, () => showSite(p), 'quiet', { 'aria-label': `${p.name}, show on the map` }), p.fresh ? h('span', { cls: 'tag new' }, 'New') : null), p.waiting && !p.samples ? h('span', { cls: 'tag look' }, toLook('Waiting for a second look')) : p.empty && !p.sampled ? h('span', { cls: 'tag off' }, 'Sampled, no result') : [one ? (!p.sampled ? 'No checked results' : p.reads ? 'Yes' : 'No') : String(p.species) + (p.groups ? ` and ${many(p.groups, 'group')}` : ''), p.waiting ? h('p', { cls: 'soft' }, toLook(`${num(p.waiting)} more ${p.waiting === 1 ? 'waits' : 'wait'} for a second look`)) : null], num(p.reads), one ? [`${p.samples} of ${p.sampled}`, p.empty ? h('p', { cls: 'soft' }, `${num(p.empty)} more without a result`) : null] : [String(p.taken), p.held ? h('p', { cls: 'soft' }, toLook(`${num(p.held)} waiting`)) : null, p.empty ? h('p', { cls: 'soft' }, `${num(p.empty)} without a result`) : null]]), 'narrow') : h('p', {}, 'No sites yet. An administrator can add one under Settings.'),
        one && one.sensitive ? h('p', { cls: 'soft' }, 'This species is marked sensitive, so its map is not given out as a picture.') : points.length ? [h('div', { cls: 'row' }, btn('map-png', 'Save the map as a picture', () => mapPicture(by, `${what}, ${rangeText(f)}`))), h('p', { cls: 'soft' }, SEND)] : null)),
    all.length ? h('section', {}, h('h2', {}, one ? 'Read more about it' : `The ${many(all.filter(([id]) => !R.isGroup(S, id)).length, 'species', 'species')}${all.some(([id]) => R.isGroup(S, id)) ? ` and ${many(all.filter(([id]) => R.isGroup(S, id)).length, 'group')}` : ''} behind this map`), table('Species with links', ['Species', 'Reads', 'Found at', 'Read more'], all.map(([id, reads]) => [speciesText(id), num(reads), found.filter(p => p.list.some(l => l.id === id)).map(p => p.name).join(', '), h('span', { cls: 'links' }, R.linksFor(S.species[id]).map(([t, u]) => out(u, t)))])))
      : one ? h('section', {}, h('h2', {}, 'Read more about it'), h('p', {}, speciesText(one.id)), h('p', { cls: 'links' }, R.linksFor(one).map(([t, u]) => out(u, t)))) : null,
    savedViews('map')];
}
/** From the list to the map: the site in the middle, its box open, and the map on the screen. */
function showSite(p) { const m = ui.map && ui.map.marks.get(p.id); if (!m) return; ui.map.map.panTo([p.lat, p.lon], { animate: false }); m.openPopup(); const r = ui.map.box.getBoundingClientRect(); if (r.top < 84 || r.bottom > innerHeight) ui.map.box.scrollIntoView({ block: 'start' }); }
function showAll() { if (!ui.map) return; const b = Object.values(S.sites).map(s => [s.lat, s.lon]); ui.map.map.closePopup(); if (b.length) ui.map.map.fitBounds(b, { padding: [60, 60], maxZoom: 14, animate: false }); }
/** Words that lead to the list where a person decides, for those who may open it. */
const toLook = t => can('decide') ? link('#/look', t) : t;
function drawMap(points, by, away) {
  const box = $('map'); if (!box) return;
  if (!ui.map) {
    const map = window.L.map(box, { scrollWheelZoom: false, minZoom: 11, maxZoom: 16, zoomAnimation: false, fadeAnimation: false });
    map.attributionControl.setPrefix(false);
    const tiles = window.L.tileLayer('https://basemap.nationalmap.gov/arcgis/rest/services/USGSTopo/MapServer/tile/{z}/{y}/{x}', { maxZoom: 16, crossOrigin: '', attribution: 'Map: U.S. Geological Survey, The National Map' });
    let good = 0, bad = 0; tiles.on('tileload', () => { good++; $('map-off') && $('map-off').remove(); }); tiles.on('tileerror', () => { bad++; if (!good && bad === 1 && $('map-note')) $('map-note').before(h('p', { cls: 'callout', id: 'map-off' }, 'The background map did not load. The pond outlines and the circles are still right.')); });
    tiles.addTo(map);
    for (const p of D.ponds) window.L.polygon(p.rings, { color: '#1d5b73', weight: 1.5, fillColor: '#7fb4c9', fillOpacity: .25, interactive: false }).addTo(map);
    map.on('zoomend', () => ui.map && route().page === 'map' && ui.drawMap());
    ui.map = { map, box, layer: window.L.layerGroup().addTo(map), key: '' };
  }
  const { map, layer } = ui.map, key = Object.values(S.sites).map(s => [s.lat, s.lon]).join();
  map.invalidateSize({ animate: false });
  if (ui.map.key !== key) { showAll(); ui.map.key = key; }
  layer.clearLayers(); ui.map.marks = new Map(); const names = placeNames(points, by, box.clientWidth, box.clientHeight, `600 14px ${Charts.FONT}`);
  for (const p of [...points].sort((a, b) => b.reads - a.reads)) {
    const c = circleOf(p, points, by), m = window.L.circleMarker([p.lat, p.lon], c.dot ? { radius: c.radius, color: '#fff', weight: 1.5, fillColor: '#51606a', fillOpacity: 1 } : c.wait ? { radius: c.radius, color: '#7a5600', weight: 2.5, dashArray: '4 4', fillColor: c.fill, fillOpacity: 1, className: 'waits' } : { radius: c.radius, color: c.fill && by !== 'colour' ? '#fff' : '#0f3646', weight: c.fill ? 2 : 3, fillColor: c.fill || '#fff', fillOpacity: c.fill ? .85 : .6 });
    if (p.fresh) window.L.circleMarker([p.lat, p.lon], { radius: c.radius + 5, color: '#c98a00', weight: 4, fill: false, interactive: false, className: 'fresh' }).addTo(layer);
    const at = names.get(p.id), top = p.list.slice(0, 5).map(l => S.species[l.id].common).join(', ');
    m.bindTooltip(h('span', {}, labelOf(p).map((t, i) => i ? h('small', {}, t) : t)), { permanent: true, direction: at.side, offset: { right: [at.r, 0], left: [-at.r, 0], bottom: [0, at.r], top: [0, -at.r] }[at.side], className: 'site-name' });
    m.bindPopup(h('div', {}, h('b', {}, p.name), h('p', {}, p.reads ? `${many(p.species, 'species', 'species')}${p.groups ? ` and ${many(p.groups, 'group')}` : ''}, ${many(p.reads, 'identified read')}, ${many(p.samples, 'sample')}.` : p.waiting ? `${many(p.waiting, 'result')} ${p.waiting === 1 ? 'waits' : 'wait'} for a second look.` : !p.sampled && p.empty ? `Sampled, no result in ${many(p.empty, 'sample')}.` : !p.sampled ? 'No checked results to show.' : away ? `Nothing to show from ${many(p.sampled, 'sample')}.` : `Not found in ${many(p.sampled, 'sample')}.`), top && h('p', {}, `Most reads: ${top}.`), p.reads && p.waiting ? h('p', {}, `${num(p.waiting)} more ${p.waiting === 1 ? 'waits' : 'wait'} for a second look.`) : null), { maxWidth: Math.min(300, box.clientWidth - 110), autoPanPaddingTopLeft: [52, 12] });
    m.addTo(layer); ui.map.marks.set(p.id, m);
  }
}
async function mapPicture(by, name) {
  // a sensitive species does not leave on a picture either
  const f = pick(route().q), st = R.statuses(S), without = R.withoutSensitive(S), gone = R.counted(S, f, st).length - R.counted(without, f, st).length, points = R.mapPoints(without, f, st);
  const { map, box } = ui.map, w = box.clientWidth, h0 = box.clientHeight, k = 2, top = 46, c = document.createElement('canvas'), g = c.getContext('2d'), frame = box.getBoundingClientRect();
  const amount = p => by === 'species' ? many(p.species, 'species', 'species') : many(p.reads, 'read'), bold = `700 13px ${Charts.FONT}`, plain = `400 12px ${Charts.FONT}`, under = [];
  const add = (font, text) => { g.font = font; let line = ''; for (const word of text.split(' ')) { const next = line ? `${line} ${word}` : word; if (line && g.measureText(next).width > w - 24) { under.push([font, line]); line = word; } else line = next; } under.push([font, line]); };
  // the numbers go under the map: next to the circles they would cover them
  for (const p of points) add(plain, `${p.name}: ${p.waiting && !p.samples ? WAITS : p.sampled ? amount(p) : p.empty ? 'sampled, no result' : 'no checked results'}`);
  add(bold, 'ILLUSTRATIVE SAMPLE DATA. Invented numbers. Reads are not animals.'); add(plain, (gone ? 'Species marked sensitive are left out. ' : '') + 'Map: U.S. Geological Survey, The National Map'); const bottom = 20 * under.length + 18;
  c.width = w * k; c.height = (h0 + top + bottom) * k; g.scale(k, k); g.fillStyle = '#fff'; g.fillRect(0, 0, w, h0 + top + bottom);
  g.save(); g.beginPath(); g.rect(0, top, w, h0); g.clip(); g.fillStyle = '#dfe9ec'; g.fillRect(0, top, w, h0); g.translate(0, top);
  for (const img of box.querySelectorAll('img.leaflet-tile')) if (img.complete && img.naturalWidth) { const b = img.getBoundingClientRect(); g.drawImage(img, b.left - frame.left, b.top - frame.top, b.width, b.height); }
  for (const p of D.ponds) { g.beginPath(); for (const ring of p.rings) { ring.forEach((q, i) => { const a = map.latLngToContainerPoint(q); i ? g.lineTo(a.x, a.y) : g.moveTo(a.x, a.y); }); g.closePath(); } g.fillStyle = 'rgba(127,180,201,.25)'; g.fill('evenodd'); g.strokeStyle = '#1d5b73'; g.lineWidth = 1.5; g.stroke(); }
  g.font = `600 14px ${Charts.FONT}`; g.textBaseline = 'middle';
  const names = placeNames(points, by, w, h0, g.font);
  for (const p of points) { const a = map.latLngToContainerPoint([p.lat, p.lon]), z = circleOf(p, points, by); g.beginPath(); g.arc(a.x, a.y, z.radius, 0, 7); g.fillStyle = z.dot ? '#51606a' : z.fill || '#fff'; g.globalAlpha = z.dot || z.wait ? 1 : z.fill ? .85 : .6; g.fill(); g.globalAlpha = 1; g.strokeStyle = z.wait ? '#7a5600' : z.dot || (z.fill && by !== 'colour') ? '#fff' : '#0f3646'; g.lineWidth = z.fill || z.dot ? 2 : 3; g.setLineDash(z.wait ? [4, 4] : []); g.stroke(); g.setLineDash([]); }
  for (const p of points) { const n = names.get(p.id); g.fillStyle = 'rgba(255,255,255,.92)'; g.fillRect(n.x, n.y, n.w, n.h); g.fillStyle = '#1c2b33'; labelOf(p).forEach((t, i) => { g.font = `${i ? 400 : 600} ${i ? 13 : 14}px ${Charts.FONT}`; g.fillText(t, n.x + 9, n.y + 14 + 18 * i); }); }
  g.restore(); g.fillStyle = '#1c2b33'; g.textBaseline = 'alphabetic'; g.font = `600 17px ${Charts.FONT}`; g.fillText(name, 12, 30, w - 24);
  under.forEach(([font, line], i) => { g.font = font; g.fillText(line, 12, h0 + top + 22 + 20 * i, w - 24); });
  try { save(fileName('map ' + name) + '.png', await new Promise(ok => c.toBlob(ok, 'image/png'))); say(`Picture saved in your Downloads folder${gone ? ', without species marked sensitive' : ''}.`); } catch (e) { say('The picture could not be made. Try once more.'); }
}

// ---------- page: charts ----------
const siteColor = id => Object.keys(S.sites).indexOf(id);
function tipOn(node, lines) {
  const t = $('tip'), show = e => { t.replaceChildren(...lines.map((l, i) => h(i ? 'span' : 'b', {}, l))); t.hidden = false; const w = t.offsetWidth; t.style.left = Math.max(8, Math.min(innerWidth - w - 8, e.clientX + 14)) + 'px'; t.style.top = Math.max(8, e.clientY - t.offsetHeight - 12) + 'px'; };
  node.addEventListener('pointermove', show); node.addEventListener('pointerdown', show); node.addEventListener('pointerleave', () => { t.hidden = true; });
}
function pageCharts(q) {
  const f = { ...pick(q), species: '' }, wanted = q.get('what'), own = S.measures[wanted], metric = R.METRICS[wanted] || own ? wanted : 'richness', M = R.METRICS[metric], label = M ? M.label : R.measureHead(own), every = R.counted(S, f), open = every.filter(r => !R.isHidden(S, r)), rows = R.hidesPlaces(role) ? open : every, away = R.hidesPlaces(role) && Object.values(S.species).some(s => s.sensitive && (!f.group || s.group === f.group)), wrong = wrongRange(f);
  const waiting = R.counted(R.hidesPlaces(role) ? R.withoutSensitive(S) : S, f, R.statuses(S), ['wait']).length;
  const format = v => M ? v.toFixed(M.digits) : num(+v.toFixed(1)), sites = R.bySite(S, rows, metric).filter(s => s.value !== null), series = R.overTime(S, rows, metric), plain = M ? M.plain : 'The average of all samples at each site.';
  const colored = s => ({ ...s, color: siteColor(s.id) }), scope = `${f.group ? groupWord[f.group] + ', ' : ''}${rangeText(f)}`, wide = () => Math.max(280, ($('chart-a') || $('main')).clientWidth - ($('chart-a') ? 0 : 60));
  const grouped = [...new Set(rows.map(r => r.species))].filter(id => R.isGroup(S, id)).map(id => S.species[id].name);
  const note = (M ? plain + (metric === 'richness' ? '' : ' It counts reads, and reads are not animals.') : plain);
  // a picture leaves the house: it is drawn without the species marked sensitive, and says so
  const gone = open.length < every.length, sitesP = gone ? R.bySite(S, open, metric).filter(s => s.value !== null) : sites, seriesP = gone ? R.overTime(S, open, metric) : series, noteP = note + (gone ? ' Species marked sensitive are left out.' : '') + (grouped.length && M ? ' Groups whose species is open are not counted.' : '');
  const barsOf = (w, tip, sites) => Charts.bars(sites.map(colored), { w, label: `${label} by site. ${sites.map(s => `${s.name} ${format(s.value)}`).join(', ')}.`, format, tip }), linesOf = (w, tip, series) => Charts.lines(series.map(colored), { w, label: `${label} over time, one line for each site. The numbers are in the table below.`, format: v => num(+v.toFixed(2)), whole: metric === 'richness', dateText, tip });
  ui.drawCharts = () => { const a = $('chart-a'), b = $('chart-b'); if (!a) return; a.replaceChildren(barsOf(wide(), (n, s) => tipOn(n, [s.name, `${label}: ${format(s.value)}`, `${many(s.samples, 'sample')}, ${many(s.reads, 'identified read')}`]), sites)); b.replaceChildren(linesOf(b.clientWidth, (n, p) => tipOn(n, [p.name, dateText(p.date), `${label}: ${format(p.value)}`, many(p.samples, 'sample')]), series)); };
  const picture = async (make, name, legend) => { if (!sitesP.length) return say('Only species marked sensitive fit these choices, so there is no picture to give out.'); try { save(fileName(name) + '.png', await Charts.png(make(), { title: name, legend, note: noteP })); say(`Picture saved in your Downloads folder${gone ? ', without species marked sensitive' : ''}.`); } catch (e) { say('The picture could not be made. Try once more.'); } };
  const ids = R.sorted(S.sites), a = S.sites[q.get('a')] ? q.get('a') : ids[0] && ids[0].id, b = S.sites[q.get('b')] ? q.get('b') : (ids.find(s => s.id !== a) || {}).id;
  const setOf = id => [...R.readsBySpecies(rows.filter(r => r.site === id && !R.isGroup(S, r.species))).keys()], A = setOf(a), B = setOf(b), J = R.jaccard(A, B), names = list => list.map(id => S.species[id].common).sort().join(', ') || 'none';
  const both = A.filter(x => B.includes(x)), kinds = new Set([...A, ...B]).size, send = h('p', { cls: 'soft' }, SEND + (gone && !away ? ' It leaves out species marked sensitive.' : ''));
  return [title('Charts', h('div', { cls: 'row tight' }, ids.length > 1 && !wrong ? btn('to-compare', 'Compare two ponds', () => { $('cj').scrollIntoView({ block: 'start' }); $('j-a').focus({ preventScroll: true }); }) : null, link('#/words', 'What do these words mean?', 'quiet'))),
    filters(field('c-what', 'What to show', select([...Object.entries(R.METRICS).map(([k, m]) => [k, m.label]), ...R.sorted(S.measures).map(m => [m.id, R.measureHead(m)])], metric, e => setQuery({ what: e.target.value }))),
      [field('c-show', 'Animals', select([['', 'All species'], ...usedGroups().map(g => [g, groupWord[g]])], f.group, e => setQuery({ show: e.target.value }))), dayField('c-from', 'From', f.from, 'from'), dayField('c-to', 'To', f.to, 'to')],
      (f.group || f.from || f.to) && btn('c-clear', 'Show everything', () => { clearDays(); setQuery({ show: '', from: '', to: '' }); }, 'quiet')), wrong,
    away ? h('p', { cls: 'callout' }, `Species marked sensitive are not in these charts. ${R.HIDDEN_SAY}`) : null,
    wrong || !waiting ? null : h('p', { cls: 'soft', id: 'c-waits' }, toLook(`${many(waiting, 'result')} for these choices ${waiting === 1 ? 'waits' : 'wait'} for a second look`), ` and ${waiting === 1 ? 'is' : 'are'} not counted here.`),
    grouped.length && !wrong && M ? h('p', { cls: 'callout', id: 'c-groups' }, `${R.listed(grouped)} ${grouped.length === 1 ? 'is a group' : 'are groups'}, and the species is open. ${grouped.length === 1 ? 'It is' : 'They are'} on the map and in the lists, and not counted as a species here.`) : null,
    wrong ? null : !sites.length ? h('p', { cls: 'callout' }, own ? `No ${own.name.toLowerCase()} is stored yet. The template has the column now: download it, fill it in and upload it.` : 'No checked results for these choices. Choose other dates or animals.') : [
      h('section', { cls: 'card', 'aria-labelledby': 'ca' }, h('h2', { id: 'ca', 'data-say': true }, `${label} by site`), h('p', { cls: 'soft', 'data-say': true }, scope), h('div', { id: 'chart-a', cls: 'chart' }), h('p', { cls: 'means' }, plain), btn('png-a', 'Save as a picture', () => picture(() => barsOf(760, null, sitesP), `${label} by site, ${scope}`), 'second', { 'aria-label': `Save as a picture: ${label} by site` }), send),
      h('section', { cls: 'card', 'aria-labelledby': 'cb' }, h('h2', { id: 'cb' }, `${label} over time`), h('p', { cls: 'soft' }, scope), series.length > 1 && h('ul', { cls: 'legend' }, series.map(s => h('li', {}, dot(siteColor(s.id)), s.name))), h('div', { id: 'chart-b', cls: 'chart' }), h('p', { cls: 'means' }, metric === 'richness' ? 'A line that goes up means more species were found that day than the time before.' : M ? 'A line that goes up means a richer or more even mix than the time before.' : 'Each dot is the average of that day.'), btn('png-b', 'Save as a picture', () => picture(() => linesOf(900, null, seriesP), `${label} over time, ${scope}`, seriesP.map(s => ({ name: s.name, color: siteColor(s.id) }))), 'second', { 'aria-label': `Save as a picture: ${label} over time` }), send.cloneNode(true),
        h('details', {}, h('summary', {}, 'See the numbers as a table'), table(`${label} for each site and day`, ['Site', 'Day', label, 'Samples'], series.flatMap(s => s.points.map(p => [s.name, dateText(p.date), format(p.value), String(p.samples)])))))],
    h('p', { cls: 'callout' }, h('b', {}, 'Reads are not animals. '), 'A read is one time the lab machine saw a piece of DNA. More reads do not mean more fish.'),
    ids.length > 1 && !wrong && h('section', { cls: 'card', 'aria-labelledby': 'cj' }, h('h2', { id: 'cj' }, 'Compare two ponds'), h('div', { cls: 'filters' }, field('j-a', 'First pond', select(ids.map(s => [s.id, s.name]), a, e => setQuery({ a: e.target.value }))), field('j-b', 'Second pond', select(ids.map(s => [s.id, s.name]), b, e => setQuery({ b: e.target.value })))),
      a === b ? h('p', {}, 'Choose two different ponds.') : J === null ? h('p', {}, 'No checked results at these two ponds for these choices.') : [h('p', { cls: 'big' }, `${both.length} of ${many(kinds, 'species', 'species')}`, h('span', {}, ' found at both ponds')),
        h('dl', { cls: 'three' }, h('div', {}, h('dt', {}, 'At both'), h('dd', {}, names(both))), h('div', {}, h('dt', {}, `Only at ${S.sites[a].name}`), h('dd', {}, names(A.filter(x => !B.includes(x))))), h('div', {}, h('dt', {}, `Only at ${S.sites[b].name}`), h('dd', {}, names(B.filter(x => !A.includes(x)))))), h('p', { cls: 'means' }, `How alike they are, from 0 (no species in common) to 1 (exactly the same species): `, h('b', {}, J.toFixed(2)), '. Scientists call this the Jaccard index.')]),
    savedViews('charts')];
}
const dot = i => { const s = h('span', { cls: 'dot' }); s.style.background = Charts.color(i); return s; };

// ---------- page: all results ----------
function pageResults(q) {
  const st = R.statuses(S), text = R.norm(q.get('q')), site = q.get('site') || '', want = q.get('status') || '', shy = R.hidesPlaces(role), bulk = can('removeMany');
  const rows = R.search(S, Object.values((shy ? R.withoutSensitive(S) : S).rows), text, role).filter(r => (!site || r.site === site) && (!want || st.get(r.id).status === want));
  rows.sort((a, b) => a.date < b.date ? 1 : a.date > b.date ? -1 : a.sample.localeCompare(b.sample) || commonOf(a).localeCompare(commonOf(b)) || a.replicate - b.replicate);
  for (const id of ui.ticked) if (!S.rows[id]) ui.ticked.delete(id);
  const shown = rows.slice(0, ui.limit), ticked = [...ui.ticked].filter(id => rows.some(r => r.id === id)), tick = (id, on) => { on ? ui.ticked.add(id) : ui.ticked.delete(id); render(); };
  const remove = async () => { const n = ticked.length; if (await ask(`Remove ${many(n, 'result')}?`, 'They leave the map, the charts and this list. The history keeps them, so you can put them back at any time.', `Remove ${many(n, 'result')}`)) { if (await change(s => R.removeRows(s, ticked, who()), `${many(n, 'result')} removed.`)) { ui.ticked.clear(); render(); } } };
  return [title('All results'), shy ? h('p', { cls: 'callout' }, `Species marked sensitive are not in this list. ${R.HIDDEN_SAY}`) : null,
    h('div', { cls: 'filters' }, field('r-q', 'Find', h('input', { type: 'search', value: q.get('q') || '', placeholder: 'Like: eel DEMO-21', autocomplete: 'off', oninput: e => { ui.limit = 60; setQuery({ q: e.target.value }); } })), field('r-site', 'Site', select([['', 'All sites'], ...R.sorted(S.sites).map(s => [s.id, s.name])], site, e => setQuery({ site: e.target.value }))), field('r-status', 'Check', select([['', 'All'], ...Object.entries(R.STATUS)], want, e => setQuery({ status: e.target.value })))),
    h('div', { cls: 'bar' }, h('p', { role: 'status' }, shy && !rows.length ? '' : `${many(rows.length, 'result')}${ticked.length ? `, ${num(ticked.length)} selected` : ''}`), bulk && rows.length ? h('div', { cls: 'row' }, ticked.length < rows.length ? btn('tick-all', `Select all ${num(rows.length)}`, () => { rows.forEach(r => ui.ticked.add(r.id)); render(); }, 'quiet') : null, ticked.length ? btn('untick', 'Clear the selection', () => { ui.ticked.clear(); render(); }, 'quiet') : null, ticked.length ? btn('remove', 'Remove selected', remove, 'second danger-text') : null) : null),
    rows.length ? table('All results', [...(bulk ? ['Select'] : []), 'Species', 'Sample', 'Site', 'Day', 'Reads', 'Match', 'Replicate', 'Check', ...(can('edit') ? ['Change'] : [])], shown.map(r => { const s = { common: commonOf(r) }, v = st.get(r.id);
      return [...(bulk ? [h('input', { type: 'checkbox', id: 't-' + r.id, checked: ui.ticked.has(r.id), 'aria-label': `Select ${s.common}, sample ${r.sample}${R.repText(r)}`, onchange: e => tick(r.id, e.target.checked) })] : []), rowText(r), r.note ? [r.sample, h('p', { cls: 'soft' }, `Note of the lab: ${r.note}`)] : r.sample, r.spot ? [R.siteName(S, r.site), h('p', { cls: 'soft' }, `${r.spot} in the lab’s file`)] : R.siteName(S, r.site), dateText(r.date), num(r.reads), show(r.match), r.bottles ? '' : String(r.replicate), [h('span', { cls: 'tag ' + STATUS_CLASS[v.status] }, R.STATUS[v.status]), r.limit ? h('p', { cls: 'soft' }, `${R.limitText(r.limit)}.`) : null], ...(can('edit') ? [btn('e-' + r.id, 'Change', () => editRow(r.id), 'quiet', { 'aria-label': `Change ${s.common}, sample ${r.sample}${R.repText(r)}` })] : [])]; }), 'results') : h('p', {}, shy ? 'Nothing to show for these choices.' : 'Nothing fits these choices.'),
    rows.length > shown.length ? btn('more', `Show more (${num(rows.length - shown.length)} left)`, () => { ui.limit += 200; render(); }) : null];
}
const bulkNote = () => can('removeMany') ? '' : 'Removing many results at once is for an administrator.';
function editRow(id) {
  const r = S.rows[id], s = R.isOpen(r) || !S.species[r.species] ? { common: commonOf(r), name: r.species ? 'the name is open' : r.control === 'yes' ? 'clean control' : 'no DNA with a name' } : S.species[r.species], d = $('ask'), cols = R.columns(S), n = Object.values(S.rows).filter(x => R.sampleKey(x.sample) === R.sampleKey(r.sample)).length;
  const val = { ...r, site: R.siteName(S, r.site), ...r.m }, inputs = {};
  const make = c => { const input = c.id === 'site' ? select(R.sorted(S.sites).map(x => [x.name, x.name]), val.site) : c.id === 'control' ? select([['no', 'no'], ['yes', 'yes']], val.control) : h('input', { type: c.id === 'date' ? 'date' : 'text', inputmode: c.id === 'date' ? null : 'decimal', value: val[c.id] ?? '', autocomplete: 'off' }); inputs[c.id] = input; return field('ed-' + c.id, c.head, input); };
  const submit = e => { e.preventDefault(); const res = R.editResult(S, id, Object.fromEntries(Object.entries(inputs).map(([k, i]) => [k, i.value])), who(), today()); for (const i of Object.values(inputs)) i.removeAttribute('aria-invalid');
    if (res.problems) { $('ed-err').replaceChildren(...res.problems.map(p => h('p', {}, p.text))); const first = res.problems.find(p => inputs[p.id]); res.problems.forEach(p => inputs[p.id] && inputs[p.id].setAttribute('aria-invalid', 'true')); if (first) inputs[first.id].focus(); $('ed-err').scrollIntoView({ block: 'nearest' }); return; }
    d.close('saved'); change(() => R.editResult(S, id, Object.fromEntries(Object.entries(inputs).map(([k, i]) => [k, i.value])), who(), today()).state, `${many(res.changed, 'result')} changed.`); };
  d.className = 'wide'; d.onclose = null;
  d.replaceChildren(h('form', { onsubmit: submit, novalidate: true }, h('h2', { id: 'ask-title' }, 'Change a result'),
    h('p', { cls: 'locked' }, h('b', {}, 'Locked: '), `sample ${r.sample}, ${r.marker}, ${s.common} (${s.name})${R.repText(r)}. These say which result it is. If one of them is wrong, remove the result and upload it again.`),
    h('p', { cls: 'soft', id: 'ed-told' }, [`The whole sample has ${many(R.wholeReads(Object.values(S.rows).filter(x => R.sampleKey(x.sample) === R.sampleKey(r.sample))).get(R.sampleKey(r.sample)), 'read')}.`, r.spot && `In the lab’s file the place is ${r.spot}.`, r.note && `Note of the lab: ${r.note}.`, r.limit && `${R.limitText(r.limit)}, ${dateText(r.limit.at.slice(0, 10))}.`].filter(Boolean).join(' ')),
    h('div', { id: 'ed-err', cls: 'error', role: 'alert' }), h('fieldset', {}, h('legend', {}, 'This result'), h('div', { cls: 'two' }, cols.filter(c => R.EDIT_ROW.includes(c.id)).map(make))),
    h('fieldset', {}, h('legend', {}, n > 1 ? `The whole sample (changes all ${n} results of it)` : 'The sample'), h('div', { cls: 'two' }, cols.filter(c => R.EDIT_SAMPLE.includes(c.id) || c.measure).map(make))),
    h('div', { cls: 'row' }, h('button', { cls: 'main', id: 'ed-save' }, 'Save the change'), btn('ed-no', 'Cancel', () => d.close('no')),
      btn('ed-remove', 'Remove this result', async () => { const closed = new Promise(ok => d.addEventListener('close', ok, { once: true })); d.close('no'); await closed; // the next question uses the same window
        if (await ask('Remove this result?', [`${R.resultName(S, r)}, ${many(r.reads, 'read')}.`, 'It leaves the map, the charts and the list. The history keeps it, so you can put it back at any time.'], 'Remove it')) change(s => R.removeRows(s, [id], who()), 'Result removed.'); }, 'quiet danger-text')),
    h('p', { cls: 'soft' }, bulkNote())));
  d.showModal(); $('ed-reads').focus();
}

// ---------- page: download and share ----------
const TYPES = { xlsx: 'Excel', csv: 'CSV (opens in any program)', geojson: 'GeoJSON (for map programs)' };
function giveOut(name, opts, type) {
  const exact = !!($('exact') && $('exact').checked), t = R.exportTable(S, { ...opts, exact }, role);
  if (!t.rows.length) return say(`There is nothing to give out for these choices, so no file was made.${R.hidesPlaces(role) ? ' ' + R.HIDDEN_SAY : ''}`);
  const base = fileName(name), sheet = R.samplesTable(S, { ...opts, exact }, role), ours = t.full.filter(v => v.ours).length, shy = !exact && Object.values(S.rows).some(r => R.isHidden(S, r));
  const about = ours === t.full.length ? [['ILLUSTRATIVE SAMPLE DATA'], ['Invented numbers, not results of any laboratory.']] : ours ? [['Rows with the note “Illustrative sample data” are invented. They are not results of any laboratory.']] : [];
  if (type === 'csv') save(base + '.csv', R.toCsv(t), 'text/csv'); else if (type === 'geojson') save(base + '.geojson', R.toGeoJson(t), 'application/geo+json');
  else save(base + '.xlsx', Excel.writeBook(X, [{ name: 'Results', rows: R.withNote(t) }, { name: 'Samples', rows: [sheet.head, ...sheet.rows] }, { name: 'About this file', plain: true, rows: [...about, [`Made on ${dateText(today())}. “Results” has only results that passed the check.`], ['“Samples” has every sample, also those that wait or had no result. Total reads are all reads of the bottle, also those without a name, and without human DNA.'], ...(shy ? [['Reads of sensitive species, and samples with nothing else in them, are not on the sheet “Samples”.']] : []), ['Reads are not animals.'], ...(t.hidden ? [[`${many(t.hidden, 'row')} of sensitive species: place rounded, site, sample ID, day and measurements left out.`]] : []), ...(R.hidesPlaces(role) ? [['Species marked sensitive are not in this file.']] : [])] }]), XLSX_TYPE);
  say(`${many(t.rows.length, 'result')} in your file. Look in your Downloads folder.${t.hidden ? ` ${many(t.hidden, 'row')} of sensitive species left with a rounded place.` : exact ? ' With exact places.' : ''}${sheet.none ? ` ${noResult(sheet, type)}` : ''}`);
}
/** Samples without a result are in no file with one line for each result. This says how many, and where. */
const noResult = (t, type) => `${many(t.none, 'sample')} had no result: ${R.listed(t.where.map(([site, n]) => `${num(n)} at ${site}`), 8)}. ${t.none === 1 ? 'It is' : 'They are'} ${type === 'xlsx' ? 'on the sheet “Samples” of this file' : 'not in a file with one line for each result. The Excel file has them, on its sheet “Samples”'}.`;
function pageShare() {
  const cols = R.exportColumns(S), F = ui.form.export = ui.form.export || { cols: new Set(['site', 'date', 'lat', 'lon', 'species', 'common', 'reads']), type: 'xlsx' };
  const read = () => ({ name: R.clean($('x-name').value), cols: cols.filter(c => $('xc-' + c.id).checked).map(c => c.id), group: $('x-group').value, from: $('x-from').value, to: $('x-to').value, type: $('x-type').value });
  const go = keep => { const v = read(), err = m => { $('x-err').textContent = m; }; err('');
    if (!v.cols.length) return err('Choose at least one column.'); if (v.from && v.to && v.from > v.to) return err('The first day is after the last day. Change one of the two.');
    if (!keep) return giveOut(v.name || 'my export', v, v.type);
    if (!v.name) { $('x-name').focus(); return err('Write a name first, so that you find it again.'); } if (Object.values(S.exports).some(e => R.norm(e.name) === R.norm(v.name))) { $('x-name').focus(); return err('You have an export with this name. Choose another one.'); }
    const id = R.newId('x'); ui.form.export = null; change(s => R.commit(s, { needs: 'save', text: `Export “${v.name}” saved`, items: [{ c: 'exports', id, after: { id, ...v } }] }, who()), `Export “${v.name}” saved. It is in the list above.`).then(ok => { if (ok && $('x-name')) $('x-name').value = ''; if (ok && $('g-' + id)) $('g-' + id).focus(); }); };
  const saved = R.sorted(S.exports);
  const sheet = R.samplesTable(S, {}, role);
  return [title('Download and share'), h('p', {}, 'Every file here holds checked results only. Rows that wait for a second look stay out. The Excel file also has a list of all samples.'), sheet.none ? h('p', { cls: 'callout', id: 'x-none' }, noResult(sheet, 'csv')) : null,
    can('exactPlaces') ? h('p', { cls: 'check' }, h('input', { type: 'checkbox', id: 'exact', checked: false }), h('label', { for: 'exact' }, 'Give exact places of sensitive species too. Without this check mark their places are rounded. Only an administrator can do this.')) : h('p', { cls: 'soft' }, R.hidesPlaces(role) ? `Species marked sensitive are not in your files. ${R.HIDDEN_SAY}` : 'Species marked sensitive leave with a rounded place.'),
    h('section', {}, h('h2', {}, 'Ready to use'), h('ul', { cls: 'files' }, h('li', {}, h('h3', {}, 'All checked results'), h('div', { cls: 'row' }, btn('x-all', 'Excel', () => giveOut('checked results', {}, 'xlsx')), btn('x-csv', 'CSV', () => giveOut('checked results', {}, 'csv')))), h('li', {}, h('h3', {}, 'Points for map programs'), h('div', { cls: 'row' }, btn('x-geo', 'GeoJSON', () => giveOut('map points', {}, 'geojson')))), h('li', {}, h('h3', {}, 'Pictures'), h('p', {}, 'On the ', link('#/map', 'map'), ' and under each ', link('#/charts', 'chart'), ', choose “Save as a picture”. Then attach the picture to your email.')))),
    saved.length ? h('section', {}, h('h2', {}, 'Your saved exports'), h('ul', { cls: 'list' }, saved.map(e => h('li', {}, h('div', {}, h('b', {}, e.name), h('p', { cls: 'soft' }, `${TYPES[e.type].split(' ')[0]}, ${many(e.cols.length, 'column')}, ${e.group ? groupWord[e.group].toLowerCase() : 'all species'}, ${rangeText(e)}`)), h('div', { cls: 'row' }, btn('g-' + e.id, 'Download', () => giveOut(e.name, e, e.type), 'second', { 'aria-label': `Download ${e.name}` }), can('save') && btn('gx-' + e.id, 'Remove', async () => { if (await ask(`Remove the export “${e.name}”?`, 'The results stay as they are. You can undo this.', 'Remove export')) change(s => R.commit(s, { needs: 'save', text: `Export “${e.name}” removed`, items: [{ c: 'exports', id: e.id, after: null }] }, who()), 'Export removed.'); }, 'quiet', { 'aria-label': `Remove ${e.name}` })))))) : null,
    h('section', { cls: 'card' }, h('h2', {}, 'Make your own export'), h('form', { onsubmit: e => { e.preventDefault(); go(false); }, novalidate: true },
      h('div', { cls: 'filters' }, field('x-name', 'Name', h('input', { type: 'text', maxlength: 60, autocomplete: 'off' })), field('x-type', 'Kind of file', select(Object.entries(TYPES), F.type)), field('x-group', 'Animals', select([['', 'All species'], ...usedGroups().map(g => [g, groupWord[g]])], '')), field('x-from', 'From', h('input', { type: 'date', max: today() })), field('x-to', 'To', h('input', { type: 'date', max: today() }))),
      h('fieldset', {}, h('legend', {}, 'Columns'), h('div', { cls: 'checks' }, cols.map(c => h('p', { cls: 'check' }, h('input', { type: 'checkbox', id: 'xc-' + c.id, checked: F.cols.has(c.id) }), h('label', { for: 'xc-' + c.id }, c.head))))),
      h('p', { id: 'x-err', cls: 'error', role: 'alert' }), h('div', { cls: 'row' }, h('button', { cls: 'main', id: 'x-now' }, 'Download'), can('save') && btn('x-save', 'Save it for next time', () => go(true))), can('save') && h('p', { cls: 'help' }, 'Saving keeps the name and the choices in a list on this page. It does not download.')))];
}

// ---------- page: history ----------
function pageHistory() {
  const list = [...S.history].reverse().filter(e => R.mayRead(e, role)), at = iso => new Date(iso).toLocaleString('en-US', { month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' });
  const undid = e => e.text.startsWith('Undone: '), back = async e => { if (!R.revert(S, e.id, who()).ok) return goBack(e.id); const later = R.laterChanges(S, e.id), again = undid(e); if (await ask(again ? 'Bring this back?' : 'Undo this?', [`“${again ? e.text.slice(8) : e.text}”, ${at(e.at)}.`, later ? `${many(later, 'entry', 'entries')} of it ${later === 1 ? 'was' : 'were'} changed again later. This also undoes ${later === 1 ? 'that change' : 'those changes'}.` : again ? 'It comes back as it was before it was undone.' : 'Things go back to how they were before it.', 'This step will be in the history too, so you can change your mind.'], again ? 'Bring it back' : 'Undo it', 'main')) goBack(e.id); };
  const list1 = lines => h('ul', { cls: 'plain' }, lines.slice(0, 500).map(t => h('li', {}, t)), lines.length > 500 && h('li', {}, `And ${num(lines.length - 500)} more.`));
  const more = e => { const n = e.items.length, told = e.needs === 'edit' ? n === 1 : /Removed: /.test(e.text); if (!n || told || R.hidesPlaces(role)) return null; if (n <= 5) { const l = R.eventLines(S, e, role); return l.length ? list1(l) : null; }
    const d = h('details', {}, h('summary', {}, `See what changed (${num(n)})`)); d.addEventListener('toggle', () => { if (d.open && d.childNodes.length < 2) d.append(list1(R.eventLines(S, e, role))); }); return d; };
  return [title('History'), h('p', {}, role === 'view' ? 'What was done, and when. Only data entry and administrators see what it was, and can undo it.' : `Every upload, change and removal is here. ${role === 'entry' ? 'As data entry you can undo what was done as data entry.' : 'You can undo each one.'} What you remove stays in this history.`),
    h('ol', { cls: 'list history' }, list.map(e => { const gone = R.undoneBy(S, e.id), returned = !gone && S.history.some(x => x.undoes === e.id), text = R.eventText(S, e, role); return h('li', { cls: gone ? 'undone' : '' }, h('div', {}, h('b', {}, text), h('p', { cls: 'soft' }, `${at(e.at)}, ${e.who}.${gone ? (undid(e) ? ' Was brought back.' : ' Was undone.') : returned ? ' Was undone, then brought back.' : ''}`),
      (R.hidesPlaces(role) ? [] : e.answers || []).map(a => h('p', { cls: 'answer' }, `Question: ${a.text} Answer: ${a.answer}.`)), more(e)), !gone && e.items.length && R.mayUndo(e, role) ? btn('h-' + e.id, undid(e) ? 'Bring it back' : 'Undo this', () => back(e), 'second', { 'aria-label': `${undid(e) ? 'Bring it back' : 'Undo this'}: ${text}` }) : null); }))];
}

// ---------- page: settings ----------
const FORMS = {
  people: { needs: 'people', title: 'People', one: 'person', add: 'Add a person', help: 'In the finished system each person gets a login. Here the list only shows how it works.', heads: ['Name', 'May do'], row: p => [p.name, R.ROLES[p.role]],
    fields: v => [['name', 'Name', 'text'], ['role', 'What may this person do?', Object.entries(R.ROLES), 'View only: look and download. Data entry: also upload, change and decide. Administrator: everything.']], start: { role: 'entry' } },
  sites: { needs: 'sites', title: 'Sites', one: 'site', add: 'Add a site', help: 'A new site is in the template, in the checks and on the map at once. It is in the charts with its first results.', heads: ['Name', 'Latitude', 'Longitude'], row: s => [s.name, String(s.lat), String(s.lon)],
    fields: () => [['name', 'Name of the place', 'text'], ['lat', 'Latitude', 'text', 'The north number, like 41.3473'], ['lon', 'Longitude', 'text', 'The west number with a minus sign, like -70.6947']], start: {} },
  measures: { needs: 'measures', title: 'Measurements', one: 'measurement', add: 'Add a measurement', help: 'Something else you measure with each sample, like water temperature. It gets its own column in the template, its own check and its own chart.', heads: ['Name', 'Smallest', 'Largest'], row: m => [R.measureHead(m), num(m.min), num(m.max)],
    fields: () => [['name', 'Name', 'text', 'Like: Water temperature'], ['unit', 'Unit', 'text', 'Like: °C. Leave empty if there is none.'], ['min', 'Smallest number that can be right', 'text', 'Like: -2'], ['max', 'Largest number that can be right', 'text', 'Like: 35']], start: {} },
  species: { needs: 'species', title: 'Species', one: 'species', add: 'Add a species', help: 'Uploads may only use names from this list. A sensitive species leaves with a rounded place, and “View only” does not see it on the map. Examples only. You decide what is sensitive.', heads: ['Common name', 'Scientific name', 'Group', 'Sensitive'], row: s => [s.common, h('i', {}, s.name), s.group, s.sensitive ? 'Yes' : 'No'],
    fields: () => [['name', 'Scientific name', 'text', 'Two words, like Anguilla rostrata'], ['common', 'Common name', 'text'], ['group', 'Group', R.GROUPS.map(g => [g, g])], ['sensitive', 'Sensitive: give out rounded places only', 'check']], start: { group: 'Fish' } }
};
function pageSettings(sub) {
  const tabs = [...Object.entries(FORMS).map(([k, f]) => [k, f.title]), ['rules', 'Confidence rules'], ['backup', 'Backup']], at = tabs.some(t => t[0] === sub) ? sub : 'people';
  return [title('Settings'), h('nav', { cls: 'tabs', 'aria-label': 'Settings' }, tabs.map(([k, t]) => h('a', { href: '#/settings/' + k, 'aria-current': k === at ? 'page' : null }, t))), at === 'rules' ? tabRules() : at === 'backup' ? tabBackup() : tabList(at)];
}
function tabList(kind) {
  const F = FORMS[kind], edit = ui.form.kind === kind ? ui.form.id : null, v = edit ? S[kind][edit] || {} : F.start, open = !!(ui.form.kind === kind);
  const submit = e => { e.preventDefault(); const input = { id: edit || undefined }; for (const [k, , t] of F.fields()) input[k] = t === 'check' ? $('f-' + k).checked : $('f-' + k).value;
    const res = R.readForm(S, kind, input); if (res.problem) { $('f-err').textContent = res.problem; return; }
    const x = res.value; ui.form = {}; change(s => { const next = R.commit(s, { needs: F.needs, text: `${F.title}: “${x.name}” ${edit ? 'changed' : 'added'}`, items: [{ c: kind, id: x.id, after: x }] }, who()), bad = R.broken(next); if (bad) throw new Error(bad); return next; }, `“${x.name}” ${edit ? 'changed' : 'added'}.`).then(() => $('add-one') && $('add-one').focus()); };
  const remove = async x => { if (await ask(`Remove “${x.name}”?`, 'You can undo this.', `Remove ${F.one}`)) change(s => { const next = R.commit(s, { needs: F.needs, text: `${F.title}: “${x.name}” removed`, items: [{ c: kind, id: x.id, after: null }] }, who()), bad = R.broken(next); if (bad) throw new Error(bad); return next; }, `“${x.name}” removed.`); };
  const start = id => { ui.form = { kind, id }; render(); $('f-name').focus(); };
  return [h('p', {}, F.help), open ? h('form', { cls: 'card', onsubmit: submit, novalidate: true }, h('h2', {}, edit ? `Change “${v.name}”` : F.add), h('div', { cls: 'two' }, F.fields().map(([k, label, type, help]) => type === 'check' ? h('p', { cls: 'check' }, h('input', { type: 'checkbox', id: 'f-' + k, checked: !!v[k] }), h('label', { for: 'f-' + k }, label)) : field('f-' + k, label, Array.isArray(type) ? select(type, v[k]) : h('input', { type: 'text', value: v[k] ?? '', autocomplete: 'off', maxlength: 80 }), help))), h('p', { id: 'f-err', cls: 'error', role: 'alert' }), h('div', { cls: 'row' }, h('button', { cls: 'main', id: 'f-save' }, edit ? 'Save the change' : F.add), btn('f-no', 'Cancel', () => { ui.form = {}; render(); $('add-one').focus(); })))
    : btn('add-one', F.add, () => start(null), 'main'),
    Object.keys(S[kind]).length ? table(F.title, [...F.heads, 'Change'], (kind === 'species' ? Object.values(S.species).sort((a, b) => a.common.localeCompare(b.common)) : R.sorted(S[kind])).map(x => [...F.row(x), h('div', { cls: 'row tight' }, btn('fe-' + x.id, 'Change', () => start(x.id), 'quiet', { 'aria-label': `Change ${x.name}` }), btn('fx-' + x.id, 'Remove', () => remove(x), 'quiet', { 'aria-label': `Remove ${x.name}` }))])) : h('p', { cls: 'soft' }, 'None yet.')];
}
function tabRules() {
  const now0 = S.rules.main;
  const submit = e => { e.preventDefault(); const input = { control: $('u-control').checked }; for (const r of R.RULE_INFO) input[r.id] = $('u-' + r.id).value; const res = R.readRules(input);
    if (res.problems) { $('u-err').replaceChildren(...res.problems.map(p => h('p', {}, p.text))); $('u-' + res.problems[0].id).focus(); return; }
    const count = s => [...R.statuses(s).values()].filter(x => x.status === 'wait').length, was = count(S), next = count({ ...S, rules: { main: res.value } });
    change(s => R.commit(s, { needs: 'rules', text: 'Confidence rules changed', items: [{ c: 'rules', id: 'main', after: res.value }] }, who()), `Rules saved. ${many(next, 'result')} ${next === 1 ? 'needs' : 'need'} a second look now, ${num(was)} before.`); };
  return [h('p', {}, 'A result that misses a rule is not refused. It waits in “Needs a second look” until a person decides.'), h('form', { cls: 'card', onsubmit: submit, novalidate: true }, h('div', { cls: 'two' }, R.RULE_INFO.map(r => field('u-' + r.id, r.label, h('input', { type: 'text', inputmode: 'decimal', value: String(now0[r.id]), autocomplete: 'off' }), r.help))), h('p', { cls: 'check' }, h('input', { type: 'checkbox', id: 'u-control', checked: now0.control }), h('label', { for: 'u-control' }, 'A species that was also found in a control sample (same day or same file) waits')),
    h('div', { id: 'u-err', cls: 'error', role: 'alert' }), h('div', { cls: 'row' }, h('button', { cls: 'main', id: 'u-save' }, 'Save the rules'), btn('u-reset', 'Fill in the first numbers again', () => { for (const r of R.RULE_INFO) $('u-' + r.id).value = R.RULES[r.id]; $('u-control').checked = R.RULES.control; }, 'quiet')))];
}
function tabBackup() {
  const file = h('input', { type: 'file', id: 'b-in', cls: 'hidden-file', tabindex: '-1', 'aria-hidden': 'true', accept: '.json,application/json', onchange: async e => { const f = e.target.files[0]; e.target.value = ''; if (!f) return; $('b-err').textContent = ''; const b = R.readBackup(await f.text()); if (b.problem) { $('b-err').textContent = b.problem; return; }
    if (await ask('Put this backup back?', [`It was made on ${dateText(String(b.at).slice(0, 10))} and holds ${many(Object.keys(b.state.rows).length, 'result')}. You have ${many(Object.keys(S.rows).length, 'result')} now.`, 'Everything goes back to how it was in the backup. This step will be in the history, so you can undo it.'], 'Put the backup back', 'main')) change(s => R.restore(s, b, who()), 'The backup is back.'); } });
  const first = async () => { if (await ask('Start again with the first sample data?', 'Everything goes back to how you found it on your first visit. This step will be in the history, so you can undo it.', 'Start again', 'main')) { const f = await firstState(); change(s => R.restore(s, { at: now(), state: f }, who(), 'Started again with the first sample data'), 'The demo is back to its first state.'); } };
  return [h('h2', { cls: 'sr' }, 'Backup'), h('p', {}, 'The finished system makes a backup by itself every day. Here you can try the same by hand.'), h('ul', { cls: 'files' }, h('li', {}, h('h3', {}, 'Make a backup'), h('p', {}, 'One file with all results, settings and the history. It holds exact places, so keep it safe.'), btn('b-make', 'Make a backup file', () => { save(`sample-data-backup-${today()}.json`, R.makeBackup(S, now()), 'application/json'); say('Backup file made. Look in your Downloads folder.'); }, 'main')), h('li', {}, h('h3', {}, 'Put a backup back'), h('p', {}, 'Choose a backup file. You will see what is in it first.'), btn('b-back', 'Choose a backup file', () => file.click()), file, h('p', { id: 'b-err', cls: 'error', role: 'alert' })), h('li', {}, h('h3', {}, 'Start again'), h('p', {}, 'Brings back the sample data from your first visit.'), btn('b-first', 'Start again', first)))];
}

// ---------- page: about ----------
const pageAbout = () => [title('What this demo is and is not'), h('ol', { cls: 'about' }, [
  'All numbers here are invented. They are not results of any laboratory.',
  'The ponds are real and public. The points are in open water and are not anyone’s sampling sites.',
  'The species come from public lists of animals recorded around Martha’s Vineyard.',
  'Real here: the check of every Excel row, the second look, the map, the charts, undo, history and downloads.',
  'It is not sent anywhere. Anyone who uses this browser on this computer can open it.',
  'If you clear this browser’s data, it is gone. Make a backup file first, under Settings.',
  'The three roles are a switch here. The finished system has a login for each person.',
  'The finished system keeps everything in one shared database, so all staff see the same results.',
  'The finished system makes a backup every day, and putting one back is tested and written down step by step.',
  'The finished system runs on your own accounts. You own the data, the code and every password.'].map(t => h('li', {}, t)))];

// ---------- page: words ----------
const WORDS = [
  ['Results', [['eDNA', 'Animals leave traces of DNA in the water, from skin, scales or waste. A lab can find these traces and tell which species they come from.'], ['Sample', 'One bottle or filter of water, taken at one place on one day.'], ['Read', 'One time the lab machine saw a piece of DNA. More reads do not mean more animals.'], ['Identified read', 'A read that the lab could match to a species, or to a genus or a family.'], ['Whole sample', 'Every read of one bottle, also those the lab could not identify. Human DNA is not counted. The rule about the fewest reads looks at this number.'], ['Replicate', 'The lab tests the same sample more than once. Each time is one replicate: 1, 2, 3. A species seen in two of them is more certain than a species seen in one.'], ['Group', 'Sometimes the lab can only tell the genus or the family, like the herring family. The result is stored under that name, and the species is not known. It is on the map, and it is not counted as a species.'], ['Sampled, no result', 'Water was taken, and the lab found no DNA with a name in it. That does not mean that no animal was there.'], ['Marker', 'The piece of DNA the lab looks at. 12S MiFish and 12S Riaz are made for fish and other animals with a backbone. 16S, 18S and COI are other pieces, for other groups.'], ['Control sample', 'Clean water that goes through the same steps. It should be empty. A species found in it may have come from the boat, the gear or the lab.'], ['Positive control', 'A sample with known DNA put in on purpose, to see that the test works. It says nothing about the pond, so it is left out.']]],
  ['How sure is it?', [['Second look', 'The list of results that wait. A person keeps each one or leaves it out. Until then the map says “Waiting for a second look”, and not “not found”.'], ['Percent match', 'How close the DNA is to the DNA of a known species. 100 means every letter is the same.'], ['Percent coverage', 'How much of the DNA piece could be compared, from 0 to 100.'], ['Confidence rule', 'A number an administrator sets, like “at least 97 percent match”. A result that misses a rule is not thrown away. It waits for a person.'], ['Sensitive species', 'A species whose places should not be known to everybody, for example because people may disturb it.']]],
  ['Charts', [['Number of species', 'How many different species were found.'], ['Mix of species (Shannon index)', 'Goes up when there are more species and when no single one has most of the reads. Zero means one species only.'], ['Evenness of species (Simpson index)', 'The chance that two reads picked at random come from two different species. It goes from 0 to 1.'], ['How alike two ponds are (Jaccard index)', 'The species found at both ponds, divided by all species found at one or the other. 1 means the same species, 0 means none in common.']]],
  ['Files and links', [['Lab sheet', 'A table with one row for each species and one column for each sample. Labs often send their numbers like this.'], ['Lab workbook', 'One Excel file with several sheets: the reads on some of them, the samples and the places on others. We put them together.'], ['Excel file (.xlsx)', 'The kind of file this tool reads. The template is one.'], ['CSV', 'A plain table that every program can open.'], ['GeoJSON', 'Points with their results, for map programs.'], ['Latitude and longitude', 'The two numbers that say where a place is. Here latitude is about 41 (north) and longitude about -70 (west, so with a minus sign).'], ['GBIF, NCBI Taxonomy, WoRMS, FishBase', 'Public lists of species on the web. The links on the map page open the page of that species.']]]];
const pageWords = () => [title('What do these words mean?'), WORDS.map(([t, list]) => h('section', {}, h('h2', {}, t), h('dl', { cls: 'words' }, list.map(([w, m]) => h('div', {}, h('dt', {}, w), h('dd', {}, m))))))];

// ---------- page: how do I ----------
// the pictures come from this demo: python make_pictures.py makes them again
const GUIDE = [
  ['put my first file on the map', 'For data entry and administrators.', ['Open “Add results” in the menu. No file yet? Download the empty template there and fill it in, one row for each result.', 'Press “Choose an Excel file” and pick your file.', 'Read what the page says. If something needs a fix, nothing is stored. Correct the file in Excel, save it and upload it again.', 'Is there a question? Answer it. Is it a lab sheet? Then say for each column what it is, and where and when the water was taken.', 'Press “Store these results”. It also says how many.', 'Press “See them on the map”. Some results may wait under “Needs a second look” until a person decides.'],
    [['start', 'Step 2: choose your file.', 'The box “Drop your Excel file here” with the button “Choose an Excel file”.'], ['checked', 'Step 5: every row is fine, store them.', 'The page after the check, with the button “Store these 78 results”.'], ['stored', 'Step 6: go to the map.', 'The page after storing, with the button “See them on the map”.']]],
  ['upload the lab’s workbook', 'For data entry and administrators. New places need an administrator.', ['Open “Add results” in the menu and choose the workbook as it came from the lab. Change nothing in it.', 'Read the list “What we took from each sheet”. Is it right?', 'Choose the marker. You do not know it? Choose “I don’t know, ask the lab”. The results then wait.', 'Look at the place names. A name of the lab may be a pond you have. An administrator adds the new ones. Is there a sample that is not on the list? Say whether it is another bottle with a typing mistake, fill in place and day, or leave it out.', 'Press “Check these results”. Answer the questions, compare the totals and store the results.', 'Did the lab give two names for one piece of DNA? You choose the right one under “Needs a second look”.'],
    [['book', 'Steps 2 to 4.', 'The page “This is a lab workbook” with the list of sheets, the choice of the marker and the new places.']]],
  ['add a person', 'For an administrator. In this demo a person is only a name on a list. In the finished system each person gets a login.', ['Open “Settings” in the menu, then “People”.', 'Press “Add a person”.', 'Write the name and choose what this person may do.', 'Press “Add a person” below the boxes.'], [['person', 'Steps 3 and 4.', 'The form with a name and the choice “What may this person do?”.']]],
  ['add a site', 'For an administrator.', ['Open “Settings” in the menu, then “Sites”.', 'Press “Add a site”.', 'Write the name, the latitude and the longitude. The longitude has a minus sign here.', 'Press “Add a site” below the boxes.', 'Download the template again. The new site is in its list.'], [['site', 'Steps 3 and 4.', 'The form with the name Chilmark Pond, its latitude and its longitude.']]],
  ['correct a number', 'For data entry and administrators.', ['Open “All results” in the menu.', 'Type a species or a sample ID into “Find”.', 'Press “Change” beside the result.', 'Write the right number and press “Save the change”. The old number stays in the history.'], [['change', 'Step 4.', 'The window “Change a result” with the number of reads.']]],
  ['bring back something I deleted', 'For data entry and administrators. Data entry can bring back what was removed as data entry.', ['Open “History” in the menu. The newest step is on top.', 'Find the line that says what was removed.', 'Press “Undo this” beside it. Read the question, then press “Undo it”.', 'Was a whole upload undone? Then the button beside it says “Bring it back”, and so does the question.', 'Does the page say “Not yet”? Then the whole upload was removed later. Press “Bring the upload back” first.'], [['history', 'Step 3.', 'A line of the history that starts with “Removed”, and the button “Undo this”.']]],
  ['make an export', 'For everybody. Only data entry and administrators can save one for next time.', ['Open “Download and share” in the menu.', 'Go to “Make your own export”. Write a name, and choose the kind of file, the animals and the days.', 'Choose the columns you want.', 'Press “Download”. The file is in your Downloads folder.', 'Do you need it again next month? Press “Save it for next time”. It is then in a list on this page.'], [['export', 'Steps 2 to 4.', 'The form “Make your own export”.']]],
  ['put back a backup', 'For an administrator.', ['Open “Settings” in the menu, then “Backup”.', 'Press “Make a backup file” first, so that you can come back to today.', 'Press “Choose a backup file” and pick the older file.', 'Read when it was made and how many results it holds. Then press “Put the backup back”.', 'Was it the wrong one? Undo it under “History”.'], [['backup', 'Steps 2 and 3.', 'The page “Backup” with the buttons “Make a backup file” and “Choose a backup file”.']]]];
const pageGuide = () => [title('How do I ...', btn('g-print', 'Print this page', () => print())), h('nav', { 'aria-label': 'On this page' }, h('ul', { cls: 'jump' }, GUIDE.map(([t], i) => h('li', {}, btn('g-to-' + i, `${t}?`, () => { const to = $('g-' + i); to.scrollIntoView({ block: 'start' }); to.focus({ preventScroll: true }); }, 'quiet'))))),
  GUIDE.map(([t, whom, steps, pics], i) => h('section', { cls: 'how' + (i ? '' : ' first'), 'aria-labelledby': 'g-' + i }, h('h2', { id: 'g-' + i, tabindex: '-1' }, `${t[0].toUpperCase()}${t.slice(1)}`), h('p', { cls: 'soft' }, whom), h('ol', { cls: 'steps' }, steps.map(s => h('li', {}, s))),
    h('div', { cls: 'pics' }, pics.map(([f, say, alt]) => h('figure', {}, h('img', { src: `img/${f}.png`, alt }), h('figcaption', {}, `${say} Sample data.`))))))];

// ---------- frame ----------
const PAGES = { '': ['Add results', 'upload', pageAdd], look: ['Needs a second look', 'decide', pageLook], map: ['Map', 'look', pageMap], charts: ['Charts', 'look', pageCharts], results: ['All results', 'look', pageResults], share: ['Download and share', 'export', pageShare], history: ['History', 'look', pageHistory], settings: ['Settings', 'people', pageSettings], words: ['What words mean', 'look', pageWords], guide: ['How do I ...', 'look', pageGuide], about: ['About this demo', 'look', pageAbout] };
let shownPage = null, lastHash = '';
function render() {
  if (!S) return;
  const { page: asked, sub, q } = route(), page = PAGES[asked] ? asked : '', P = PAGES[page], main = $('main'), act = document.activeElement, keep = act && act.id, order = [...main.querySelectorAll('a[id],button[id]:not(:disabled),input[id]:not([type=file]),select[id],textarea[id]')].map(e => e.id), before = lastHash, sel = keep && act.matches('input[type=text],input[type=search]') ? [act.selectionStart, act.selectionEnd, act.value] : null, y = scrollY;
  if (page === '' && !can('upload') && !location.hash.replace(/^#\/?/, '')) { history.replaceState(null, '', '#/map'); return render(); }
  const waits = [...R.statuses(S).values()].filter(s => s.status === 'wait').length;
  $('nav').replaceChildren(h('ul', {}, Object.entries(PAGES).filter(([, p]) => can(p[1])).map(([k, p]) => h('li', k === 'words' ? { cls: 'gap' } : {}, h('a', { href: '#/' + k, onclick: () => { menu(false); if (!k && !page && ui.up && ui.up.stage === 'stored') { ui.up = null; render(); top1(); } }, 'aria-current': k === page ? 'page' : null }, p[0], k === 'look' && waits ? h('span', { cls: 'n' }, String(waits)) : null)))));
  if (!$('role').options.length) $('role').append(...Object.entries(R.ROLES).map(([k, t]) => h('option', { value: k }, t))); $('role').value = role; $('menu').textContent = role === 'admin' ? 'Menu' : `Menu (${R.ROLES[role]})`;
  $('tip').hidden = true;
  const body = !can(P[1]) ? [title(P[0]), h('p', {}, `“${R.ROLES[role]}” cannot open this page. Change “See it as”, or ask an administrator.`)] : page === 'settings' ? P[2](sub) : P[2](q);
  const kids = [...(kept ? [] : [h('p', { cls: 'callout' }, 'This browser does not let the page keep data. You can try everything, but it is gone when you close the page.')]), ...body.flat(9).filter(Boolean)], key = page + '/' + (sub || '');
  if (shownPage === key) fill(main, kids); else main.replaceChildren(...kids);
  document.title = `${main.querySelector('h1').textContent} · eDNA results demo`;
  if (page === 'map' && $('map')) ui.drawMap(); if (page === 'charts') ui.drawCharts();
  for (const i of main.querySelectorAll('#m-from, #m-to, #c-from, #c-to')) for (const [k, v] of [['aria-invalid', 'true'], ['aria-describedby', 'range-err']]) $('range-err') ? i.setAttribute(k, v) : i.removeAttribute(k);
  if (shownPage !== null && shownPage !== key) { scrollTo(0, 0); main.querySelector('h1').focus({ preventScroll: true }); }
  else {
    const at = order.indexOf(keep), there = id => { const e = $(id); return e && !e.disabled && (id === keep || e.checkVisibility === undefined || e.checkVisibility()) ? e : null; };  // the pressed button may be gone: go on with the one that stood next to it
    const el = keep && (there(keep) || (at < 0 ? null : [...order.slice(at + 1), ...order.slice(0, at).reverse()].map(there).find(Boolean)));
    if (el && el !== document.activeElement) { el.focus({ preventScroll: true }); if (sel && el.setSelectionRange) { if (el.value !== sel[2]) el.value = sel[2]; el.setSelectionRange(sel[0], sel[1]); } } else if (((keep && !el) || (act && act.tagName === 'H1')) && shownPage !== null) main.querySelector('h1').focus({ preventScroll: true }); scrollTo(0, y);
    if (location.hash !== before) $('heard').textContent = [...main.querySelectorAll('[data-say]')].map(e => e.textContent).join('. ');  // new choices on the map or the charts: say what is shown now
  }
  shownPage = key; lastHash = location.hash;
}
async function firstState() {
  let s = R.emptyState(D); const f = window.FILES.earlier, read = await Excel.readBook(X, bytesOf('earlier'), f.name, s);
  return R.storeUpload(s, R.checkGrid(read.grid, s, { today: '2026-12-31' }), f.name, { role: 'admin', at: '2026-08-03T14:00:00.000Z' });
}
function menu(open) { $('menu').setAttribute('aria-expanded', String(open)); document.body.classList.toggle('menu-open', open); }
async function begin() {
  $('menu').addEventListener('click', () => menu($('menu').getAttribute('aria-expanded') !== 'true'));
  $('role').addEventListener('change', e => { role = e.target.value; ui.ticked.clear(); ui.form = {}; hush(); if (!can(PAGES[PAGES[route().page] ? route().page : ''][1])) location.hash = '#/map'; render(); });
  $('skip').addEventListener('click', e => { e.preventDefault(); $('main').focus(); });
  $('ask').addEventListener('click', e => { if (e.target === $('ask')) $('ask').close('no'); });
  addEventListener('hashchange', () => { menu(false); if (ui.up && ui.up.stage === 'stored' && route().page) ui.up = null; ui.limit = 60; ui.looks = 120; if (route().page !== 'settings') ui.form = {}; render(); });
  let resize; addEventListener('resize', () => { clearTimeout(resize); resize = setTimeout(() => { if (route().page === 'charts' && $('chart-a')) ui.drawCharts(); if (route().page === 'map' && ui.map) ui.map.map.invalidateSize(); }, 150); });
  document.addEventListener('keydown', e => { if (e.key === 'Escape') { $('tip').hidden = true; menu(false); } });
  // a file dropped anywhere is checked, and never opened by the browser in place of this page
  let over = 0; const mark = on => document.body.classList.toggle('dragging', on);
  addEventListener('dragenter', e => { e.preventDefault(); over++; mark(true); }); addEventListener('dragleave', () => { if (--over <= 0) { over = 0; mark(false); } }); addEventListener('dragover', e => e.preventDefault());
  addEventListener('drop', e => { e.preventDefault(); over = 0; mark(false); if (e.dataTransfer.files.length) takeList([...e.dataTransfer.files]); });
  // a file that was checked and not stored yet is lost with the page: the browser asks first. Not for our own samples
  addEventListener('beforeunload', e => { if (ui.up && ui.up.stage === 'checked' && !R.isOurs({ file: ui.up.name })) e.preventDefault(); });
  document.addEventListener('visibilitychange', async () => { if (!document.hidden && await refresh()) { checkUp(); render(); } });
  const old = await openStore();
  if (old) { S = R.withRules(old.state); rev = old.rev; } else { S = await firstState(); try { await writeStored(S); rev = db ? 1 : 0; } catch (e) { db = null; kept = false; } }
  render();
}
begin().catch(e => { $('main').replaceChildren(h('p', {}, 'This browser is too old for the demo. Please open it in an up to date one.')); throw e; });
