/* The pages. Text always goes in as text, never as markup. Rules live in logic.js. */
'use strict';
const L = window.Logic, D = window.DATA, $ = id => document.getElementById(id);
const FW = Object.fromEntries(D.index.map(f => [f.id, f]));
const SUBJECTS = [...new Set(D.index.map(f => f.subject))];
const NOW = D.index.filter(f => f.status === 'now');

const state = {
  role: 'admin',
  files: D.samples.map(s => ({ ...s, old: [], history: [] })),
  log: [], later: new Set(), open: new Set(), editing: null, limit: 40, nextId: 1
};
state.log = [...state.files].sort((a, b) => b.date.localeCompare(a.date)).map(f => ({ when: f.date, who: 'Content manager', what: 'Added', name: f.name, where: f.code }));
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
const VERSION_WORD = { now: 'in force', next: 'coming', old: 'repealed' };
const badge = fw => h('span', { cls: 'badge ' + FW[fw].status }, `${FW[fw].version}, ${VERSION_WORD[FW[fw].status]}`);
const codeTag = (s, cls = '') => h('span', { cls: `code s${SUBJECTS.indexOf(FW[s.fw].subject)} ${cls}` }, s.code);

const urls = new Map();
function srcOf(v) {
  if (!v.blob) return 'files/' + enc(v.name);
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
function swap(next) { state.files = state.files.map(f => f.id === next.id ? next : f); }
function addFiles(list, s) {
  if (!can('add') || !s) return;
  const added = [];
  for (const file of list) {
    const f = { id: 'u' + state.nextId++, fw: s.fw, code: s.code, name: file.name, size: file.size, blob: file, desc: '', tags: [], date: today(), old: [], history: [] };
    added.push(f); note('Added', f.name, s.code);
  }
  if (!added.length) return;
  state.files = [...added, ...state.files];
  if (added.length === 1) state.editing = added[0].id;
  say(`${added.length === 1 ? added[0].name : plural(added.length, 'file')} added to ${s.code}. Only this browser tab has ${added.length === 1 ? 'it' : 'them'}.`,
    route().page === 'standard' ? null : ['Open the standard', () => { location.hash = stdLink(s); }]);
  render();
}
function moveTo(file, to, quiet) {
  const next = L.moveFile(file, to, L.ROLES[state.role].name, today());
  if (next === file) return;
  swap(next); note('Moved', file.name, `${file.code} to ${to.code}`);
  if (!quiet) say(`${file.name} moved to ${to.code}. Its history moved with it.`);
}
function removeFile(file) {
  const at = state.files.indexOf(file);
  state.files = state.files.filter(f => f !== file); note('Deleted', file.name, file.code);
  say(`${file.name} deleted.`, ['Undo', () => { state.files.splice(at, 0, file); note('Restored', file.name, file.code); say(`${file.name} is back.`); render(); }]);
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
  const label = f.url ? { doc: 'DOC', sheet: 'SHEET', slides: 'SLIDES' }[kind] || 'WEB' : (L.extOf(f.name) || 'file').toUpperCase().slice(0, 5);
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
        swap(L.newVersion(f, { name: file.name, size: file.size, blob: file }, L.ROLES[state.role].name, today()));
        note('Replaced', f.name, f.code); say(`New version saved. The old one stays in the list.`); render();
      });
      acts.push(button('nv-' + id, 'New version', () => input.click(), 'quiet', { 'aria-label': `Add a new version of ${f.name}` }), input);
    }
    if (can('move')) acts.push(button('mv-' + id, 'Move', () => pick(`Move ${f.name}`, s, to => { moveTo(f, to); render(); }), 'quiet', { 'aria-label': `Move ${f.name}` }));
    if (can('remove')) acts.push(button('rm-' + id, 'Delete', () => removeFile(f), 'quiet danger', { 'aria-label': `Delete ${f.name}` }));
  }
  const moves = f.history.filter(x => x.what === 'moved');
  return h('li', { cls: 'file' },
    h('span', { cls: 'kind k-' + kind, 'aria-hidden': 'true' }, label),
    h('div', { cls: 'file-body' },
      h('h3', {}, f.name),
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
      full && f.old.length > 0 && h('details', {}, h('summary', {}, plural(f.old.length, 'older version')),
        h('ol', { reversed: true }, [...f.old].reverse().map(o => h('li', {}, can('open') ? h('a', { href: srcOf(o), download: o.name, target: '_blank', rel: 'noopener' }, o.name) : o.name, `, ${L.sizeText(o.size)}, ${dateText(o.date)}`)))),
      moves.length > 0 && h('p', { cls: 'facts trail' }, 'Moved from ', moves.map((m, i) => [i ? ', then from ' : '', h('a', { href: stdLink(m.from) }, m.from.code)]), ` on ${dateText(moves[moves.length - 1].when)}`)));
}
function editForm(f) {
  const done = () => { state.editing = null; render().then(() => $('ed-' + f.id)?.focus()); };
  return h('form', {
    cls: 'edit', onsubmit: e => {
      e.preventDefault();
      swap({ ...f, desc: $('desc-' + f.id).value.trim().slice(0, 300), tags: L.cleanTags($('tags-' + f.id).value) });
      note('Edited', f.name, f.code); say('Details saved.'); done();
    }
  },
    h('label', { for: 'desc-' + f.id }, 'Short description'), h('input', { id: 'desc-' + f.id, value: f.desc, maxlength: '300' }),
    h('label', { for: 'tags-' + f.id }, 'Tags, with a comma between them'), h('input', { id: 'tags-' + f.id, value: f.tags.join(', '), placeholder: 'fractions, small group' }),
    h('div', { cls: 'row' }, h('button', { cls: 'main', id: 'save-' + f.id }, 'Save details'), button('cancel-' + f.id, 'Skip', done, 'second')));
}

// ---- choose a standard ----
function pick(title, from, onpick, first = []) {
  const box = $('picker');
  const list = h('ul', { cls: 'choices' }), count = h('p', { cls: 'facts', role: 'status' });
  const q = h('input', { id: 'pick-q', type: 'search', placeholder: 'Words or 3.NF' });
  const grade = h('select', { id: 'pick-g' }, h('option', { value: '' }, 'Any grade'), L.GRADES.map(g => h('option', { value: g, selected: from && from.keys[0] === g }, L.gradeName(g))));
  const subject = h('select', { id: 'pick-s' }, h('option', { value: '' }, 'Any subject'), SUBJECTS.map(s => h('option', { value: s, selected: from && from.subject === s }, s)));
  const draw = () => {
    const f = { q: q.value, grade: grade.value, subject: subject.value, every: 'no' };
    let found = [...L.search(standards, [], { ...f, version: 'now' }).standards, ...L.search(standards, [], { ...f, version: 'next' }).standards].filter(s => s !== from);
    if (!q.value) found = [...first, ...found.filter(s => !first.includes(s))];
    count.textContent = plural(found.length, 'standard') + (found.length > 40 ? '. The first 40 are shown. Add a word to narrow the list.' : '');
    list.replaceChildren(...found.slice(0, 40).map(s => h('li', {}, h('button', { type: 'button', onclick: () => { box.close(); onpick(s); } }, codeTag(s), ' ', FW[s.fw].status !== 'now' && badge(s.fw), h('span', {}, s.text)))));
  };
  for (const el of [q, grade, subject]) el.addEventListener('input', draw);
  box.replaceChildren(
    h('div', { cls: 'pick-head' }, h('h2', { id: 'picker-title' }, title), button('pick-x', 'Close', () => box.close(), 'second')),
    h('p', {}, 'Choose the standard it belongs to.'),
    h('div', { cls: 'pick-form' }, h('div', {}, h('label', { for: 'pick-q' }, 'Find'), q), h('div', {}, h('label', { for: 'pick-s' }, 'Subject'), subject), h('div', {}, h('label', { for: 'pick-g' }, 'Grade'), grade)), count, list);
  draw(); box.showModal(); q.focus();
}

// ---- pages ----
const title = (text, ...more) => h('div', { cls: 'title' }, h('h1', { tabindex: '-1' }, text), ...more);
const lead = (...t) => h('p', { cls: 'lead' }, ...t);

function gradeList(fw, current) {
  const keys = L.GRADES.filter(g => D[fw].rows.some(r => L.gradeKeys(r[1]).includes(g)));
  return h('ul', { cls: 'grades' }, keys.map(g => h('li', {}, h('a', { href: browseLink(fw, g), 'aria-current': g === current ? 'page' : null, 'aria-label': L.gradeName(g) }, g === 'HS' ? 'High school' : g === 'all' ? 'Every grade' : g))));
}
const pending = () => state.files.filter(f => FW[f.fw].status === 'old');

const PAGES = {
  home: {
    need: () => NOW.map(f => f.id),
    view() {
      const q = h('input', { id: 'home-q', type: 'search', placeholder: 'Fractions or W.4.1' }), left = pending().length;
      return ['Curriculum Library', [
        title('Find a standard. See every file that goes with it.'),
        h('form', { cls: 'bigsearch', role: 'search', onsubmit: e => { e.preventDefault(); location.hash = searchLink({ show: 'files', q: q.value.trim() }); } },
          h('label', { for: 'home-q' }, 'Search the library'), h('div', { cls: 'row' }, q, h('button', { cls: 'main' }, 'Search'))),
        left > 0 && can('move') && h('p', { cls: 'callout' }, h('strong', {}, `${plural(left, 'file')} still ${left === 1 ? 'sits' : 'sit'} on math standards the state replaced on July 1, 2026. `), h('a', { href: '#/changes' }, 'Review the moves')),
        h('h2', {}, 'Or start with a subject and a grade'),
        h('p', {}, `${plural(D.index.reduce((n, f) => n + f.count, 0), 'Montana standard')} are already in here: ${NOW.reduce((n, f) => n + f.count, 0).toLocaleString('en-US')} in force today, plus the 2011 math set and the 2027 English set.`),
        h('ul', { cls: 'shelf' }, NOW.map(f => h('li', { cls: 's' + SUBJECTS.indexOf(f.subject) },
          h('div', {}, h('h3', {}, h('a', { href: browseLink(f.id) }, f.subject)), h('p', { cls: 'facts' }, `${plural(f.count, 'standard')}, ${f.version}. ${f.note}.`)),
          gradeList(f.id)))),
        h('p', {}, 'English changes on July 1, 2027. ', h('a', { href: browseLink('ela27') }, 'Read the new English standards now'), '.')]];
    }
  },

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
        h('p', {}, FW[fw].note + '. ', others.map(o => [h('a', { href: browseLink(o.id, grade) }, `See the ${o.version} standards`), ` (${VERSION_WORD[o.status]}). `])),
        h('h2', { cls: 'small' }, 'Grade'), gradeList(fw, grade),
        h('div', { cls: 'split' },
          h('nav', { cls: 'domains', 'aria-label': 'Domains' }, h('h2', { cls: 'small' }, 'Domain'),
            h('ul', {}, doms.map(d => h('li', {}, h('a', { href: browseLink(fw, grade, d), 'aria-current': d === now ? 'page' : null }, D[fw].domains[d][0], ' ', h('span', { cls: 'n' }, mine.filter(s => s.dom === d).length)))))),
          h('section', { 'aria-labelledby': 'dom-h' }, h('h2', { id: 'dom-h' }, name),
            h('p', { cls: 'facts' }, `${L.gradeName(grade)}, ${plural(shown.length, 'standard')}.`, can('add') && ' You can drop a file straight onto a standard in this list.'),
            standardList(shown)))]];
    }
  },

  standard: {
    need: ([fw]) => !FW[fw] ? [] : FW[fw].status === 'old' ? [...new Set([fw, 'math26', 'changes'])] : [fw],
    view([fw, code]) {
      const s = byKey.get(fw + '|' + code);
      if (!s) return missing();
      const files = filesOf(s), row = standards.filter(x => x.fw === fw && x.dom === s.dom && x.grades === s.grades), at = row.indexOf(s);
      const sug = FW[fw].status === 'old' && D.changes[code], to = sug && sug.v !== 'none' && byKey.get('math26|' + sug.c[0][0]);
      return [`${code}, ${s.subject}`, [
        h('nav', { cls: 'crumbs', 'aria-label': 'You are here' }, h('a', { href: browseLink(fw) }, s.subject), h('a', { href: browseLink(fw, s.keys[0]) }, L.gradeText(s.grades)), h('a', { href: browseLink(fw, s.keys[0], s.dom) }, s.domain)),
        h('article', { cls: 'standard' },
          h('div', { cls: 'title' }, h('h1', { tabindex: '-1' }, codeTag(s, 'big')), badge(fw)),
          h('p', { cls: 'fulltext' }, s.text),
          s.parts.length > 0 && h('dl', { cls: 'parts' }, s.parts.map(([c, t]) => h('div', {}, h('dt', {}, c.startsWith(code) ? c.slice(code.length).replace(/^\./, '') || c : c), h('dd', {}, t))))),
        FW[fw].status === 'old' && h('p', { cls: 'callout' }, h('strong', {}, 'The state replaced this standard on July 1, 2026. '), to ? ['The closest one now is ', h('a', { href: stdLink(to) }, to.code), '. '] : 'We found no clear match, so a person should choose. ', can('move') && files.length > 0 && h('a', { href: '#/changes' }, 'Review the moves')),
        fw === 'ela11' && h('p', { cls: 'facts' }, 'The state replaces the English standards on July 1, 2027. Files here can then move the same way the math files do.'),
        h('section', { 'aria-labelledby': 'files-h' },
          h('h2', { id: 'files-h' }, files.length ? plural(files.length, 'file') + ' for this standard' : 'No files for this standard yet'),
          can('add') && adder(s),
          files.length > 0 && h('ul', { cls: 'files' }, files.map(f => fileCard(f, true))),
          !files.length && !can('add') && h('p', {}, 'When someone adds a file, it shows up here.')),
        h('nav', { cls: 'pager', 'aria-label': 'Nearby standards' }, at > 0 ? h('a', { href: stdLink(row[at - 1]) }, `Previous: ${row[at - 1].code}`) : h('span'), at < row.length - 1 ? h('a', { href: stdLink(row[at + 1]) }, `Next: ${row[at + 1].code}`) : h('span'))
      ], s];
    }
  },

  search: { need: () => ALL, view: (_, query) => ['Search', searchPage(L.fromQuery(query))] },

  coverage: {
    guard: 'coverage', need: () => ALL,
    view() {
      const c = L.coverage(standards, state.files), left = pending().length;
      const cell = (subject, g) => {
        const x = c[subject].cells[g];
        if (!x) return h('td', { cls: 'none' }, h('span', { cls: 'sr' }, 'No standards'));
        const level = x.done === 0 ? 0 : x.done < x.total ? 1 + Math.min(2, Math.floor(3 * x.done / x.total)) : 4;
        return h('td', { cls: 'l' + level }, h('a', { href: searchLink({ show: 'standards', subject, grade: g, version: 'now', every: 'no' }), 'aria-label': `${subject}, ${L.gradeName(g)}: ${x.done} of ${x.total} standards have a file` }, h('strong', {}, x.done), h('span', {}, `of ${x.total}`)));
      };
      return ['Coverage', [
        title('Where files are missing'),
        lead('Each box shows how many standards have at least one file. Open a box to see which ones do and which ones do not.'),
        left > 0 && h('p', { cls: 'callout' }, `Only standards in force count. ${plural(left, 'file')} on the old math standards ${left === 1 ? 'is' : 'are'} not counted until ${left === 1 ? 'it moves' : 'they move'}. `, can('move') && h('a', { href: '#/changes' }, 'Review the moves')),
        h('p', { cls: 'facts swipe' }, 'Swipe the table sideways to see the rest.'),
        h('div', { cls: 'scroll', tabindex: '0', role: 'region', 'aria-label': 'Coverage table' }, h('table', { cls: 'coverage' },
          h('thead', {}, h('tr', {}, h('th', { scope: 'col' }, 'Subject'), L.GRADES.map(g => h('th', { scope: 'col' }, g === 'HS' ? h('abbr', { title: 'High school' }, 'HS') : g === 'all' ? 'Every grade' : g)), h('th', { scope: 'col' }, 'Without a file'))),
          h('tbody', {}, SUBJECTS.map(s => h('tr', {}, h('th', { scope: 'row' }, s), L.GRADES.map(g => cell(s, g)),
            h('td', { cls: 'sum' }, h('a', { href: searchLink({ show: 'standards', subject: s, version: 'now', has: 'no' }) }, `${c[s].total - c[s].done} of ${c[s].total}`))))))),
        h('p', { cls: 'facts' }, 'A standard for grades 6 to 8 shows in each of those grades, so a row can add up to more than its total. The last column counts each standard once.')]];
    }
  },

  changes: { guard: 'move', need: () => ['math11', 'math26', 'ela27', 'changes'], view: () => ['When the state changes a standard', changesPage()] },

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
          ['standards.csv', `${plural(standards.length, 'standard')}, with code, grade, domain and full text. Old and new versions are both there.`],
          ['files.csv', `${plural(state.files.length, 'file')}, with the standard each one sits on, its tags and where it moved from.`],
          ['tags.csv', 'Every tag and the files that use it.'],
          ['everything.json', 'All of the above in one file, plus the activity log. Another developer can load it into another system.'],
          ['your files', mine ? `${plural(mine, 'file')} you added in this tab.` : 'The files you add in this tab.']].map(([a, b]) => h('div', {}, h('dt', {}, a), h('dd', {}, b)))),
        h('p', {}, 'The CSV files open in Excel and Google Sheets. The made up sample files are listed but not packed. In the finished system every file goes in the folder.')]];
    }
  },

  activity: {
    guard: 'log', need: () => [],
    view: () => ['Activity', [title('Activity'), lead('Who added, moved, replaced or deleted a file. Newest first.'),
      h('ol', { cls: 'log' }, state.log.slice(0, state.limit).map(e => h('li', {}, h('span', { cls: 'when' }, dateText(e.when)), h('span', {}, h('strong', {}, e.what), ` ${e.name}`, h('span', { cls: 'facts' }, `${e.where}  ·  ${e.who}`))))),
      more(state.log.length)]]
  },

  roles: {
    need: () => [],
    view: () => ['Roles', [title('What each role can do'), lead('The four roles from your request, with the names you used. In this demo you switch with the menu at the top; in the finished site each person signs in and sees only their role. Technical support sees the activity log only. In the finished site an administrator can open a door to a file for a set time.'),
      h('p', { cls: 'facts swipe' }, 'Swipe the table sideways to see the rest.'),
        h('div', { cls: 'scroll', tabindex: '0', role: 'region', 'aria-label': 'Roles table' }, h('table', { cls: 'roles' },
        h('thead', {}, h('tr', {}, h('th', { scope: 'col' }, 'What'), Object.values(L.ROLES).map(r => h('th', { scope: 'col' }, r.name)))),
        h('tbody', {}, h('tr', {}, h('th', { scope: 'row' }, 'Browse and search'), Object.keys(L.ROLES).map(() => h('td', { cls: 'yes' }, 'Yes'))),
          Object.entries(L.ACTIONS).map(([a, words]) => h('tr', {}, h('th', { scope: 'row' }, words), Object.keys(L.ROLES).map(r => h('td', { cls: L.can(r, a) ? 'yes' : 'no' }, L.can(r, a) ? 'Yes' : 'No')))))))]]
  }
};
const missing = () => ['Not found', [title('We could not find that page'), h('p', {}, h('a', { href: '#/' }, 'Go to the subjects'))]];
const more = total => total > state.limit && button('more', `Show more (${(total - state.limit).toLocaleString('en-US')} left)`, () => { state.limit += 60; render(); }, 'second');

function standardList(list) {
  return h('ul', { cls: 'standards' }, list.map(s => {
    const n = filesOf(s).length;
    return h('li', { 'data-drop': L.keyOf(s) }, h('a', { href: stdLink(s) }, h('span', { cls: 'std-top' }, codeTag(s), FW[s.fw].status !== 'now' && badge(s.fw), h('span', { cls: 'count' + (n ? ' has' : '') }, n ? plural(n, 'file') : 'No files')), h('span', { cls: 'std-text' }, s.text), s.parts.length > 0 && h('span', { cls: 'facts' }, plural(s.parts.length, 'part'))));
  }));
}

function adder(s) {
  const input = pickFiles('file-in', files => addFiles(files, s), true), err = h('p', { cls: 'error', id: 'link-err', role: 'alert' });
  const url = h('input', { id: 'link-url', inputmode: 'url', placeholder: 'https://', 'aria-describedby': 'link-err', autocomplete: 'off' }), name = h('input', { id: 'link-name', placeholder: 'What teachers will see', maxlength: '120', autocomplete: 'off' });
  return h('details', { cls: 'adder-wrap', open: matchMedia('(min-width: 700px)').matches },
    h('summary', {}, 'Add files or a link'),
    h('div', { cls: 'adder' },
    h('div', { cls: 'drop', 'data-drop': L.keyOf(s) }, h('p', {}, h('strong', {}, 'Drag files here'), ' from your desktop, as many as you like.'), button('choose', 'Choose files', () => input.click(), 'main'), input,
      h('p', { cls: 'facts' }, 'They stay in this browser tab. Nothing is sent anywhere.')),
    h('form', {
      cls: 'linkform', novalidate: true, onsubmit: e => {
        e.preventDefault();
        const r = L.checkLink(url.value);
        if (!r.ok) { err.textContent = r.error; url.setAttribute('aria-invalid', 'true'); url.focus(); return; }
        const f = { id: 'u' + state.nextId++, fw: s.fw, code: s.code, name: name.value.trim() || new URL(r.url).hostname, url: r.url, desc: '', tags: [], date: today(), old: [], history: [] };
        state.files = [f, ...state.files]; note('Added', f.name, s.code); say(`${f.name} added to ${s.code}.`); state.editing = f.id; render().then(() => $('desc-' + f.id)?.focus());
      }
    }, h('p', {}, h('strong', {}, 'Or add a link'), ' to a Google Doc, Sheet, Slides or web page.'),
      h('label', { for: 'link-url' }, 'Web address'), url, err, h('label', { for: 'link-name' }, 'Name'), name, h('button', { cls: 'second', id: 'link-add' }, 'Add link'))));
}

function searchPage(f) {
  f.show = f.show === 'standards' ? 'standards' : 'files';
  const results = h('div', { id: 'results' }), count = h('p', { cls: 'total', role: 'status' });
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
      select('version', 'Version of the standards', [['', 'Current, plus older files'], ['now', 'In force'], ['next', 'Coming'], ['old', 'Repealed']]),
      select('has', 'Standards with files', [['', 'With and without'], ['yes', 'Has a file'], ['no', 'Has no file']]),
      h('div', { cls: 'check' }, h('input', { type: 'checkbox', id: 'f-every', checked: f.every !== 'no', onchange: e => set('every', e.target.checked ? '' : 'no') }), h('label', { for: 'f-every' }, 'With a grade, also show standards for every grade')),
      button('clear', 'Clear all filters', () => { location.hash = searchLink({ show: f.show }); render(); }, 'second')));
  function draw() {
    const r = L.search(standards, state.files, f), list = r[f.show];
    tabs.replaceChildren(...[['files', 'Files'], ['standards', 'Standards']].map(([k, t]) => h('button', { type: 'button', id: 'tab-' + k, 'aria-pressed': String(f.show === k), onclick: () => { f.show = k; change(); $('tab-' + k).focus(); } }, `${t} (${r[k].length.toLocaleString('en-US')})`)));
    form.querySelector('[data-f=has]').hidden = f.show === 'files';
    count.textContent = plural(list.length, f.show === 'files' ? 'file' : 'standard') + ' found';
    results.replaceChildren(!list.length ? h('p', { cls: 'empty' }, `Nothing matches all of these filters. ${r[f.show === 'files' ? 'standards' : 'files'].length ? `There are matching ${f.show === 'files' ? 'standards' : 'files'}, so try the other button above.` : 'Try fewer words or take a filter off.'}`)
      : f.show === 'files' ? h('ul', { cls: 'files' }, list.slice(0, state.limit).map(x => fileCard(x, false))) : standardList(list.slice(0, state.limit)), more(list.length) || '');
  }
  draw();
  return [title('Search'), h('div', { cls: 'split search' }, form, h('section', { 'aria-label': 'Results' }, tabs, count, h('p', { cls: 'facts' }, 'The address of this page keeps your filters, so you can send it to a colleague.'), results))];
}

function changesPage() {
  const groups = new Map();
  for (const f of pending()) groups.set(f.code, [...(groups.get(f.code) || []), f]);
  const order = Object.fromEntries(D.math11.rows.map((r, i) => [r[0], i]));
  const codes = [...groups.keys()].sort((a, b) => L.GRADES.indexOf(byKey.get('math11|' + a).keys[0]) - L.GRADES.indexOf(byKey.get('math11|' + b).keys[0]) || order[a] - order[b]);
  const review = codes.filter(c => !state.later.has(c)), later = codes.filter(c => state.later.has(c));
  const moved = state.files.filter(f => f.history.some(x => x.what === 'moved' && FW[x.from.fw].status === 'old') && FW[f.fw].status !== 'old');
  const total = Object.values(D.changes), n = v => total.filter(x => x.v === v).length;
  const accept = (code, to) => {
    const files = groups.get(code), before = files.map(f => f);
    files.forEach(f => moveTo(f, to, true)); state.later.delete(code);
    say(`${files.length === 1 ? files[0].name : plural(files.length, 'file')} moved to ${to.code}. The history moved too.`, ['Undo', () => { before.forEach(b => { moveTo(state.files.find(f => f.id === b.id), b, true); }); say('Put back on the old standard.'); render(); }]);
    render().then(() => (document.querySelector('.change button') || document.querySelector('h1')).focus());
  };
  const card = code => {
    const old = byKey.get('math11|' + code), sug = D.changes[code], near = sug.c.map(([c]) => byKey.get('math26|' + c)), to = sug.v === 'none' ? null : near[0], files = groups.get(code);
    const words = s => [s.text, ...s.parts.map(p => p[1])].join(' ');
    const marked = to && L.markNew(words(old), to.text);
    return h('li', { cls: 'change', id: 'change-' + code },
      h('h3', {}, files.map(f => h('span', {}, h('span', { cls: 'kind small k-' + L.kindOf(f), 'aria-hidden': 'true' }, L.extOf(f.name).toUpperCase()), ' ', f.name))),
      h('div', { cls: 'pair' },
        h('div', { cls: 'was' }, h('p', { cls: 'side' }, 'Sits on, 2011'), h('p', {}, h('a', { href: stdLink(old) }, codeTag(old)), ` ${L.gradeText(old.grades)}`), h('p', { cls: 'std-text' }, old.text)),
        to ? h('div', { cls: 'will' }, h('p', { cls: 'side' }, 'We propose, 2026'), h('p', {}, h('a', { href: stdLink(to) }, codeTag(to)), ' ', h('span', { cls: 'match ' + sug.v }, `${sug.v === 'close' ? 'Close match' : 'Likely match, look twice'}, ${sug.c[0][1]} of 100`)),
          h('p', { cls: 'std-text' }, marked.map(w => w.isNew ? h('mark', {}, w.t) : w.t)), to.parts.length > 0 && h('p', { cls: 'facts' }, `Has ${plural(to.parts.length, 'part')}. Open the code to read them.`))
          : h('div', { cls: 'will empty-side' }, h('p', { cls: 'side' }, 'No clear match, please choose'), h('p', {}, 'No 2026 standard is close enough in its wording. These are the nearest, not a proposal.'),
            h('ul', { cls: 'near' }, near.slice(0, 3).map(s => h('li', {}, button(`near-${code}-${s.code}`, ['Use ', s.code], () => accept(code, s), 'second'), h('span', {}, s.text)))))),
      h('div', { cls: 'row' },
        to && button('acc-' + code, files.length > 1 ? `Accept and move ${files.length} files` : 'Accept and move', () => accept(code, to), 'main'),
        button('oth-' + code, to ? 'Pick another' : 'See all standards', () => pick(`Where does ${files.length > 1 ? 'this group' : files[0].name} go?`, old, s => accept(code, s), near), 'second'),
        state.later.has(code) ? button('back-' + code, 'Review it now', () => { state.later.delete(code); render(); }, 'second')
          : button('lat-' + code, 'Leave for later', () => { state.later.add(code); say(`${code} is left for later. Nothing moved.`); render().then(() => (document.querySelector('.change button') || document.querySelector('h1')).focus()); }, 'second')));
  };
  return [
    title('When the state changes a standard'),
    lead('Montana replaced its math standards on July 1, 2026. Your files should not get lost when that happens. Each file is shown on its old standard, next to the new one we propose. You decide.'),
    h('p', {}, 'These are suggestions, made by comparing the wording in the same grade. The state publishes no official link between the old and new math standards, so a person confirms every move. ', h('mark', {}, 'Marked words'), ' are new in 2026.'),
    h('h2', {}, review.length ? `${plural(review.length, 'standard')} to review` : 'Nothing left to review'),
    review.length > 0 ? h('ol', { cls: 'changes' }, review.map(card)) : h('p', {}, later.length ? 'What you left for later is below.' : 'Every file sits on a standard that is in force.'),
    later.length > 0 && [h('h2', {}, `${later.length} left for later`), h('ol', { cls: 'changes' }, later.map(card))],
    moved.length > 0 && [h('h2', {}, `${plural(moved.length, 'file')} moved`), h('ul', { cls: 'moved' }, moved.map(f => {
      const m = f.history.find(x => x.what === 'moved' && FW[x.from.fw].status === 'old');
      return h('li', {}, h('span', {}, h('strong', {}, f.name), ' ', m.from.code, ' to ', h('a', { href: stdLink(f) }, f.code)), button('undo-' + f.id, 'Put back', () => { moveTo(f, m.from); render(); }, 'quiet', { 'aria-label': `Put ${f.name} back on ${m.from.code}` }));
    }))],
    h('h2', {}, 'How far this goes'),
    h('p', {}, `We compared all ${total.length} math standards from 2011 this way. ${n('close')} have a close match, ${n('likely')} have a likely one, and ${n('none')} need a person to choose. Most of those are in high school, where the state wrote the standards again from the start.`),
    h('h2', {}, 'English is next'),
    h('p', {}, `The state's new English standards start on July 1, 2027. ${plural(state.files.filter(f => f.fw === 'ela11').length, 'sample file')} sit on the English standards of 2011 today. The same kind of page would be ready before the change. `, h('a', { href: browseLink('ela27') }, 'Read the 2027 standards'), '.')];
}

async function runExport() {
  const when = today(), out = L.exportAll(standards, state.files, state.log, when), te = new TextEncoder();
  const entries = Object.entries(out).map(([k, v]) => [k, te.encode(v)]), used = new Set();
  for (const f of state.files) for (const v of [f, ...f.old]) {
    if (!v.blob) continue;
    let name = v.name.replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_'), i = 2;
    while (used.has(name)) name = `${i++} ${v.name.replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_')}`;
    used.add(name);
    entries.push(['your files/' + name, new Uint8Array(await v.blob.arrayBuffer())]);
  }
  const url = URL.createObjectURL(new Blob(L.zip(entries), { type: 'application/zip' }));
  const a = h('a', { href: url, download: `curriculum-library-${when.slice(0, 10)}.zip` });
  document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 30000);
  note('Exported', 'Everything', 'All subjects'); say('Your download is ready. It holds the standards, the file list and the tags.');
}

// ---- drawing ----
function route() {
  const [path, query = ''] = location.hash.replace(/^#\/?/, '').split('?');
  const [page, ...args] = path.split('/').map(p => { try { return decodeURIComponent(p); } catch { return ''; } });
  return { page: page || 'home', args, query };
}
const NAV = [['home', 'Browse'], ['search', 'Search'], ['coverage', 'Coverage', 'coverage'], ['changes', 'State changes', 'move'], ['export', 'Export', 'export'], ['activity', 'Activity', 'log']];
let turn = 0, lastHash = null;
async function render() {
  const mine = ++turn, { page, args, query } = route(), p = Object.hasOwn(PAGES, page) ? PAGES[page] : null, fresh = lastHash !== location.hash;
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
  const focus = document.activeElement?.id, y = scrollY;
  document.title = view[0] === 'Curriculum Library' ? view[0] : `${view[0]} | Curriculum Library`;
  $('nav').replaceChildren(h('ul', {}, NAV.filter(n => !n[2] || can(n[2])).map(([id, text]) => {
    const n = id === 'changes' ? pending().length : 0, on = page === id || (id === 'home' && ['browse', 'standard'].includes(page));
    return h('li', {}, h('a', { href: id === 'home' ? '#/' : '#/' + id, 'aria-current': on ? 'page' : null }, text, n > 0 && h('span', { cls: 'n' }, n, h('span', { cls: 'sr' }, ' files to review'))));
  })));
  const main = $('main');
  main.replaceChildren(...view[1].flat(9).filter(Boolean));
  if (view[2] && can('add')) main.dataset.drop = L.keyOf(view[2]); else delete main.dataset.drop;
  if (fresh && lastHash !== null) { scrollTo(0, 0); main.querySelector('h1')?.focus({ preventScroll: true }); }
  else if (!fresh) { if (focus) $(focus)?.focus({ preventScroll: true }); scrollTo(0, y); }
  lastHash = location.hash;
}

// ---- drag and drop, on any standard ----
let over = null;
const light = el => { if (over !== el) { over?.classList.remove('over'); el?.classList.add('over'); over = el; } };
const hasFiles = e => [...(e.dataTransfer?.types || [])].includes('Files');
addEventListener('dragover', e => {
  if (!hasFiles(e)) return;
  e.preventDefault();
  const el = can('add') ? e.target.closest?.('[data-drop]') : null;
  e.dataTransfer.dropEffect = el ? 'copy' : 'none'; light(el);
});
addEventListener('dragleave', e => { if (!e.relatedTarget) light(null); });
addEventListener('drop', e => {
  if (!hasFiles(e)) return;
  e.preventDefault(); light(null);                               // a missed drop must not open the file and lose the page
  const el = e.target.closest?.('[data-drop]');
  if (!can('add')) return say(`The role "${L.ROLES[state.role].name}" cannot add files.`);
  if (!el) return say('Drop the file on a standard, so it knows where to live.');
  const items = [...e.dataTransfer.items].filter(i => i.kind === 'file'), folder = items.some(i => i.webkitGetAsEntry?.()?.isDirectory);
  const files = items.filter(i => !i.webkitGetAsEntry?.()?.isDirectory).map(i => i.getAsFile()).filter(Boolean);
  addFiles(files, byKey.get(el.dataset.drop));
  if (folder) say('A folder cannot be added. Open it and drag the files inside.');
});

$('role').append(...Object.entries(L.ROLES).map(([id, r]) => h('option', { value: id }, r.name)));
$('role').value = state.role;
$('role').addEventListener('change', e => { state.role = e.target.value; state.editing = null; if (!can('open')) state.open.clear(); $('toast').replaceChildren(); render(); });
$('picker').addEventListener('close', () => $('picker').replaceChildren());
$('skip').addEventListener('click', e => { e.preventDefault(); $('main').focus(); });
addEventListener('hashchange', () => { if (location.hash !== lastHash) { state.editing = null; state.open.clear(); render(); } });
addEventListener('beforeunload', e => { if (state.files.some(f => f.blob)) e.preventDefault(); });
render();
