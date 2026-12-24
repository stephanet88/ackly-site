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
assert.equal(newCodes.length, 747);
assert.equal(oldCodes.filter((c) => newCodes.includes(c)).length, 0);
assert.equal(splits.length, 216);
assert.ok(oldCodes.every((c) => /[A-FZ]$/.test(c)));
assert.ok(newCodes.every((c) => /[GHJKLY]$/.test(c)));
assert.deepEqual(newCodes.filter((c) => !table.naf_2025_vers_naf_rev2[c].length), ["46.89Y"]);
assert.deepEqual(table.naf_rev2_vers_naf_2025["62.01Z"], ["62.10Y"]);
assert.deepEqual(table.naf_rev2_vers_naf_2025["56.10C"], ["56.11J", "56.12Y"]);
for (const c of oldCodes) for (const n of table.naf_rev2_vers_naf_2025[c]) assert.ok(table.naf_2025_vers_naf_rev2[n].includes(c));

// The lookup file says the same as the download, and explains every split with INSEE's own text.
const lookup = JSON.parse(read("naf-2025/recherche.json"));
assert.deepEqual(Object.fromEntries(oldCodes.map((c) => [c, lookup.ancien[c][1].map((x) => x[0])])), table.naf_rev2_vers_naf_2025);
assert.ok(splits.every((c) => lookup.ancien[c][1].every((x) => x[1].length > 0)));
assert.ok([...oldCodes.map((c) => lookup.ancien[c][0]), ...newCodes.map((c) => lookup.nouveau[c][0])].every(Boolean));

// What INSEE really gave to active companies, counted by naf-2025/frequences.py.
assert.deepEqual(lookup.reel["81.10Z"], [161513, ["94.99Y", 158651], ["81.10Y", 2794]]);
for (const [c, [total, ...top]] of Object.entries(lookup.reel)) {
  assert.ok(lookup.ancien[c] && top.length > 0 && top.every(([n, k]) => lookup.nouveau[n] && k * 100 >= total), c);
  assert.ok(top.reduce((s, x) => s + x[1], 0) <= total, c);
}

const page = read("naf-2025/index.html");
for (const s of ["0 sur 732", "<dd>216</dd>", "408&nbsp;051", "158&nbsp;651 entreprises sur 161&nbsp;513", "490 EUR"]) assert.ok(page.includes(s), s);
// The ANSSI fix was a free contribution, never a client.
assert.match(page, /contribution libre dans <a href="https:\/\/github\.com\/betagouv\/anssi-portail\/pull\/2436">[^.]*\. Je n'ai pas encore de client/);
// 24 Dec 2026: Google left the page out. The words firms search are in the title, owners get the APE finder before the offer.
assert.match(page, /<title>NAF 2025 : table de correspondance/);
assert.ok(page.indexOf('<a href="../code-ape/">Trouvez votre nouveau code APE</a>') < page.indexOf('class="lede"'));
assert.ok(read("code-ape/index.html").includes("va sur les bulletins de paie à partir du 1er janvier 2027"));
assert.ok(!read("code-ape/index.html").includes("Rien d'obligatoire"));
assert.match(read("code-ape/81-10z/index.html"), /<title>[^<]*copropriété/);
// First screen and offer (22 Dec 2026): who it is for, the price, a way to ask, the table still one link away.
for (const s of ["Rien ne plante : la réponse arrive sans ces entreprises, et sans message d'erreur. La vérification est gratuite.",
  'href="mailto:hello@ackly.app?subject=Question%20NAF%202025">Poser une question</a>', 'href="correspondance.json" download>',
  "Vous ne codez pas ? Envoyez cette page à la personne qui s'occupe de votre logiciel.", "La facture arrive avec la livraison."]) assert.ok(page.includes(s), s);
assert.ok(page.indexOf("Vous ne codez pas") < page.indexOf("git grep"));
assert.ok(read("index.html").includes('href="naf-2025/"'));
for (const f of ["llms.txt", "llms-full.txt"]) assert.doesNotMatch(read(f), /new list of 746/, f);
assert.ok(!/[\u2013\u2014]/.test(page));
assert.ok(read("sitemap.xml").includes("https://ackly.app/naf-2025/"));
console.log("naf-2025 ok");
