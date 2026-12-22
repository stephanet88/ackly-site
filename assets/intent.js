// Buyer-intent events for GoatCounter. Never blocks or changes a click; count() itself honours #toggle-goatcounter.
(function () {
  // Luxembourg is us: the phone forgets #toggle-goatcounter and the home address changes, the time zone does not
  if (navigator.webdriver || Intl.DateTimeFormat().resolvedOptions().timeZone === "Europe/Luxembourg") return;
  var STRIPE = {
    "4gM14n2308bK9SSguicfK0g": "rds-audit",
    "aFa7sL230cs05CC91QcfK0c": "shopify-sweep",
    "aFa28r374bnWaWWb9YcfK0b": "shopify-settle",
    "4gM9AT6jgcs0d54guicfK09": "eu-audit"
  };
  var COPY = { "copy-cli": "cli-rds", "copy-roast": "roast-aws-tax", "pf-copy": "patch-shopify" };
  // [page, selector of its tool's controls, event sent once per page load]
  var TOOLS = [
    ["/aws-tax/", "#inputs input, #inputs select, #inputs button", "calc-aws-tax"],
    ["/rds/", '[id^="calc-"]', "calc-rds"],
    ["/compliance/", "#pf-input, #pf-run, #pf-sample", "preflight-shopify"]
  ];
  var tool = TOOLS.filter(function (t) { return location.pathname.indexOf(t[0]) === 0; })[0];
  var toolSent = false;

  function send(name) {
    var gc = window.goatcounter;
    if (!gc || !gc.count) return false;
    try { gc.count({ path: "ev/" + name, title: name, event: true }); } catch (e) { return false; }
    return true;
  }
  function useTool(e) {
    if (toolSent || !tool || !e.isTrusted || !e.target.closest) return;
    if (e.target.closest(tool[1])) toolSent = send(tool[2]);
  }
  function click(e) {
    if (!e.isTrusted || e.button > 1 || !e.target.closest) return; // left or middle click only
    var a = e.target.closest("a[href]");
    var href = a ? a.href : "";
    var pay = href.match(/^https:\/\/buy\.stripe\.com\/(\w+)/);
    var repo = href.match(/^https:\/\/github\.com\/stephanet88\/(rds-pg14-audit|shopify-jan1-audit)(?![\w-])/);
    if (pay) send("stripe-" + (STRIPE[pay[1]] || "other"));
    else if (repo) send(repo[1] === "rds-pg14-audit" ? "github-rds-cli" : "github-shopify-cli");
    else if (/^https:\/\/ackly\.app\/.*\.pdf$/.test(href)) send("pdf-" + (location.pathname.split("/")[1] || "home"));
    else if (/^mailto:hello@ackly\.app(\?|$)/.test(href)) send("mail-" + (location.pathname.split("/")[1] || "home"));
    var b = e.target.closest("button");
    if (b && COPY[b.id]) send("copy-" + COPY[b.id]);
    if (b) useTool(e); // a click on a field alone is not use, a preset or run button is
  }
  document.addEventListener("click", click, true);
  document.addEventListener("auxclick", click, true);
  document.addEventListener("input", useTool, true);
  document.addEventListener("change", useTool, true);
})();
