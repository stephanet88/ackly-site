// Run: node tests/kit-pages.test.mjs
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
const read = (p) => readFileSync(new URL(`../${p}/index.html`, import.meta.url), "utf8");
const S = "https://buy.stripe.com/";
const pages = {
  rds: { solo: "9B69AT4b89fO0ii1zocfK0j", team: "5kQ7sL23077G1mm1zocfK0k", other: ["4gM14n2308bK9SSguicfK0g"], repo: "rds-pg14-audit" },
  compliance: { solo: "3cIeVddLIgIg8OOa5UcfK0h", team: "14A4gzgXUeA85CC2DscfK0i", other: ["aFa7sL230cs05CC91QcfK0c", "aFa28r374bnWaWWb9YcfK0b"], repo: "shopify-jan1-audit" },
};
for (const [name, p] of Object.entries(pages)) {
  const html = read(name);
  const part = (from, to) => { const i = html.indexOf(from); assert.ok(i > 0, `${name}: ${from}`); return html.slice(i, html.indexOf(to, i)); };
  // kit checkout reachable above the fold, at the result, and in the kit section
  for (const block of [part('<div class="kit-rail">', "<h1"), part(name === "rds" ? '<div class="roi">' : '<div class="pf-cta">', 'class="note"'), part('id="kit"', "</section>")])
    for (const id of [p.solo, p.team]) assert.ok(block.includes(S + id), `${name}: ${id}`);
  for (const id of p.other) assert.ok(html.includes(S + id), `${name}: ${id}`);
  assert.ok(html.includes(`https://github.com/stephanet88/${p.repo}"`));
  assert.equal(html.split('id="kit"').length, 2);
  // no refund promise (not approved), no public ZIP link
  assert.doesNotMatch(html, /refund|href="[^"]*\.zip/i);
}
const thanks = read("thank-you");
for (const u of ["/rds/#kit", "/compliance/#kit", "mailto:hello@ackly.app?subject="]) assert.ok(thanks.includes(u), u);
for (const p of ["rds", "compliance", "aws-tax", "thank-you"]) assert.doesNotMatch(read(p), /[–—]/, p);
console.log("kit pages ok");
