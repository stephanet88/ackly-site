// Run: node --test tests/site.test.mjs
// One site: same header and footer, titles and descriptions that fit, honest prices, nothing in search that should not be.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync, readdirSync } from "node:fs";

const root = new URL("../", import.meta.url);
const read = (f) => readFileSync(new URL(f, root), "utf8");
execFileSync("python3", ["scripts/frame.py", "--check"], { cwd: root });

const demo = /^((archive|directory|standards|weber|river|edna)-demo|chase-trails)\//;
const files = readdirSync(root, { recursive: true }).filter((f) => f.endsWith(".html") && !/^(\.git|node_modules)\//.test(f));
const sitemap = [...read("sitemap.xml").matchAll(/<loc>https:\/\/ackly\.app\/([^<]*)<\/loc>/g)].map((m) => m[1]);
const text = (h) => h.replaceAll("&amp;", "&").replaceAll("&#x27;", "'").replaceAll("&quot;", '"');
const titles = new Map(), descriptions = new Map();
for (const f of files) {
  const html = read(f), hidden = /<meta name="robots" content="noindex/.test(html);
  const url = f.replace(/index\.html$/, "");
  if (demo.test(f)) { assert.ok(hidden, `${f}: demos stay out of search`); continue; }
  assert.equal((html.match(/<h1\b/g) ?? []).length, 1, `${f}: one h1`);
  for (const m of html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)) JSON.parse(m[1]);
  assert.doesNotMatch(html, /aggregateRating|"Review"|trusted by/i, `${f}: no invented praise`);
  if (hidden || !sitemap.includes(url)) { assert.ok(!hidden || !sitemap.includes(url), `${f}: hidden but in the sitemap`); continue; }
  if (f.startsWith("code-ape/")) continue; // has its own test
  const title = text(html.match(/<title>([^<]+)</)[1]), desc = text(html.match(/name="description" content="([^"]*)/)[1]);
  assert.ok(title.length <= 60, `${f}: title ${title.length}`);
  assert.ok(desc.length >= 50 && desc.length <= 160, `${f}: description ${desc.length}`);
  assert.ok(!titles.has(title) && !descriptions.has(desc), `${f}: same title or description as another page`);
  titles.set(title, f); descriptions.set(desc, f);
}
for (const u of sitemap) assert.ok(files.includes(u === "" || u.endsWith("/") ? u + "index.html" : u), `sitemap: ${u}`);

// The same price on the homepage, on the offer's own page and in llms.txt.
const prices = { "watershed-map/": "USD 450", "community-archive/": "GBP 4,500", "naf-2025/": /490/, "postgresql/": "EUR 149", "eu-ops/": "490", "rds/": "EUR 500", "compliance/": "EUR 149", "watch/": "$15", "backup/": "$7" };
const near = (page, u) => { const t = read(page); const i = t.indexOf(page === "llms.txt" ? `ackly.app/${u}` : `href="${u}"`, page === "llms.txt" ? 0 : t.indexOf("<main")); assert.ok(i > 0, `${page}: ${u}`); return t.slice(i, i + 700); };
for (const [u, p] of Object.entries(prices)) {
  const has = (s) => (p instanceof RegExp ? p.test(s) : s.includes(p));
  if (u !== "watch/") assert.ok(has(near("index.html", u)), `home: ${u} ${p}`); // early access without a user, off the home page since 26 Dec 2026
  assert.ok(has(near("llms.txt", u)), `llms.txt: ${u} ${p}`);
  assert.ok(has(read(u + "index.html")), `${u}: ${p}`);
}
assert.equal(read("llms.txt"), read("llms-full.txt"));
// Send is on hold (25 Dec 2026): the page stays for old links, but nothing on the site promises it.
assert.match(read("send/index.html"), /content="noindex, follow"/);
assert.doesNotMatch(read("send/index.html"), /early 2027|on weekdays/);
for (const f of ["index.html", "llms.txt", "404.html", "watch/index.html"]) assert.doesNotMatch(read(f), /href="\/?send\/"|ackly\.app\/send|Ackly Send/, f);
for (const u of ["watershed-map", "community-archive"]) {  // a grant writer must not land in a list of shop tools
  const h = readFileSync(new URL(`../${u}/index.html`, import.meta.url), "utf8");
  assert.ok(!/eBay|Shopify/.test(h), `${u}: shop tools on a grant page`);
  assert.match(h, /I’m Stephane Toue/, `${u}: says who makes it`);
}
assert.ok(readFileSync(new URL("../watershed-map/big-hole-numbers.csv", import.meta.url), "utf8").split("\n").length > 60, "the example spreadsheet the page promises");
console.log(`site ok, ${titles.size} pages with their own title`);
// The PostgreSQL list for Europe sends people to /rds/. The first thing they read must point to the general help.
const rds = read("rds/index.html");
assert.ok(rds.indexOf('<a href="/postgresql/">See my help') > 0 && rds.indexOf('<a href="/postgresql/">See my help') < rds.indexOf("<h1"), "rds: way to the general PostgreSQL page above the title");
// Every host on the version 14 page carries a sentence from its own page and the link to it (scripts/pg14_quotes.py checks them live).
const pg14 = read("postgresql-14/index.html");
assert.equal((pg14.match(/<q cite="https:/g) ?? []).length, 20, "postgresql-14: 20 hosts, 20 quotes");
assert.equal((pg14.match(/<th scope="row">/g) ?? []).length, 20);
const unpaid = read("database-unpaid-bill/index.html");
assert.equal((unpaid.match(/<th scope="row">/g) ?? []).length, 15, "database-unpaid-bill: 15 hosts");
assert.equal((unpaid.match(/<q cite="https:/g) ?? []).length, 15, "database-unpaid-bill: a sentence for each host");
assert.equal((unpaid.slice(unpaid.indexOf('id="noday"'), unpaid.indexOf('id="do"')).match(/<th scope="row">/g) ?? []).length, 9, "database-unpaid-bill: nine give no day");
// The price page: our own rows are marked, say what /postgresql/ says, and every firm's price has the words to look for (scripts/pg14_quotes.py).
const cost = read("postgresql-cost/index.html");
const costRows = [...cost.matchAll(/<th scope="row"><a href="(https:[^"]+)" data-says="[^"]+">([^<]+)<\/a>( \(us\))?<\/th><td data-for="Price">([^<]+)/g)];
assert.equal(costRows.length, (cost.match(/<th scope="row">/g) ?? []).length, "postgresql-cost: every row links to the firm's page");
assert.equal(new Set(costRows.map((r) => r[2])).size - 1 + 4, 19, "postgresql-cost: 15 firms, 4 hosts, and us");
const care = read("postgresql/index.html").replace(/&nbsp;/g, " ");
for (const [, , name, us, price] of costRows) {
  assert.equal(name === "Ackly", Boolean(us), "postgresql-cost: only our rows are marked as ours");
  if (us) assert.ok(care.includes(price), `postgresql-cost: ${price} is not on /postgresql/`);
}

// iPhones before 16.2 drop oklch(.4 .1 250) and show no colour at all: the first number is a percentage. The pages with their own copy of the old spelling follow when they are next touched.
for (const f of [...readdirSync(root, { recursive: true }).filter((f) => f.endsWith(".css") && !/^(\.git|node_modules)\//.test(f)), "index.html", "404.html"])
  assert.doesNotMatch(read(f), /oklch\([\d.]+[ )]/, `${f}: write oklch(40% .1 250), not oklch(.4 .1 250)`);
