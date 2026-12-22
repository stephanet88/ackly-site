// Run: node tests/kit-pages.test.mjs
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
const read = (p) => readFileSync(new URL(`../${p}/index.html`, import.meta.url), "utf8");
const S = "https://buy.stripe.com/";
const pages = {
  rds: { retired: ["9B69AT4b89fO0ii1zocfK0j", "5kQ7sL23077G1mm1zocfK0k"], active: ["4gM14n2308bK9SSguicfK0g"], repo: "rds-pg14-audit" },
  compliance: { retired: ["3cIeVddLIgIg8OOa5UcfK0h", "14A4gzgXUeA85CC2DscfK0i"], active: ["aFa7sL230cs05CC91QcfK0c", "aFa28r374bnWaWWb9YcfK0b"], repo: "shopify-jan1-audit" },
};
for (const [name, p] of Object.entries(pages)) {
  const html = read(name);
  // Fix Kits retired 20 Dec 2026 (0 paid sales at hard kill gate): retired kit links must stay absent
  for (const id of p.retired) assert.ok(!html.includes(S + id), `${name}: retired kit ${id}`);
  assert.ok(!html.includes('class="kit-rail"'), `${name}: retired kit-rail`);
  assert.ok(!html.includes('id="kit"'), `${name}: retired #kit`);
  // Active service checkouts & MIT audit CLIs stay intact
  for (const id of p.active) assert.ok(html.includes(S + id), `${name}: active ${id}`);
  assert.ok(html.includes(`https://github.com/stephanet88/${p.repo}"`));
  // no refund promise (not approved), no public ZIP link
  assert.doesNotMatch(html, /refund|href="[^"]*\.zip/i);
}
const thanks = read("thank-you");
for (const u of ["/rds/", "/compliance/", "/companygraph/", "mailto:hello@ackly.app?subject="]) assert.ok(thanks.includes(u), u);
for (const p of ["rds", "compliance", "aws-tax", "thank-you"]) assert.doesNotMatch(read(p), /[–—]/, p);

// --- analytics: webdriver guard on every counted page, before count.js (which runs #toggle-goatcounter even with no_onload)
const root = new URL("../", import.meta.url);
const GUARD = "<script>window.goatcounter={no_onload:navigator.webdriver===true}</script>\n<script data-goatcounter=";
const counted = readdirSync(root, { recursive: true }).filter((f) => f.endsWith(".html") && readFileSync(new URL(f, root), "utf8").includes("gc.zgo.at/count.js"));
assert.ok(counted.length >= 34, `${counted.length} counted pages`);
for (const f of counted) assert.ok(readFileSync(new URL(f, root), "utf8").includes(GUARD), `guard: ${f}`);
for (const p of [".", "rds", "compliance", "aws-tax", "eu-ops", "gadget"]) assert.ok(read(p).includes('<script src="/assets/intent.js" defer></script>'), `intent: ${p}`);
const guard = (webdriver) => { const window = {}; new Function("window", "navigator", GUARD.match(/<script>(.*?)<\/script>/)[1])(window, { webdriver }); return window.goatcounter.no_onload; };
assert.deepEqual([guard(true), guard(false), guard(undefined)], [true, false, false]);

// --- intent.js, run against a fake DOM
const intent = readFileSync(new URL("assets/intent.js", root), "utf8");
function load(pathname, { webdriver = false, ready = true } = {}) {
  const on = {}, sent = [], gc = { count: (v) => { assert.equal(v.event, true); sent.push(v.path); } };
  const window = ready ? { goatcounter: gc } : { goatcounter: {} };
  new Function("window", "document", "navigator", "location", intent)(window, { addEventListener: (t, f) => (on[t] = f) }, { webdriver }, { pathname });
  const fire = (type, match, extra = {}) => on[type]?.({ isTrusted: true, button: 0, target: { closest: (sel) => match[sel] ?? null }, ...extra });
  return { sent, window, gc, fire, link: (href, extra) => fire("click", { "a[href]": { href } }, extra) };
}
const stripe = {
  "4gM14n2308bK9SSguicfK0g": "rds-audit",
  "aFa7sL230cs05CC91QcfK0c": "shopify-sweep", "aFa28r374bnWaWWb9YcfK0b": "shopify-settle",
};
for (const [id, name] of Object.entries(stripe)) {
  const t = load("/rds/"); t.link(S + id); assert.deepEqual(t.sent, [`ev/stripe-${name}`]);
  assert.ok(read("rds").includes(S + id) || read("compliance").includes(S + id), id);
}
let t = load("/eu-ops/");
t.link(`${S}4gM9AT6jgcs0d54guicfK09`); t.link("https://github.com/stephanet88/rds-pg14-audit"); t.link("https://github.com/stephanet88/shopify-jan1-audit");
t.link("https://github.com/stephanet88/eu-ops-blueprint"); t.link("https://ackly.app/rds/");
assert.deepEqual(t.sent, ["ev/stripe-other", "ev/github-rds-cli", "ev/github-shopify-cli"]);
// robots, scripted clicks and right clicks send nothing; a missing count.js does not throw
t = load("/rds/", { webdriver: true }); t.link(`${S}9B69AT4b89fO0ii1zocfK0j`); assert.deepEqual(t.sent, []);
t = load("/rds/"); t.link(`${S}9B69AT4b89fO0ii1zocfK0j`, { isTrusted: false }); t.link(`${S}9B69AT4b89fO0ii1zocfK0j`, { button: 2 }); assert.deepEqual(t.sent, []);
// copy buttons, and each tool once per page load (retried if count.js was not ready yet)
t = load("/aws-tax/"); t.fire("click", { button: { id: "copy-cli" } }); assert.deepEqual(t.sent, ["ev/copy-cli-rds"]);
for (const [page, name] of [["/aws-tax/", "calc-aws-tax"], ["/rds/", "calc-rds"], ["/compliance/", "preflight-shopify"]]) {
  t = load(page, { ready: false });
  const any = new Proxy({}, { get: (_, sel) => (/^(a\[|button$)/.test(sel) ? null : {}) });
  t.fire("input", any); assert.deepEqual(t.sent, []);
  t.window.goatcounter = t.gc; t.fire("input", any); t.fire("change", any); assert.deepEqual(t.sent, [`ev/${name}`]);
}
// preset chips have no id and still count as using the calculator
t = load("/aws-tax/"); t.fire("click", new Proxy({}, { get: (_, sel) => (sel === "a[href]" ? null : { id: "" }) })); assert.deepEqual(t.sent, ["ev/calc-aws-tax"]);
// the ids the script listens to still exist
for (const [p, ids] of Object.entries({ "aws-tax": ["inputs", "copy-cli", "copy-roast"], rds: ["calc-region"], compliance: ["pf-input", "pf-run", "pf-sample", "pf-copy"] }))
  for (const id of ids) assert.ok(read(p).includes(`id="${id}"`), `${p} #${id}`);
assert.doesNotMatch(intent, /preventDefault|[–—]/);
console.log("kit pages ok");

// He has not run RDS in production: no page may sell the upgrade itself (22 Dec 2026).
for (const f of ["index.html", "404.html", "rds/index.html", "aws-tax/index.html", "llms.txt", "llms-full.txt", "fix/aws-rds-pg14-upgrade-preflight-checklist.html", "fix/aws-rds-postgresql-14-extended-support-cost.html"])
  assert.doesNotMatch(readFileSync(new URL("../" + f, import.meta.url), "utf8"), /1,200 ?(to|–) ?2,500|Low-Downtime Upgrade|credited (100% )?toward the (fixed-price )?upgrade|Agent Exit Kit/i, f);
