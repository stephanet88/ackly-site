/* All the rules of the demo, with no page code. Loaded by index.html and by test_logic.js. */
(function (root) {
  'use strict';

  // ---- roles: the one place that decides who can do what ----
  const ACTIONS = {
    open: 'Open and download files',
    add: 'Add files and links',
    edit: 'Edit tags and descriptions',
    replace: 'Replace a file with a new version',
    move: 'Move files to another standard',
    remove: 'Delete files',
    bundle: 'Make and change bundles, see the unfinished ones',
    send: 'Send in a file for staff to look at (option)',
    review: 'Approve, change or hold what was sent in (option)',
    comment: 'Comment on a bundle (option)',
    coverage: 'See the coverage table',
    log: 'See the activity log',
    export: 'Export everything'
  };
  const ROLES = {
    admin: { name: 'SSM System Administrator', can: Object.keys(ACTIONS) },
    manager: { name: 'SSM Content Manager', can: ['open', 'add', 'edit', 'replace', 'move', 'remove', 'bundle', 'send', 'review', 'comment', 'coverage', 'log'] },
    teacher: { name: 'Authorized MECC Educator', can: ['open', 'send', 'comment'] },
    support: { name: 'Technical Support Administrator', can: ['log'] }
  };
  const can = (role, action) => Object.hasOwn(ROLES, role) && ROLES[role].can.includes(action);

  // ---- grades ----
  const GRADES = ['K', '1', '2', '3', '4', '5', '6', '7', '8', 'HS', 'all'];
  const gradeName = g => g === 'K' ? 'Kindergarten' : g === 'HS' ? 'High school' : g === 'all' ? 'Every grade' : 'Grade ' + g;
  const gradeKeys = s => s === 'all' ? ['all'] : [...new Set(s.split(' ').map(g => Number(g) >= 9 ? 'HS' : g))];
  function gradeText(s) {
    if (s === 'all') return 'Every grade';
    const g = s.split(' ');
    return g.length === 1 ? gradeName(g[0]) : `Grades ${g[0]} to ${g[g.length - 1]}`;
  }

  // ---- kinds of file ----
  const KINDS = {
    pdf: 'PDF', doc: 'Document', sheet: 'Spreadsheet', slides: 'Slides',
    image: 'Image', video: 'Video', web: 'Web page', other: 'Other'
  };
  const EXT = {
    pdf: 'pdf', doc: 'doc', docx: 'doc', rtf: 'doc', odt: 'doc', txt: 'doc', xls: 'sheet', xlsx: 'sheet', csv: 'sheet', ods: 'sheet',
    ppt: 'slides', pptx: 'slides', odp: 'slides', png: 'image', jpg: 'image', jpeg: 'image', gif: 'image', webp: 'image', svg: 'image',
    mp4: 'video', mov: 'video', m4v: 'video', webm: 'video'
  };
  const extOf = name => (/\.([a-z0-9]{1,8})$/i.exec(name) || [, ''])[1].toLowerCase();
  function kindOf(file) {
    if (!file.url) return Object.hasOwn(EXT, extOf(file.name)) ? EXT[extOf(file.name)] : 'other';
    const u = new URL(file.url);
    if (u.hostname !== 'docs.google.com') return 'web';
    return { document: 'doc', spreadsheets: 'sheet', presentation: 'slides' }[u.pathname.split('/')[1]] || 'web';
  }
  function sizeText(n) {
    if (n < 1024) return n + ' bytes';
    return n < 1048576 ? Math.round(n / 1024) + ' KB' : (n / 1048576).toFixed(1) + ' MB';
  }

  // ---- what she types ----
  function checkLink(text) {
    const t = String(text).trim();
    let u;
    try { u = new URL(t); } catch { return { ok: false, error: 'This is not a full web address. It should start with https://' }; }
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return { ok: false, error: 'Only addresses that start with http:// or https:// can be added.' };
    if (u.username || u.password) return { ok: false, error: 'This address holds a user name or password. Please remove it first.' };
    if (!/\.[a-z0-9-]{2,}$/i.test(u.hostname)) return { ok: false, error: 'This address has no full site name, such as example.org.' };
    return { ok: true, url: u.href };
  }
  function cleanTags(text) {
    const seen = new Set();
    return String(text).split(/[,;\n]/).map(t => t.replace(/<\/?[a-z][^>]*>/gi, '').replace(/[<>\u0000-\u001f]/g, '').replace(/^[\s#]+/, '').replace(/\s+/g, ' ').trim().slice(0, 40))
      .filter(t => t && !seen.has(t.toLowerCase()) && seen.add(t.toLowerCase())).slice(0, 12);
  }

  // ---- standards and search ----
  function listStandards(index, data) {
    const out = [];
    for (const fw of index) {
      if (!data[fw.id]) continue;
      for (const [code, grades, dom, text, parts = []] of data[fw.id].rows) {
        out.push({
          fw: fw.id, subject: fw.subject, version: fw.version, status: fw.status, code, grades, keys: gradeKeys(grades), dom,
          domain: data[fw.id].domains[dom][0], text, parts,
          hay: fold([code, text, ...parts.flat()].join(' '))
        });
      }
    }
    return out;
  }
  const fold = s => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  const terms = q => fold(q || '').split(/[\s,]+/).filter(Boolean);
  const keyOf = x => x.fw + '|' + x.code;
  /* "RL 3 1" and "3.rl.1" mean the code RL.3.1: the same pieces, with spaces or in another order.
     Gives a test for a list of codes when the words look like a code and some standard has them all, else null. */
  function codePieces(q, codes) {
    const all = s => fold(s).split(/[\s.,-]+/).filter(Boolean), want = all(q || '');
    if (want.length < 2 || !want.every(w => /^([a-z]{1,4}|\d{1,2}[a-z]?)$/.test(w)) || !want.some(w => /\d/.test(w)) || !want.some(w => /^[a-z]/.test(w))) return null;
    if (codes.some(c => fold(c).includes(fold(q).trim()))) return null;          // written as it is printed: the normal search finds it
    const fits = c => { const have = all(c); return want.every(w => { const i = have.indexOf(w); if (i >= 0) have.splice(i, 1); return i >= 0; }); };
    const same = c => ('.' + all(c).join('.') + '.').includes('.' + want.join('.') + '.');       // the order they typed wins, when a code has it
    const hit = [same, fits].find(f => codes.some(f));
    return hit ? list => list.some(hit) : null;
  }

  /* Filters: q, grade, subject, std, type, version, has (yes, no), every (no = leave out standards for every grade),
     old (yes = earlier standards too). Empty means "any". Earlier standards stay out, unless asked for or called by their full code.
     Returns the matching standards and the matching files, both ready to count. */
  function search(standards, files, f, bundles = []) {
    const words = terms(f.q), std = fold(f.std || '').trim();
    const byKey = new Map(standards.map(s => [keyOf(s), s])), byCode = codePieces(f.q, standards.map(s => s.code));
    const used = new Set(files.map(keyOf));
    const fits = s => (!f.subject || s.subject === f.subject) && (!std || fold(s.code).includes(std)) &&
      (!f.grade || s.keys.includes(f.grade) || (f.every !== 'no' && s.keys.includes('all')));
    const named = s => words.includes(fold(s.code)) || std === fold(s.code);
    const inScope = s => s.status === 'old' ? f.version === 'old' || f.old === 'yes' || (!f.version && named(s)) : !f.version || s.status === f.version;
    // a file on a bundle is found by the name of the bundle and the codes in it
    const homes = new Map(bundles.map(b => {
      const s = standards.find(x => x.fw === b.fw);
      return [b.id, s && { subject: s.subject, status: s.status, keys: [b.grade], code: b.codes.join(' '), hay: fold([b.name, ...b.codes].join(' ')) }];
    }));
    const foundFiles = files.filter(x => {
      const s = x.bundle ? homes.get(x.bundle) : byKey.get(keyOf(x));
      if (!s || !fits(s) || !inScope(s) || (f.type && kindOf(x) !== f.type)) return false;
      const hay = fold([x.name, x.desc, ...x.tags].join(' ')) + ' ' + s.hay;
      return byCode ? byCode(s.code.split(' ')) : words.every(w => hay.includes(w));
    });
    const withType = f.type ? new Set(foundFiles.map(keyOf)) : null;
    const foundStandards = standards.filter(s => fits(s) && inScope(s) &&
      (!f.has || used.has(keyOf(s)) === (f.has === 'yes')) && (!withType || withType.has(keyOf(s))) && (byCode ? byCode([s.code]) : words.every(w => s.hay.includes(w))));
    const inName = x => words.length > 0 && words.every(w => fold(x.name).includes(w));
    foundFiles.sort((a, b) => inName(b) - inName(a));
    return { standards: foundStandards, files: foundFiles };
  }

  // Filters live in the address, so a link brings back the same list.
  const FILTERS = ['show', 'q', 'grade', 'subject', 'std', 'type', 'version', 'has', 'every', 'old'];
  function toQuery(f) {
    const p = new URLSearchParams();
    for (const k of FILTERS) if (f[k]) p.set(k, f[k]);
    return p.toString();
  }
  function fromQuery(s) {
    const p = new URLSearchParams(s), f = {};
    for (const k of FILTERS) if (p.get(k)) f[k] = p.get(k);
    return f;
  }

  function coverage(standards, files, status = 'now') {
    const used = new Set(files.map(keyOf)), table = {};
    for (const s of standards) {
      if (s.status !== status) continue;
      const row = table[s.subject] = table[s.subject] || { total: 0, done: 0, cells: {} };
      const hit = used.has(keyOf(s)) ? 1 : 0;
      row.total++; row.done += hit;
      for (const g of s.keys) {
        const c = row.cells[g] = row.cells[g] || { total: 0, done: 0 };
        c.total++; c.done += hit;
      }
    }
    return table;
  }

  // ---- changes to a file: each one returns a new file and keeps the past ----
  // A file sits on a standard { fw, code } or in one box of a bundle { fw, code: '', bundle, box }.
  const spot = x => x.bundle ? { fw: x.fw, code: '', bundle: x.bundle, box: x.box } : { fw: x.fw, code: x.code };
  const sameSpot = (a, b) => a.fw === b.fw && a.code === b.code && a.bundle === b.bundle && a.box === b.box;
  const step = (file, entry) => [...file.history, entry];
  function moveFile(file, to, who, when) {
    if (sameSpot(spot(file), spot(to))) return file;
    const { bundle, box, ...rest } = file;
    return { ...rest, ...spot(to), history: step(file, { what: 'moved', from: spot(file), to: spot(to), who, when }) };
  }
  function newVersion(file, next, who, when) {
    const past = { name: file.name, size: file.size, date: file.date, blob: file.blob, src: file.src, url: file.url, archived: when };
    return { ...file, name: next.name, size: next.size, blob: next.blob, url: next.url, date: when, old: [...file.old, past], history: step(file, { what: 'replaced', who, when }) };
  }
  // A bundle has one proficiency scale: a new one takes its place and the earlier one is archived.
  const scaleOf = (files, id) => files.find(f => f.bundle === id && f.box === 'scale');
  function putFiles(files, to, added, who, when) {
    const now = to.box === 'scale' && scaleOf(files, to.bundle);
    if (to.box === 'scale' && added.length !== 1) return files;
    return now ? files.map(f => f === now ? newVersion(now, added[0], who, when) : f) : [...added.map(f => ({ ...f, ...spot(to) })), ...files];
  }

  // ---- bundles: each change returns a new list, or the same list when nothing may change ----
  // { id, fw, grade, name, codes, ready }. The first code is the lead, so a bundle with standards always has exactly one.
  const BOXES = { scale: 'Proficiency scale', tests: 'Assessments', lessons: 'Lessons and other files' };
  const bundleOf = (bundles, s) => bundles.find(b => b.fw === s.fw && b.codes.includes(s.code));
  const seesBundle = (role, b) => b.ready || can(role, 'bundle');
  const fitsBundle = (b, s) => b.fw === s.fw && s.keys.includes(b.grade);
  const cleanName = t => String(t).replace(/[\u0000-\u001f\s]+/g, ' ').trim().slice(0, 80);
  const withBundle = (bundles, id, more) => bundles.map(b => b.id === id ? { ...b, ...more } : b);
  function addBundle(bundles, { id, fw, grade, name }) {
    const n = cleanName(name);
    return n && !bundles.some(b => b.id === id) ? [{ id, fw, grade, name: n, codes: [], ready: false }, ...bundles] : bundles;
  }
  function renameBundle(bundles, id, name) {
    const n = cleanName(name), b = bundles.find(x => x.id === id);
    return b && n && n !== b.name ? withBundle(bundles, id, { name: n }) : bundles;
  }
  /* Put a standard in a bundle, or take it out when id is null. "at" is its place once it has left its old one.
     Place 0 belongs to the lead, which stays on top until another one is made the lead. */
  function place(bundles, s, id, at = Infinity) {
    const from = bundleOf(bundles, s), to = bundles.find(b => b.id === id);
    if (id == null ? !from : !to || !fitsBundle(to, s)) return bundles;
    if (from && from === to && from.codes[0] === s.code) return bundles;
    const next = bundles.map(b => {
      if (b !== from && b !== to) return b;
      const codes = b.codes.filter(c => c !== s.code);
      if (b === to) codes.splice(Math.max(codes.length ? 1 : 0, at), 0, s.code);
      return { ...b, codes, ready: b.ready && codes.length > 0 };      // teachers never meet an empty bundle
    });
    return from && from === to && next[bundles.indexOf(to)].codes.join() === to.codes.join() ? bundles : next;
  }
  function makeLead(bundles, s) {
    const b = bundleOf(bundles, s);
    return b && b.codes[0] !== s.code ? withBundle(bundles, b.id, { codes: [s.code, ...b.codes.filter(c => c !== s.code)] }) : bundles;
  }
  function setReady(bundles, id, ready) {
    const b = bundles.find(x => x.id === id);
    return b && b.ready !== ready && (!ready || b.codes.length) ? withBundle(bundles, id, { ready }) : bundles;
  }
  const removeBundle = (bundles, id, files) => files.some(f => f.bundle === id) || !bundles.some(b => b.id === id) ? bundles : bundles.filter(b => b.id !== id);

  // ---- what teachers send in (option): it waits outside the library until staff approve it ----
  function settle({ files, sent }, id, state, who, when) {
    const x = sent.find(s => s.id === id && s.state !== 'approved' && s.state !== state);
    if (!x || !['approved', 'held', 'waiting'].includes(state)) return { files, sent };
    const { to, state: was, ...file } = x;
    return { files: state === 'approved' ? putFiles(files, to, [file], who, when) : files, sent: sent.map(s => s === x ? { ...x, state } : s) };
  }

  // Everything staff can change sits in one keeper, so one undo works for all of it.
  function keeper(now) {
    const past = [];
    return {
      get now() { return now; }, get last() { return past.at(-1)?.about; },
      set(next, about) {
        if (Object.keys(next).every(k => next[k] === now[k])) return false;
        past.push({ now, about }); now = { ...now, ...next }; return true;
      },
      undo() { const p = past.pop(); if (p) now = p.now; return p?.about; }
    };
  }

  // ---- take everything with you ----
  function csv(rows) {
    const cell = v => {
      let s = v == null ? '' : String(v);
      if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;              // a spreadsheet must not run a cell as a formula
      return /[",\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
    };
    return '\ufeff' + rows.map(r => r.map(cell).join(',')).join('\r\n') + '\r\n';
  }
  function exportAll(standards, files, log, when, bundles = [], option = {}) {
    const tags = new Map();
    for (const f of files) for (const t of f.tags) tags.set(t, [...(tags.get(t) || []), f]);
    const fileOut = f => ({
      id: f.id, name: f.name, type: KINDS[kindOf(f)], subject: f.subject, standards_version: f.version, standard: f.code, bundle: f.bundle || '', box: f.box ? BOXES[f.box] : '', link: f.url || '',
      bytes: f.size || 0, date: f.date, description: f.desc, tags: f.tags,
      older_versions: f.old.map(o => ({ name: o.name, bytes: o.size || 0, date: o.date, archived: o.archived })), history: f.history
    });
    const versions = new Map(standards.map(({ fw, subject, version }) => [fw, { subject, version }]));
    const list = files.map(f => fileOut({ ...f, ...versions.get(f.fw) }));
    const nameOf = p => p.bundle ? `${(bundles.find(b => b.id === p.bundle) || { name: 'a deleted bundle' }).name}, ${BOXES[p.box]}` : p.code;
    return {
      'standards.csv': csv([['subject', 'version', 'status', 'code', 'grades', 'domain', 'text', 'parts'],
        ...standards.map(s => [s.subject, s.version, { now: 'in force', next: 'coming', old: 'earlier, kept for reference' }[s.status], s.code, gradeText(s.grades), s.domain, s.text, s.parts.map(p => p.join(' ')).join('\n')])]),
      'files.csv': csv([['id', 'name', 'type', 'subject', 'standards version', 'standard', 'bundle', 'box', 'link', 'bytes', 'date', 'description', 'tags', 'older versions', 'moves'],
        ...list.map(f => [f.id, f.name, f.type, f.subject, f.standards_version, f.standard, f.bundle && bundles.find(b => b.id === f.bundle)?.name, f.box, f.link, f.bytes, f.date, f.description, f.tags.join('; '), f.older_versions.map(o => `${o.name} (archived ${o.archived.slice(0, 10)})`).join('; '),
          f.history.filter(h => h.what === 'moved').map(h => `${nameOf(h.from)} to ${nameOf(h.to)}`).join('; ')])]),
      'bundles.csv': csv([['bundle', 'subject', 'standards version', 'grade', 'finished', 'place', 'standard'],
        ...bundles.flatMap(b => (b.codes.length ? b.codes : ['']).map((c, i) => [b.name, versions.get(b.fw)?.subject, versions.get(b.fw)?.version, gradeName(b.grade), b.ready ? 'yes' : 'no', !c ? 'empty' : i ? 'nested ' + i : 'lead', c]))]),
      'tags.csv': csv([['tag', 'files', 'names'], ...[...tags].sort((a, b) => a[0].localeCompare(b[0])).map(([t, fs]) => [t, fs.length, fs.map(f => f.name).join('; ')])]),
      'everything.json': JSON.stringify({
        exported: when, standards: standards.map(({ hay, keys, dom, fw, ...s }) => s), files: list, bundles, ...option,
        tags: Object.fromEntries([...tags].map(([t, fs]) => [t, fs.map(f => f.id)])), activity: log
      }, null, 1)
    };
  }

  // A plain zip with no compression, so one button gives one download.
  const CRC = Uint32Array.from({ length: 256 }, (_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1; return n; });
  function zip(entries) {                                      // [[name, Uint8Array]]
    const enc = new TextEncoder(), body = [], dir = [];
    let at = 0;
    for (const [name, bytes] of entries) {
      const n = enc.encode(name);
      let c = ~0;
      for (const b of bytes) c = CRC[(c ^ b) & 255] ^ (c >>> 8);
      const head = v => { const d = new DataView(new ArrayBuffer(v.reduce((s, x) => s + x[0], 0))); let o = 0; for (const [w, x] of v) { w === 4 ? d.setUint32(o, x >>> 0, true) : d.setUint16(o, x, true); o += w; } return new Uint8Array(d.buffer); };
      const common = [[2, 20], [2, 0x0800], [2, 0], [2, 0], [2, 0x5d96], [4, ~c], [4, bytes.length], [4, bytes.length], [2, n.length], [2, 0]];
      const local = head([[4, 0x04034b50], ...common]);
      dir.push(head([[4, 0x02014b50], [2, 20], ...common, [2, 0], [2, 0], [2, 0], [4, 0], [4, at]]), n);
      body.push(local, n, bytes);
      at += local.length + n.length + bytes.length;
    }
    const size = dir.reduce((s, x) => s + x.length, 0), end = new DataView(new ArrayBuffer(22));
    end.setUint32(0, 0x06054b50, true); end.setUint16(8, entries.length, true); end.setUint16(10, entries.length, true);
    end.setUint32(12, size, true); end.setUint32(16, at, true);
    return [...body, ...dir, new Uint8Array(end.buffer)];
  }

  const api = { ACTIONS, ROLES, can, GRADES, gradeName, gradeText, gradeKeys, KINDS, kindOf, extOf, sizeText, checkLink, cleanTags, listStandards, keyOf, search, toQuery, fromQuery, coverage, spot, moveFile, newVersion, scaleOf, putFiles, BOXES, bundleOf, seesBundle, fitsBundle, addBundle, renameBundle, place, makeLead, setReady, removeBundle, settle, keeper, csv, exportAll, zip };
  if (typeof module !== 'undefined') module.exports = api; else root.Logic = api;
})(this);
