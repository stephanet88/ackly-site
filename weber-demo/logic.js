'use strict';
/* Filter, summary and ranking rules. No page code here, so the tests can run it in Node. */
const TOPICS = {
  all: ['Everything', 'any measurement'], temp: ['Temperature', 'water temperature'], nutr: ['Phosphorus and nitrogen', 'phosphorus or nitrogen'],
  metal: ['Metals', 'metals'], ecoli: ['E. coli', 'E. coli'], flow: ['Flow', 'flow']
};
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
/* American dates. A January 1 is how some surveys file "sometime that year", so only the year is shown. */
const day = d => { const [y, m, n] = d.split('-').map(Number); return n === 1 && m === 1 ? String(y) : `${MONTHS[m - 1]} ${n}, ${y}`; };
const on = d => (d.endsWith('-01-01') ? 'in ' : 'on ') + day(d);
const daysBetween = (a, b) => (Date.parse(b) - Date.parse(a)) / 864e5;
/* Whole years, by the calendar. */
function yearsSince(d, read) { const [a, b, c] = d.split('-').map(Number), [x, y, z] = read.split('-').map(Number); return x - a - (y < b || (y === b && z < c) ? 1 : 0); }
function ago(d, read) { const n = yearsSince(d, read); return n < 1 ? 'less than a year ago' : n === 1 ? '1 year ago' : `${n} years ago`; }
const plural = (n, one) => `${n.toLocaleString('en-US')} ${n === 1 ? one : one + 's'}`;
/* Shade 0 to 4 by age, 5 when nothing counts for the chosen filters. */
const AGES = ['Under 2 years', '2 to 5 years', '5 to 10 years', '10 to 20 years', 'Over 20 years'];
const shade = (d, read) => { const n = yearsSince(d, read); return n < 2 ? 0 : n < 5 ? 1 : n < 10 ? 2 : n < 20 ? 3 : 4; };
const GROUPS = ['usgs', 'state', 'fed', 'local'];

/* What one site adds for the chosen question and groups. `on` says whether it has something since the chosen year. */
function pick(site, f, orgs) {
  if (!f.who.includes(orgs[site.o][1])) return null;
  const d = site.d[f.topic], r = site.r && site.r[f.topic];
  if (!d && !r) return null;
  const years = d ? Object.entries(d[2]).filter(([y]) => +y >= f.since) : [];
  const last = [d && d[1], r && r[1]].filter(Boolean).sort().pop();
  return { site, first: d && d[0], lastSample: d && d[1], rec: r, last, years, days: years.reduce((n, [, c]) => n + c, 0), on: +last.slice(0, 4) >= f.since };
}
/* {unit id: summary}. A site near a border sits in the list of both neighbors. */
function summarize(units, sites, orgs, f, read) {
  const out = {};
  for (const u of units) out[u.id] = { unit: u, inside: '', sites: [], days: 0, years: {}, last: '', first: '', lastSample: '', live: false, recFrom: '', recTo: '', runs: [] };
  for (const s of sites) {
    const p = pick(s, f, orgs); if (!p) continue;
    for (const h of s.h) {
      const o = out[h];
      if (p.last > o.last) o.last = p.last;
      if (h === s.h[0] && p.last > o.inside) o.inside = p.last;
      if (p.lastSample && p.lastSample > o.lastSample) o.lastSample = p.lastSample;
      if (p.first && (!o.first || p.first < o.first)) o.first = p.first;
      if (!p.on) continue;
      o.sites.push(p); o.days += p.days;
      for (const [y, c] of p.years) o.years[y] = (o.years[y] || 0) + c;
      if (p.rec && +p.rec[1].slice(0, 4) >= f.since) {
        o.runs.push(...(p.rec[2] || []).filter(r => r[1] >= f.since).map(r => [Math.max(r[0], f.since), r[1]]));
        if (!o.recFrom || p.rec[0] < o.recFrom) o.recFrom = p.rec[0];
        if (p.rec[1] > o.recTo) o.recTo = p.rec[1];
        if (daysBetween(p.rec[1], read) <= 45) o.live = true;
      }
    }
  }
  for (const o of Object.values(out)) {
    o.sites.sort((a, b) => b.last.localeCompare(a.last) || b.days - a.days);
    o.counts = !!o.last && +o.last.slice(0, 4) >= f.since;
    o.shade = o.counts ? shade(o.last, read) : 5;
  }
  return out;
}
/* Longest silence first: never recorded, then oldest. Same date: larger area first. */
const rank = sum => Object.values(sum).sort((a, b) => a.last.localeCompare(b.last) || b.unit.km - a.unit.km);
/* Every question with every group, used to say what else is known. */
function allTopics(units, sites, orgs, read) {
  const o = {}; for (const t in TOPICS) o[t] = summarize(units, sites, orgs, { topic: t, who: GROUPS, since: 0 }, read); return o;
}
const list = a => a.length < 3 ? a.join(' or ') : a.slice(0, -1).join(', ') + ' or ' + a[a.length - 1];
function headline(s, f, read) {
  if (!s.last) return f.who.length < GROUPS.length ? 'No public record from these groups' : 'No public record';
  if (s.live) return 'An instrument records here now';
  return `Last ${s.last > s.lastSample ? 'recorded' : 'sampled'} ${ago(s.last, read)}`;
}
/* Says so when the newest record comes from a border site and the sites inside are at least a year older. */
function border(s, read) {
  if (!s.last || s.inside === s.last || (s.inside && daysBetween(s.inside, s.last) < 365)) return '';
  return s.inside ? ` That newest record is from a site on the border. Inside, the last is from ${day(s.inside)}.` : ' That record is from a site on the border. Inside, there is none.';
}
/* What is missing, in a few sentences. */
const missing = (s, f, all, read) => gap(s, f, all, read) + border(s, read);
function gap(s, f, all, read) {
  const id = s.unit.id, any = all.all[id], full = all[f.topic][id], t = TOPICS[f.topic][1];
  if (!any.last) return 'No public sample of any kind from a stream, lake, canal or wetland here.';
  if (full.last !== s.last) return `Another group was here ${s.last ? 'more recently, ' : ''}${on(full.last)}.`;
  if (f.topic === 'all') {
    const never = Object.keys(TOPICS).filter(k => k !== 'all' && !all[k][id].last).map(k => TOPICS[k][1]);
    return never.length ? `No public record of ${list(never)}.` : 'Each question on this page has at least one public record here.';
  }
  if (!s.last) return `Nobody has published ${t} here. The newest record of any kind is from ${day(any.last)}.`;
  if (s.live) return 'The record is current.';
  return `${t[0].toUpperCase() + t.slice(1)} last seen ${on(s.last)}. ` + (any.last > s.last ? `Other things were measured as late as ${day(any.last)}.` : 'Nothing newer of any kind.');
}
const sqmi = km => Math.round(km * 0.386102);
const cell = v => { v = String(v); if (/^[=+\-@\t\r]/.test(v)) v = "'" + v; return /[",\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v; };
function toCSV(rows, f, all, read) {
  const head = ['rank', 'subwatershed_code', 'subwatershed', 'area_square_miles', 'question', 'groups', 'counting_since', 'last_record', 'whole_years_since', 'sampling_days', 'sites', 'what_is_missing', 'data_read_on'];
  const body = rows.map((s, i) => [i + 1, s.unit.id, s.unit.n, sqmi(s.unit.km), TOPICS[f.topic][0], f.who.join(' '), f.since || 'all years', s.last || 'none', s.last ? yearsSince(s.last, read) : '', s.days, s.sites.length, missing(s, f, all, read), read]);
  return '\ufeff' + [head, ...body].map(r => r.map(cell).join(',')).join('\r\n') + '\r\n';
}
if (typeof module !== 'undefined') module.exports = { TOPICS, AGES, GROUPS, day, on, yearsSince, ago, shade, pick, summarize, rank, allTopics, headline, missing, toCSV, plural, sqmi };
