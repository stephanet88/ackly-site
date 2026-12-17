#!/usr/bin/env python3
"""Ping IndexNow (Bing/Yandex and others) for HTML pages changed between two commits.

Usage:
  scripts/indexnow_changed.py [--base REF] [--head REF] [--dry-run]
  scripts/indexnow_changed.py --map PATH [PATH ...]
"""
import argparse
import json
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


def changed_html(base, head):
    out = subprocess.run(
        ["git", "diff", "--name-only", base, head, "--", "*.html"],
        check=True, capture_output=True, text=True,
    ).stdout
    return sorted({url_for_path(p) for p in out.splitlines() if p.strip()})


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
