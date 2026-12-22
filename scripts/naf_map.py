#!/usr/bin/env python3
"""Build naf-2025/correspondance.json from INSEE's official table (Correspondances_NAFrev2-NAF2025.xlsx).

Usage: scripts/naf_map.py table.xlsx > naf-2025/correspondance.json
"""
import collections
import html
import json
import re
import sys
import zipfile

CODE = re.compile(r"^\d{2}\.\d{2}[A-Z]$")


def pairs(path):
    z = zipfile.ZipFile(path)
    items = re.findall(r"(?s)<si>(.*?)</si>", z.read("xl/sharedStrings.xml").decode())
    strings = [html.unescape("".join(re.findall(r"<t[^>]*>([^<]*)</t>", x))) for x in items]
    sheet = z.read("xl/worksheets/sheet1.xml").decode()
    for row in re.findall(r"(?s)<row [^>]*>(.*?)</row>", sheet):
        cells = [strings[int(v)] if 't="s"' in a else v for a, v in re.findall(r"(?s)<c ([^>]*)>.*?<v>(.*?)</v>", row)]
        codes = [c.strip() for c in cells if CODE.match(c.strip())]
        if len(codes) >= 2:
            yield codes[0], codes[1]


def main():
    old, new = collections.defaultdict(set), collections.defaultdict(set)
    for a, b in pairs(sys.argv[1]):
        old[a].add(b)
        new[b].add(a)
    show = lambda m: {k: sorted(m[k]) for k in sorted(m)}
    json.dump({
        "source": "Insee, table de correspondance NAF rév. 2 / NAF 2025, https://www.insee.fr/fr/information/8617910",
        "naf_rev2_vers_naf_2025": show(old), "naf_2025_vers_naf_rev2": show(new),
    }, sys.stdout, ensure_ascii=False, indent=0)


if __name__ == "__main__":
    main()
