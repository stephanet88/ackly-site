// Run: node tests/aws-tax.test.mjs
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
const html = readFileSync(new URL("../aws-tax/index.html", import.meta.url), "utf8");
const mod = { exports: {} };
new Function("module", html.match(/<script id="aws-tax-lib">([\s\S]*?)<\/script>/)[1])(mod);
const { computeResult, verdictPlain, buildRoastText, PRESETS } = mod.exports;
const base = { spend: 14000, vcpus: 8, multiAz: true, region: "us-east", stack: "aws", team: 14 };

for (const [region, rate] of [["us-east", 0.1], ["eu-ireland", 0.112], ["eu-frankfurt", 0.122]]) {
  const r = computeResult({ ...base, region });
  const y1 = Math.round(16 * rate * 730 * 100) / 100;
  assert.equal(r.monthlyY1, y1);
  assert.equal(r.monthlyY2, y1);
  assert.equal(r.monthlyY3, Math.round(y1 * 200) / 100);
  assert.ok(Math.abs(r.rds3yr - y1 * 12 * 4) < 0.01);
}
assert.equal(computeResult({ ...base, multiAz: false }).billableVcpus, 8);
assert.equal(computeResult(base).total3yr, 318144);

assert.doesNotMatch(computeResult({ ...base, spend: 50000, vcpus: 0, team: 1 }).verdictAddendum, /cliff/);

const low = { ...base, spend: 299, vcpus: 0, team: 1, stack: "paas" };
assert.ok(computeResult(low).honestLow && computeResult(low).score <= 25);
assert.match(verdictPlain(computeResult(low)), /doing fine/);
assert.ok(!computeResult({ ...low, spend: 300 }).honestLow);
assert.ok(!computeResult({ ...low, vcpus: 1 }).honestLow);

for (const p of Object.values(PRESETS)) {
  const r = computeResult(p);
  assert.ok(r.score >= 2 && r.score <= 99);
  assert.doesNotMatch(buildRoastText(r, "https://ackly.app/aws-tax/"), /undefined|NaN/);
}
assert.doesNotMatch(html, /[–—]|percentile|instant download/i);
for (const u of ["https://buy.stripe.com/9B69AT4b89fO0ii1zocfK0j", "https://buy.stripe.com/5kQ7sL23077G1mm1zocfK0k", "npx --yes --allow-git=root github:stephanet88/rds-pg14-audit --repo . --region us-east-1", "3 Rue 1900, L-2157 Luxembourg", "ackly.goatcounter.com/count"]) assert.ok(html.includes(u), u);
console.log("aws-tax ok");
