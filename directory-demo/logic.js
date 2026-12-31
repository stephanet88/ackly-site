// All the rules of the demo, with no page code. Plain script so that the page also opens from a folder.
// Tested by logic.test.js (run: node --test).
globalThis.Logic = (() => {
  const COUNTIES = ['barnstable', 'berkshire', 'bristol', 'dukes', 'essex', 'franklin', 'hampden', 'hampshire', 'middlesex', 'nantucket', 'norfolk', 'plymouth', 'suffolk', 'worcester'];
  const SERVICES = ['medical', 'counseling', 'legal', 'community', 'interpreter', 'housing'];
  const LANGS = ['en', 'fr', 'so', 'ar', 'es', 'pt', 'am'];
  const POPS = ['adults', 'youth', 'families', 'newcomers'];
  const FIELDS = ['phone', 'address', 'descEn', 'descFr', 'services', 'langs', 'pops'];

  // Words people type that are not in the labels.
  const ALSO = {
    medical: 'doctor nurse midwife gynecologist hospital clinic medecin infirmiere sage-femme gynecologue sante',
    counseling: 'therapy therapist psychologist mental health psychologue therapie ecoute',
    legal: 'lawyer attorney law asylum immigration avocat avocate droit asile',
    community: 'support group women association groupe de parole femmes',
    interpreter: 'translator translation interpretation traducteur traduction',
    housing: 'home safe place refuge logement foyer',
  };

  const fold = s => String(s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[’]/g, "'").toLowerCase();

  /* ---------- search and filters ---------- */

  const emptyFilters = () => ({ q: '', service: [], speaks: [], pop: [], county: '' });

  function haystack(l, labels) {
    const words = [l.nameEn, l.nameFr, l.descEn, l.descFr, l.address, l.phone];
    for (const t of Object.values(labels)) {
      words.push(t.counties[l.county], ...l.services.map(k => t.services[k]), ...l.langs.map(k => t.langs[k]), ...l.pops.map(k => t.pops[k]));
    }
    words.push(...l.services.map(k => ALSO[k]));
    return fold(words.join(' '));
  }

  // Inside one group any match is enough. Between groups all must match.
  function filterListings(listings, f, labels) {
    const words = fold(f.q).split(/\s+/).filter(Boolean);
    const any = (want, have) => !want.length || want.some(k => have.includes(k));
    return listings.filter(l => {
      if (f.county && l.county !== f.county) return false;
      if (!any(f.service, l.services) || !any(f.speaks, l.langs) || !any(f.pop, l.pops)) return false;
      if (!words.length) return true;
      const hay = haystack(l, labels);
      return words.every(w => hay.includes(w));
    });
  }

  // The map shows what each county would give, so the chosen county itself is left out.
  function countsByCounty(listings, f, labels) {
    const n = Object.fromEntries(COUNTIES.map(c => [c, 0]));
    for (const l of filterListings(listings, { ...f, county: '' }, labels)) n[l.county]++;
    return n;
  }

  const activeCount = f => (f.q.trim() ? 1 : 0) + f.service.length + f.speaks.length + f.pop.length + (f.county ? 1 : 0);

  /* ---------- language and view in the address, never a search ---------- */

  function encodeState(s) {
    const p = new URLSearchParams();
    if (s.lang !== 'en') p.set('lang', s.lang);
    if (s.view !== 'public') p.set('view', s.view);
    return p.toString();
  }
  function decodeState(hash) {
    const p = new URLSearchParams(String(hash).replace(/^#/, ''));
    return { lang: p.get('lang') === 'fr' ? 'fr' : 'en', view: p.get('view') === 'staff' ? 'staff' : 'public' };
  }

  /* ---------- checks on one value ---------- */

  // Only numbers reserved for fiction, so that no real number can enter the demo.
  const PHONE = /^\d{3}-555-01\d\d$/;

  function checkField(field, value) {
    if (Array.isArray(value)) return value.length ? null : 'chooseOne';
    const v = value.trim();
    if (!v) return 'empty';
    if (field === 'phone' && !PHONE.test(v)) return 'phone';
    if (v.length > 500) return 'long';
    return null;
  }

  const same = (a, b) => Array.isArray(a) && Array.isArray(b)
    ? a.length === b.length && a.every(x => b.includes(x)) : (a ?? '') === (b ?? '');

  /* ---------- store, roles, queue, audit log ---------- */

  const CAN = {
    seeContact: ['provider', 'coalition', 'staff'],
    editOwn: ['provider'],
    decide: ['staff'],
    seeLog: ['staff'],
    import: ['staff'],
  };
  const can = (role, what) => CAN[what].includes(role);
  function need(role, what) { if (!can(role, what)) throw new Error('not allowed: ' + what); }

  function createStore({ listings, requests = [], log = [] }) {
    return { listings: structuredClone(listings), requests: structuredClone(requests), log: structuredClone(log), queue: [], next: 1 };
  }

  function record(store, who, action, target = '', extra = {}, at = Date.now()) {
    store.log.unshift({ at, who, action, target, ...extra });
  }

  // kind: 'suggestion' (anyone), 'report' (anyone) or 'edit' (a provider, own listing only).
  function submit(store, { kind, listingId, changes = {}, reason = '', note = '', role = 'public', own = '' }, at = Date.now()) {
    const listing = store.listings.find(l => l.id === listingId);
    if (!listing) throw new Error('no such listing');
    if (kind === 'edit') {
      need(role, 'editOwn');
      if (own !== listingId) throw new Error('not allowed: other listing');
    }
    const before = {}, after = {}, errors = {};
    for (const [k, raw] of Object.entries(changes)) {
      if (!FIELDS.includes(k)) throw new Error('unknown field ' + k);
      const v = Array.isArray(raw) ? [...raw] : raw.trim();
      if (same(v, listing[k])) continue;
      const bad = checkField(k, v);
      if (bad) { errors[k] = bad; continue; }
      // An address kept private on purpose must never come out through a change.
      if (k === 'address' && listing.addressHidden) throw new Error('not allowed: private address');
      before[k] = structuredClone(listing[k]);
      after[k] = v;
    }
    if (Object.keys(errors).length) return { errors };
    if (kind !== 'report' && !Object.keys(after).length) return { nothing: true };
    const item = { id: store.next++, kind, listingId, at, before, after, reason, note: note.trim().slice(0, 500), status: 'waiting' };
    store.queue.push(item);
    record(store, role, kind === 'edit' ? 'sentEdit' : kind === 'report' ? 'sentReport' : 'sentSuggestion', listingId, { fields: Object.keys(after) }, at);
    return { item };
  }

  // Fields that changed on the listing after this item was sent.
  function staleFields(store, item) {
    const l = store.listings.find(x => x.id === item.listingId);
    return Object.keys(item.after).filter(k => !same(l[k], item.before[k]));
  }

  function decide(store, role, id, ok, at = Date.now()) {
    need(role, 'decide');
    const item = store.queue.find(x => x.id === id);
    if (!item || item.status !== 'waiting') return null;
    item.status = ok ? 'approved' : 'refused';
    if (ok && item.kind !== 'report') {
      const l = store.listings.find(x => x.id === item.listingId);
      Object.assign(l, structuredClone(item.after), { checked: new Date(at).toLocaleDateString('sv-SE').slice(0, 7) });
    }
    const action = item.kind === 'report' ? (ok ? 'reportDone' : 'reportClosed') : ok ? 'approved' : 'refused';
    record(store, role, action, item.listingId, { fields: Object.keys(item.after) }, at);
    return item;
  }

  function requestAccount(store, { org, role, email }, at = Date.now()) {
    const errors = {};
    if (!org.trim()) errors.org = 'empty';
    if (!/^[^\s@]+@[^\s@]+\.example$/i.test(email.trim())) errors.email = 'email';
    if (!['provider', 'coalition'].includes(role)) errors.role = 'chooseOne';
    if (Object.keys(errors).length) return { errors };
    const request = { id: 'r' + store.next++, org: org.trim().slice(0, 100), role, email: email.trim().slice(0, 100), at };
    store.requests.push(request);
    record(store, 'public', 'askedAccount', '', { text: request.org }, at);
    return { request };
  }

  function decideAccount(store, role, id, ok, at = Date.now()) {
    need(role, 'decide');
    const i = store.requests.findIndex(r => r.id === id);
    if (i < 0) return null;
    const [r] = store.requests.splice(i, 1);
    record(store, role, ok ? 'accountApproved' : 'accountRefused', '', { text: r.org }, at);
    return r;
  }

  // The only way to read a direct contact. Every read leaves a line in the log.
  function viewContact(store, contacts, role, id, at = Date.now()) {
    need(role, 'seeContact');
    record(store, role, 'viewedContact', id, {}, at);
    return contacts[id] || null;
  }

  /* ---------- CSV import ---------- */

  const COLUMNS = ['name', 'county', 'services', 'languages', 'population', 'phone', 'address', 'description_en', 'description_fr'];
  const OPTIONAL = ['address', 'description_fr'];

  // Reads quoted cells, line breaks inside quotes, and tabs (a paste from a spreadsheet).
  function parseCsv(text) {
    text = text.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
    const sep = text.split('\n').find(x => x.trim())?.includes('\t') ? '\t' : ',';
    const rows = [];
    let cells = [], cell = '', quoted = false, line = 1, start = 1;
    const endRow = () => {
      cells.push(cell.trim()); cell = '';
      if (cells.some(Boolean)) rows.push({ line: start, cells });
      cells = [];
    };
    for (let i = 0; i < text.length; i++) {
      const c = text[i];
      if (c === '\n') line++;
      if (quoted) {
        if (c !== '"') cell += c;
        else if (text[i + 1] === '"') { cell += '"'; i++; }
        else quoted = false;
      } else if (c === '"' && !cell.trim()) { quoted = true; cell = ''; }
      else if (c === sep) { cells.push(cell.trim()); cell = ''; }
      else if (c === '\n') { endRow(); start = line; }
      else cell += c;
    }
    const openQuote = quoted ? start : 0;
    endRow();
    return { rows, openQuote };
  }

  function checkCsv(text, listings, labels) {
    const { rows, openQuote } = parseCsv(text);
    const out = { problems: [], notes: [], good: [], lines: Math.max(0, rows.length - 1) };
    const bad = (line, code, value = '') => out.problems.push({ line, code, value });
    if (openQuote) { bad(openQuote, 'openQuote'); return out; }
    if (!rows.length) { bad(1, 'noText'); return out; }
    const head = rows[0].cells.map(c => fold(c).replace(/\s+/g, '_'));
    const missing = COLUMNS.filter(c => !OPTIONAL.includes(c) && !head.includes(c));
    if (missing.length) { bad(rows[0].line, 'missingColumns', missing.join(', ')); return out; }
    const extra = head.filter(c => c && !COLUMNS.includes(c));
    if (extra.length) out.notes.push({ line: rows[0].line, code: 'extraColumns', value: extra.join(', ') });
    if (rows.length === 1) { bad(rows[0].line, 'noRows'); return out; }

    // "Medical care", "medical" and "Soins médicaux" all mean the same.
    const lookup = group => {
      const m = {};
      for (const t of Object.values(labels)) for (const [k, v] of Object.entries(t[group])) m[fold(v)] = m[fold(k)] = k;
      return m;
    };
    const maps = { counties: lookup('counties'), services: lookup('services'), langs: lookup('langs'), pops: lookup('pops') };
    const taken = new Map(listings.flatMap(l => [[fold(l.nameEn), 0], [fold(l.nameFr), 0]]));

    for (const { line, cells } of rows.slice(1)) {
      if (cells.length !== head.length) { bad(line, 'cellCount', `${cells.length}/${head.length}`); continue; }
      const r = Object.fromEntries(head.map((c, i) => [c, cells[i]]));
      const start = out.problems.length;
      const many = (value, group, emptyCode, unknownCode) => {
        const keys = [];
        for (const part of value.split(/[;|]/).map(x => x.trim()).filter(Boolean)) {
          const k = Object.hasOwn(maps[group], fold(part)) && maps[group][fold(part)];
          if (!k) bad(line, unknownCode, part); else if (!keys.includes(k)) keys.push(k);
        }
        if (!value.replace(/[;|\s]/g, '')) bad(line, emptyCode);
        return keys;
      };
      const name = fold(r.name);
      if (!name) bad(line, 'noName');
      else if (taken.has(name)) bad(line, taken.get(name) ? 'twiceInFile' : 'alreadyThere', r.name);
      else taken.set(name, line);
      const cname = fold(r.county).replace(/^comte (de |d')?|\s+county$/g, '');
      const county = Object.hasOwn(maps.counties, cname) ? maps.counties[cname] : '';
      if (!county) bad(line, r.county ? 'unknownCounty' : 'noCounty', r.county);
      const services = many(r.services, 'services', 'noService', 'unknownService');
      const langs = many(r.languages, 'langs', 'noLanguage', 'unknownLanguage');
      const pops = many(r.population, 'pops', 'noPopulation', 'unknownPopulation');
      if (!PHONE.test(r.phone)) bad(line, r.phone ? 'phone' : 'noPhone', r.phone);
      if (!r.description_en) bad(line, 'noDescription');
      if (out.problems.length > start) continue;
      if (!r.description_fr) out.notes.push({ line, code: 'noFrench', value: '' });
      if (!r.address) out.notes.push({ line, code: 'noAddress', value: '' });
      out.good.push({ line, nameEn: r.name, nameFr: r.name, county, services, langs, pops, phone: r.phone, address: r.address || '', descEn: r.description_en, descFr: r.description_fr || '' });
    }
    return out;
  }

  function importListings(store, role, good, at = Date.now()) {
    need(role, 'import');
    for (const { line, ...l } of good) store.listings.push({ ...l, id: 'i' + store.next++, addressHidden: !l.address, checked: new Date(at).toLocaleDateString('sv-SE').slice(0, 7) });
    record(store, role, 'imported', '', { text: String(good.length) }, at);
  }

  return { COUNTIES, SERVICES, LANGS, POPS, COLUMNS, fold, emptyFilters, filterListings, countsByCounty, activeCount, encodeState, decodeState, checkField, same, can, createStore, record, submit, staleFields, decide, requestAccount, decideAccount, viewContact, parseCsv, checkCsv, importListings };
})();
