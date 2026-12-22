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
import urllib.request

HOST = "ackly.app"
KEY = "a16637a9901fc4eb15512b572f30bcf6"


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
    return sorted({url_for_path(p) for p in out.splitlines() if p.strip() and says(head, p) not in (None, says(base, p))})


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

    urls = changed_html(args.base, args.head)
    if not urls:
        print("indexnow: no changed html pages")
        return 0
    if args.dry_run:
        for url in urls:
            print(url)
        return 0
    try:
        status = ping(urls)
        print(f"indexnow: {status} for {len(urls)} urls")
    except Exception as exc:
        print(f"indexnow: failed ({exc})")
    return 0


if __name__ == "__main__":
    sys.exit(main())
