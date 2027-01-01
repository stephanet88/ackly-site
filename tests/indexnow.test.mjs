// Run: node tests/indexnow.test.mjs
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";

const key = readFileSync(new URL("../896e467a4988e8dee71e1ea194f82f20.txt", import.meta.url), "utf8").trim();
assert.equal(key, "896e467a4988e8dee71e1ea194f82f20");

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
// Search engines hear about a page only once it is up: a.html comes on the second look, b.html never.
const waited = execFileSync("python3", ["-c", `
import sys; sys.path.insert(0, "scripts")
from indexnow_changed import wait_online
seen = []
def check(p):
    seen.append(p)
    return p == "a.html" and seen.count(p) == 2
print(wait_online(["a.html", "b.html"], check, tries=3, pause=0), seen.count("a.html"))`], { encoding: "utf8", cwd: new URL("..", import.meta.url).pathname });
assert.equal(waited.trim(), "(['a.html'], ['b.html']) 2");
// The same sentence on every code page goes out as the hub and the questions only; a few code pages go out as they are.
const news = execFileSync("python3", ["-c", `
import sys; sys.path.insert(0, "scripts")
from indexnow_changed import news
codes = [f"code-ape/{i}-10a/index.html" for i in range(10, 40)]
print(news(codes + ["code-ape/index.html", "fix/a.html"]), len(news(codes[:3])))`], { encoding: "utf8", cwd: new URL("..", import.meta.url).pathname });
assert.equal(news.trim(), "['code-ape/index.html', 'fix/a.html'] 3");
