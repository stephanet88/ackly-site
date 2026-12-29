"""Phone and desktop layout check. Run: python tests/layout.py [out_dir]  (needs playwright and Chrome)
Fails when a page scrolls sideways, when text is too pale for what is behind it (WCAG AA, 4.5 to 1, large text 3 to 1), or when a link or button touches another one or sits on top of text it does not belong to.
On a phone also: date boxes that an iPhone would lay over their neighbour, and lists too narrow for their own words. tests/phone_demos.py does the same on every page and dialog of the demos."""
import concurrent.futures, functools, http.server, pathlib, sys, threading
from playwright.sync_api import sync_playwright

ROOT = pathlib.Path(__file__).resolve().parent.parent
# code-ape/ has one page per APE code, all from one template: the hub and these cases stand for them.
# shortest name, longest name, most new codes, a split, a code outside the official table, and three big ones
APE_SAMPLE = {"96-02a", "47-76z", "47-91b", "43-99a", "81-10z", "68-20a", "56-10c", "62-01z", "questions"}
FIND = """() => {
  const out = [], vis = e => { const s = getComputedStyle(e), r = e.getBoundingClientRect();
    return s.visibility !== 'hidden' && s.display !== 'none' && +s.opacity > 0 && r.width > 1 && r.height > 1; };
  const over = document.documentElement.scrollWidth - innerWidth;
  if (over > 1) out.push('scrolls sideways by ' + over + 'px');
  const skip = e => e.closest('[aria-hidden=true], .skip, details:not([open])');
  const name = e => (e.innerText || e.value || e.name || e.tagName).trim().slice(0, 40);
  const fixed = e => { for (; e; e = e.parentElement) if (['fixed', 'sticky'].includes(getComputedStyle(e).position)) return e; }; // a bar that stays on screen passes over things
  const items = [...document.querySelectorAll('a, button, input, select, textarea')].filter(e => vis(e) && !skip(e) && !e.closest('header'));
  const rects = e => [...e.getClientRects()].filter(r => r.width > 1);
  const hit = (a, b) => Math.min(a.right, b.right) - Math.max(a.left, b.left) > 2 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 3;
  for (let i = 0; i < items.length; i++) for (let j = i + 1; j < items.length; j++) {
    const [a, b] = [items[i], items[j]];
    if (fixed(a) !== fixed(b)) continue;
    if (a.closest('svg') && b.closest('svg')) continue; // two pins on a map may be neighbours, the list under it has them all
    if (!a.contains(b) && !b.contains(a) && rects(a).some(r => rects(b).some(q => hit(r, q)))) out.push(`"${name(a)}" touches "${name(b)}"`);
  }
  for (const e of items) { const s = getComputedStyle(e);
    if (e.tagName === 'A' && s.display === 'inline' && parseFloat(s.paddingTop) > 4 && s.backgroundColor !== 'rgba(0, 0, 0, 0)') out.push(`"${name(e)}" is an inline link dressed as a button`); }
  // an iPhone gives a date box a width of its own and lays it over its neighbour, unless the page makes it a plain box (Sami's phone, 29 Dec 2026)
  for (const e of document.querySelectorAll('input:is([type=date], [type=time], [type=month], [type=week], [type=datetime-local])')) { const s = getComputedStyle(e);
    if (s.webkitAppearance !== 'none' || s.minWidth !== '0px') out.push(`date box "${e.id || e.name}" needs appearance: none and min-width: 0 for iPhones`); }
  // the words of a list must fit next to its arrow, whichever one is chosen; 8px more because an iPhone's arrow is wider
  if (innerWidth < 600) for (const e of document.querySelectorAll('select')) if (vis(e) && !skip(e)) {
    const has = e.offsetWidth, was = e.style.cssText; e.style.cssText += ';width:max-content!important;min-width:0!important;max-width:none!important;flex:none!important;justify-self:start!important';
    const need = e.offsetWidth; e.style.cssText = was;
    if (has !== need && has < need + 8 && has < innerWidth * .7) out.push(`list "${e.id || e.name}" is ${has}px wide and its longest words need ${need + 8}px`); }
  return out;
}"""

# Text against the colours really stacked behind it. Folded answers are opened first. Text over a picture is left out.
PALE = """() => {
  document.querySelectorAll('details').forEach(d => d.open = true);
  const cx = Object.assign(document.createElement('canvas'), {width: 1, height: 1}).getContext('2d', {willReadFrequently: true}), seen = {};
  const rgba = c => seen[c] ||= (cx.clearRect(0, 0, 1, 1), cx.fillStyle = c, cx.fillRect(0, 0, 1, 1), [...cx.getImageData(0, 0, 1, 1).data].map((v, i) => i < 3 ? v : v / 255));
  const over = (a, b) => [0, 1, 2].map(i => a[i] * a[3] + b[i] * (1 - a[3])).concat(1);
  const lum = c => { const f = v => (v /= 255) <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4; return .2126 * f(c[0]) + .7152 * f(c[1]) + .0722 * f(c[2]); };
  const out = new Set(), walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  for (let n; n = walk.nextNode();) {
    const e = n.parentElement, t = n.data.trim(), s = getComputedStyle(e), r = e.getBoundingClientRect();
    if (!t || e.closest('script, style, noscript, svg, [aria-hidden=true], .skip, :disabled') || s.visibility === 'hidden' || r.width < 2 || r.height < 2) continue;
    const stack = []; let picture = false, clear = 1;
    for (let x = e; x; x = x.parentElement) { const q = getComputedStyle(x); clear *= +q.opacity;
      if (q.backgroundImage.includes('url(')) { picture = true; break; }
      const b = rgba(q.backgroundColor); stack.push(b); if (b[3] > .99) break; }
    if (picture || !clear) continue;
    const bg = stack.reverse().reduce((under, b) => over(b, under), [255, 255, 255, 1]), c = rgba(s.color), fg = over([c[0], c[1], c[2], c[3] * clear], bg);
    const [hi, lo] = [lum(fg), lum(bg)].sort((a, b) => b - a), ratio = (hi + .05) / (lo + .05), px = parseFloat(s.fontSize);
    if (ratio < (px >= 24 || (px >= 18.66 && s.fontWeight >= 700) ? 3 : 4.5)) out.add(`"${t.slice(0, 40)}" is too pale, ${ratio.toFixed(1)} to 1`);
  }
  return [...out];
}"""


class Quiet(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a): pass


def look(width, names, out=None):
    srv = http.server.ThreadingHTTPServer(("127.0.0.1", 0), functools.partial(Quiet, directory=ROOT))
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    found = []
    with sync_playwright() as pw:
        browser = pw.chromium.launch(channel="chrome")
        ctx = browser.new_context(viewport={"width": width, "height": 844}, reduced_motion="reduce")
        ctx.route("**/*", lambda r: r.continue_() if "127.0.0.1" in r.request.url else r.abort())
        page = ctx.new_page()
        for name in names:
            page.goto(f"http://127.0.0.1:{srv.server_port}/{name}", wait_until="load")
            found += [f"{width} {name}: {line}" for line in page.evaluate(FIND) + page.evaluate(PALE)]
            if out and width == 390:
                page.screenshot(path=f"{out}/{name.replace('/', '_')}.jpg", type="jpeg", quality=45)
        browser.close()
    return found


def main(out=None):
    pages = sorted(p.relative_to(ROOT).as_posix() for p in ROOT.rglob("*.html") if "node_modules" not in p.parts and ".git" not in p.parts
                   and (p.relative_to(ROOT).parts[0] != "code-ape" or p.parent.name in APE_SAMPLE | {"code-ape"}))
    with concurrent.futures.ProcessPoolExecutor(4) as pool:
        found = [x for f in [pool.submit(look, w, pages[i::2], out) for w in (390, 1280) for i in (0, 1)] for x in f.result()]
    print(*found, f"{len(pages)} pages, {len(found)} problems", sep="\n")
    return 1 if found else 0


if __name__ == "__main__":
    raise SystemExit(main(*sys.argv[1:]))
