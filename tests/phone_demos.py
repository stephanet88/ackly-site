"""Every page and every dialog of the demos on a phone, with the checks of layout.py. Run: python tests/phone_demos.py [demo or folder ...]  (needs playwright and Chrome)
Follows all links inside a demo, presses each kind of button, and looks again at 390, 375 and 320 pixels. A folder outside this site works too."""
import concurrent.futures, functools, http.server, json, pathlib, re, sys, threading, time
sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
from layout import FIND, ROOT, Quiet
from playwright.sync_api import sync_playwright

DEMOS = re.findall(r'"([\w-]+-demo)"', re.search(r"DEMOS = \((.*?)\)", (ROOT / "scripts/frame.py").read_text())[1])
LINKS = """() => [...document.querySelectorAll('a[href]')].map(a => new URL(a.getAttribute('href'), location)).filter(u => u.origin === location.origin).map(u => u.pathname + u.search + u.hash)"""
OPEN = "() => !!document.querySelector('dialog[open]')"
BUTTONS = "() => [...document.querySelectorAll('button')].filter(b => b.offsetParent && !b.disabled && !b.closest('dialog, header, nav')).map(b => (b.getAttribute('aria-label') || b.textContent).trim())"
SECONDS = 50  # for one demo, all its pages first and then their buttons, so that one with a thousand pages stops in time


def look(folder):
    root, name = (ROOT / folder).parent, pathlib.Path(folder).name  # a full path stays what it is
    srv = http.server.ThreadingHTTPServer(("127.0.0.1", 0), functools.partial(Quiet, directory=root))
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    base, found, dialogs, pressed, end = f"http://127.0.0.1:{srv.server_port}", {}, 0, set(), time.time() + SECONDS
    with sync_playwright() as pw:
        browser = pw.chromium.launch(channel="chrome")
        ctx = browser.new_context(viewport={"width": 390, "height": 844}, reduced_motion="reduce", accept_downloads=True)
        ctx.route("**/*", lambda r: r.continue_() if "127.0.0.1" in r.request.url else r.abort())
        page = ctx.new_page()
        page.on("filechooser", lambda c: None)

        def check(where):
            for width in (390, 375, 320):
                page.set_viewport_size({"width": width, "height": 844})
                page.wait_for_timeout(40)
                for line in page.evaluate(FIND):
                    found.setdefault(re.sub(r"\d+", "0", line), f"{width} {where}: {line}")  # one line per kind of fault, not one per row of a table
            page.set_viewport_size({"width": 390, "height": 844})

        def go(path):
            answer = page.goto(base + path, wait_until="load")
            assert not answer or answer.ok, f"{path} answers {answer.status}"  # no answer = only the part after # changed
            page.wait_for_timeout(250)

        todo, seen = [f"/{name}/"], []
        while todo and time.time() < end:
            path = todo.pop(0)
            kind = re.match(r"/[^/]+/(#/)?[^/?#]*", path)[0]  # a hundred pages from one mould: eight of them are enough
            if path in seen or sum(s.startswith(kind) for s in seen) > 7 or re.search(r"\.(?!html)\w+$", path.split("#")[0].split("?")[0]):
                continue
            seen.append(path)
            go(path)
            check(path)
            todo += [p for p in page.evaluate(LINKS) if p.startswith(f"/{name}/") and p not in seen]
        unseen = len(set(todo) - set(seen))
        for path in seen:
            if time.time() > end:
                unseen += 1
                continue
            go(path)
            for label in page.evaluate(BUTTONS):
                if label in pressed or not label or time.time() > end or sum(l.split()[0] == label.split()[0] for l in pressed) > 3:  # "Change ..." on forty rows: four are enough
                    continue
                pressed.add(label)
                page.evaluate("t => [...document.querySelectorAll('button')].find(b => b.offsetParent && (b.getAttribute('aria-label') || b.textContent).trim() === t)?.click()", label)
                page.wait_for_timeout(120)
                if page.evaluate(OPEN):
                    dialogs += 1
                check(f'{path} after "{label[:30]}"')
                go(path)
        browser.close()
    return name, len(seen), dialogs, len(pressed), unseen, [f"{name} {line}" for line in found.values()]


def main(*folders):
    bad = 0
    with concurrent.futures.ProcessPoolExecutor(4) as pool:
        for name, pages, dialogs, pressed, unseen, found in pool.map(look, folders or DEMOS[::-1]):
            print(f"{name}: {pages} pages, {pressed} buttons pressed, {dialogs} dialogs, {len(found)} problems" + f" (time was up with {unseen} pages to go)" * bool(unseen), *found, sep="\n  ")
            bad += len(found)
    return 1 if bad else 0


if __name__ == "__main__":
    raise SystemExit(main(*sys.argv[1:]))
