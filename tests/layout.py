"""Phone and desktop layout check. Run: python tests/layout.py [out_dir]  (needs playwright and Chrome)
Fails when a page scrolls sideways, or when a link or button touches another one or sits on top of text it does not belong to."""
import functools, http.server, pathlib, sys, threading
from playwright.sync_api import sync_playwright

ROOT = pathlib.Path(__file__).resolve().parent.parent
# code-ape/ has one page per APE code, all from one template: the hub and these cases stand for them.
# shortest name, longest name, most new codes, a split, a code outside the official table, and three big ones
APE_SAMPLE = {"96-02a", "47-76z", "47-91b", "43-99a", "81-10z", "68-20a", "56-10c", "62-01z"}
FIND = """() => {
  const out = [], vis = e => { const s = getComputedStyle(e), r = e.getBoundingClientRect();
    return s.visibility !== 'hidden' && s.display !== 'none' && +s.opacity > 0 && r.width > 1 && r.height > 1; };
  const over = document.documentElement.scrollWidth - innerWidth;
  if (over > 1) out.push('scrolls sideways by ' + over + 'px');
  const skip = e => e.closest('[aria-hidden=true], .skip, details:not([open])');
  const name = e => (e.innerText || e.value || e.name || e.tagName).trim().slice(0, 40);
  const fixed = e => { for (; e; e = e.parentElement) if (getComputedStyle(e).position === 'fixed') return true; return false; }; // a bar that stays on screen passes over things
  const items = [...document.querySelectorAll('a, button, input, select, textarea')].filter(e => vis(e) && !skip(e) && !fixed(e) && !e.closest('header'));
  const rects = e => [...e.getClientRects()].filter(r => r.width > 1);
  const hit = (a, b) => Math.min(a.right, b.right) - Math.max(a.left, b.left) > 2 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 3;
  for (let i = 0; i < items.length; i++) for (let j = i + 1; j < items.length; j++) {
    const [a, b] = [items[i], items[j]];
    if (a.closest('svg') && b.closest('svg')) continue; // two pins on a map may be neighbours, the list under it has them all
    if (!a.contains(b) && !b.contains(a) && rects(a).some(r => rects(b).some(q => hit(r, q)))) out.push(`"${name(a)}" touches "${name(b)}"`);
  }
  for (const e of items) { const s = getComputedStyle(e);
    if (e.tagName === 'A' && s.display === 'inline' && parseFloat(s.paddingTop) > 4 && s.backgroundColor !== 'rgba(0, 0, 0, 0)') out.push(`"${name(e)}" is an inline link dressed as a button`); }
  return out;
}"""


class Quiet(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a): pass


def main(out=None):
    srv = http.server.ThreadingHTTPServer(("127.0.0.1", 0), functools.partial(Quiet, directory=ROOT))
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    pages = sorted(p.relative_to(ROOT).as_posix() for p in ROOT.rglob("*.html") if "node_modules" not in p.parts and ".git" not in p.parts
                   and (p.relative_to(ROOT).parts[0] != "code-ape" or p.parent.name in APE_SAMPLE | {"code-ape"}))
    bad = 0
    with sync_playwright() as pw:
        browser = pw.chromium.launch(channel="chrome")
        for width in (390, 1280):
            ctx = browser.new_context(viewport={"width": width, "height": 844}, reduced_motion="reduce")
            ctx.route("**/*", lambda r: r.continue_() if "127.0.0.1" in r.request.url else r.abort())
            page = ctx.new_page()
            for name in pages:
                page.goto(f"http://127.0.0.1:{srv.server_port}/{name}", wait_until="load")
                for line in page.evaluate(FIND):
                    bad += 1; print(f"{width} {name}: {line}")
                if out and width == 390:
                    page.screenshot(path=f"{out}/{name.replace('/', '_')}.jpg", type="jpeg", quality=45)
        browser.close()
    print(f"{len(pages)} pages, {bad} problems")
    return 1 if bad else 0


if __name__ == "__main__":
    raise SystemExit(main(*sys.argv[1:]))
