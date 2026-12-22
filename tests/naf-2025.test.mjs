// Run: node tests/naf-2025.test.mjs
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (p) => readFileSync(new URL("../" + p, import.meta.url), "utf8");
const table = JSON.parse(read("naf-2025/correspondance.json"));
const oldCodes = Object.keys(table.naf_rev2_vers_naf_2025);
const newCodes = Object.keys(table.naf_2025_vers_naf_rev2);
const splits = oldCodes.filter((c) => table.naf_rev2_vers_naf_2025[c].length > 1);

// Every number and rule printed on the page comes from INSEE's table.
assert.equal(oldCodes.length, 732);
assert.equal(newCodes.length, 746);
assert.equal(oldCodes.filter((c) => newCodes.includes(c)).length, 0);
assert.equal(splits.length, 216);
assert.ok(oldCodes.every((c) => /[A-FZ]$/.test(c)));
assert.ok(newCodes.every((c) => /[G-LY]$/.test(c)));
assert.deepEqual(table.naf_rev2_vers_naf_2025["62.01Z"], ["62.10Y"]);
assert.deepEqual(table.naf_rev2_vers_naf_2025["56.10C"], ["56.11J", "56.12Y"]);
for (const c of oldCodes) for (const n of table.naf_rev2_vers_naf_2025[c]) assert.ok(table.naf_2025_vers_naf_rev2[n].includes(c));

// The lookup file says the same as the download, and explains every split with INSEE's own text.
const lookup = JSON.parse(read("naf-2025/recherche.json"));
assert.deepEqual(Object.fromEntries(oldCodes.map((c) => [c, lookup.ancien[c][1].map((x) => x[0])])), table.naf_rev2_vers_naf_2025);
assert.ok(splits.every((c) => lookup.ancien[c][1].every((x) => x[1].length > 0)));
assert.ok([...oldCodes.map((c) => lookup.ancien[c][0]), ...newCodes.map((c) => lookup.nouveau[c][0])].every(Boolean));

const page = read("naf-2025/index.html");
for (const s of ["0 sur 732", "<dd>216</dd>", "516 anciens codes", "62.10Y", "56.11J ou 56.12Y", "490 EUR"]) assert.ok(page.includes(s), s);
assert.ok(!/[\u2013\u2014]/.test(page));
assert.ok(read("sitemap.xml").includes("https://ackly.app/naf-2025/"));
console.log("naf-2025 ok");
