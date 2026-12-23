(() => {
  'use strict';
  const L = globalThis.Logic, MAP = globalThis.MAP_DATA, LABELS = globalThis.I18N;
  const HOUR = 3600e3, EXIT_TO = 'https://www.weather.gov/', OWN = 'clinic3';
  const $ = id => document.getElementById(id);

  /* ---------- state, in memory only ---------- */

  const now = Date.now();
  const store = L.createStore({
    listings: globalThis.LISTINGS,
    requests: globalThis.REQUESTS.map(r => ({ ...r, at: now - r.hoursAgo * HOUR })),
    log: [
      { at: now - 2 * HOUR, who: 'coalition', action: 'viewedContact', target: 'house1' },
      { at: now - 20 * HOUR, who: 'public', action: 'askedAccount', target: '', text: 'Sample Maternity Practice' },
      { at: now - 27 * HOUR, who: 'staff', action: 'approved', target: 'legal2', fields: ['phone'] },
      { at: now - 28 * HOUR, who: 'provider', action: 'viewedContact', target: 'interp1' },
    ],
  });
  // Three things already waiting, so that the staff view is not empty at the start.
  L.submit(store, { kind: 'suggestion', listingId: 'group2', changes: { address: '41 Sample Street, Malden' } }, now - 5 * HOUR);
  L.submit(store, { kind: 'edit', role: 'provider', own: 'clinic3', listingId: 'clinic3', changes: { descEn: 'General and pregnancy care. Interpreters can be there in person or by phone. We are now open on Saturday mornings.', langs: ['en', 'so', 'ar', 'am', 'pt'] } }, now - 4 * HOUR);
  L.submit(store, { kind: 'report', listingId: 'interp2', reason: 'offer', note: 'I asked for Arabic and was told to call back next month.' }, now - 3 * HOUR);
  store.log.sort((a, b) => b.at - a.at);

  const ui = { ...L.emptyFilters(), ...L.decodeState(location.hash) };
  let role = null, tab = null, open = new Set(), findContact = '', notice = '';
  let csvText = '', csvResult = null;
  const drafts = {};        // half written public forms, kept when the language changes
  let editDraft = null;     // half written provider form
  let askDraft = null;
  const phonePanel = { filters: false, map: false };

  /* ---------- small helpers ---------- */

  // French wants a space that does not break before : ; ? ! and inside « ».
  const tidy = s => s.replace(/'/g, '’').replace(/ ([:;?!»])/g, '\u00a0$1').replace(/« /g, '«\u00a0');
  const wrapWords = v => typeof v === 'string' ? tidy(v) : typeof v === 'function' ? (...a) => tidy(v(...a))
    : Object.fromEntries(Object.entries(v).map(([k, x]) => [k, wrapWords(x)]));
  const words = { en: wrapWords(LABELS.en), fr: wrapWords(LABELS.fr) };
  let t = words[ui.lang];

  // Text always goes in as text, never as HTML.
  function h(tag, attrs, ...kids) {
    const svg = ['svg', 'g', 'path', 'circle', 'text', 'line'].includes(tag);
    const el = svg ? document.createElementNS('http://www.w3.org/2000/svg', tag) : document.createElement(tag);
    for (const [k, v] of Object.entries(attrs || {})) {
      if (v === null || v === undefined || v === false) continue;
      if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
      else if (k === 'value') el.value = v;
      else el.setAttribute(k, v === true ? '' : v);
    }
    el.append(...kids.flat(9).filter(x => x !== null && x !== undefined && x !== false));
    return el;
  }
  const btn = (text, onclick, attrs = {}) => h('button', { type: 'button', onclick, ...attrs }, text);

  const nameOf = l => ui.lang === 'fr' ? tidy(l.nameFr) : l.nameEn;
  const byId = id => store.listings.find(l => l.id === id);
  const join = (keys, group) => keys.map(k => t[group][k]).join(', ');
  const date = (at, opt) => new Intl.DateTimeFormat(ui.lang === 'fr' ? 'fr-FR' : 'en-US', opt).format(at);
  const when = at => date(at, { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
  const month = s => date(new Date(s + '-15T12:00:00Z'), { month: 'long', year: 'numeric' });
  const say = text => { $('live').textContent = ''; setTimeout(() => { $('live').textContent = text; }, 60); };
  const show = (field, v) => v === '' || v == null ? t.noAddress : Array.isArray(v) ? join(v, field) : field.startsWith('desc') ? v : v;

  // Only the language and the view go in the address, so the browser history never shows what someone looked for.
  // replaceState and never pushState: the back button gets no trail of this page.
  let linkTimer;
  function saveLink() {
    clearTimeout(linkTimer);
    linkTimer = setTimeout(() => {
      const s = L.encodeState(ui);
      history.replaceState(null, '', s ? '#' + s : location.pathname + location.search);
    }, 150);
  }

  function field(id, label, control, { error, hint } = {}) {
    control.id = id;
    const about = [hint && id + '-hint', error && id + '-err'].filter(Boolean).join(' ');
    if (about) control.setAttribute('aria-describedby', about);
    if (error) control.setAttribute('aria-invalid', 'true');
    return h('div', { class: 'field' }, h('label', { for: id }, label), hint && h('p', { class: 'hint', id: id + '-hint' }, hint), control,
      error && h('p', { class: 'error', id: id + '-err' }, t.errors[error]));
  }

  function checks(idBase, legend, group, keys, chosen, onchange, error) {
    return h('fieldset', { 'aria-describedby': error ? idBase + '-err' : null }, h('legend', null, legend),
      h('div', { class: 'checks' }, keys.map(k => {
        const box = h('input', { type: 'checkbox', id: `${idBase}-${k}` });
        box.checked = chosen.includes(k);
        if (error) box.setAttribute('aria-invalid', 'true');
        box.addEventListener('change', () => onchange(k, box.checked));
        return h('label', { for: box.id }, box, h('span', null, t[group][k]));
      })), error && h('p', { class: 'error', id: idBase + '-err' }, t.errors[error]));
  }

  const options = (pairs, value) => pairs.map(([v, text]) => { const o = h('option', { value: v }, text); o.selected = v === value; return o; });
  const doneNote = (...text) => h('div', { class: 'note', tabindex: '-1' }, text.map(x => h('p', null, x)));

  /* ---------- frame ---------- */

  function render() {
    const focused = document.activeElement?.id;
    t = words[ui.lang];
    document.documentElement.lang = ui.lang;
    $('skip').textContent = t.skip;
    $('banner').textContent = t.banner;
    $('site').textContent = t.site;
    $('exit').textContent = t.exit;
    $('views').setAttribute('aria-label', t.viewsLabel);
    $('views').replaceChildren(...[['public', t.viewPublic], ['staff', t.viewStaff]].map(([v, text]) =>
      btn(text, () => { ui.view = v; notice = ''; render(); saveLink(); }, { id: 'view-' + v, 'aria-current': ui.view === v ? 'page' : null })));
    $('langs').setAttribute('aria-label', t.langLabel);
    $('langs').replaceChildren(...[['en', 'English'], ['fr', 'Français']].map(([v, text]) =>
      btn(text, () => { ui.lang = v; render(); saveLink(); }, { id: 'lang-' + v, lang: v, 'aria-pressed': String(ui.lang === v) })));
    $('foot').replaceChildren(h('div', { class: 'wrap' }, [ui.view === 'staff' && t.exitHelp, t.footServer, t.footMemory, t.footMade].filter(Boolean).map(x => h('p', null, x))));
    $('main').replaceChildren(...(ui.view === 'public' ? publicView() : staffView()));
    if (ui.view === 'public') refresh();
    if (focused && focused !== 'main') $(focused)?.focus({ preventScroll: true });
  }

  /* ---------- public directory ---------- */

  let cards = new Map(), mapParts = {}, announce;

  function publicView() {
    const search = h('input', { type: 'search', maxlength: 100, autocomplete: 'off', spellcheck: 'false', value: ui.q });
    search.addEventListener('input', () => { ui.q = search.value; refresh(); });
    cards = new Map(store.listings.map(l => [l.id, card(l)]));
    const panelBtn = (key, text) => btn('', () => { phonePanel[key] = !phonePanel[key]; panels(); }, { id: 'show-' + key, 'aria-controls': 'panel-' + key, 'data-label': text });
    return [
      h('section', { class: 'hero' }, h('div', { class: 'wrap' },
        h('h1', null, t.h1), h('p', { class: 'lead' }, t.intro),
        h('search', null, field('q', t.search, search, { hint: t.searchHint })),
        h('p', null, t.emergency), h('p', { class: 'hint' }, t.exitHelp))),
      h('div', { class: 'wrap finder' },
        h('div', { class: 'panel-buttons' }, panelBtn('filters', t.showFilters), panelBtn('map', t.showMap)),
        h('div', { class: 'side' }, mapPanel(), h('section', { id: 'panel-filters', 'aria-label': t.filters })),
        h('section', { class: 'results', 'aria-labelledby': 'count' },
          h('div', { class: 'results-head' }, h('h2', { id: 'count' }),
            btn(t.clear, clearAll, { id: 'clear', class: 'quiet' })),
          h('div', { id: 'empty', class: 'empty' }, h('h3', null, t.emptyTitle), h('p', null, t.emptyText), btn(t.clear, clearAll, { class: 'main-action' })),
          h('ul', { class: 'cards', id: 'cards' }, [...cards.values()]))),
    ];
  }

  function panels() {
    for (const k of ['filters', 'map']) {
      $('panel-' + k)?.classList.toggle('open', phonePanel[k]);
      $('show-' + k)?.setAttribute('aria-expanded', String(phonePanel[k]));
    }
  }

  function clearAll() {
    Object.assign(ui, L.emptyFilters());
    $('q').value = '';
    filterForm(); refresh();
    $('q').focus();
  }

  function filterForm() {
    const group = (key, legend, labels, keys) => checks('f-' + key, legend, labels, keys, ui[key], (k, on) => {
      ui[key] = keys.filter(x => x === k ? on : ui[key].includes(x)); refresh();
    });
    $('panel-filters').replaceChildren(h('h2', null, t.filters),
      group('service', t.service, 'services', L.SERVICES), group('speaks', t.speaks, 'langs', L.LANGS), group('pop', t.pop, 'pops', L.POPS));
  }

  function setCounty(c) { ui.county = c; refresh(); }

  // Everything that follows a filter. The cards are kept and only shown or hidden, so an open form is never lost.
  function refresh() {
    if (!$('panel-filters').firstChild) filterForm();
    const found = new Set(L.filterListings(store.listings, ui, LABELS).map(l => l.id));
    for (const [id, el] of cards) el.hidden = !found.has(id);
    const n = found.size, text = t.count(n, store.listings.length), active = L.activeCount(ui);
    $('count').textContent = text;
    $('empty').hidden = n > 0;
    $('clear').hidden = !active || !n;
    $('show-filters').textContent = t.showFilters + (active - !!ui.county ? ` (${active - !!ui.county})` : '');
    $('show-map').textContent = t.showMap + (ui.county ? ' (1)' : '');
    panels();
    drawCounts();
    saveLink();
    clearTimeout(announce);
    if (refresh.last !== undefined && refresh.last !== text) announce = setTimeout(() => say(n ? text : `${text}. ${t.emptyTitle}`), 500);
    refresh.last = text;
  }

  /* ---------- map ---------- */

  // Where the number sits when the middle of the county is not a good place.
  const LABEL = { suffolk: [628, 172], nantucket: [765, 440], dukes: [618, 492], barnstable: [708, 372], plymouth: [628, 292], bristol: [524, 322], norfolk: [500, 232], essex: [582, 78], hampden: [185, 238] };
  const order = L.COUNTIES.toSorted((a, b) => MAP.counties[a].x - MAP.counties[b].x);

  function mapPanel() {
    const caption = h('p', { class: 'caption', id: 'map-caption' });
    const ring = h('path', { class: 'ring', 'aria-hidden': 'true' }), chosen = h('path', { class: 'chosen', 'aria-hidden': 'true' });
    const items = {};
    const hover = c => { mapParts.over = c; captionText(); };
    for (const c of order) {
      const { d, x, y } = MAP.counties[c], [lx, ly] = LABEL[c] || [x, y];
      const g = h('g', { id: 'map-' + c, role: 'button', tabindex: '-1', class: 'county' },
        h('path', { d }),
        ['suffolk', 'dukes', 'nantucket'].includes(c) && [h('line', { x1: x, y1: y, x2: lx, y2: ly }), h('circle', { cx: lx, cy: ly, r: 25 })],
        h('text', { x: lx, y: ly }));
      g.addEventListener('click', () => { rove(c); setCounty(ui.county === c ? '' : c); });
      g.addEventListener('pointerenter', () => hover(c));
      g.addEventListener('pointerleave', () => hover(null));
      g.addEventListener('focus', () => { if (g.matches(':focus-visible')) ring.setAttribute('d', d); hover(c); });
      g.addEventListener('blur', () => { ring.removeAttribute('d'); hover(null); });
      g.addEventListener('keydown', e => {
        const i = order.indexOf(c), last = order.length - 1;
        const to = { ArrowRight: i === last ? 0 : i + 1, ArrowDown: i === last ? 0 : i + 1, ArrowLeft: i ? i - 1 : last, ArrowUp: i ? i - 1 : last, Home: 0, End: last }[e.key];
        if (to !== undefined) { e.preventDefault(); rove(order[to]); items[order[to]].focus(); }
        if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); if (!e.repeat) setCounty(ui.county === c ? '' : c); }
      });
      items[c] = g;
    }
    const rove = c => { for (const k of order) items[k].setAttribute('tabindex', k === c ? '0' : '-1'); };
    rove(ui.county || order[0]);
    const select = h('select', { onchange: e => setCounty(e.target.value) }, options([['', t.allCounties], ...L.COUNTIES.map(c => [c, t.counties[c]])], ui.county));
    mapParts = { items, chosen, caption, select, over: null, counts: {} };
    return h('section', { id: 'panel-map', 'aria-labelledby': 'map-h' },
      h('h2', { id: 'map-h' }, t.map),
      h('p', { class: 'hint', id: 'map-hint' }, t.mapHint),
      h('svg', { viewBox: `0 0 ${MAP.width} ${MAP.height + 16}`, role: 'group', 'aria-labelledby': 'map-h', 'aria-describedby': 'map-hint' }, Object.values(items), chosen, ring),
      caption, field('county', t.county, select),
      h('p', { class: 'privacy' }, t.mapPrivacy), h('p', { class: 'hint' }, t.mapSource));
  }

  function captionText() {
    const c = mapParts.over || ui.county;
    mapParts.caption.textContent = c ? `${t.countyName(t.counties[c])}\u00a0: ${t.listings(mapParts.counts[c])}`.replace('\u00a0:', ui.lang === 'fr' ? '\u00a0:' : ':') : t.mapNone;
  }

  function drawCounts() {
    const n = mapParts.counts = L.countsByCounty(store.listings, ui, LABELS);
    for (const [c, g] of Object.entries(mapParts.items)) {
      g.querySelector('text').textContent = n[c];
      g.setAttribute('class', 'county tone' + Math.min(n[c], 4));
      g.setAttribute('aria-pressed', String(ui.county === c));
      g.setAttribute('aria-label', `${t.countyName(t.counties[c])}, ${t.listings(n[c])}`);
    }
    if (ui.county) mapParts.chosen.setAttribute('d', MAP.counties[ui.county].d); else mapParts.chosen.removeAttribute('d');
    mapParts.select.value = ui.county;
    captionText();
  }

  /* ---------- one listing ---------- */

  function card(l) {
    const text = ui.lang === 'fr' ? l.descFr : l.descEn, title = 'name-' + l.id;
    const spot = h('div', { class: 'form-spot' });
    const buttons = ['suggest', 'report'].map(kind => btn(t[kind], () => toggle(kind), { id: `${kind}-${l.id}`, class: 'quiet', 'aria-expanded': 'false', 'aria-label': `${t[kind]}, ${t.of(nameOf(l))}` }));
    function toggle(kind, focus = true) {
      const d = drafts[l.id];
      if (d?.kind === kind && spot.firstChild && focus) { delete drafts[l.id]; spot.replaceChildren(); }
      else { if (d?.kind !== kind) drafts[l.id] = { kind }; spot.replaceChildren(publicForm(l, close)); if (focus) spot.querySelector('select').focus(); }
      mark();
    }
    const mark = () => buttons.forEach((b, i) => b.setAttribute('aria-expanded', String(!!spot.querySelector('form') && drafts[l.id]?.kind === ['suggest', 'report'][i])));
    function close(message) {
      const kind = drafts[l.id].kind;
      delete drafts[l.id];
      if (message) { spot.replaceChildren(message); message.focus(); } else { spot.replaceChildren(); buttons[kind === 'suggest' ? 0 : 1].focus(); }
      mark();
    }
    const el = h('li', { class: 'card', 'data-id': l.id }, h('article', { 'aria-labelledby': title },
      h('p', { class: 'kind' }, join(l.services, 'services')),
      h('h3', { id: title }, nameOf(l)),
      h('p', { class: 'place' }, t.countyName(t.counties[l.county])),
      text ? h('p', null, tidy(text)) : [h('p', { lang: 'en' }, tidy(l.descEn)), h('p', { class: 'hint' }, t.onlyOther)],
      h('dl', null, [[t.phone, l.phone, 'tel'], [t.address, l.addressHidden ? t.hidden : l.address], [t.langsLabel, join(l.langs, 'langs')], [t.forLabel, join(l.pops, 'pops')]]
        .map(([a, b, c]) => h('div', null, h('dt', null, a), h('dd', { class: c }, b)))),
      h('div', { class: 'card-foot' }, h('p', { class: 'hint' }, t.checked(month(l.checked))), h('div', { class: 'row' }, buttons)),
      spot));
    if (drafts[l.id]) toggle(drafts[l.id].kind, false);
    return el;
  }

  function publicForm(l, close) {
    const d = drafts[l.id], suggest = d.kind === 'suggest', id = `form-${l.id}`;
    const form = h('form', { class: 'box', novalidate: true, 'aria-label': `${t[d.kind]}, ${t.of(nameOf(l))}` });
    const descKey = ui.lang === 'fr' ? 'descFr' : 'descEn';
    const choices = suggest ? ['phone', ...(l.addressHidden ? [] : ['address']), descKey].map(k => [k, t.fields[k]]) : Object.entries(t.reasons);
    if (!choices.some(([k]) => k === d.what)) d.what = /^desc/.test(d.what || '') ? descKey : choices[0][0];
    const draw = error => {
      const what = h('select', { onchange: e => { d.what = e.target.value; draw(); $(id + '-what').focus(); } }, options(choices, d.what));
      const text = suggest && d.what === 'phone' ? h('input', { type: 'tel', maxlength: 20, autocomplete: 'off' }) : h('textarea', { rows: 3, maxlength: 500 });
      text.value = d.text || '';
      text.addEventListener('input', () => { d.text = text.value; });
      form.replaceChildren(
        field(id + '-what', suggest ? t.suggestWhat : t.reportWhat, what),
        field(id + '-text', suggest ? t.suggestNew : t.reportNote, text, { error, hint: t.noPrivate }),
        h('div', { class: 'row' }, h('button', { type: 'submit', class: 'main-action' }, t.send), btn(t.cancel, () => close(), { class: 'quiet' })));
    };
    form.addEventListener('submit', e => {
      e.preventDefault();
      const text = d.text || '';
      const error = suggest && L.checkField(d.what, text);
      const r = error ? null : L.submit(store, suggest ? { kind: 'suggestion', listingId: l.id, changes: { [d.what]: text } } : { kind: 'report', listingId: l.id, reason: d.what, note: text });
      if (error) { draw(error); $(id + '-text').focus(); return; }
      if (r.nothing) { say(t.nothing); form.querySelector('.nothing')?.remove(); form.prepend(h('p', { class: 'error nothing' }, t.nothing)); return; }
      close(doneNote(t.thanks, t.thanksDemo));
    });
    draw();
    return form;
  }

  /* ---------- staff and providers ---------- */

  const TABS = { provider: ['mine', 'contacts'], coalition: ['contacts'], staff: ['queue', 'accounts', 'contacts', 'import', 'log'] };

  // The file with direct contacts is only asked for here. In the real system the server would send one contact at a time.
  function signIn(as) {
    const s = document.createElement('script');
    s.src = 'protected.js';
    s.onload = () => {
      s.remove();
      role = as; tab = TABS[as][0]; notice = '';
      L.record(store, role, 'signedIn', as === 'provider' ? OWN : '');
      render(); $('staff-h').focus();
    };
    s.onerror = () => { s.remove(); setNotice(t.loadFail); };
    document.head.append(s);
  }

  function signOut() {
    L.record(store, role, 'signedOut', role === 'provider' ? OWN : '');
    role = tab = null; open = new Set(); findContact = ''; editDraft = null; csvText = ''; csvResult = null;
    delete globalThis.CONTACTS;
    setNotice(t.signedOut);
  }

  function setNotice(text) { notice = text; render(); $('notice')?.focus(); scrollTo({ top: 0 }); }

  function staffView() {
    const note = notice && h('p', { class: 'note', id: 'notice', tabindex: '-1' }, notice);
    if (!role) return [h('div', { class: 'wrap narrow' }, note, h('h1', { id: 'staff-h', tabindex: '-1' }, t.signTitle), h('p', { class: 'lead' }, t.signIntro),
      h('ul', { class: 'sign' }, ['provider', 'coalition', 'staff'].map(r => h('li', null, btn(t.signAs[r], () => signIn(r), { id: 'sign-' + r, class: 'main-action', 'aria-describedby': 'what-' + r }), h('p', { id: 'what-' + r }, t.signWhat[r])))),
      askForm())];
    const badge = { queue: store.queue.filter(x => x.status === 'waiting').length, accounts: store.requests.length };
    return [h('div', { class: 'wrap' },
      h('div', { class: 'signed' }, h('p', null, t.signedIn(t.roles[role])), btn(t.signOut, signOut, { id: 'sign-out', class: 'quiet' })),
      TABS[role].length > 1 && h('nav', { class: 'tabs', 'aria-label': t.sections }, TABS[role].map(k =>
        btn(t.tabs[k] + (badge[k] === undefined ? '' : ` (${badge[k]})`), () => { tab = k; notice = ''; open = new Set(); render(); }, { id: 'tab-' + k, 'aria-current': tab === k ? 'page' : null }))),
      note, h('h1', { id: 'staff-h', tabindex: '-1' }, t.tabs[tab]), ...{ mine, contacts, queue, accounts, import: importer, log }[tab]())];
  }

  function askForm() {
    const d = askDraft ||= { org: '', role: 'provider', email: '', errors: {} };
    const bind = (el, k) => { el.value = d[k]; el.addEventListener('input', () => { d[k] = el.value; }); return el; };
    return h('section', { class: 'ask', 'aria-labelledby': 'ask-h' }, h('h2', { id: 'ask-h' }, t.askTitle), h('p', null, t.askIntro),
      h('form', { novalidate: true, onsubmit: e => {
        e.preventDefault();
        const r = L.requestAccount(store, d);
        if (r.errors) { d.errors = r.errors; render(); $('ask-' + Object.keys(r.errors)[0]).focus(); return; }
        askDraft = null; setNotice(t.askThanks);
      } },
      field('ask-org', t.org, bind(h('input', { maxlength: 100, autocomplete: 'off' }), 'org'), { error: d.errors.org }),
      field('ask-role', t.role, bind(h('select', null, options(['provider', 'coalition'].map(r => [r, t.roles[r]]), d.role)), 'role')),
      field('ask-email', t.email, bind(h('input', { type: 'email', maxlength: 100, autocomplete: 'off' }), 'email'), { error: d.errors.email }),
      h('button', { type: 'submit', class: 'main-action' }, t.askSend)));
  }

  function mine() {
    const l = byId(OWN), d = editDraft ||= { v: structuredClone(Object.fromEntries(['phone', 'address', 'descEn', 'descFr', 'services', 'langs', 'pops'].map(k => [k, l[k]]))), errors: {} };
    const input = (k, el) => { el.value = d.v[k]; el.addEventListener('input', () => { d.v[k] = el.value; }); return field('edit-' + k, t.fields[k], el, { error: d.errors[k] }); };
    const area = lang => h('textarea', { rows: 4, maxlength: 500, lang });
    const group = (k, keys) => checks('edit-' + k, t.fields[k], k, keys, d.v[k], (x, on) => { d.v[k] = keys.filter(y => y === x ? on : d.v[k].includes(y)); }, d.errors[k]);
    const sent = store.queue.filter(x => x.kind === 'edit').reverse();
    return [h('p', { class: 'lead' }, t.mineIntro(nameOf(l))), h('div', { class: 'two' },
      h('form', { class: 'box', novalidate: true, 'aria-label': t.tabs.mine, onsubmit: e => {
        e.preventDefault();
        const r = L.submit(store, { kind: 'edit', role, own: OWN, listingId: OWN, changes: d.v });
        d.errors = r.errors || {};
        if (r.item) editDraft = null;
        setNotice(r.errors ? t.fixErrors : r.nothing ? t.nothing : t.editSent);
      } }, input('phone', h('input', { type: 'tel', maxlength: 20, autocomplete: 'off' })), input('address', h('input', { maxlength: 200, autocomplete: 'off' })),
      input('descEn', area('en')), input('descFr', area('fr')),
      group('services', L.SERVICES), group('langs', L.LANGS), group('pops', L.POPS), h('button', { type: 'submit', class: 'main-action' }, t.sendEdit)),
      h('section', { 'aria-labelledby': 'sent-h' }, h('h2', { id: 'sent-h' }, t.myChanges),
        sent.length ? h('ul', { class: 'plain' }, sent.map(x => h('li', null, h('p', null, h('strong', null, t.status[x.status]), ` ${when(x.at)}`), h('p', null, Object.keys(x.after).map(k => t.fields[k]).join(', '))))) : h('p', null, t.noChanges)))];
  }

  function contacts() {
    const list = h('ul', { class: 'plain contacts' });
    const draw = () => {
      const found = L.filterListings(store.listings, { ...L.emptyFilters(), q: findContact }, LABELS);
      list.replaceChildren(...(found.length ? found.map(l => {
        const li = h('li', null, h('div', null, h('h2', { class: 'as-h3' }, nameOf(l)), h('p', { class: 'hint' }, `${t.countyName(t.counties[l.county])}. ${join(l.services, 'services')}`)));
        const fill = c => h('dl', { tabindex: '-1' }, (c ? [[t.desk, t.desks[c.desk]], [t.directPhone, c.phone], [t.directEmail, c.email], ...(c.address ? [[t.privateAddress, c.address]] : [])] : [[t.tabs.contacts, t.noContact]])
          .map(([a, b]) => h('div', null, h('dt', null, a), h('dd', null, b))));
        if (open.has(l.id)) li.append(fill(globalThis.CONTACTS[l.id]));
        else li.append(btn(t.showContact, e => {
          const dl = fill(L.viewContact(store, globalThis.CONTACTS, role, l.id));
          open.add(l.id); e.target.replaceWith(dl); dl.focus();
        }, { class: 'quiet', 'aria-label': `${t.showContact}, ${t.of(nameOf(l))}` }));
        return li;
      }) : [h('li', null, h('p', null, t.noContactMatch))]));
    };
    const find = h('input', { type: 'search', maxlength: 100, autocomplete: 'off', value: findContact, oninput: e => { findContact = e.target.value; draw(); } });
    draw();
    return [h('p', { class: 'lead' }, t.contactsIntro), field('find', t.findContact, find), list];
  }

  function queue() {
    const items = store.queue.filter(x => x.status === 'waiting');
    const act = (x, ok) => { L.decide(store, role, x.id, ok); const n = nameOf(byId(x.listingId)); setNotice(x.kind === 'report' ? t.didReport(n) : ok ? t.didApprove(n) : t.didRefuse(n)); };
    return [h('p', { class: 'lead' }, t.queueIntro), items.length ? h('ul', { class: 'plain queue' }, items.map(x => {
      const l = byId(x.listingId), keys = Object.keys(x.after), stale = L.staleFields(store, x), of = t.of(nameOf(l)), report = x.kind === 'report';
      const cell = (k, v) => h('span', { lang: k === 'descEn' ? 'en' : k === 'descFr' ? 'fr' : null }, show(k, v));
      const action = (text, ok, cls) => btn(text, () => act(x, ok), { class: cls, 'aria-label': `${text}, ${of}` });
      return h('li', null, h('h2', null, nameOf(l)), h('p', { class: 'hint' }, `${t.kinds[x.kind]}, ${when(x.at)}`),
        report ? h('dl', null, h('div', null, h('dt', null, t.problem), h('dd', null, t.reasons[x.reason])), x.note && h('div', null, h('dt', null, t.note), h('dd', null, x.note)))
          : h('table', { class: 'diff' }, h('thead', null, h('tr', null, [t.field, t.now, t.then].map(c => h('th', { scope: 'col' }, c)))),
            h('tbody', null, keys.map(k => h('tr', null, h('th', { scope: 'row' }, t.fields[k]), h('td', { 'data-label': t.now }, cell(k, l[k])), h('td', { class: 'after', 'data-label': t.then }, cell(k, x.after[k])))))),
        stale.length > 0 && h('p', { class: 'warn' }, t.stale(stale.map(k => t.fields[k]).join(', '))),
        keys.includes('descEn') && !keys.includes('descFr') && h('p', { class: 'warn' }, t.checkFrench),
        keys.includes('descFr') && !keys.includes('descEn') && h('p', { class: 'warn' }, t.checkEnglish),
        h('div', { class: 'row' }, report ? [action(t.reportDone, true, 'main-action'), action(t.reportClose, false, 'quiet')] : [action(t.approve, true, 'main-action'), action(t.refuse, false, 'quiet')]));
    })) : h('p', { class: 'empty' }, t.queueEmpty)];
  }

  function accounts() {
    const act = (r, ok) => { L.decideAccount(store, role, r.id, ok); setNotice(ok ? t.didAccountOk(r.org) : t.didAccountNo(r.org)); };
    return [h('p', { class: 'lead' }, t.accountsIntro), store.requests.length ? h('ul', { class: 'plain queue' }, store.requests.map(r => h('li', null, h('h2', null, r.org),
      h('dl', null, [[t.role, t.roles[r.role]], [t.email, r.email], [t.logCols.at, when(r.at)]].map(([a, b]) => h('div', null, h('dt', null, a), h('dd', null, b)))),
      h('div', { class: 'row' }, btn(t.approve, () => act(r, true), { class: 'main-action', 'aria-label': `${t.approve}, ${t.of(r.org)}` }), btn(t.refuse, () => act(r, false), { class: 'quiet', 'aria-label': `${t.refuse}, ${t.of(r.org)}` })))))
      : h('p', { class: 'empty' }, t.accountsEmpty)];
  }

  const EXAMPLE = [L.COLUMNS.join(','),
    'Sample Community Clinic 7,Bristol,Medical care;Counseling,English;Portuguese,Adults;Families,508-555-0180,"12 Sample Street, Fall River","Family care, open late on Thursdays.","Soins pour toute la famille, ouvert tard le jeudi."',
    'Sample Legal Help Office 5,Nantucket,Legal help,English,Adults,508-555-0181,"3 Sample Street, Nantucket",Free legal advice once a month.,',
    'Sample Community Group 5,Sufolk,Community group,English;Swahili,Families,617-555-0182,"8 Sample Street, Boston",A weekly meeting for mothers.,',
    'Sample Community Clinic 1,Essex,Medical care,English,Adults,,"5 Sample Street, Salem",Health visits for women.,',
    'Sample Counseling Center 6,Norfolk,Counseling,English,Adults,617-555-0183,9 Sample Street, Dedham,Counseling by video.,'].join('\n');

  function importer() {
    const box = h('textarea', { rows: 9, spellcheck: 'false', wrap: 'off', class: 'code' });
    box.value = csvText;
    box.addEventListener('input', () => { csvText = box.value; if (csvResult) { csvResult = null; $('csv-result').replaceChildren(); } });
    const r = csvResult;
    const lines = list => { const by = Map.groupBy(list, p => p.line); return h('ul', { class: 'plain lines' }, [...by].sort((a, b) => a[0] - b[0]).map(([n, ps]) => h('li', null, h('strong', null, t.line(n)), h('div', null, ps.map(p => h('p', null, t.csv[p.code](p.value))))))); };
    return [h('p', { class: 'lead' }, t.importIntro),
      h('p', null, t.importHelp, ' ', h('code', null, L.COLUMNS.join(', ')), '. ', t.importHelp2),
      field('csv', t.importBox, box),
      h('div', { class: 'row' },
        btn(t.importCheck, () => { csvResult = L.checkCsv(csvText, store.listings, LABELS); render(); $('csv-h').focus(); }, { id: 'csv-check', class: 'main-action' }),
        btn(t.importExample, () => { csvText = EXAMPLE; csvResult = null; render(); $('csv').focus(); }, { id: 'csv-example', class: 'quiet' })),
      h('section', { id: 'csv-result' }, r && [h('h2', { id: 'csv-h', tabindex: '-1' }, t.importResult(r.good.length, r.lines)),
        r.problems.length > 0 && [h('h3', null, t.importProblems), r.good.length > 0 && h('p', null, t.importSkip), lines(r.problems)],
        r.good.length > 0 && [h('h3', null, t.importReady), h('ul', { class: 'plain lines' }, r.good.map(g => h('li', null, h('strong', null, t.line(g.line)), h('div', null, h('p', null, g.nameEn))))) ],
        r.notes.length > 0 && [h('h3', null, t.importNotes), lines(r.notes)],
        r.good.length > 0 && btn(t.importAdd(r.good.length), () => {
          // Checked again at this moment, in case the directory changed since the first check.
          const good = L.checkCsv(csvText, store.listings, LABELS).good;
          L.importListings(store, role, good);
          csvText = ''; csvResult = null; setNotice(t.didImport(good.length));
        }, { id: 'csv-add', class: 'main-action' })])];
  }

  function log() {
    const c = t.logCols;
    const what = x => t.actions[x.action] + (x.fields?.length ? ` (${x.fields.map(k => t.fields[k]).join(', ')})` : '');
    return [h('p', { class: 'lead' }, t.logIntro), h('table', { class: 'log' },
      h('thead', null, h('tr', null, Object.values(c).map(x => h('th', { scope: 'col' }, x)))),
      h('tbody', null, store.log.map(x => h('tr', null, h('td', { 'data-label': c.at }, when(x.at)), h('td', { 'data-label': c.who }, t.roles[x.who] + (x.who === 'provider' ? `, ${nameOf(byId(OWN))}` : '')), h('td', { 'data-label': c.what }, what(x)),
        h('td', { 'data-label': c.where }, x.target ? nameOf(byId(x.target)) : x.action === 'imported' ? t.listings(+x.text) : x.text || '')))))];
  }

  /* ---------- quick exit ---------- */

  function quickExit() {
    clearTimeout(linkTimer);
    document.body.replaceChildren();       // blank at once, even on a slow line
    location.replace(EXIT_TO);             // takes the place of this page in the back button
  }
  $('exit').addEventListener('click', quickExit);
  let lastEsc = -Infinity;   // not 0: one press just after the page opens must not count as two
  addEventListener('keydown', e => {
    if (e.key !== 'Escape' || e.repeat) return;
    if (e.timeStamp - lastEsc < 1500) quickExit();
    lastEsc = e.timeStamp;
  }, true);

  // A normal # link would add a step to the back button, so the skip link moves the focus by hand.
  $('skip').addEventListener('click', e => { e.preventDefault(); $('main').focus(); $('main').scrollIntoView(); });
  addEventListener('hashchange', () => { Object.assign(ui, L.decodeState(location.hash)); render(); });

  render();
})();
