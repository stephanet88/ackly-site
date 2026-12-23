// Run: node tests/ebay.test.mjs
// The eBay Trading API call finder on /ebay-trading-api/: real snippets, boundaries,
// the REST Fulfillment getOrders that must not be reported as the old call, 1 MB
// under a second, and HTML in the pasted text never inserted or executed.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

const root = new URL("../", import.meta.url);
const page = readFileSync(new URL("ebay-trading-api/index.html", root), "utf8");
const dataText = page.match(/<script type="application\/json" id="ebay-data">([\s\S]*?)<\/script>/)[1];
const script = page.match(/<script id="finder-script">([\s\S]*?)<\/script>/)[1];
assert.equal(JSON.parse(dataText).length, 204, "all 204 calls are in the finder data");

function makeNode(doc, tag) {
  return {
    tagName: String(tag).toUpperCase(),
    children: [],
    attrs: {},
    className: "",
    _text: "",
    get firstChild() { return this.children[0] || null; },
    get textContent() {
      return this.children.length ? this.children.map((c) => c.textContent).join("") : this._text;
    },
    set textContent(v) { this.children = []; this._text = String(v); },
    set innerHTML(_) { throw new Error("innerHTML must never be used"); },
    set outerHTML(_) { throw new Error("outerHTML must never be used"); },
    setAttribute(k, v) { this.attrs[k] = String(v); if (k === "class") this.className = String(v); },
    getAttribute(k) { return this.attrs[k] ?? null; },
    appendChild(child) {
      if (child && child.isFragment) { for (const c of child.children) this.children.push(c); child.children = []; }
      else { child.parent = this; this.children.push(child); }
      return child;
    },
    removeChild(child) { const i = this.children.indexOf(child); if (i >= 0) this.children.splice(i, 1); return child; },
    select() {},
  };
}

function makeDocument() {
  const created = [];
  const doc = {
    created,
    getElementById(id) {
      if (id === "ebay-data") return { textContent: dataText };
      return null;
    },
    querySelectorAll() { return []; },
    createElement(tag) { const n = makeNode(doc, tag); created.push(n); return n; },
    createTextNode(t) { return { textContent: String(t), children: [], isText: true }; },
    createDocumentFragment() { const f = { isFragment: true, children: [], appendChild(c) { this.children.push(c); return c; } }; return f; },
  };
  return doc;
}

const document = makeDocument();
const window = {};
const ctx = vm.createContext({ window, document, navigator: {}, console, JSON, Map, Set, RegExp, Array, Object, String, Math, performance });
vm.runInContext(script, ctx);
const finder = window.ebayFinder;
assert.ok(finder && finder.findCalls && finder.analyzeText && finder.toTSV && finder.renderHits, "finder functions exposed");

const names = (hits) => Array.from(hits, (h) => h.name);
const find = (text) => finder.findCalls(text);

// 1. Perl Trading SDK call class, plus a second call in the same snippet.
{
  const hits = find(`use eBay::API::XML::Call::GetOrders;
my $call = eBay::API::XML::Call::GetOrders->new();
$call->setEndTimeFrom('2026-12-01T00:00:00.000Z');
my $rev = eBay::API::XML::Call::ReviseInventoryStatus->new();
print $call->execute()->asXML();`);
  assert.deepEqual(names(hits), ["GetOrders", "ReviseInventoryStatus"]);
  assert.ok(hits[0].forms.includes("GetOrders"));
}

// 2. PHP ebay-sdk: RequestType class and lower camel service method.
{
  const hits = find(`use \\DTS\\eBaySDK\\Trading\\Types\\GetOrdersRequestType;
$request = new GetOrdersRequestType();
$response = $service->getOrders($request);`);
  assert.deepEqual(names(hits), ["GetOrders"]);
  assert.ok(hits[0].forms.includes("GetOrdersRequestType"));
  assert.ok(hits[0].forms.includes("getOrders"));
  assert.ok(hits[0].uncertain.some((u) => /PHP|looks like the old SDK/.test(u)), "lower camel PHP hit is marked uncertain");
}

// 3. Python ebaysdk execute with the exact call name.
{
  const hits = find(`from ebaysdk.trading import Connection
api = Connection(appid="...", token="...")
response = api.execute('GetOrders', {'EndTimeFrom': '2026-12-01T00:00:00.000Z'})`);
  assert.deepEqual(names(hits), ["GetOrders"]);
  assert.equal(hits[0].when_text, "Last day: 30 June 2027.");
  assert.equal(hits[0].trap.quote.startsWith("These queries are for paid orders only"), true);
}

// 4. Raw XML request and response tags, with both Request and CallName forms.
{
  const text = `<GetOrdersRequest xmlns="urn:ebay:apis:eBLBaseComponents">
  <RequesterCredentials><eBayAuthToken>x</eBayAuthToken></RequesterCredentials>
  <CallName>GetOrders</CallName>
  <CreateTimeFrom>2026-12-01T00:00:00.000Z</CreateTimeFrom>
</GetOrdersRequest>
<GetOrdersResponse><Ack>Success</Ack></GetOrdersResponse>`;
  const hits = find(text);
  assert.deepEqual(names(hits), ["GetOrders"]);
  assert.ok(hits[0].forms.includes("GetOrdersRequest"));
  assert.ok(hits[0].forms.includes("GetOrdersResponse"));
  assert.ok(hits[0].forms.includes("GetOrders"));
}

// 5. C# SDK call and request classes.
{
  const hits = find(`var call = new eBay.Service.Call.GetOrdersCall();
var request = new GetOrdersRequest { EndTimeFrom = DateTime.UtcNow.AddDays(-30) };
var response = call.Execute(request);`);
  assert.deepEqual(names(hits), ["GetOrders"]);
  assert.ok(hits[0].forms.includes("GetOrdersCall"));
  assert.ok(hits[0].forms.includes("GetOrdersRequest"));
}

// 6. REST Fulfillment getOrders already replaced must NOT be reported as old GetOrders.
{
  const text = `const res = await fulfillmentApi.getOrders({
  filter: "orderfulfillmentstatus:{NOT_STARTED}",
  limit: 50
});`;
  const out = finder.analyzeText(text);
  assert.deepEqual(names(out.hits), []);
  assert.equal(out.skipped.length, 1);
  assert.equal(out.skipped[0].as, "getOrders");
  assert.match(out.skipped[0].api, /Fulfillment/);
}

// 7. REST browse getItem and raw Fulfillment URL do not count as old calls.
{
  const out1 = finder.analyzeText('const item = await browseApi.getItem({ item_id: "v1|123|0" });');
  assert.deepEqual(names(out1.hits), []);
  assert.equal(out1.skipped[0].as, "getItem");
  assert.deepEqual(names(find("GET https://api.ebay.com/sell/fulfillment/v1/order?limit=20")), []);
}

// 8. Empty text and text with no call names.
{
  assert.deepEqual(names(find("")), []);
  assert.deepEqual(names(find("   \n\t  ")), []);
  assert.deepEqual(names(find("const x = 1;\n// nothing from eBay here\n")), []);
}

// 9. A real 1 MB text must finish under one second.
{
  const chunk = "const price = 12.50; // ordinary shop code line\n";
  const text = chunk.repeat(Math.ceil(1_100_000 / chunk.length)) + "\napi.execute('GetOrders', {})";
  assert.ok(text.length > 1_000_000);
  const t0 = performance.now();
  const hits = find(text);
  const ms = performance.now() - t0;
  assert.deepEqual(names(hits), ["GetOrders"]);
  assert.ok(ms < 1000, `1 MB finder took ${ms.toFixed(1)} ms`);
  console.log(`1 MB finder: ${ms.toFixed(1)} ms`);
}

// 10. HTML in the pasted text is never executed or inserted as markup.
{
  const evil = `<img src=x onerror="window.__pwned=1"><script>window.__pwned=1<\/script>GetOrders <b>bold</b> <svg onload=alert(1)>`;
  const out = finder.analyzeText(evil);
  assert.deepEqual(names(out.hits), ["GetOrders"]);
  assert.equal(window.__pwned, undefined);
  // Render through a DOM that throws if anyone assigns innerHTML or outerHTML.
  const doc2 = makeDocument();
  const container = makeNode(doc2, "div");
  const prevDoc = ctx.document;
  ctx.document = doc2;
  try { finder.renderHits(container, out.hits); } finally { ctx.document = prevDoc; }
  const tags = doc2.created.map((n) => n.tagName);
  assert.ok(!tags.includes("IMG") && !tags.includes("SCRIPT") && !tags.includes("B") && !tags.includes("SVG"),
    `unexpected tags rendered: ${tags}`);
  assert.ok(container.textContent.includes("GetOrders"));
  assert.ok(!container.textContent.includes("<img"));
  assert.ok(finder.toTSV(out.hits).includes("GetOrders"));
  // The page's finder script has no HTML sink and no network or storage API.
  for (const forbidden of ["innerHTML", "outerHTML", "insertAdjacentHTML", "document.write", "eval(", "new Function",
    "fetch(", "XMLHttpRequest", "sendBeacon", "localStorage", "sessionStorage", "indexedDB", "WebSocket"]) {
    assert.ok(!script.includes(forbidden), `finder script uses ${forbidden}`);
  }
}

// 11. Direct lower camel PHP call without REST context is found, with uncertainty.
{
  const hits = find("$service->getOrders($request);");
  assert.deepEqual(names(hits), ["GetOrders"]);
  assert.equal(hits[0].uncertain.length, 1);
  assert.match(hits[0].uncertain[0], /PHP style ->getOrders/);
  // An old PHP line next to a REST Fulfillment getOrders is still old; only the REST line is skipped.
  const both = finder.analyzeText(`$service->getOrders($request);
const res = await fulfillmentApi.getOrders({ filter: "orderfulfillmentstatus:{NOT_STARTED}" });`);
  assert.deepEqual(names(both.hits), ["GetOrders"]);
  assert.equal(both.skipped.length, 1);
  assert.equal(both.skipped[0].as, "getOrders");
}

// 12. Header and callName= forms.
{
  const text = `POST /ws/api.dll HTTP/1.1
X-EBAY-API-CALL-NAME: GetOrders
X-EBAY-API-COMPATIBILITY-LEVEL: 1489
Content-Type: text/xml

callName="ReviseInventoryStatus"`;
  assert.deepEqual(names(find(text)), ["GetOrders", "ReviseInventoryStatus"]);
}

// 13. A pasted list of Post-Order methods with spaces, and phrase matching.
{
  const hits = find("Get Case\nSearch Returns\nAdd Shipping Label Info\nClose Case");
  assert.deepEqual(names(hits), ["Get Case", "Search Returns", "Add Shipping Label Info", "Close Case"]);
  assert.equal(hits.find((h) => h.name === "Search Returns").when_text,
    "eBay does not give this call its own date, only the last day for all: 30 June 2027.");
  assert.ok(hits[0].uncertain.some((u) => /phrase with spaces/.test(u)), "phrase matches say they are phrase matches");
}

// 14. One call name inside another identifier is not split into a shorter call.
{
  const hits = find("GetItemsAwaitingFeedback GetItemShipping GetItem GetUserContactDetails");
  assert.deepEqual(names(hits).sort(), ["GetItem", "GetItemShipping", "GetItemsAwaitingFeedback", "GetUserContactDetails"]);
}

// 15. Whole-word boundaries keep out lookalike identifiers.
{
  assert.deepEqual(names(find("MyGetOrdersHelper getOrdersCount GetOrdersHistory")), []);
  assert.deepEqual(names(find("const GetOrders = true;")), ["GetOrders"]);
}

// 16. Notification wording never borrows the 30 June 2027 trading blanket.
{
  const hits = find("setNotificationPreferences");
  assert.deepEqual(names(hits), ["SetNotificationPreferences"]);
  assert.ok(hits[0].forms.includes("setNotificationPreferences"));
  const lost = find("ItemLost");
  assert.deepEqual(names(lost), ["ItemLost"]);
  assert.ok(!lost[0].when_text.includes("30 June 2027"));
  assert.match(lost[0].when_text, /does not give this event its own date/);
  assert.ok(lost[0].not_listed_quote.text.includes("Platform Notification"));
}

// 17. Conflicts are visible, not silently resolved to one date.
{
  const getebay = find("GeteBayDetails");
  assert.deepEqual(names(getebay), ["GeteBayDetails"]);
  assert.ok(getebay[0].when_summary.includes("dates conflict"));
  assert.ok(getebay[0].conflict.length >= 1);
  assert.match(getebay[0].when_text, /15 March 2027/);
}

// 18. Copy table output is tab separated with one row per hit.
{
  const hits = find("GetOrders\nCompleteSale");
  const tsv = finder.toTSV(hits);
  const lines = tsv.trimEnd().split("\n");
  assert.equal(lines.length, 3);
  assert.ok(lines.every((l) => l.split("\t").length === 7));
  assert.match(lines[0], /^Call\tKind\tLast day\tReplacement\tTrap\tUncertain\tFound as$/);
  assert.match(lines[1], /^GetOrders\t/);
  assert.match(lines[2], /^CompleteSale\t/);
  const htmlTable = finder.buildCopyTable(hits);
  assert.match(htmlTable, /<table><thead>/);
  assert.ok(!/<img|<script/i.test(htmlTable));
}

// 19. Page carries the accessible form, the live region and the copy button.
{
  assert.match(page, /<label[^>]*for="code"[^>]*>Paste your code or a list of calls<\/label>/);
  assert.match(page, /<textarea id="code"[^>]*><\/textarea>/);
  assert.match(page, /<button class="button" type="submit">Find my calls<\/button>/);
  assert.match(page, /aria-live="polite"/);
  assert.match(page, /role="status"/);
  assert.match(page, /id="copy"[^>]*disabled>Copy result as a table<\/button>/);
  assert.match(script, /addEventListener\("submit"/);
  assert.match(script, /keydown/);
}

// 20. Every one of the 204 names is found when all are pasted as a list.
{
  const data = JSON.parse(dataText);
  for (const e of data) {
    const names = find(e.name).map((h) => h.name);
    assert.deepEqual(Array.from(names), [e.name], `single name ${e.name}`);
  }
  const all = find(data.map((e) => e.name).join("\n"));
  assert.equal(all.length, 204, "all 204 names found together");
  assert.deepEqual(new Set(names(all)), new Set(data.map((e) => e.name)));
}

console.log("ebay ok");
