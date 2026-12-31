/* The pages. Text always goes in as text, never as markup. Rules live in logic.js. */
'use strict';
const L = window.Logic, D = window.DATA, $ = id => document.getElementById(id);
const FW = Object.fromEntries(D.index.map(f => [f.id, f]));
const SUBJECTS = [...new Set(D.index.map(f => f.subject))];
const LIVE = D.index.filter(f => f.status !== 'old');            // in force or coming, English 2027 first

// Files and bundles only change through change() below, so every change is checked, logged and can be undone.
const store = L.keeper({ files: [...D.samples, ...D.bundles.files].map(s => ({ old: [], history: [], ...s })), bundles: D.bundles.bundles,
  sent: D.bundles.sent.map(s => ({ old: [], history: [], ...s })), comments: D.bundles.comments });
const state = {
  get files() { return store.now.files; }, get bundles() { return store.now.bundles; }, get sent() { return store.now.sent; }, get comments() { return store.now.comments; },
  role: 'admin', log: [], open: new Set(), editing: null, limit: 40, nextId: 1, pool: null
};
state.log = [...state.files].sort((a, b) => b.date.localeCompare(a.date)).map(f => ({ when: f.date, who: 'Content manager', what: 'Added', name: f.name, where: whereText(f) }));
let standards = [], byKey = new Map();
const can = a => L.can(state.role, a);

// ---- small helpers ----
function h(tag, props, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (v == null || v === false) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'value' || k === 'checked' || k === 'open' || k === 'selected') el[k] = v;
    else el.setAttribute(k === 'cls' ? 'class' : k, v === true ? '' : v);
  }
  el.append(...kids.flat(9).filter(x => x != null && x !== false));
  return el;
}
const button = (id, text, onclick, cls = 'quiet', more = {}) => h('button', { type: 'button', id, cls, onclick, ...more }, text);
const plural = (n, one, many = one + 's') => `${n.toLocaleString('en-US')} ${n === 1 ? one : many}`;
const enc = encodeURIComponent;
const stdLink = s => `#/standard/${s.fw}/${enc(s.code)}`;
const browseLink = (fw, grade, dom) => '#/browse/' + [fw, grade, dom].filter(x => x != null).join('/');
const searchLink = f => '#/search?' + L.toQuery(f);
const filesOf = s => state.files.filter(f => f.fw === s.fw && f.code === s.code);
const today = () => new Date().toISOString();
const dateText = d => new Date(d.length === 10 ? d + 'T12:00:00' : d).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
const VERSION_WORD = { now: 'in force', next: 'starts July 1, 2027', old: 'earlier, kept for reference' };
const badge = fw => h('span', { cls: 'badge ' + FW[fw].status }, `${FW[fw].version}, ${VERSION_WORD[FW[fw].status]}`);
const gradesOf = fw => L.GRADES.filter(g => D[fw].rows.some(r => L.gradeKeys(r[1]).includes(g)));
function whereText(x) { return x.bundle ? `${(state.bundles.find(b => b.id === x.bundle) || { name: 'A deleted bundle' }).name}, ${L.BOXES[x.box].toLowerCase()}` : x.code; }
const whereLink = x => x.bundle ? bundleLink(x.bundle, x.id) : stdLink(x);
const kindLabel = f => f.url ? { doc: 'DOC', sheet: 'SHEET', slides: 'SLIDES' }[L.kindOf(f)] || 'WEB' : (L.extOf(f.name) || 'file').toUpperCase().slice(0, 5);
const visibleFiles = () => { const ids = new Set(shownBundles().map(b => b.id)); return state.files.filter(f => !f.bundle || ids.has(f.bundle)); };
const codeTag = (s, cls = '') => h('span', { cls: `code s${SUBJECTS.indexOf(FW[s.fw].subject)} ${cls}` }, s.code);

const urls = new Map();
function srcOf(v) {
  if (!v.blob) return 'files/' + enc(v.src || v.name);   // src: a sample that got a new name
  if (!urls.has(v.blob)) urls.set(v.blob, URL.createObjectURL(L.kindOf(v) === 'pdf' ? new Blob([v.blob], { type: 'application/pdf' }) : v.blob));
  return urls.get(v.blob);
}
function say(text, action) {
  $('toast').replaceChildren(h('p', {}, text), ...(action ? [button('toast-act', action[0], action[1], 'light')] : []), button('toast-x', 'Close', () => $('toast').replaceChildren(), 'light'));
}
function note(what, name, where) {
  state.log.unshift({ when: today(), who: L.ROLES[state.role].name, what, name, where });
}

const loading = {};
function load(ids) {
  return Promise.all(ids.map(id => D[id] ? null : loading[id] = loading[id] || new Promise((ok, bad) => {
    document.head.append(h('script', { src: `data/${id}.js`, onload: ok, onerror: () => { delete loading[id]; bad(new Error(id)); } }));
  }))).then(() => {
    if (byKey.loaded === D.index.filter(f => D[f.id]).length) return;
    standards = L.listStandards(D.index, D);
    byKey = new Map(standards.map(s => [L.keyOf(s), s]));
    byKey.loaded = D.index.filter(f => D[f.id]).length;
  });
}
const ALL = D.index.map(f => f.id);

// ---- changing files ----
function change(action, what, name, where, next) {
  if (!can(action) || !store.set(next, { action, role: state.role, text: `${what} ${name}` })) return false;
  note(what, name, where); return true;
}
function undo() {
  const last = store.last;
  if (!last) return say('There is nothing to undo.');
  if (!can(last.action)) return;
  if (['send', 'comment'].includes(last.action) && last.role !== state.role) return say('The last change came from someone else, so it stays.');
  store.undo(); note('Undid', last.text, ''); state.editing = null;
  say(`Undone: ${last.text}.`); render();
  ($('undo') || document.querySelector('h1'))?.focus({ preventScroll: true });
}
const swap = next => ({ files: state.files.map(f => f.id === next.id ? next : f) });
const newFile = props => ({ id: 'u' + state.nextId++, desc: '', tags: [], date: today(), old: [], history: [], ...props });
function putFiles(to, added) {                                    // to: a standard, or one box of a bundle
  const scale = to.box === 'scale' && L.scaleOf(state.files, to.bundle), who = L.ROLES[state.role].name, one = added.length === 1;
  if (to.box === 'scale' && !one) { say('A bundle has one proficiency scale. Please drop one file.'); return false; }
  const names = one ? added[0].name : added.map(f => f.name).join(', ');
  if (!change(scale ? 'replace' : 'add', scale ? 'Replaced' : 'Added', names, whereText(to), { files: L.putFiles(state.files, to, added, who, today()) })) return false;
  const page = route().page;
  if (one && !scale && ['standard', 'bundle'].includes(page)) state.editing = added[0].id;
  say(scale ? `${names} is the scale now. The earlier one is archived with today's date.` : `${one ? names : plural(added.length, 'file')} added to ${whereText(to)}.${added[0].url ? '' : ` Only this browser tab has ${one ? 'it' : 'them'}.`}`,
    page === 'standard' || to.bundle ? ['Undo', undo] : ['Open the standard', () => { location.hash = stdLink(to); }]);
  return true;
}
function addFiles(list, to) {
  if (!can('add') || !to || !list.length) return;
  if (putFiles(to, list.map(file => newFile({ name: file.name, size: file.size, blob: file })))) render().then(() => state.editing && $('desc-' + state.editing)?.focus());
}
function moveTo(file, to) {
  if (to.box === 'scale' && L.scaleOf(state.files, to.bundle)) return say('This bundle already has a scale. Move that one first.');
  const next = L.moveFile(file, to, L.ROLES[state.role].name, today());
  if (next !== file && change('move', 'Moved', file.name, `${whereText(file)} to ${whereText(to)}`, swap(next))) say(`${file.name} moved to ${whereText(to)}. Its history moved with it.`, ['Undo', undo]);
}
function removeFile(file) {
  if (change('remove', 'Deleted', file.name, whereText(file), { files: state.files.filter(f => f !== file) })) say(`${file.name} deleted.`, ['Undo', undo]);
  render();
}
function pickFiles(id, onfiles, multiple) {
  return h('input', { type: 'file', id, multiple, cls: 'hidden-file', tabindex: '-1', 'aria-hidden': 'true', onchange: e => { onfiles([...e.target.files]); e.target.value = ''; } });
}

// ---- one file ----
const EXTENSION_HINT = { doc: 'Word', sheet: 'Excel', slides: 'PowerPoint' };
function preview(f) {
  const kind = L.kindOf(f), src = f.url ? null : srcOf(f);
  if (kind === 'pdf') return h('div', {}, h('p', { cls: 'facts pdf-note' }, 'If the page stays blank, this browser cannot show PDFs inside a page. Use Download above.'), h('iframe', { src, title: `Preview of ${f.name}`, cls: 'pdf' }));
  if (kind === 'image') return h('img', { src, alt: f.desc || f.name });
  if (kind === 'video') return h('div', {}, h('video', { src, controls: true, preload: 'auto', 'aria-label': f.name }), h('p', { cls: 'facts' }, 'If the video does not play, this browser cannot play that format. Download it and open it on your device.'));
  return h('p', {}, EXTENSION_HINT[kind] ? `Download this file to open it in ${EXTENSION_HINT[kind]}.` : 'Download this file to open it.');
}
function fileCard(f, full) {
  const kind = L.kindOf(f), s = byKey.get(L.keyOf(f)), id = f.id, open = state.open.has(id), shows = !f.url && ['pdf', 'image', 'video'].includes(kind);
  const toggle = () => { open ? state.open.delete(id) : state.open.add(id); render(); };
  const sample = f.url && f.url.includes('made-up-sample');
  const facts = [f.url ? (kind === 'web' ? 'Link to a web page' : 'Link to Google Drive') : `${L.KINDS[kind]}, ${L.sizeText(f.size)}`, dateText(f.date), f.old.length ? `Version ${f.old.length + 1}` : null].filter(Boolean).join('  ·  ');
  const acts = [];
  if (can('open')) {
    if (shows) acts.push(button('pv-' + id, open ? 'Close preview' : 'Preview', toggle, 'quiet', { 'aria-expanded': String(open), 'aria-label': `${open ? 'Close preview of' : 'Preview'} ${f.name}` }));
    if (!f.url) acts.push(h('a', { cls: 'quiet', id: 'dl-' + id, href: srcOf(f), download: f.name, target: '_blank', rel: 'noopener', 'aria-label': `Download ${f.name}` }, 'Download'));
    else if (!sample) acts.push(h('a', { cls: 'quiet', href: f.url, target: '_blank', rel: 'noopener noreferrer' }, 'Open link'));
  }
  if (full) {
    if (can('edit')) acts.push(button('ed-' + id, 'Edit details', () => { state.editing = id; render().then(() => $('desc-' + id)?.focus()); }, 'quiet', { 'aria-label': `Edit details of ${f.name}` }));
    if (can('replace') && !f.url) {
      const input = pickFiles('nv-in-' + id, ([file]) => {
        if (!file) return;
        if (change('replace', 'Replaced', f.name, whereText(f), swap(L.newVersion(f, { name: file.name, size: file.size, blob: file }, L.ROLES[state.role].name, today())))) say('New version saved. The earlier one is archived with today\'s date.', ['Undo', undo]);
        render();
      });
      acts.push(button('nv-' + id, 'New version', () => input.click(), 'quiet', { 'aria-label': `Add a new version of ${f.name}` }), input);
    }
    if (can('move')) acts.push(button('mv-' + id, 'Move', () => pick(`Move ${f.name}`, f, to => { moveTo(f, to); render(); }), 'quiet', { 'aria-label': `Move ${f.name}` }));
    if (can('remove')) acts.push(button('rm-' + id, 'Delete', () => removeFile(f), 'quiet danger', { 'aria-label': `Delete ${f.name}` }));
  }
  const moves = f.history.filter(x => x.what === 'moved');
  return h('li', { cls: 'file', id: 'file-' + id },
    h('span', { cls: 'kind k-' + kind, 'aria-hidden': 'true' }, kindLabel(f)),
    h('div', { cls: 'file-body' },
      h('h3', {}, f.name),
      !full && f.bundle && h('p', { cls: 'on' }, 'In the bundle ', h('a', { href: whereLink(f) }, bundleById(f.bundle).name), `, ${L.BOXES[f.box].toLowerCase()}. ${FW[f.fw].subject}, ${L.gradeName(bundleById(f.bundle).grade)} `, badge(f.fw)),
      !full && s && h('p', { cls: 'on' }, h('a', { href: stdLink(s) }, codeTag(s)), ' ', `${s.subject}, ${L.gradeText(s.grades)}`, ' ', FW[f.fw].status !== 'now' && badge(f.fw)),
      state.editing === id && full && can('edit') ? editForm(f) : [
        f.desc && h('p', {}, f.desc),
        f.tags.length > 0 && h('ul', { cls: 'tags', 'aria-label': 'Tags' }, f.tags.map(t => h('li', {}, h('a', { href: searchLink({ show: 'files', q: t }) }, t))))],
      h('p', { cls: 'facts' }, facts),
      !f.url && can('open') && ['doc', 'sheet', 'slides'].includes(kind) && h('p', { cls: 'facts' }, 'Office previews are not in this demo yet. Download to open this file.'),
      sample && can('open') && h('p', { cls: 'facts' }, 'This sample link is made up, so it does not open. Links you add do.'),
      !can('open') && h('p', { cls: 'facts' }, 'This role sees the name of a file, not what is in it.'),
      acts.length > 0 && h('div', { cls: 'acts' }, acts),
      open && can('open') && shows && h('div', { cls: 'preview' }, preview(f)),
      f.old.length > 0 && h('details', { cls: 'archive' }, h('summary', {}, `${plural(f.old.length, 'older version')}, archived`),
        h('ol', { reversed: true }, [...f.old].reverse().map(o => h('li', {}, can('open') ? h('a', { href: o.url || srcOf(o), download: o.url ? null : o.name, target: '_blank', rel: 'noopener' }, o.name) : o.name, `, archived on ${dateText(o.archived)}`)))),
      moves.length > 0 && h('p', { cls: 'facts trail' }, 'Moved from ', moves.map((m, i) => [i ? ', then from ' : '', h('a', { href: whereLink(m.from) }, whereText(m.from))]), ` on ${dateText(moves[moves.length - 1].when)}`)));
}
function editForm(f) {
  const done = () => { state.editing = null; render().then(() => $('ed-' + f.id)?.focus()); };
  return h('form', {
    cls: 'edit', onsubmit: e => {
      e.preventDefault();
      change('edit', 'Edited', f.name, whereText(f), swap({ ...f, desc: $('desc-' + f.id).value.trim().slice(0, 300), tags: L.cleanTags($('tags-' + f.id).value) }));
      say('Details saved.'); done();
    }
  },
    h('label', { for: 'desc-' + f.id }, 'Short description'), h('input', { id: 'desc-' + f.id, value: f.desc, maxlength: '300' }),
    h('label', { for: 'tags-' + f.id }, 'Tags, with a comma between them'), h('input', { id: 'tags-' + f.id, value: f.tags.join(', '), placeholder: 'fractions, small group' }),
    h('div', { cls: 'row' }, h('button', { cls: 'main', id: 'save-' + f.id }, 'Save details'), button('cancel-' + f.id, 'Skip', done, 'second')));
}

// ---- choose a standard ----
function pick(title, file, onpick) {
  const home = file.bundle ? bundleById(file.bundle) : L.bundleOf(state.bundles, file), here = byKey.get(L.keyOf(file));
  const from = { subject: FW[file.fw].subject, grade: here ? here.keys[0] : home.grade };
  const list = h('ul', { cls: 'choices' }), count = h('p', { cls: 'facts', role: 'status' });
  const q = h('input', { id: 'pick-q', type: 'search', placeholder: 'Words or 3.NF' });
  const grade = h('select', { id: 'pick-g' }, h('option', { value: '' }, 'Any grade'), L.GRADES.map(g => h('option', { value: g, selected: from.grade === g }, L.gradeName(g))));
  const subject = h('select', { id: 'pick-s' }, h('option', { value: '' }, 'Any subject'), SUBJECTS.map(s => h('option', { value: s, selected: from.subject === s }, s)));
  const choice = (to, ...text) => h('li', {}, h('button', { type: 'button', onclick: () => { $('picker').close(); onpick(to); } }, ...text));
  const boxes = home ? Object.keys(L.BOXES).filter(box => !(file.bundle && file.box === box) && !(box === 'scale' && L.scaleOf(state.files, home.id))) : [];
  const draw = () => {
    const found = L.search(standards, [], { q: q.value, grade: grade.value, subject: subject.value, every: 'no' }).standards.filter(s => s !== here);
    count.textContent = plural(found.length, 'standard') + (found.length > 40 ? '. The first 40 are shown. Add a word to narrow the list.' : '');
    list.replaceChildren(...(q.value ? [] : boxes.map(box => choice({ fw: home.fw, code: '', bundle: home.id, box }, 'Bundle ', h('strong', {}, home.name), `, ${L.BOXES[box].toLowerCase()}`))),
      ...found.slice(0, 40).map(s => choice(s, codeTag(s), ' ', FW[s.fw].status !== 'now' && badge(s.fw), h('span', {}, s.text))));
  };
  for (const el of [q, grade, subject]) el.addEventListener('input', draw);
  sheet(title, h('p', {}, 'Choose the standard it belongs to.'),
    h('div', { cls: 'pick-form' }, h('div', {}, h('label', { for: 'pick-q' }, 'Find'), q), h('div', {}, h('label', { for: 'pick-s' }, 'Subject'), subject), h('div', {}, h('label', { for: 'pick-g' }, 'Grade'), grade)), count, list);
  draw(); q.focus(); load(ALL).then(draw);
}

// ---- bundles ----
const bundleById = id => state.bundles.find(b => b.id === id);
const shownBundles = () => state.bundles.filter(b => L.seesBundle(state.role, b));
const bundlesLink = (fw, grade) => '#/' + ['bundles', fw, grade].filter(Boolean).join('/');
const bundleLink = (id, file) => '#/' + ['bundle', id, file].filter(Boolean).join('/');
const ofBundle = b => b.codes.map(c => byKey.get(b.fw + '|' + c));
const inBox = (b, box) => state.files.filter(f => f.bundle === b.id && f.box === box);

function changeBundles(what, name, where, bundles, text) {
  if (!change('bundle', what, name, where, { bundles })) return false;
  say(text, ['Undo', undo]); render(); return true;
}
function moveStandard(s, id, at) {
  const from = L.bundleOf(state.bundles, s), to = bundleById(id);
  if (from && from === to && from.codes[0] === s.code) return say('The lead standard stays on top. To change it, open Move on another standard and make that one the lead.');
  const next = L.place(state.bundles, s, id, at), left = from && next.find(b => b.id === from.id);
  const text = to === from ? `New order saved in ${to.name}.` : [to ? `${s.code} is now in ${to.name}.` : `${s.code} is out of ${from.name}. The standard and its files are still here.`,
    from && !left.codes.length ? `${from.name} is empty now${from.ready ? ', so teachers no longer see it' : ''}.` : from && from.codes[0] !== left.codes[0] ? `The lead of ${from.name} is now ${left.codes[0]}.` : ''].join(' ');
  changeBundles(to === from ? 'Changed the order' : 'Moved', s.code, to === from ? to.name : `${from ? from.name : 'Not in a bundle'} to ${to ? to.name : 'not in a bundle'}`, next, text);
}
const makeLead = s => { const b = L.bundleOf(state.bundles, s); changeBundles('Made the lead', s.code, b.name, L.makeLead(state.bundles, s), `${s.code} is now the lead of ${b.name}.`); };

function sheet(title, ...body) {
  const box = $('picker');
  box.replaceChildren(h('div', { cls: 'pick-head' }, h('h2', { id: 'picker-title' }, title), button('pick-x', 'Close', () => box.close(), 'second')), ...body.flat(9).filter(Boolean));
  if (!box.open) box.showModal();
}
// The menu behind "Move": it does everything dragging does.
function standardMenu(s) {
  const b = L.bundleOf(state.bundles, s), at = b ? b.codes.indexOf(s.code) : -1;
  const go = (text, act) => h('li', {}, h('button', { type: 'button', onclick: () => { $('picker').close(); act(); } }, text));
  const others = state.bundles.filter(x => x !== b && L.fitsBundle(x, s));
  sheet(s.code, h('p', {}, s.text), h('p', { cls: 'facts' }, b ? `In the bundle ${b.name}${at ? '' : ', as the lead standard'}.` : 'Not in a bundle yet.'),
    h('ul', { cls: 'choices' },
      at > 0 && go('Make it the lead standard', () => makeLead(s)),
      at > 1 && go('Move up', () => moveStandard(s, b.id, at - 1)),
      at > 0 && at < b.codes.length - 1 && go('Move down', () => moveStandard(s, b.id, at + 1)),
      others.map(x => go(['Put it in ', h('strong', {}, x.name), s.keys.length > 1 && `, ${L.gradeName(x.grade)}`], () => moveStandard(s, x.id))),
      go('Start a new bundle with it', () => bundleForm(null, s)),
      b && go('Take it out of the bundle', () => moveStandard(s, null))));
}
function bundleForm(b, lead, fw = lead?.fw, grade = lead && (route().page === 'bundles' && lead.keys.includes(route().args[1]) ? route().args[1] : lead.keys[0])) {
  const name = h('input', { id: 'bundle-name', maxlength: '80', autocomplete: 'off', value: b ? b.name : '', placeholder: 'Retelling a story', 'aria-describedby': 'bundle-err' });
  const err = h('p', { cls: 'error', id: 'bundle-err', role: 'alert' });
  const free = b || lead ? [] : standards.filter(s => s.fw === fw && s.keys.includes(grade) && !L.bundleOf(state.bundles, s));
  const first = free.length > 0 && h('select', { id: 'bundle-lead' }, h('option', { value: '' }, 'Choose it later'), free.map(s => h('option', { value: L.keyOf(s) }, `${s.code}  ${s.text.slice(0, 70)}`)));
  sheet(b ? 'Rename the bundle' : 'New bundle',
    !b && h('p', {}, `For ${FW[fw].subject} ${FW[fw].version}, ${L.gradeName(grade)}. Teachers do not see it until you mark it as finished.`),
    lead && h('p', {}, h('strong', {}, lead.code), ' will be the lead standard.'),
    h('form', { cls: 'name-form', onsubmit: e => {
      e.preventDefault();
      if (!$('picker').open) return;                               // the second half of a double click
      const id = b ? b.id : 'n' + state.nextId++, s = lead || byKey.get(first && first.value);
      const next = b ? L.renameBundle(state.bundles, id, name.value) : L.addBundle(state.bundles, { id, fw, grade, name: name.value });
      if (!name.value.trim()) { err.textContent = 'Please give the bundle a name.'; name.focus(); return; }
      $('picker').close();
      const text = next[0] && (next.find(x => x.id === id) || {}).name;
      if (b) return changeBundles('Renamed', b.name, `to ${text}`, next, `The bundle is now called ${text}.`);
      changeBundles('Made a bundle', text, L.gradeName(grade), s ? L.place(next, s, id) : next, `${text} is ready to fill. Drag standards into it, or use Move.`);
      if (route().page === 'bundles') render().then(() => { $('bundle-' + id)?.scrollIntoView({ block: 'center' }); $('name-' + id)?.focus({ preventScroll: true }); });
      else location.hash = bundleLink(id);
    } }, h('label', { for: 'bundle-name' }, 'Name'), name, err, first && [h('label', { for: 'bundle-lead' }, 'Lead standard'), first],
      h('button', { cls: 'main', id: 'bundle-save' }, b ? 'Save the name' : 'Make the bundle')));
  name.focus(); name.select();
}
function deleteBundle(b) {
  const sent = state.sent.filter(x => x.state !== 'approved' && x.to.bundle === b.id).length;
  if (sent) return say(`${plural(sent, 'file')} sent in for ${b.name} still ${sent === 1 ? 'waits' : 'wait'} for an answer. Look at Sent in first.`);
  const n = state.files.filter(f => f.bundle === b.id).length;
  if (n) return say(`${b.name} still holds ${plural(n, 'file')}. Move or delete ${n === 1 ? 'it' : 'them'} first, so no file gets lost.`);
  changeBundles('Deleted a bundle', b.name, L.gradeName(b.grade), L.removeBundle(state.bundles, b.id, state.files), `${b.name} is deleted. Its standards are still here.`);
  if (route().page === 'bundle') location.hash = bundlesLink(b.fw, b.grade);
}

function bundleRow(s, i, whole) {                               // i = its place in the bundle, null when it is in none
  const edit = can('bundle'), key = L.keyOf(s), n = filesOf(s).length, lead = i === 0;
  return h('li', { cls: 'bstd' + (lead ? ' lead' : ''), 'data-std': key, draggable: edit ? 'true' : null },
    h('div', { cls: 'std-top' }, edit && h('span', { cls: 'grip', 'aria-hidden': 'true' }), h('a', { href: stdLink(s), draggable: 'false' }, codeTag(s)),
      lead && h('span', { cls: 'leadword' }, 'Lead standard'), n > 0 && h('span', { cls: 'facts' }, plural(n, 'file')),
      edit && button('mv-' + key, 'Move', () => standardMenu(s), 'quiet', { 'aria-label': `Move ${s.code}`, 'aria-haspopup': 'dialog' })),
    h(lead ? 'strong' : 'span', { cls: 'std-text' }, s.text),
    s.parts.length > 0 && (whole ? partList(s) : h('details', {}, h('summary', {}, plural(s.parts.length, 'part')), partList(s))));
}
function fileRow(f) {
  const s = !f.bundle && byKey.get(L.keyOf(f));
  return h('li', {}, h('span', { cls: 'kind small k-' + L.kindOf(f), 'aria-hidden': 'true' }, kindLabel(f)),
    h('span', {}, h('a', { href: bundleLink(f.bundle || L.bundleOf(state.bundles, f).id, f.id) }, f.name), s && [' ', codeTag(s, 'tiny')], f.old.length > 0 && h('span', { cls: 'facts' }, `${plural(f.old.length, 'earlier version')} kept`)));
}
const BOX_HINT = { scale: 'No scale yet.', tests: 'No assessments yet.', lessons: 'No lessons yet.' };
function bundleBox(b, box, whole) {
  const files = inBox(b, box), to = { fw: b.fw, code: '', bundle: b.id, box }, id = `${b.id}-${box}`, add = can('add');
  const input = add && pickFiles('in-' + id, list => addFiles(list, to), box !== 'scale');
  return h('section', { cls: 'box', 'data-drop': add ? JSON.stringify(to) : null, 'aria-labelledby': 'box-' + id },
    h(whole ? 'h2' : 'h3', { id: 'box-' + id }, L.BOXES[box]),
    files.length ? h('ul', { cls: whole ? 'files' : 'rows' }, files.map(f => whole ? fileCard(f, true) : fileRow(f))) : h('p', { cls: 'facts' }, BOX_HINT[box]),
    add && h('p', { cls: 'facts dragline' }, box === 'scale' && files.length ? 'Drag a new version here.' : 'Drag files here.'),
    add && h('div', { cls: 'acts' }, button('ch-' + id, box === 'scale' && files.length ? 'New version' : 'Choose files', () => input.click(), 'quiet', { 'aria-label': `Choose files for ${L.BOXES[box]} of ${b.name}` }),
      button('ln-' + id, 'Add a link', () => { sheet(`Add a link to ${L.BOXES[box].toLowerCase()}`, linkForm(to, () => $('picker').close())); $('link-url').focus(); }, 'quiet', { 'aria-label': `Add a link to ${L.BOXES[box]} of ${b.name}` }), input));
}
function bundleBody(b, whole) {
  const list = ofBundle(b), onStandards = list.flatMap(filesOf);
  return [
    list.length ? h('ol', { cls: 'stds', 'aria-label': `Standards in ${b.name}, the lead first` }, list.map((s, i) => bundleRow(s, i, whole))) : h('p', { cls: 'blank' }, 'No standards yet. Drag one here, or press Move next to a standard.'),
    h('div', { cls: 'boxes' + (whole ? ' whole' : '') }, Object.keys(L.BOXES).map(x => bundleBox(b, x, whole))),
    onStandards.length > 0 && h('section', { cls: 'onstd' }, h(whole ? 'h2' : 'h3', {}, 'Files on its standards'), h('ul', { cls: whole ? 'files' : 'rows' }, onStandards.map(f => whole ? fileCard(f, false) : fileRow(f))))];
}
const bundleBadges = b => [can('bundle') && h('span', { cls: 'badge ' + (b.ready ? '' : 'draft') }, b.ready ? 'Finished' : 'Not finished, teachers do not see it'), b.sample && h('span', { cls: 'badge plain' }, 'Example, made up for this demo')];
const bundleActs = b => can('bundle') && h('div', { cls: 'acts' },
  button('ready-' + b.id, b.ready ? 'Mark as not finished' : 'Mark as finished', () => {
    if (!b.codes.length) return say('Put a standard in the bundle first. Then you can mark it as finished.');
    changeBundles(b.ready ? 'Marked as not finished' : 'Marked as finished', b.name, L.gradeName(b.grade), L.setReady(state.bundles, b.id, !b.ready), b.ready ? `Teachers no longer see ${b.name}.` : `Teachers can see ${b.name} now.`);
  }, 'quiet', { 'aria-label': `Mark ${b.name} as ${b.ready ? 'not finished' : 'finished'}` }),
  button('ren-' + b.id, 'Rename', () => bundleForm(b), 'quiet', { 'aria-label': `Rename ${b.name}` }),
  button('del-' + b.id, 'Delete', () => deleteBundle(b), 'quiet danger', { 'aria-label': `Delete the bundle ${b.name}` }));
// ---- the option: teachers send in files, staff decide, people comment ----
const option = () => h('span', { cls: 'badge plain' }, 'Option');
const waiting = () => state.sent.filter(x => x.state === 'waiting');
const SENT_WORD = { waiting: 'Waiting for staff', held: 'Held for later', approved: 'Approved, in the library' };
const sendButton = to => can('send') && !can('add') && h('p', { cls: 'sendline' }, button('send', 'Send in a file', () => sendForm(to), 'second'), option(), h('span', { cls: 'facts' }, 'Staff look at it before anyone else sees it.'));
function sendForm(to) {
  const file = h('input', { type: 'file', id: 'send-file' }), url = h('input', { id: 'send-url', inputmode: 'url', placeholder: 'https://', autocomplete: 'off' });
  const text = h('input', { id: 'send-note', maxlength: '300', autocomplete: 'off', placeholder: 'What it is and how you used it' }), err = h('p', { cls: 'error', role: 'alert' });
  const box = to.bundle && h('select', { id: 'send-box' }, Object.entries(L.BOXES).reverse().map(([k, t]) => h('option', { value: k }, t)));
  sheet('Send in a file', h('p', {}, 'For ', h('strong', {}, to.bundle ? bundleById(to.bundle).name : to.code), '. Staff can approve it, change it or hold it for later. Please leave out anything about students.'),
    h('form', { cls: 'name-form', novalidate: true, onsubmit: e => {
      e.preventDefault();
      const f = file.files[0], link = !f && url.value.trim() && L.checkLink(url.value);
      if (!f && !link) { err.textContent = 'Choose a file or paste a link.'; return; }
      if (link && !link.ok) { err.textContent = link.error; return; }
      const x = newFile({ ...(f ? { name: f.name, size: f.size, blob: f } : { name: new URL(link.url).hostname, url: link.url }), desc: text.value.trim() });
      const where = box ? { ...to, box: box.value } : L.spot(to);
      if (change('send', 'Sent in', x.name, whereText(where), { sent: [{ ...x, to: where, state: 'waiting' }, ...state.sent] })) say(`${x.name} is sent in. Staff see it on their list.`, ['Undo', undo]);
      $('picker').close(); render();
    } }, h('label', { for: 'send-file' }, 'File'), file, h('label', { for: 'send-url' }, 'Or a link'), url, box && [h('label', { for: 'send-box' }, 'Where it fits'), box],
      h('label', { for: 'send-note' }, 'Short note'), text, err, h('button', { cls: 'main', id: 'send-go' }, 'Send it in')));
}
function settle(x, to) {
  const next = L.settle(state, x.id, to, L.ROLES[state.role].name, today()), word = { approved: 'Approved', held: 'Held for later', waiting: 'Back on the list' }[to];
  if (change('review', word, x.name, whereText(x.to), next)) say(to === 'approved' ? `${x.name} is in the library now, on ${whereText(x.to)}.` : `${word}: ${x.name}.`, ['Undo', undo]);
  render();
}
function changeSent(x) {
  const save = more => { if (change('review', 'Changed what was sent in', x.name, whereText(more.to || x.to), { sent: state.sent.map(s => s.id === x.id ? { ...s, ...more } : s) })) say('Changed. It still waits for your answer.', ['Undo', undo]); render(); };
  const name = h('input', { id: 'sent-name', value: x.name, maxlength: '120' }), desc = h('input', { id: 'sent-desc', value: x.desc, maxlength: '300' });
  sheet('Change before you approve', h('form', { cls: 'name-form', onsubmit: e => { e.preventDefault(); $('picker').close(); const ext = L.extOf(x.name), n = name.value.trim() || x.name; save({ name: !ext || L.extOf(n) === ext ? n : `${n}.${ext}`, src: x.src || x.name, desc: desc.value.trim() }); } },
    h('label', { for: 'sent-name' }, 'Name'), name, h('label', { for: 'sent-desc' }, 'Short description'), desc,
    h('p', { cls: 'facts' }, `It goes to ${whereText(x.to)}.`), h('div', { cls: 'row' }, h('button', { cls: 'main', id: 'sent-save' }, 'Save'), button('sent-place', 'Choose another place', () => pick(`Where does ${x.name} go?`, { ...x, ...x.to }, to => save({ to: L.spot(to) })), 'second'))));
}
function sentPage() {
  const staff = can('review'), card = x => h('li', { cls: 'file' }, h('span', { cls: 'kind k-' + L.kindOf(x), 'aria-hidden': 'true' }, kindLabel(x)),
    h('div', { cls: 'file-body' }, h('h2', {}, x.name), x.desc && h('p', {}, x.desc),
      h('p', { cls: 'facts' }, 'For ', h('a', { href: x.to.bundle ? bundleLink(x.to.bundle) : stdLink(x.to) }, whereText(x.to)), `. Sent in on ${dateText(x.date)}. `, x.sample && h('span', { cls: 'badge plain' }, 'Made up for this demo'), ' ', h('span', { cls: 'badge ' + (x.state === 'approved' ? '' : 'draft') }, SENT_WORD[x.state])),
      h('div', { cls: 'acts' }, can('open') && h('a', { cls: 'quiet', href: x.url || srcOf(x), download: x.url ? null : x.name, target: '_blank', rel: 'noopener noreferrer', 'aria-label': `Open ${x.name}` }, x.url ? 'Open link' : 'Download')),
      staff && x.state !== 'approved' && h('div', { cls: 'row' }, button('ok-' + x.id, 'Approve', () => settle(x, 'approved'), 'main', { 'aria-label': `Approve ${x.name}` }), button('ch-' + x.id, 'Change', () => changeSent(x), 'second', { 'aria-label': `Change ${x.name}` }),
        button('ho-' + x.id, x.state === 'held' ? 'Take it off hold' : 'Hold for later', () => settle(x, x.state === 'held' ? 'waiting' : 'held'), 'second', { 'aria-label': `${x.state === 'held' ? 'Take off hold' : 'Hold'} ${x.name}` }))));
  return ['Sent in', [title('Sent in by teachers', option()),
    lead(staff ? 'Teachers can send in their own materials. Nothing joins the library until you approve it.' : 'Files you send in wait here until staff answer. The ones marked as made up are ours, to show what it looks like.'),
    !staff && h('p', {}, 'To send one, open a ', h('a', { href: bundlesLink() }, 'bundle'), ' or a standard and press Send in a file.'),
    state.sent.length ? h('ul', { cls: 'files' }, state.sent.map(card)) : h('p', { cls: 'blank' }, 'Nothing was sent in.')]];
}
function comments(b) {
  if (!can('comment')) return null;
  const list = state.comments.filter(c => c.bundle === b.id), text = h('textarea', { id: 'comment', rows: '3', maxlength: '1000' });
  return h('section', { cls: 'comments', 'aria-labelledby': 'comments-h' }, h('div', { cls: 'title' }, h('h2', { id: 'comments-h' }, 'Comments'), option()),
    list.length ? h('ul', {}, list.map(c => h('li', {}, h('p', {}, c.text), h('p', { cls: 'facts' }, `${c.who}, ${dateText(c.when)} `, can('review') && button('cx-' + c.id, 'Delete', () => {
      if (change('review', 'Deleted a comment', '', b.name, { comments: state.comments.filter(x => x.id !== c.id) })) say('The comment is deleted.', ['Undo', undo]); render();
    }, 'quiet danger', { 'aria-label': `Delete the comment from ${dateText(c.when)}` }))))) : h('p', { cls: 'facts' }, 'No comments yet.'),
    h('form', { onsubmit: e => {
      e.preventDefault(); const t = text.value.trim(); if (!t) return text.focus();
      if (change('comment', 'Commented', '', b.name, { comments: [...state.comments, { id: 'm' + state.nextId++, bundle: b.id, who: L.ROLES[state.role].name, when: today(), text: t }] })) say('Your comment is added.', ['Undo', undo]); render();
    } }, h('label', { for: 'comment' }, 'Add a comment'), text, h('button', { cls: 'second', id: 'comment-go' }, 'Add comment')));
}
const undoButton = () => can('bundle') && button('undo', 'Undo last change', undo, 'second', { 'aria-disabled': store.last ? null : 'true' });

function bundlesPage([fw = 'ela27', grade]) {
  if (!FW[fw] || FW[fw].status === 'old') return missing();
  const keys = gradesOf(fw), wide = matchMedia('(min-width: 860px)').matches;
  if (!keys.includes(grade)) grade = keys[0];
  const all = shownBundles().filter(b => b.fw === fw), mine = all.filter(b => b.grade === grade);
  const free = [], elsewhere = [];
  for (const s of standards) if (s.fw === fw && s.keys.includes(grade)) { const b = L.bundleOf(all, s); b ? b.grade !== grade && elsewhere.push([s, b]) : free.push(s); }
  const doms = [...new Set(free.map(s => s.domain))];
  return [`Bundles, ${FW[fw].subject}, ${L.gradeName(grade)}`, [
    title('Bundles', badge(fw)),
    h('p', {}, 'A bundle keeps the standards you teach together in one place: the ', h('strong', {}, 'lead standard in bold'), ', the others nested below it, and the files that go with them.'),
    h('div', { cls: 'chooser' }, h('div', {}, h('label', { for: 'bundle-fw' }, 'Subject'),
      h('select', { id: 'bundle-fw', onchange: e => { location.hash = bundlesLink(e.target.value); } }, LIVE.map(f => h('option', { value: f.id, selected: f.id === fw }, `${f.subject} ${f.version}`)))),
      h('div', {}, h('h2', { cls: 'small' }, 'Grade'), h('ul', { cls: 'grades' }, keys.map(g => {
        const n = all.filter(b => b.grade === g).length;
        return h('li', {}, h('a', { href: bundlesLink(fw, g), 'aria-current': g === grade ? 'page' : null, 'aria-label': `${L.gradeName(g)}, ${plural(n, 'bundle')}` }, g === 'HS' ? 'High school' : g === 'all' ? 'Every grade' : g, n > 0 && h('span', { cls: 'dot' }, n)));
      })))),
    h('div', { cls: 'bench' },
      h('section', { 'aria-labelledby': 'bundles-h' },
        h('div', { cls: 'bench-head' }, h('h2', { id: 'bundles-h' }, `${L.gradeName(grade)}, ${plural(mine.length, 'bundle')}`), can('bundle') && h('div', { cls: 'row' }, button('new-bundle', 'New bundle', () => bundleForm(null, null, fw, grade), 'main'), undoButton())),
        can('bundle') && h('p', { cls: 'facts' }, wide ? 'Drag a standard into a bundle, out of it, or up and down. The Move button does the same.' : 'Press Move next to a standard to put it in a bundle, take it out or change the order.'),
        !wide && free.length > 0 && button('to-pool', `See the ${plural(free.length, 'standard')} not in a bundle yet`, () => { const p = document.querySelector('.pool'); p.open = true; p.scrollIntoView(); }, 'quiet'),
        mine.length ? mine.map(b => h('article', { cls: 'bundle', id: 'bundle-' + b.id, 'data-bundle': b.id },
          h('div', { cls: 'bundle-head' }, h('h2', {}, h('a', { href: bundleLink(b.id), id: 'name-' + b.id }, b.name)), bundleBadges(b)), bundleActs(b), bundleBody(b)))
          : h('p', { cls: 'blank' }, can('bundle') ? 'No bundles for this grade yet. Make the first one with New bundle.' : 'No finished bundles for this grade yet. You can still open every standard.')),
      h('details', { cls: 'pool', 'data-pool': '', open: state.pool ?? wide, ontoggle: e => { state.pool = e.target.open; } },
        h('summary', {}, 'Not in a bundle yet ', h('span', { cls: 'dot' }, free.length)),
        free.length ? doms.map(d => [h('h3', { cls: 'heading', 'data-heading': '' }, d), h('ul', { cls: 'stds' }, free.filter(s => s.domain === d).map(s => bundleRow(s, null)))]) : h('p', { cls: 'facts' }, 'Every standard of this grade is in a bundle.'),
        free.length > 0 && can('add') && h('p', { cls: 'facts' }, 'Headings only organize. Files go on a standard or a bundle.'),
        elsewhere.length > 0 && [h('h3', {}, 'In a bundle of another grade'), h('ul', {}, elsewhere.map(([s, b]) => h('li', { cls: 'facts' }, h('a', { href: stdLink(s) }, s.code), ' in ', h('a', { href: bundleLink(b.id) }, b.name))))])),
  ]];
}
function bundlePage([id]) {
  const b = shownBundles().find(x => x.id === id);
  if (!b) return missing();
  return [b.name, [
    h('nav', { cls: 'crumbs', 'aria-label': 'You are here' }, h('a', { href: bundlesLink(b.fw) }, `Bundles, ${FW[b.fw].subject} ${FW[b.fw].version}`), h('a', { href: bundlesLink(b.fw, b.grade) }, L.gradeName(b.grade))),
    title(b.name, bundleBadges(b), badge(b.fw)),
    h('div', { cls: 'acts' }, bundleActs(b), undoButton()),
    h('div', { cls: 'bundle open', 'data-bundle': b.id }, bundleBody(b, true)), sendButton({ fw: b.fw, code: '', bundle: b.id }), comments(b)]];
}

// ---- pages ----
const title = (text, ...more) => h('div', { cls: 'title' }, h('h1', { tabindex: '-1' }, text), ...more);
const lead = (...t) => h('p', { cls: 'lead' }, ...t);

function gradeList(fw, current) {
  const keys = gradesOf(fw);
  return h('ul', { cls: 'grades' }, keys.map(g => h('li', {}, h('a', { href: browseLink(fw, g), 'aria-current': g === current ? 'page' : null, 'aria-label': L.gradeName(g) }, g === 'HS' ? 'High school' : g === 'all' ? 'Every grade' : g))));
}
const partList = s => h('dl', { cls: 'parts' }, s.parts.map(([c, t]) => h('div', {}, h('dt', {}, c.startsWith(s.code) ? c.slice(s.code.length).replace(/^\./, '') || c : c), h('dd', {}, t))));

const PAGES = {
  home: {
    need: () => LIVE.map(f => f.id),
    view() {
      const q = h('input', { id: 'home-q', type: 'search', placeholder: 'Retell or MT.K.RC.2' }), kinder = shownBundles().filter(b => b.fw === 'ela27').length;
      return ['Curriculum Library', [
        title('Find a standard. See every file that goes with it.'),
        h('form', { cls: 'bigsearch', role: 'search', onsubmit: e => { e.preventDefault(); location.hash = searchLink({ show: 'files', q: q.value.trim() }); } },
          h('label', { for: 'home-q' }, 'Search the library'), h('div', { cls: 'row' }, q, h('button', { cls: 'main' }, 'Search'))),
        h('p', { cls: 'callout' }, h('strong', {}, 'English comes first. '), `The state's new English standards start on July 1, 2027. ${plural(kinder, 'example bundle')} already ${kinder === 1 ? 'shows' : 'show'} how standards and files sit together. `, h('a', { href: bundlesLink('ela27', 'K') }, 'Open the Kindergarten bundles')),
        h('h2', {}, 'Or start with a subject and a grade'),
        h('p', {}, `${plural(LIVE.reduce((n, f) => n + f.count, 0), 'Montana standard')} are ready to use: ${LIVE.filter(f => f.status === 'now').reduce((n, f) => n + f.count, 0).toLocaleString('en-US')} in force today and ${FW.ela27.count} for English from July 1, 2027.`),
        h('ul', { cls: 'shelf' }, LIVE.map(f => h('li', { cls: 's' + SUBJECTS.indexOf(f.subject) },
          h('div', {}, h('h3', {}, h('a', { href: browseLink(f.id) }, `${f.subject} ${f.version}`)), h('p', { cls: 'facts' }, `${plural(f.count, 'standard')}. ${f.note}. `, h('a', { href: bundlesLink(f.id), 'aria-label': `Bundles for ${f.subject} ${f.version}` }, 'Bundles'))),
          gradeList(f.id)))),
        h('h2', {}, 'Earlier standards'),
        h('p', {}, `The state replaced the math standards of 2011 on July 1, 2026. All ${FW.math11.count} are kept for reference, with their files. `, h('a', { href: browseLink('math11') }, 'Open the earlier math standards'), '.')]];
    }
  },

  bundles: { need: ([fw = 'ela27']) => FW[fw] ? [fw] : [], view: args => bundlesPage(args) },
  bundle: { need: ([id]) => bundleById(id) ? [bundleById(id).fw] : [], view: args => bundlePage(args) },

  browse: {
    need: ([fw]) => FW[fw] ? [fw] : [],
    view([fw, grade, dom]) {
      if (!FW[fw]) return missing();
      const rows = standards.filter(s => s.fw === fw), keys = L.GRADES.filter(g => rows.some(s => s.keys.includes(g)));
      if (!keys.includes(grade)) grade = keys[0];
      const mine = rows.filter(s => s.keys.includes(grade)), doms = [...new Set(mine.map(s => s.dom))].sort((a, b) => a - b);
      const now = doms.includes(Number(dom)) && dom !== undefined ? Number(dom) : doms[0], name = D[fw].domains[now][0], shown = mine.filter(s => s.dom === now);
      const others = D.index.filter(f => f.subject === FW[fw].subject && f.id !== fw);
      return [`${FW[fw].subject}, ${L.gradeName(grade)}`, [
        h('nav', { cls: 'crumbs', 'aria-label': 'You are here' }, h('a', { href: '#/' }, 'Subjects')),
        title(FW[fw].subject, badge(fw)),
        h('p', {}, FW[fw].note + '. ', others.map(o => [h('a', { href: browseLink(o.id, grade) }, `See the ${o.version} standards`), ` (${VERSION_WORD[o.status]}). `]), FW[fw].status !== 'old' && h('a', { href: bundlesLink(fw, grade) }, 'See the bundles')),
        h('h2', { cls: 'small' }, 'Grade'), gradeList(fw, grade),
        h('div', { cls: 'split' },
          h('nav', { cls: 'domains', 'aria-label': 'Domains', 'data-heading': '' }, h('h2', { cls: 'small' }, 'Domain'),
            h('ul', {}, doms.map(d => h('li', {}, h('a', { href: browseLink(fw, grade, d), 'aria-current': d === now ? 'page' : null }, D[fw].domains[d][0], ' ', h('span', { cls: 'n' }, mine.filter(s => s.dom === d).length)))))),
          h('section', { 'aria-labelledby': 'dom-h' }, h('h2', { id: 'dom-h', 'data-heading': '' }, name),
            h('p', { cls: 'facts' }, `${L.gradeName(grade)}, ${plural(shown.length, 'standard')}.`, can('add') && ' Drop files on a standard. Headings only organize.'),
            standardList(shown)))]];
    }
  },

  standard: {
    need: ([fw]) => FW[fw] ? [fw] : [],
    view([fw, code]) {
      const s = byKey.get(fw + '|' + code);
      if (!s) return missing();
      const files = filesOf(s), row = standards.filter(x => x.fw === fw && x.dom === s.dom && x.grades === s.grades), at = row.indexOf(s);
      const old = FW[fw].status === 'old', b = L.bundleOf(shownBundles(), s);
      return [`${code}, ${s.subject}`, [
        h('nav', { cls: 'crumbs', 'aria-label': 'You are here', 'data-heading': '' }, h('a', { href: browseLink(fw) }, s.subject), h('a', { href: browseLink(fw, s.keys[0]) }, L.gradeText(s.grades)), h('a', { href: browseLink(fw, s.keys[0], s.dom) }, s.domain)),
        h('article', { cls: 'standard' },
          h('div', { cls: 'title' }, h('h1', { tabindex: '-1' }, codeTag(s, 'big')), badge(fw)),
          h('p', { cls: 'fulltext' }, s.text),
          s.parts.length > 0 && partList(s)),
        old && h('p', { cls: 'callout' }, h('strong', {}, `${FW[fw].note}. `), 'Its files stay here. ', h('a', { href: browseLink('math26') }, 'See the standards in force now')),
        !old && (b || can('bundle')) && h('p', { cls: 'inbundle' }, b ? ['In the bundle ', h('a', { href: bundleLink(b.id) }, b.name), b.codes[0] === code ? ', as the lead standard. ' : `, with ${b.codes[0]} as the lead standard. `] : 'Not in a bundle yet. ',
          can('bundle') && button('mv-' + L.keyOf(s), b ? 'Move' : 'Put it in a bundle', () => standardMenu(s), 'quiet', { 'aria-haspopup': 'dialog' })),
        fw === 'ela11' && h('p', { cls: 'facts' }, 'The state replaces the English standards on July 1, 2027. These stay here after that, with their files, for reference.'),
        h('section', { 'aria-labelledby': 'files-h' },
          h('h2', { id: 'files-h' }, files.length ? plural(files.length, 'file') + ' for this standard' : 'No files for this standard yet'),
          can('add') && adder(s),
          files.length > 0 && h('ul', { cls: 'files' }, files.map(f => fileCard(f, true))),
          sendButton(s),
          !files.length && !can('add') && h('p', {}, 'When someone adds a file, it shows up here.')),
        h('nav', { cls: 'pager', 'aria-label': 'Nearby standards' }, at > 0 ? h('a', { href: stdLink(row[at - 1]) }, `Previous: ${row[at - 1].code}`) : h('span'), at < row.length - 1 ? h('a', { href: stdLink(row[at + 1]) }, `Next: ${row[at + 1].code}`) : h('span'))
      ], s];
    }
  },

  search: { need: () => ALL, view: (_, query) => ['Search', searchPage(L.fromQuery(query))] },

  coverage: {
    guard: 'coverage', need: () => ALL,
    view() {
      const c = { now: L.coverage(standards, state.files), next: L.coverage(standards, state.files, 'next') };
      const cell = ({ subject, status }, g) => {
        const x = c[status][subject].cells[g];
        if (!x) return h('td', { cls: 'none' }, h('span', { cls: 'sr' }, 'No standards'));
        const level = x.done === 0 ? 0 : x.done < x.total ? 1 + Math.min(2, Math.floor(3 * x.done / x.total)) : 4;
        return h('td', { cls: 'l' + level }, h('a', { href: searchLink({ show: 'standards', subject, grade: g, version: status, every: 'no' }), 'aria-label': `${subject}${status === 'next' ? ' 2027' : ''}, ${L.gradeName(g)}: ${x.done} of ${x.total} standards have a file` }, h('strong', {}, x.done), h('span', {}, `of ${x.total}`)));
      };
      return ['Coverage', [
        title('Where files are missing'),
        lead('Each box shows how many standards have at least one file. Open a box to see which ones do and which ones do not.'),
        h('p', { cls: 'facts swipe' }, 'Swipe the table sideways to see the rest.'),
        h('div', { cls: 'scroll', tabindex: '0', role: 'region', 'aria-label': 'Coverage table' }, h('table', { cls: 'coverage' },
          h('thead', {}, h('tr', {}, h('th', { scope: 'col' }, 'Subject'), L.GRADES.map(g => h('th', { scope: 'col' }, g === 'HS' ? h('abbr', { title: 'High school' }, 'HS') : g === 'all' ? 'Every grade' : g)), h('th', { scope: 'col' }, 'Without a file'))),
          h('tbody', {}, LIVE.map(f => { const x = c[f.status][f.subject]; return h('tr', {}, h('th', { scope: 'row' }, f.subject, h('span', { cls: 'facts' }, f.status === 'next' ? 'New, starts July 1, 2027' : f.version)), L.GRADES.map(g => cell(f, g)),
            h('td', { cls: 'sum' }, h('a', { href: searchLink({ show: 'standards', subject: f.subject, version: f.status, has: 'no' }) }, `${x.total - x.done} of ${x.total}`))); })))),
        h('p', { cls: 'facts' }, 'A standard for grades 6 to 8 shows in each of those grades, so a row can add up to more than its total. The last column counts each standard once. Files that sit on a bundle, and files on earlier standards, are not counted here.')]];
    }
  },

  sent: { guard: 'send', need: () => ALL, view: sentPage },

  export: {
    guard: 'export', need: () => ALL,
    view() {
      const mine = state.files.filter(f => f.blob).length;
      return ['Take everything with you', [
        title('Take everything with you'),
        lead('Your standards, your files, your tags. One button, any day, without asking anyone.'),
        button('export', 'Download everything', runExport, 'main large'),
        h('h2', {}, 'What is in the folder'),
        h('dl', { cls: 'parts wide' }, [
          ['standards.csv', `${plural(standards.length, 'standard')}, with code, grade, domain and full text. Earlier versions are there too.`],
          ['files.csv', `${plural(state.files.length, 'file')}, with the standard each one sits on, its bundle, its tags and its archived versions.`],
          ['bundles.csv', `${plural(state.bundles.length, 'bundle')}, with the lead standard and the ones nested below it.`],
          ['tags.csv', 'Every tag and the files that use it.'],
          ['everything.json', 'All of the above in one file, plus the activity log. Another developer can load it into another system.'],
          ['your files', mine ? `${plural(mine, 'file')} you added in this tab.` : 'The files you add in this tab.']].map(([a, b]) => h('div', {}, h('dt', {}, a), h('dd', {}, b)))),
        h('p', {}, 'The CSV files open in Excel and Google Sheets. The made up sample files are listed but not packed. In the finished system every file goes in the folder.')]];
    }
  },

  activity: {
    guard: 'log', need: () => [],
    view: () => ['Activity', [title('Activity'), lead('Who added, moved, replaced or deleted a file, and who changed a bundle. Newest first.'),
      h('ol', { cls: 'log' }, state.log.slice(0, state.limit).map(e => h('li', {}, h('span', { cls: 'when' }, dateText(e.when)), h('span', {}, h('strong', {}, e.what), ` ${e.name}`, h('span', { cls: 'facts' }, [e.where, e.who].filter(Boolean).join('  ·  ')))))),
      more(state.log.length)]]
  },

  roles: {
    need: () => [],
    view: () => ['Roles', [title('What each role can do'), lead('The four roles from your request, with the names you used. In this demo you switch with the menu at the top; in the finished site each person signs in and sees only their role. Technical support can browse, search and read the activity log, but opens no file. In the finished site an administrator can open a door to a file for a set time.'),
      h('p', {}, 'Not in this demo: signing in, the list of members, changing the words of a standard, and previews of Word, Excel and PowerPoint files.'),
      h('p', { cls: 'facts swipe' }, 'Swipe the table sideways to see the rest.'),
        h('div', { cls: 'scroll', tabindex: '0', role: 'region', 'aria-label': 'Roles table' }, h('table', { cls: 'roles' },
        h('thead', {}, h('tr', {}, h('th', { scope: 'col' }, 'What'), Object.values(L.ROLES).map(r => h('th', { scope: 'col' }, r.name)))),
        h('tbody', {}, h('tr', {}, h('th', { scope: 'row' }, 'Browse and search'), Object.keys(L.ROLES).map(() => h('td', { cls: 'yes' }, 'Yes'))),
          Object.entries(L.ACTIONS).map(([a, words]) => h('tr', {}, h('th', { scope: 'row' }, words), Object.keys(L.ROLES).map(r => h('td', { cls: L.can(r, a) ? 'yes' : 'no' }, !L.can(r, a) ? 'No' : a === 'send' && L.can(r, 'add') ? 'Adds files directly' : 'Yes')))))))]]
  }
};
const missing = () => ['Not found', [title('We could not find that page'), h('p', {}, h('a', { href: '#/' }, 'Go to the subjects'))]];
const more = total => total > state.limit && button('more', `Show more (${(total - state.limit).toLocaleString('en-US')} left)`, () => { state.limit += 60; render(); }, 'second');

function standardList(list) {
  return h('ul', { cls: 'standards' }, list.map(s => {
    const n = filesOf(s).length;
    return h('li', { 'data-drop': JSON.stringify(L.spot(s)) }, h('a', { href: stdLink(s) }, h('span', { cls: 'std-top' }, codeTag(s), FW[s.fw].status !== 'now' && badge(s.fw), h('span', { cls: 'count' + (n ? ' has' : '') }, n ? plural(n, 'file') : 'No files')), h('span', { cls: 'std-text' }, s.text), s.parts.length > 0 && h('span', { cls: 'facts' }, plural(s.parts.length, 'part'))));
  }));
}

function linkForm(to, done = () => {}) {
  const err = h('p', { cls: 'error', id: 'link-err', role: 'alert' });
  const url = h('input', { id: 'link-url', inputmode: 'url', placeholder: 'https://', 'aria-describedby': 'link-err', autocomplete: 'off' }), name = h('input', { id: 'link-name', placeholder: 'What teachers will see', maxlength: '120', autocomplete: 'off' });
  return h('form', {
    cls: 'linkform', novalidate: true, onsubmit: e => {
      e.preventDefault();
      const r = L.checkLink(url.value);
      if (!r.ok) { err.textContent = r.error; url.setAttribute('aria-invalid', 'true'); url.focus(); return; }
      const f = newFile({ name: name.value.trim() || new URL(r.url).hostname, url: r.url });
      if (putFiles(to, [f])) { done(); render().then(() => $('desc-' + f.id)?.focus()); }
    }
  }, h('p', {}, h('strong', {}, 'Add a link'), ' to a Google Doc, Sheet, Slides or web page.'),
    h('label', { for: 'link-url' }, 'Web address'), url, err, h('label', { for: 'link-name' }, 'Name'), name, h('button', { cls: 'second', id: 'link-add' }, 'Add link'));
}
function adder(s) {
  const input = pickFiles('file-in', files => addFiles(files, s), true);
  return h('details', { cls: 'adder-wrap', open: matchMedia('(min-width: 700px)').matches },
    h('summary', {}, 'Add files or a link'),
    h('div', { cls: 'adder' },
      h('div', { cls: 'drop', 'data-drop': JSON.stringify(L.spot(s)) }, h('p', {}, h('strong', {}, 'Drag files here'), ' from your desktop, as many as you like.'), button('choose', 'Choose files', () => input.click(), 'main'), input,
        h('p', { cls: 'facts' }, 'They stay in this browser tab. Nothing is sent anywhere.')),
      linkForm(s)));
}

function searchPage(f) {
  f.show = f.show === 'standards' ? 'standards' : 'files';
  const results = h('div', { id: 'results' }), count = h('p', { cls: 'total', role: 'status' });
  const earlier = h('p', { role: 'status' });
  const tabs = h('div', { cls: 'tabs', role: 'group', 'aria-label': 'What to show' });
  const change = () => { state.limit = 40; history.replaceState(null, '', searchLink(f)); lastHash = location.hash; draw(); };
  const set = (k, v) => { if (v) f[k] = v; else delete f[k]; change(); };
  const select = (k, label, options) => h('div', { 'data-f': k }, h('label', { for: 'f-' + k }, label), h('select', { id: 'f-' + k, onchange: e => set(k, e.target.value) }, options.map(([v, t]) => h('option', { value: v, selected: (f[k] || '') === v }, t))));
  const text = (k, label, hint, type) => h('div', {}, h('label', { for: 'f-' + k }, label), h('input', { id: 'f-' + k, type, value: f[k] || '', placeholder: hint, autocomplete: 'off', oninput: e => set(k, e.target.value) }));
  const form = h('form', { cls: 'filters', role: 'search', onsubmit: e => e.preventDefault() },
    text('q', 'Keyword', 'fractions, map, warm up', 'search'),
    h('details', { open: matchMedia('(min-width: 860px)').matches }, h('summary', {}, 'More filters'),
      select('subject', 'Subject', [['', 'Any subject'], ...SUBJECTS.map(s => [s, s])]),
      select('grade', 'Grade', [['', 'Any grade'], ...L.GRADES.map(g => [g, L.gradeName(g)])]),
      text('std', 'Standard', '3.NF or RL.2', 'text'),
      select('type', 'Type of file', [['', 'Any type'], ...Object.entries(L.KINDS)]),
      select('version', 'Version of the standards', [['', 'Any'], ['now', 'In force today'], ['next', 'English from July 1, 2027']]),
      select('has', 'Standards with files', [['', 'With and without'], ['yes', 'Has a file'], ['no', 'Has no file']]),
      h('div', { cls: 'check' }, h('input', { type: 'checkbox', id: 'f-every', checked: f.every !== 'no', onchange: e => set('every', e.target.checked ? '' : 'no') }), h('label', { for: 'f-every' }, 'With a grade, also show standards for every grade')),
      h('div', { cls: 'check' }, h('input', { type: 'checkbox', id: 'f-old', checked: f.old === 'yes', onchange: e => set('old', e.target.checked ? 'yes' : '') }), h('label', { for: 'f-old' }, 'Also show earlier standards, kept for reference')),
      button('clear', 'Clear all filters', () => { location.hash = searchLink({ show: f.show }); render(); }, 'second')));
  function draw() {
    const files = visibleFiles(), r = L.search(standards, files, f, state.bundles), list = r[f.show];
    const hidden = f.old === 'yes' ? 0 : L.search(standards, files, { ...f, old: 'yes' }, state.bundles)[f.show].length - list.length;
    earlier.replaceChildren(...(hidden ? [`${hidden.toLocaleString('en-US')} more on earlier standards. `, button('show-old', 'Show earlier standards too', () => { $('f-old').checked = true; set('old', 'yes'); $('tab-' + f.show).focus(); })] : []));
    tabs.replaceChildren(...[['files', 'Files'], ['standards', 'Standards']].map(([k, t]) => h('button', { type: 'button', id: 'tab-' + k, 'aria-pressed': String(f.show === k), onclick: () => { f.show = k; change(); $('tab-' + k).focus(); } }, `${t} (${r[k].length.toLocaleString('en-US')})`)));
    form.querySelector('[data-f=has]').hidden = f.show === 'files';
    count.textContent = plural(list.length, f.show === 'files' ? 'file' : 'standard') + ' found';
    results.replaceChildren(h('h2', { cls: 'sr' }, f.show === 'files' ? 'Files' : 'Standards'), !list.length ? h('p', { cls: 'empty' }, `Nothing matches all of these filters. ${r[f.show === 'files' ? 'standards' : 'files'].length ? `There are matching ${f.show === 'files' ? 'standards' : 'files'}, so try the other button above.` : 'Try fewer words or take a filter off.'}`)
      : f.show === 'files' ? h('ul', { cls: 'files' }, list.slice(0, state.limit).map(x => fileCard(x, false))) : standardList(list.slice(0, state.limit)), more(list.length) || '');
  }
  draw();
  return [title('Search'), h('div', { cls: 'split search' }, form, h('section', { 'aria-label': 'Results' }, tabs, count, earlier, h('p', { cls: 'facts' }, 'The address of this page keeps your filters, so you can send it to a colleague.'), results))];
}

async function runExport() {
  const when = today(), out = L.exportAll(standards, state.files, state.log, when, state.bundles, { sent_in: state.sent.map(({ blob, ...x }) => x), comments: state.comments }), te = new TextEncoder();
  const entries = Object.entries(out).map(([k, v]) => [k, te.encode(v)]), used = new Set();
  for (const f of state.files) for (const v of [f, ...f.old]) {
    if (!v.blob) continue;
    let name = v.name.replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_'), i = 2;
    while (used.has(name)) name = `${i++} ${v.name.replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_')}`;
    used.add(name);
    entries.push(['your files/' + name, new Uint8Array(await v.blob.arrayBuffer())]);
  }
  const url = URL.createObjectURL(new Blob(L.zip(entries), { type: 'application/zip' }));
  const a = h('a', { href: url, download: `curriculum-library-${new Date(when).toLocaleDateString('sv-SE')}.zip` });
  document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 30000);
  note('Exported', 'Everything', 'All subjects'); say('Your download is ready. It holds the standards, the file list and the tags.');
}

// ---- drawing ----
function route() {
  const [path, query = ''] = location.hash.replace(/^#\/?/, '').split('?');
  const [page, ...args] = path.split('/').map(p => { try { return decodeURIComponent(p); } catch { return ''; } });
  return { page: page || 'home', args, query };
}
const NAV = [['home', 'Browse'], ['bundles', 'Bundles'], ['search', 'Search'], ['sent', 'Sent in', 'send'], ['coverage', 'Coverage', 'coverage'], ['export', 'Export', 'export'], ['activity', 'Activity', 'log']];
let turn = 0, lastHash = null;
async function render() {
  const mine = ++turn, at = location.hash, { page, args, query } = route(), p = Object.hasOwn(PAGES, page) ? PAGES[page] : null, fresh = lastHash !== at;
  let view;
  try {
    if (p) await load(p.need(args));
    if (mine !== turn) return;
    view = !p ? missing() : p.guard && !can(p.guard) ? ['Not for this role', [title('This page is not part of this role'), h('p', {}, `The role "${L.ROLES[state.role].name}" cannot open it. Switch the role at the top, or `, h('a', { href: '#/roles' }, 'see what each role can do'), '.')]] : p.view(args, query);
  } catch (e) {
    if (mine !== turn) return;
    view = ['Problem', [title('Part of the library did not load'), h('p', {}, 'Check that the data folder sits next to this page, then reload.')]];
    console.error(e);
  }
  if (fresh) { state.limit = 40; if (lastHash !== null) $('toast').replaceChildren(); }
  const main = $('main'), focus = document.activeElement?.id, y = scrollY, order = [...main.querySelectorAll('a[id],button[id],input[id]:not([type=file]),select[id],textarea[id]')].map(e => e.id);
  document.title = view[0] === 'Curriculum Library' ? view[0] : `${view[0]} | Curriculum Library`;
  $('nav').replaceChildren(h('ul', {}, NAV.filter(n => !n[2] || can(n[2])).map(([id, text]) => {
    const on = page === id || (id === 'home' && ['browse', 'standard'].includes(page)) || (id === 'bundles' && page === 'bundle');
    const n = id === 'sent' && can('review') ? waiting().length : 0;
    return h('li', {}, h('a', { href: id === 'home' ? '#/' : '#/' + id, 'aria-current': on ? 'page' : null }, text, n > 0 && h('span', { cls: 'n' }, n, h('span', { cls: 'sr' }, ' waiting'))));
  })));
  main.replaceChildren(...view[1].flat(9).filter(Boolean));
  if (view[2] && can('add')) main.dataset.drop = JSON.stringify(L.spot(view[2])); else delete main.dataset.drop;
  if (fresh && lastHash !== null) { scrollTo(0, 0); main.querySelector('h1')?.focus({ preventScroll: true }); }
  if (fresh && page === 'bundle' && args[1]) $('file-' + args[1])?.scrollIntoView();
  else if (!fresh) {
    scrollTo(0, y);
    if (focus) {                                                  // the button that was pressed may be gone: go on with the one that stood next to it
      const at = order.indexOf(focus), take = el => { el?.focus({ preventScroll: true }); return !!el && document.activeElement === el; };
      const el = [focus, ...(at < 0 ? [] : [...order.slice(at + 1), ...order.slice(0, at).reverse()])].map($).find(take) || main.querySelector('h1');
      take(el);
      const r = el.getBoundingClientRect(); if (r.bottom < 0 || r.top > innerHeight) el.scrollIntoView({ block: 'nearest' });
    }
  }
  lastHash = at;   // the address this page was drawn for: it may have moved on while the data loaded
}

// ---- drag and drop: files on a standard or a bundle, standards in and out of bundles ----
let over = null, line = null, dragged = null;
const light = (el, below) => {
  if (over !== el) { over?.classList.remove('over'); el?.classList.add('over'); over = el; }
  if (line !== below) { line?.classList.remove('below'); below?.classList.add('below'); line = below; }
};
const hasFiles = e => [...(e.dataTransfer?.types || [])].includes('Files');
const dropSpot = e => e.target.closest?.('[data-heading]') ? null : e.target.closest?.('[data-drop]');
function bundleSpot(e) {                                         // where a dragged standard would land
  const el = e.target.closest?.('[data-bundle], [data-pool]');
  if (!el) return {};
  const rows = el.dataset.bundle ? [...el.querySelectorAll('[data-std]')].filter(r => r.dataset.std !== L.keyOf(dragged)) : [];
  const above = rows.filter(r => { const b = r.getBoundingClientRect(); return b.top + b.height / 2 < e.clientY; }).length;
  const at = Math.max(rows.length ? 1 : 0, above);
  return { el, id: el.dataset.bundle || null, at, below: rows[at - 1] };
}
addEventListener('dragstart', e => {
  const row = e.target.closest?.('[data-std]');
  if (!row || row !== e.target || !can('bundle')) return;
  dragged = byKey.get(row.dataset.std); e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', dragged.code);
  row.classList.add('dragged');
});
addEventListener('dragend', () => { dragged = null; light(null); document.querySelector('.dragged')?.classList.remove('dragged'); });
addEventListener('dragover', e => {
  if (e.target.closest?.('#toast')) $('toast').replaceChildren();   // a message must not cover the place to drop
  if (dragged) { const to = bundleSpot(e); if (to.el) e.preventDefault(); return light(to.el, to.below); }
  if (!hasFiles(e)) return;
  e.preventDefault();
  const el = can('add') ? dropSpot(e) : null;
  e.dataTransfer.dropEffect = el ? 'copy' : 'none'; light(el);
});
addEventListener('dragleave', e => { if (!e.relatedTarget) light(null); });
addEventListener('drop', e => {
  if (dragged) {
    e.preventDefault(); const { el, id, at } = bundleSpot(e), s = dragged; dragged = null; light(null);
    if (el && (id || L.bundleOf(state.bundles, s))) moveStandard(s, id, at);
    return;
  }
  if (!hasFiles(e)) return;
  e.preventDefault(); light(null);                               // a missed drop must not open the file and lose the page
  if (!can('add')) return say(`The role "${L.ROLES[state.role].name}" cannot add files.`);
  if (e.target.closest?.('[data-heading]')) return say('Headings only organize. Drop the file on a standard below it.');
  const el = dropSpot(e);
  if (!el) return say(route().page.startsWith('bundle') ? 'Drop the file on the scale, the assessments or the lessons of a bundle.' : 'Drop the file on a standard, so it knows where to live.');
  const items = [...e.dataTransfer.items].filter(i => i.kind === 'file'), folder = items.some(i => i.webkitGetAsEntry?.()?.isDirectory);
  const files = items.filter(i => !i.webkitGetAsEntry?.()?.isDirectory).map(i => i.getAsFile()).filter(Boolean);
  addFiles(files, JSON.parse(el.dataset.drop));
  if (folder) say('A folder cannot be added. Open it and drag the files inside.');
});

$('role').append(...Object.entries(L.ROLES).map(([id, r]) => h('option', { value: id }, r.name)));
try { const r = sessionStorage.getItem('role'); if (Object.hasOwn(L.ROLES, r)) state.role = r; } catch {}   // a reload keeps the role you chose
$('role').value = state.role;
$('role').addEventListener('change', e => { state.role = e.target.value; try { sessionStorage.setItem('role', state.role); } catch {} state.editing = null; if (!can('open')) state.open.clear(); $('toast').replaceChildren(); render(); });
$('picker').addEventListener('close', () => { if (!$('picker').open) $('picker').replaceChildren(); });   // it comes late: a new sheet may be open by then
$('skip').addEventListener('click', e => { e.preventDefault(); $('main').focus(); });
addEventListener('hashchange', () => { if (location.hash !== lastHash) { state.editing = null; openFromAddress(); render(); } });
addEventListener('beforeunload', e => { if (store.last) e.preventDefault(); });
// a link to a file of a bundle opens its preview
function openFromAddress() { state.open.clear(); const { page, args } = route(); if (page === 'bundle' && args[1]) state.open.add(args[1]); }
openFromAddress();
render();
