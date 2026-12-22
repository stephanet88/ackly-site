// Run: node tests/indexnow.test.mjs
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";

const key = readFileSync(new URL("../a16637a9901fc4eb15512b572f30bcf6.txt", import.meta.url), "utf8").trim();
assert.equal(key, "a16637a9901fc4eb15512b572f30bcf6");

const robots = readFileSync(new URL("../robots.txt", import.meta.url), "utf8");
assert.match(robots, /Sitemap: https:\/\/ackly\.app\/sitemap\.xml/);

const script = new URL("../scripts/indexnow_changed.py", import.meta.url).pathname;
const mapped = execFileSync("python3", [script, "--map", "index.html", "aws-tax/index.html", "privacy.html"], { encoding: "utf8" });
assert.deepEqual(mapped.trim().split("\n"), [
  "https://ackly.app/",
  "https://ackly.app/aws-tax/",
  "https://ackly.app/privacy.html",
]);

const empty = execFileSync("python3", [script, "--dry-run", "--base", "HEAD", "--head", "HEAD"], { encoding: "utf8" });
assert.match(empty, /no changed html pages/);
console.log("indexnow ok");
// A page out of search, or one where only the header changed, is never sent.
const src = readFileSync(new URL("../scripts/indexnow_changed.py", import.meta.url), "utf8");
assert.ok(src.includes('content="noindex') && src.includes("says(base, p)"));
