// Run: node tests/usgs.test.mjs
// The USGS WaterServices link converter on /usgs-waterservices/: 50+ real link
// shapes, links taken from public GitHub files, broken input, HTML safety, the
// live test button against a fake response, and the page copy.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

const root = new URL("../", import.meta.url);
const page = readFileSync(new URL("usgs-waterservices/index.html", root), "utf8");
const script = readFileSync(new URL("usgs-waterservices/usgs.js", root), "utf8");
assert.match(page, /<script src="usgs\.js" defer><\/script>/, "page loads the one plain js file");

function makeNode(doc, tag) {
  return {
    tagName: String(tag).toUpperCase(),
    children: [],
    attrs: {},
    listeners: {},
    className: "",
    _text: "",
    disabled: false,
    get firstChild() { return this.children[0] || null; },
    get textContent() {
      return this.children.length ? this.children.map((c) => c.textContent).join("") : this._text;
    },
    set textContent(v) { this.children = []; this._text = String(v); },
    set innerHTML(_) { throw new Error("innerHTML must never be used"); },
    set outerHTML(_) { throw new Error("outerHTML must never be used"); },
    setAttribute(k, v) { this.attrs[k] = String(v); if (k === "class") this.className = String(v); },
    getAttribute(k) { return this.attrs[k] ?? null; },
    addEventListener(type, fn) { (this.listeners[type] ||= []).push(fn); },
    appendChild(child) {
      if (child && child.isFragment) { for (const c of child.children) this.children.push(c); child.children = []; }
      else { child.parent = this; this.children.push(child); }
      return child;
    },
    removeChild(child) { const i = this.children.indexOf(child); if (i >= 0) this.children.splice(i, 1); return child; },
    select() {},
  };
}

function makeDocument() {
  const created = [];
  const doc = {
    created,
    getElementById() { return null; },
    querySelectorAll() { return []; },
    createElement(tag) { const n = makeNode(doc, tag); created.push(n); return n; },
    createTextNode(t) { return { textContent: String(t), children: [], isText: true }; },
    createDocumentFragment() { const f = { isFragment: true, children: [], appendChild(c) { this.children.push(c); return c; } }; return f; },
  };
  return doc;
}

const document = makeDocument();
const window = {};
const ctx = vm.createContext({ window, document, navigator: {}, console, JSON, Map, Set, RegExp, Array, Object, String, Math, Date, URL, URLSearchParams, performance, Promise });
vm.runInContext(script, ctx);
const conv = window.usgsConverter;
assert.ok(conv && conv.convertLink && conv.convertText && conv.renderResults && conv.summarizeResponse, "converter functions exposed");

const NOW = "2026-12-23T12:00:00Z";
const API = "https://api.waterdata.usgs.gov/ogcapi/v1/collections/";
const c = (url, opts = {}) => conv.convertLink(url, { now: NOW, ...opts });
const primary = (r) => (r.links && r.links[0] ? r.links[0].url : null);
const has = (r, words) => { for (const w of words) assert.ok(r.sentence.includes(w), `sentence missing "${w}": ${r.sentence}`); };

function check(url, status, link, sentence) {
  const r = c(url);
  assert.equal(r.status, status, `${url} status: ${r.sentence}`);
  assert.equal(primary(r), link, `${url} new link`);
  if (sentence) has(r, sentence);
  return r;
}

// 1-8. WaterServices /nwis/iv: latest, period, dates, formats, old host, HTML &amp;
check("https://waterservices.usgs.gov/nwis/iv/?format=json&sites=01646500&parameterCd=00060", "mapped",
  API + "latest-continuous/items?f=json&monitoring_location_id=USGS-01646500&parameter_code=00060&limit=50000",
  ["USGS-", "value as text", "limit and next", "UTC"]);
check("https://waterservices.usgs.gov/nwis/iv/?format=json&sites=01646500&parameterCd=00060&period=P1D", "mapped",
  API + "continuous/items?f=json&monitoring_location_id=USGS-01646500&parameter_code=00060&time=P1D&limit=50000",
  ["period=P1D becomes time=P1D, so it still counts back from now", "three years"]);
// live 1 Jan 2027: the old link gave 575 rows, both days whole, in local time. Bare dates on the new one stop at 00:00 UTC of the last day
check("https://waterservices.usgs.gov/nwis/iv/?format=rdb&sites=01646500&parameterCd=00060&startDT=2026-12-20&endDT=2026-12-21", "partial",
  API + "continuous/items?f=csv&monitoring_location_id=USGS-01646500&parameter_code=00060&datetime=2026-12-20T00:00:00Z/2026-12-21T23:59:59Z&limit=50000",
  ["no RDB", "CSV", "local time at the site", "shift the hours"]);
check("https://waterservices.usgs.gov/nwis/iv/?format=json&sites=01646500,01638500&parameterCd=00060,00065&startDT=2026-12-22T00:00:00-05:00&endDT=2026-12-22T02:00:00-05:00", "mapped",
  API + "continuous/items?f=json&monitoring_location_id=USGS-01646500,USGS-01638500&parameter_code=00060,00065&datetime=2026-12-22T05:00:00Z/2026-12-22T07:00:00Z&limit=50000",
  ["one parameter or several comma-separated", "UTC"]);
check("http://nwis.waterservices.usgs.gov/nwis/iv/?format=json&amp;sites=USGS:01646500&amp;parameterCd=00060", "mapped",
  API + "latest-continuous/items?f=json&monitoring_location_id=USGS-01646500&parameter_code=00060&limit=50000");
check("https://waterservices.usgs.gov/nwis/iv/?format=json&sites=01646500&parameterCd=00060&stateCd=NY&siteStatus=active", "partial",
  API + "latest-continuous/items?f=json&monitoring_location_id=USGS-01646500&parameter_code=00060&limit=50000",
  ["stateCd", "siteStatus=active", "no direct replacement"]);
check("https://waterservices.usgs.gov/nwis/iv/?format=json&sites=01646500&parameterCd=00060&siteStatus=all", "mapped",
  API + "latest-continuous/items?f=json&monitoring_location_id=USGS-01646500&parameter_code=00060&limit=50000");
check("https://waterservices.usgs.gov/nwis/iv/?format=json&sites=01646500&parameterCd=00060&modifiedSince=P7D&agencyCd=USGS", "mapped",
  API + "latest-continuous/items?f=json&monitoring_location_id=USGS-01646500&parameter_code=00060&last_modified=P7D&agency_code=USGS&limit=50000");
check("https://waterservices.usgs.gov/nwis/iv/?format=json&sites=01646500&parameterCd=00060&startDT=2026-12-22T10:00&endDT=2026-12-22T11:00", "partial",
  API + "continuous/items?f=json&monitoring_location_id=USGS-01646500&parameter_code=00060&datetime=2026-12-22T10:00:00Z/2026-12-22T11:00:00Z&limit=50000",
  ["local time at the site", "shift the hours"]);
check("https://waterservices.usgs.gov/nwis/iv/?format=json&sites=01646500&parameterCd=00060&agencyCd=MB&period=P2W", "mapped",
  API + "continuous/items?f=json&monitoring_location_id=MB-01646500&parameter_code=00060&time=P14D&agency_code=MB&limit=50000", ["adds MB- in front"]);
check("https://waterservices.usgs.gov/nwis/iv/?format=waterml,2.0&sites=01646500&parameterCd=00060", "partial",
  API + "latest-continuous/items?f=json&monitoring_location_id=USGS-01646500&parameter_code=00060&limit=50000",
  ["WaterML has no direct replacement", "JSON"]);
check("https://waterservices.usgs.gov/nwis/iv/sites=01646500&parameterCd=00060&format=json", "mapped",
  API + "latest-continuous/items?f=json&monitoring_location_id=USGS-01646500&parameter_code=00060&limit=50000");

// 9-20. WaterServices /nwis/dv, including links found in public GitHub files
check("https://waterservices.usgs.gov/nwis/dv/?format=json&sites=01646500&parameterCd=00060&statCd=00003", "mapped",
  API + "latest-daily/items?f=json&monitoring_location_id=USGS-01646500&parameter_code=00060&statistic_id=00003&limit=50000",
  ["statistic_id", "value as text"]);
// Public GitHub: Smith-synapsis-ai/lab-p013-usgs-waterservices-2027/data/errors-run.json
check("https://waterservices.usgs.gov/nwis/dv/?site=05427718&format=waterml%2C1.1&ParameterCd=00060&StatCd=00003&startDT=2025-01-01&endDT=2025-01-02", "partial",
  API + "daily/items?f=json&monitoring_location_id=USGS-05427718&parameter_code=00060&statistic_id=00003&datetime=2025-01-01/2025-01-02&limit=50000",
  ["WaterML has no direct replacement", "statistic_id"]);
// Public GitHub: same file, JSON link
check("https://waterservices.usgs.gov/nwis/dv?format=json&parameterCd=00060&startDT=2025-01-01&endDT=2025-01-02&sites=05427718", "mapped",
  API + "daily/items?f=json&monitoring_location_id=USGS-05427718&parameter_code=00060&datetime=2025-01-01/2025-01-02&limit=50000");
// Public GitHub: Smith-synapsis-ai/lab-p013-usgs-waterservices-2027/data/packages/cran-waterml.json
check("http://waterservices.usgs.gov/nwis/dv/?format=waterml,1.1&sites=10163000&parameterCd=00060", "partial",
  API + "latest-daily/items?f=json&monitoring_location_id=USGS-10163000&parameter_code=00060&limit=50000");
check("https://waterservices.usgs.gov/nwis/dv/?format=json&sites=01646500&parameterCd=00060&statCd=00003&period=P7D", "mapped",
  API + "daily/items?f=json&monitoring_location_id=USGS-01646500&parameter_code=00060&statistic_id=00003&time=P7D&limit=50000",
  ["period=P7D becomes time=P7D, so it still counts back from now"]);
check("https://waterservices.usgs.gov/nwis/dv/?format=rdb&sites=01646500&parameterCd=00060&statCd=00001,00003&startDT=2026-12-01&endDT=2026-12-02", "mapped",
  API + "daily/items?f=csv&monitoring_location_id=USGS-01646500&parameter_code=00060&statistic_id=00001,00003&datetime=2026-12-01/2026-12-02&limit=50000",
  ["no RDB", "CSV"]);
check("https://waterservices.usgs.gov/nwis/dv/?format=json&sites=01646500&parameterCd=00060&statCd=all", "mapped",
  API + "latest-daily/items?f=json&monitoring_location_id=USGS-01646500&parameter_code=00060&limit=50000");
check("https://waterservices.usgs.gov/nwis/dv/?format=json&sites=01646500&parameterCd=00060&statCd=00003&startDT=2020-01-01&endDT=2026-12-23", "mapped",
  API + "daily/items?f=json&monitoring_location_id=USGS-01646500&parameter_code=00060&statistic_id=00003&datetime=2020-01-01/2026-12-23&limit=50000");

check("https://waterservices.usgs.gov/nwis/dv/?format=json&bBox=-77.3,38.9,-77.0,39.1&parameterCd=00060", "none", null, ["monitoring-locations first", "also takes bbox"]);

// 21-27. WaterServices /nwis/site
check("https://waterservices.usgs.gov/nwis/site/?format=rdb&sites=01646500", "mapped",
  API + "monitoring-locations/items?f=csv&id=USGS-01646500&limit=50000",
  ["site fields", "no RDB", "limit and next"]);
check("https://waterservices.usgs.gov/nwis/site/?format=rdb&sites=01646500&seriesCatalogOutput=true", "partial",
  API + "time-series-metadata/items?f=csv&monitoring_location_id=USGS-01646500&limit=50000",
  ["water quality period of record", "no direct replacement", "no RDB"]);
// Public GitHub: Smith-synapsis-ai/lab-p013-usgs-waterservices-2027/data/packages/cran-waterdata.json
check("https://waterservices.usgs.gov/nwis/site?format=mapper&sites=01646500", "partial",
  API + "monitoring-locations/items?f=json&id=USGS-01646500&limit=50000",
  ["mapper XML has no direct replacement", "JSON"]);
check("https://waterservices.usgs.gov/nwis/site/?format=json&sites=01646500,01638500", "mapped",
  API + "monitoring-locations/items?f=json&id=USGS-01646500,USGS-01638500&limit=50000");
// Public GitHub: Smith-synapsis-ai/lab-p013-usgs-waterservices-2027/data/packages/cran-hydrogeofetch.json
check("https://waterservices.usgs.gov/nwis/site/?format=mapper&bBox=-83,36.5,-81,38.5", "none", null,
  ["no direct replacement", "query monitoring-locations first"]);
check("https://waterservices.usgs.gov/nwis/site/?format=rdb&sites=", "none", null, ["no direct replacement"]);
check("https://waterservices.usgs.gov/nwis/site/?format=json&sites=01646500&siteStatus=active", "partial",
  API + "monitoring-locations/items?f=json&id=USGS-01646500&limit=50000",
  ["siteStatus=active", "no direct replacement"]);

// 28-29. /nwis/stat
{
  const r = check("https://waterservices.usgs.gov/nwis/stat/?format=rdb&sites=01646500&parameterCd=00060", "none", null,
    ["no direct replacement", "statistics API"]);
  assert.equal(r.extraLinks[0].url, "https://api.waterdata.usgs.gov/statistics/v0/docs");
}

// 30-33. /nwis/gwlevels
check("https://waterservices.usgs.gov/nwis/gwlevels/?format=json&sites=375907091432201", "partial",
  API + "field-measurements/items?f=json&monitoring_location_id=USGS-375907091432201&limit=50000",
  ["one row per field measurement", "add dates", "streamflow and gage height"]);
check("https://waterservices.usgs.gov/nwis/gwlevels/?format=json&sites=375907091432201&parameterCd=72019", "mapped",
  API + "field-measurements/items?f=json&monitoring_location_id=USGS-375907091432201&parameter_code=72019&limit=50000");
check("https://waterservices.usgs.gov/nwis/gwlevels/?format=json&sites=375907091432201&startDT=2020-01-01&endDT=2020-12-31", "partial",
  API + "field-measurements/items?f=json&monitoring_location_id=USGS-375907091432201&datetime=2020-01-01/2020-12-31&limit=50000");
check("https://waterservices.usgs.gov/nwis/gwlevels/?format=json&sites=375907091432201&period=P30D", "partial",
  API + "field-measurements/items?f=json&monitoring_location_id=USGS-375907091432201&time=P30D&limit=50000",
  ["period=P30D becomes time=P30D"]);
check("https://waterservices.usgs.gov/nwis/gwlevels/?format=json&parameterCd=72019", "none", null, ["no direct replacement"]);

// 34-40. NWISWeb /measurements and peaks
// Public GitHub template with a real site: Smith-synapsis-ai/lab-p013-usgs-waterservices-2027/data/packages/pypi-usgs-mbe.json
check("https://waterdata.usgs.gov/nwis/measurements?site_no=01646500&agency_cd=USGS&format=rdb_expanded", "mapped",
  API + "field-measurements/items?f=csv&monitoring_location_id=USGS-01646500&limit=50000",
  ["channel-measurements", "no RDB", "value as text"]);
check("https://waterdata.usgs.gov/measurements/?site_no=01646500", "mapped",
  API + "field-measurements/items?f=json&monitoring_location_id=USGS-01646500&limit=50000");
check("https://waterdata.usgs.gov/nwis/measurements?site_no=123&agency_cd=USCE&format=rdb", "mapped",
  API + "field-measurements/items?f=csv&monitoring_location_id=USCE-123&limit=50000");
// Public GitHub template with a real site: Smith-synapsis-ai/lab-p013-usgs-waterservices-2027/data/packages/cran-mgbt.json
check("https://nwis.waterdata.usgs.gov/nwis/peak?site_no=01018500&agency_cd=USGS&format=rdb", "mapped",
  API + "peaks/items?f=csv&monitoring_location_id=USGS-01018500&limit=50000",
  ["one row per peak parameter", "qualifier codes become words", "no RDB"]);
check("http://nwis.waterdata.usgs.gov/usa/nwis/peak/?site_no=01018500", "mapped",
  API + "peaks/items?f=json&monitoring_location_id=USGS-01018500&limit=50000");
check("https://waterdata.usgs.gov/nwis/peak?site_no=01018500&agency_cd=USGS&format=rdb", "mapped",
  API + "peaks/items?f=csv&monitoring_location_id=USGS-01018500&limit=50000");
check("https://waterdata.usgs.gov/nwis/measurements?state_cd=ak", "none", null, ["no direct replacement"]);
check("https://waterdata.usgs.gov/nwis/peak/", "none", null, ["no direct replacement"]);

// 41-45. NWISWeb /nwis/uv and /nwis/dv
{
  const r = check("https://waterdata.usgs.gov/nwis/uv?site_no=01436000", "partial", "https://waterdata.usgs.gov/monitoring-location/USGS-01436000",
    ["monitoring location page", "latest-continuous", "USGS-"]);
  assert.equal(r.links[1].url, API + "latest-continuous/items?f=json&monitoring_location_id=USGS-01436000&limit=50000");
  assert.equal(r.tryUrl, r.links[1].url);
  assert.equal(r.tryable, true);
}
{
  const r = check("https://waterdata.usgs.gov/nwis/uv?cb_00060=on&cb_00065=on&site_no=01646500&begin_date=2026-12-20&end_date=2026-12-21&format=rdb", "partial",
    "https://waterdata.usgs.gov/monitoring-location/USGS-01646500",
    ["monitoring location page", "one parameter or several"]);
  assert.equal(r.links[1].url, API + "continuous/items?f=csv&monitoring_location_id=USGS-01646500&parameter_code=00060,00065&datetime=2026-12-20T00:00:00Z/2026-12-21T23:59:59Z&limit=50000");
}
check("https://waterdata.usgs.gov/nwis/dv?cb_00060=on&format=rdb&site_no=01646500&period=7", "partial",
  API + "daily/items?f=csv&monitoring_location_id=USGS-01646500&parameter_code=00060&time=P7D&limit=50000");
check("https://waterdata.usgs.gov/nwis/uv?site_no=01646500,01638500", "none", null, ["no direct replacement", "multi-site"]);
// Public GitHub template with a real site: Smith-synapsis-ai/lab-p013-usgs-waterservices-2027/data/packages/pypi-hydrodatasource.json
check("https://waterdata.usgs.gov/nwis/dv?cb_00060=on&format=rdb&site_no=01646500&begin_date=2026-12-01&end_date=2026-12-02", "partial",
  API + "daily/items?f=csv&monitoring_location_id=USGS-01646500&parameter_code=00060&datetime=2026-12-01/2026-12-02&limit=50000",
  ["old NWISWeb page is retired", "no RDB"]);
check("http://nwis.waterdata.usgs.gov/nwis/dv?cb_00060=on&cb_00065=on&site_no=01646500&format=rdb", "partial",
  API + "latest-daily/items?f=csv&monitoring_location_id=USGS-01646500&parameter_code=00060,00065&limit=50000");

// 46-49. inv / graph / templates from public GitHub files / broken input
check("https://waterdata.usgs.gov/nwis/inventory?site_no=08390500&agency_cd=USGS", "none", null, ["no direct replacement", "inventory"]);
check("https://waterdata.usgs.gov/nwisweb/graph?agency_cd=USGS&site_no=01646500&parm_cd=00060", "none", null, ["no direct replacement", "graph"]);
// Public GitHub: DOI-USGS/dataRetrieval/R/setAccess.R and vignettes/Status.Rmd base URLs
check("https://waterservices.usgs.gov/", "none", null, ["no direct replacement"]);
check("https://waterservices.usgs.gov/nwis/iv/?format=rdb&sites=", "none", null, ["no direct replacement"]);
check("not a link", "error", null, ["does not look like a link"]);
check("https://[bad", "error", null, ["could not be read"]);
check("https://example.com/nwis/iv", "error", null, ["not an old USGS"]);
check("https://waterservices.usgs.gov/nwis/iv/?format=json&sites=bad!site", "none", null, ["site value that could not be read"]);
check("https://waterservices.usgs.gov/nwis/iv/?format=json&sites=01646500&period=P1M", "partial",
  API + "latest-continuous/items?f=json&monitoring_location_id=USGS-01646500&limit=50000",
  ["period=P1M has no direct replacement"]);

// A link glued together from pieces: what we read is only its first part, so it is never "ready"
{
  const head = "https://waterservices.usgs.gov/nwis/iv/?format=json&sites=01646500";
  const whole = head + "&parameterCd=00060";
  const status = (code) => conv.convertText(code).map((r) => r.status).join();
  for (const code of [
    `const u = "${head}" +\n  "&parameterCd=00060";`, `$u = '${head}' . '&parameterCd=' . $code;`, `$u = '${head}'\n  . '&parameterCd=00060';`,
    `u = ("${head}"\n     "&parameterCd=00060")`, `u = ("${head}"\n     f"&parameterCd={code}")`, `url <- paste0("${head}", "&parameterCd=", code)`,
    `fetch("${whole}&period=" + period)`, `${head}&parame\nterCd=00060`,
  ]) assert.equal(status(code), "partial", code);
  for (const code of [`const u = "${whole}";\nconst v = "x";`, `["${whole}", "${whole}&period=P1D"]`, `${whole}\n&nbsp;`, `<a href="${whole}">old</a>`, `"${whole}",\n"${head}"`])
    assert.ok(!status(code).includes("partial"), `${code} ${status(code)}`);
  assert.match(conv.convertText(`"${head}" + x`)[0].sentence, /paste the whole link in one piece/);
}

// 50+. Text extraction: multiple links, &amp;, duplicates, punctuation, HTML, 1 MB speed.
{
  const text = `<a href="https://waterservices.usgs.gov/nwis/iv/?format=json&amp;sites=01646500&amp;parameterCd=00060">old</a>
  see http://waterdata.usgs.gov/nwis/uv?site_no=01436000.
  again https://waterservices.usgs.gov/nwis/iv/?format=json&sites=01646500&parameterCd=00060
  and https://example.com/not-usgs`;
  const out = conv.convertText(text, { now: NOW });
  assert.equal(out.length, 2);
  assert.equal(out[0].count, 2);
  assert.equal(out[0].status, "mapped");
  assert.equal(out[1].status, "partial");
}
{
  const chunk = "const price = 12.50; // ordinary shop code line\n";
  const text = chunk.repeat(Math.ceil(1_100_000 / chunk.length)) + "\nhttps://waterservices.usgs.gov/nwis/iv/?format=json&sites=01646500&parameterCd=00060";
  assert.ok(text.length > 1_000_000);
  const t0 = performance.now();
  const out = conv.convertText(text, { now: NOW });
  const ms = performance.now() - t0;
  assert.equal(out.length, 1);
  assert.ok(ms < 1000, `1 MB finder took ${ms.toFixed(1)} ms`);
  console.log(`1 MB finder: ${ms.toFixed(1)} ms`);
}
{
  const evil = `<img src=x onerror="window.__pwned=1"><script>window.__pwned=1<\/script>https://waterservices.usgs.gov/nwis/iv/?format=json&sites=01646500&parameterCd=00060 <b>bold</b>`;
  const out = conv.convertText(evil, { now: NOW });
  assert.equal(out.length, 1);
  const doc2 = makeDocument();
  const container = makeNode(doc2, "div");
  conv.renderResults(container, out, doc2);
  assert.equal(window.__pwned, undefined);
  const tags = doc2.created.map((n) => n.tagName);
  assert.ok(!tags.includes("IMG") && !tags.includes("SCRIPT") && !tags.includes("B"), `unexpected tags: ${tags}`);
  assert.ok(container.textContent.includes("USGS-01646500"));
  assert.ok(!container.textContent.includes("<img"));
  for (const forbidden of ["innerHTML", "outerHTML", "insertAdjacentHTML", "document.write", "eval(", "new Function",
    "localStorage", "sessionStorage", "indexedDB", "WebSocket", "XMLHttpRequest", "sendBeacon"]) {
    assert.ok(!script.includes(forbidden), `finder script uses ${forbidden}`);
  }
}

// Try it: parse JSON and CSV latest value, and call a fake fetch.
{
  const js = JSON.stringify({ features: [
    { properties: { time: "2026-12-23T10:50:00+00:00", value: "9000", unit_of_measure: "ft^3/s" } },
    { properties: { time: "2026-12-23T10:35:00+00:00", value: "8970", unit_of_measure: "ft^3/s" } },
  ] });
  const sum = conv.summarizeResponse(js, "application/json", "");
  assert.ok(sum.includes("9000") && sum.includes("10:50") && sum.includes("ft^3/s"), sum);
  assert.ok(sum.includes("Latest of 2 rows"), sum);
  const csv = "time,value,unit_of_measure\n2026-12-01,14800,ft^3/s\n2026-12-02,11400,ft^3/s\n";
  const sum2 = conv.summarizeResponse(csv, "text/csv", "");
  assert.ok(sum2.includes("11400") && sum2.includes("2026-12-02"), sum2);
  assert.ok(sum2.includes("Latest of 2 rows"), sum2);
  assert.equal(conv.summarizeResponse('{"features":[]}', "application/json", ""), "USGS returned no rows.");

  ctx.fetch = async (url) => ({
    ok: true, status: 200,
    headers: { get: (k) => (k.toLowerCase() === "content-type" ? "application/json" : null) },
    text: async () => js,
  });
  const out = makeNode(document, "p");
  const btn = makeNode(document, "button");
  await conv.tryLink("https://api.waterdata.usgs.gov/ogcapi/v1/collections/latest-continuous/items?f=json", out, btn);
  assert.match(out.textContent, /Latest of 2 rows: 9000 ft\^3\/s at 2026-12-23T10:50:00\+00:00\. USGS answered in \d+ ms\./);
  assert.equal(btn.disabled, false);
  assert.equal(btn.textContent, "Try it");
  ctx.fetch = undefined;
}

// Page copy and structure.
{
  const title = page.match(/<title>([^<]+)</)[1];
  const desc = page.match(/name="description" content="([^"]+)"/)[1];
  assert.ok(title.length <= 60, `title ${title.length}`);
  assert.ok(desc.length >= 50 && desc.length <= 160, `description ${desc.length}`);
  assert.ok(!/[–—]/.test(page), "no en or em dash in page copy");
  assert.match(page, /<label[^>]*for="code"[^>]*>Paste old USGS links or code<\/label>/);
  assert.match(page, /<textarea id="code"[\s\S]*?><\/textarea>/);
  assert.match(page, /<button class="button" type="submit">Find new links<\/button>/);
  assert.match(page, /role="status"/);
  assert.match(page, /aria-live="polite"/);
  assert.match(page, /I move yours: one script or one page, USD 290, paid once it runs\./);
  assert.match(page, /href="mailto:hello@ackly\.app\?subject=Move%20my%20USGS%20water%20links"/);
  assert.match(page, /readNWISuv/);
  assert.match(page, /read_waterdata_continuous/);
  assert.match(page, /The read_waterdata_continuous function replaces the readNWISuv function\./);
  assert.ok((page.match(/<q cite="https:\/\//g) ?? []).length >= 20, "official quotes in table and dates");
  for (const t of ["curl", "Python requests", "JavaScript fetch", "R dataRetrieval"]) assert.ok(page.includes(t), t);
  assert.ok(page.includes("22 February 2027"));
  assert.match(readFileSync(new URL("sitemap.xml", root), "utf8"), /https:\/\/ackly\.app\/usgs-waterservices\//);
  assert.match(readFileSync(new URL("index.html", root), "utf8"), /href="usgs-waterservices\/"/);
  assert.ok(readFileSync(new URL("llms.txt", root), "utf8").includes("https://ackly.app/usgs-waterservices/"));
  assert.ok(readFileSync(new URL("llms-full.txt", root), "utf8").includes("https://ackly.app/usgs-waterservices/"));
}

console.log("usgs ok");
