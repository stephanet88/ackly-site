#!/usr/bin/env python3
"""Ping IndexNow (Bing/Yandex and others) for HTML pages changed between two commits.

Usage:
  scripts/indexnow_changed.py [--base REF] [--head REF] [--dry-run]
  scripts/indexnow_changed.py --map PATH [PATH ...]
"""
import argparse
import json
import re
import subprocess
import sys
import time
import urllib.request

HOST = "ackly.app"
KEY = "896e467a4988e8dee71e1ea194f82f20"


def url_for_path(path):
    if path == "index.html":
        return f"https://{HOST}/"
    if path.endswith("/index.html"):
        return f"https://{HOST}/{path[:-len('/index.html')]}/"
    return f"https://{HOST}/{path}"


def says(ref, path):
    """What a reader gets from a page: title, description and body. None when it is missing or kept out of search."""
    r = subprocess.run(["git", "show", f"{ref}:{path}"], capture_output=True, text=True)
    if r.returncode or 'name="robots" content="noindex' in r.stdout:
        return None
    return re.findall(r"<title>.*?</title>|<meta name=\"description\"[^>]*>|<main.*?</main>", r.stdout, re.S)


def changed_html(base, head):
    """Only pages whose own words changed: a new header or footer on every page is not news for a search engine."""
    out = subprocess.run(
        ["git", "diff", "--name-only", base, head, "--", "*.html"],
        check=True, capture_output=True, text=True,
    ).stdout
    return sorted(p for p in out.splitlines() if p.strip() and says(head, p) not in (None, says(base, p)))


def news(paths):
    """One dated sentence on 200 code pages is not 200 news for Bing: then only the hub, the questions and the other pages go out."""
    codes = [p for p in paths if re.match(r"code-ape/\d", p)]
    return [p for p in paths if p not in codes] if len(codes) > 20 else paths


def online(head, path):
    """Is this very version what a visitor gets? GitHub needs about a minute after a push, and until then a new page is a 404."""
    want = subprocess.run(["git", "show", f"{head}:{path}"], capture_output=True).stdout
    try:
        with urllib.request.urlopen(f"{url_for_path(path)}?v={int(time.time())}", timeout=15) as res:
            return res.read() == want
    except OSError:
        return False


def wait_online(paths, check, tries=40, pause=10):
    """The pages that are up, in the order they came. Asks again for the others, gives up after about seven minutes."""
    up, left = [], list(paths)
    for i in range(tries):
        now = [p for p in left if check(p)]
        up, left = up + now, [p for p in left if p not in now]
        if not left:
            break
        time.sleep(pause)
    return up, left


def ping(urls):
    body = json.dumps({
        "host": HOST,
        "key": KEY,
        "keyLocation": f"https://{HOST}/{KEY}.txt",
        "urlList": urls,
    }).encode()
    req = urllib.request.Request(
        "https://api.indexnow.org/indexnow",
        data=body,
        headers={"Content-Type": "application/json; charset=utf-8"},
    )
    with urllib.request.urlopen(req, timeout=20) as res:
        return res.status


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--base", default="origin/main")
    ap.add_argument("--head", default="HEAD")
    ap.add_argument("--dry-run", action="store_true")
    ap.add_argument("--map", nargs="+", metavar="PATH")
    args = ap.parse_args()

    if args.map:
        for path in args.map:
            print(url_for_path(path))
        return 0

    paths = news(changed_html(args.base, args.head))
    if not paths:
        print("indexnow: no changed html pages")
        return 0
    if args.dry_run:
        for path in paths:
            print(url_for_path(path))
        return 0
    up, late = wait_online(paths, lambda p: online(args.head, p))
    if late:
        print(f"indexnow: not online yet, not sent: {late}")
    if not up:
        return 0
    urls = [url_for_path(p) for p in up]
    try:
        status = ping(urls)
        print(f"indexnow: {status} for {len(urls)} urls")
    except Exception as exc:
        print(f"indexnow: failed ({exc})")
    return 0


if __name__ == "__main__":
    sys.exit(main())
