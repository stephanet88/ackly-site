// Run: node tests/questions.test.mjs
// The questions page answers at least 12 questions, each with a source on an official domain,
// the hub links to it, and every code page links to it too.
import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync } from "node:fs";

const root = new URL("../", import.meta.url);
const read = (p) => readFileSync(new URL(p, root), "utf8");
const path = "code-ape/questions/index.html";

assert.ok(existsSync(new URL(path, root)), "questions page exists");
const html = read(path);
const hub = read("code-ape/index.html");
assert.ok(hub.includes('href="questions/"'), "hub links to the questions page");
assert.ok(html.includes('<link rel="canonical" href="https://ackly.app/code-ape/questions/">'), "canonical");
const desc = html.match(/<meta name="description" content="([^"]+)">/)[1];
assert.ok(desc.length < 155, `description is ${desc.length} characters`);
assert.doesNotMatch(html, /[–—]/, "no en or em dash in French copy");

const answers = [...html.matchAll(/<details\b[^>]*>[\s\S]*?<summary>([\s\S]*?)<\/summary>([\s\S]*?)<\/details>/g)];
assert.ok(answers.length >= 12, `${answers.length} questions`);
const OFFICIAL = /(?:^|\.)(?:gouv\.fr|insee\.fr|artisanat\.fr)$/i;
for (const [, question, body] of answers) {
  assert.ok(question.trim().endsWith("?"), `question mark: ${question}`);
  const hosts = [...body.matchAll(/<a\b[^>]*href="(https?:\/\/[^"]+)"/g)].map((m) => new URL(m[1]).hostname);
  assert.ok(hosts.some((h) => OFFICIAL.test(h)), `official source for: ${question}`);
  assert.ok(body.includes('<p class="source">'), `source line for: ${question}`);
  assert.match(body, /\b20\d\d\b/, `dated source for: ${question}`);
  const answer = body.match(/<p>([\s\S]*?)<\/p>/)[1].replace(/<[^>]+>/g, "");
  const sentences = answer.split(/[.!?](?:\s|$)/).filter((s) => s.trim().length > 10);
  assert.ok(sentences.length >= 2 && sentences.length <= 4, `${sentences.length} sentences for: ${question}`);
}

const graphs = [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].map((m) => JSON.parse(m[1]));
assert.equal(graphs.length, 1, "one JSON-LD block");
const graph = graphs[0]["@graph"] ?? [graphs[0]];
const faq = graph.find((x) => x["@type"] === "FAQPage");
assert.ok(faq && faq.mainEntity.length === answers.length, "FAQPage schema matches the visible questions");
assert.ok(graph.some((x) => x["@type"] === "BreadcrumbList"), "BreadcrumbList schema");
for (const m of hub.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)) JSON.parse(m[1]);

const codes = readdirSync(new URL("code-ape/", root), { withFileTypes: true })
  .filter((d) => d.isDirectory() && d.name !== "questions").map((d) => d.name);
assert.equal(codes.length, 200);
for (const d of codes) assert.ok(read(`code-ape/${d}/index.html`).includes('href="../questions/"'), `questions link on ${d}`);
assert.ok(read("sitemap.xml").includes("<loc>https://ackly.app/code-ape/questions/</loc>"), "questions page in sitemap");
console.log(`questions ok, ${answers.length} questions`);
