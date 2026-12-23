// Run: node tests/ape-pages.test.mjs   (needs the naf-2025 repo next to this one)
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import vm from "node:vm";

const root = new URL("../", import.meta.url);
const read = (p) => readFileSync(new URL(p, root), "utf8");
const dirs = () => readdirSync(new URL("code-ape/", root), { withFileTypes: true }).filter((d) => d.isDirectory() && d.name !== "questions").map((d) => d.name).sort();
const snapshot = () => [read("sitemap.xml"), read("code-ape/index.html"), read("code-ape/questions/index.html"), ...dirs().map((d) => read(`code-ape/${d}/index.html`))].join("\0");
const build = () => execFileSync("python3", ["scripts/ape_pages.py", "../naf-2025"], { cwd: root });

// The committed pages are what the generator writes, and writing twice changes nothing.
const committed = snapshot();
build();
assert.ok(snapshot() === committed, "code-ape/ or sitemap.xml was stale: regenerate and commit");
build();
assert.ok(snapshot() === committed, "second run gave different bytes");

const newCodes = new Set(JSON.parse(read("../naf-2025/naf-2025.json")).map((x) => x.id));
const table = Object.fromEntries(JSON.parse(read("../naf-2025/naf-rev2.json")).map((x) => [x.id, x.naf2025]));
const rows = {}, total = {};
for (const line of read("../naf-2025/frequences.csv").trim().split("\n").slice(1)) {
  const [old, to, n, all, share] = line.split(",");
  (rows[old] ??= {})[to] = { n: +n, share };
  total[old] = +all;
}
const top = Object.keys(total).sort((a, b) => total[b] - total[a] || (a < b ? -1 : 1)).slice(0, 200);
const slug = (c) => c.replace(".", "-").toLowerCase();
assert.deepEqual(dirs(), top.map(slug).sort());

const pages = ["code-ape/index.html", ...top.map((c) => `code-ape/${slug(c)}/index.html`)];
const titles = new Set(), descriptions = new Set();
const sitemap = read("sitemap.xml");
for (const path of pages) {
  const html = read(path);
  titles.add(html.match(/<title>([^<]+)<\/title>/)[1]);
  const desc = html.match(/<meta name="description" content="([^"]+)">/)[1];
  descriptions.add(desc);
  assert.ok(desc.length < 155, `${path}: description ${desc.length}`);
  const url = "https://ackly.app/" + path.replace("index.html", "");
  // A code where 97 % or more got the same new one is answered by the hub: that page stays out of search, unless 100,000 companies have it.
  const code = top.find((c) => path.includes(`/${slug(c)}/`));
  const plain = code && Math.max(...Object.values(rows[code]).map((r) => r.n)) >= 0.97 * total[code] && total[code] < 100000;
  assert.equal(html.includes('<meta name="robots" content="noindex, follow">'), Boolean(plain), url);
  assert.equal(sitemap.split(`<loc>${url}</loc>`).length, plain ? 1 : 2, url);
  assert.ok(html.includes(`<link rel="canonical" href="${url}">`), path);
  const body = html.replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1>/g, "");
  assert.doesNotMatch(body, /\bNaN\b|undefined|\bNone\b|[\u2013\u2014]|\bIA\b/, path);
  assert.doesNotMatch(body.replace('<p id="nombre" aria-live="polite"></p>', ""), /<(b|strong|span|small|li|ul|p|h1|h2|h3|dt|dd|a|summary|div)\b[^>]*>\s*<\/\1>/, path);
  for (const code of body.match(/\b\d\d\.\d\d[GHJKLY]\b/g) ?? []) assert.ok(newCodes.has(code), `${path}: ${code}`);
  for (const [, link] of html.matchAll(/(?:href|src)="([^"]+)"/g)) {
    if (/^(https?:|mailto:|data:)/.test(link)) continue;
    const target = new URL(link, new URL(path, root));
    let file = link.startsWith("/") ? new URL("." + link, root) : new URL(target.pathname, target);
    if (file.pathname.endsWith("/")) file = new URL("index.html", file);
    assert.ok(existsSync(file), `${path}: ${link}`);
    if (target.hash) assert.ok(readFileSync(file, "utf8").includes(`id="${target.hash.slice(1)}"`), `${path}: ${link}`);
  }
  for (const s of ["gc.zgo.at/count.js", "/assets/intent.js"]) assert.ok(html.includes(s), `${path}: ${s}`);
  assert.doesNotMatch(html, /<form|\bEUR\b|€|\.json/, path);
}
assert.equal(titles.size, 201);
assert.equal(descriptions.size, 201);

// The warning for companies born since September 2025 carries the shares of recentes.csv.
const fr = (a, b) => (100 * a / b).toFixed(1).replace(".", ",");
let warned = 0;
for (const line of read("../naf-2025/recentes.csv").trim().split("\n").slice(1)) {
  const [code, before, oddBefore, since, oddSince] = line.split(",").map((x, i) => (i ? +x : x));
  if (!top.includes(code)) continue;
  const said = read(`code-ape/${slug(code)}/index.html`).replaceAll("\u00a0", " ").match(/créées depuis cette date, ([\d,]+) % .*? contre (?:moins de )?([\d,]+) %/);
  if (!said) continue;
  warned++;
  assert.ok(since >= 100 && oddSince / since >= 0.03, code);
  assert.equal(said[1], fr(oddSince, since), code);
  assert.ok(said[2] === fr(oddBefore, before) || said[2] === "0,1", code);
}
assert.ok(warned > 60, String(warned));
assert.match(read("code-ape/index.html").replaceAll("\u00a0", " "), /8,9 % de ces entreprises .*? contre 0,8 %/);

// Every printed share and count is the one in frequences.csv, and every code of 0.5 % or more is printed.
for (const code of top) {
  const page = read(`code-ape/${slug(code)}/index.html`).replaceAll("\u00a0", " ");
  const printed = [...page.matchAll(/<li><b>(\d\d\.\d\d[A-Z])<\/b><strong>([^<]+) %<\/strong><span>[^<]+<\/span><small>([\d ]+) entreprises<\/small>(<small>Hors table officielle[^<]+<\/small>)?<\/li>/g)];
  assert.deepEqual(printed.map((m) => m[1]).sort(), Object.keys(rows[code]).filter((to) => rows[code][to].n * 200 >= total[code]).sort(), code);
  let shown = 0;
  for (const [, to, share, n, off] of printed) {
    const real = rows[code][to];
    assert.equal(share, real.share === "100.0" && real.n < total[code] ? "plus de 99,9" : real.share.replace(".", ","), `${code} ${to}`);
    assert.equal(+n.replaceAll(" ", ""), real.n, `${code} ${to}`);
    assert.equal(Boolean(off), !table[code].includes(to), `${code} ${to}`);
    shown += real.n;
  }
  const other = page.match(/<b>Autres codes<\/b><strong>[^<]+<\/strong><small>([\d ]+) entreprises/);
  assert.equal(other ? +other[1].replaceAll(" ", "") : 0, total[code] - shown, code);
  // A split shows every code of the official table.
  if (table[code].length > 1) for (const to of table[code]) assert.ok(page.includes(`<b>${to}</b> `), `${code} split ${to}`);
  assert.equal(page.includes("La table officielle de l'Insee ne prévoit pas"), !table[code].includes(printed[0][1]), code);
  assert.ok(page.includes(`${code} ou ${code.replace(".", "")}`), code);
  assert.ok(page.includes('href="../../naf-2025/"') && page.includes('href="../"'), code);
  assert.ok(page.includes('href="../questions/"'), `${code}: questions link`);
}
assert.ok(read("code-ape/81-10z/index.html").includes("La table officielle de l'Insee ne prévoit pas 94.99Y pour 81.10Z."));
assert.match(read("code-ape/56-10c/index.html"), /<h1 id="hero-title">56\.10C devient presque toujours 56\.11J<\/h1>/);
assert.ok(read("naf-2025/index.html").includes('href="../code-ape/"'));

// Hub search: with or without the dot, with or without accents; the list is there without JavaScript.
const hub = read("code-ape/index.html");
assert.ok(hub.includes('href="questions/"'), "hub questions link");
const listed = [...hub.matchAll(/<li data-code="([^"]+)"><a href="[^"]+"><b>[^<]+<\/b> ([^<]+)<small>/g)];
assert.equal(listed.length, 200);
const items = listed.map(([, code, label]) => ({ hidden: false, dataset: { code }, textContent: `${code} ${label}` }));
let type;
const input = { value: "", addEventListener: (_, f) => (type = f) };
const count = { textContent: "" }, box = { hidden: true };
vm.runInNewContext(hub.match(/<script>\n(\(function[\s\S]*?)<\/script>/)[1], {
  document: { getElementById: (id) => ({ q: input, recherche: box, nombre: count })[id], querySelectorAll: (s) => (s === "[data-code]" ? items : []) },
});
const find = (q) => { input.value = q; type(); return items.filter((i) => !i.hidden).map((i) => i.dataset.code); };
assert.equal(box.hidden, false);
for (const q of ["56.10C", "5610c", " 56.10c "]) assert.deepEqual(find(q), ["56.10C"], q);
assert.ok(find("56.1").includes("56.10A"));
assert.ok(find("patisserie").includes("10.71C") && find("Pâtisserie").includes("10.71C"));
assert.deepEqual(find("zzzz"), []);
assert.match(count.textContent, /^Rien/);
assert.equal(find("").length, 200);
console.log("ape-pages ok");
