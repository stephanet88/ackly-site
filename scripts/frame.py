#!/usr/bin/env python3
"""One header and one footer for every Ackly page: python3 scripts/frame.py writes them, --check fails when a page is off."""
import pathlib
import re
import sys

ROOT = pathlib.Path(__file__).resolve().parents[1]
DEMOS = ("archive-demo", "directory-demo", "standards-demo", "weber-demo", "river-demo", "edna-demo", "chase-trails")  # they stand for a client's own site
MARK = ('<svg viewBox="0 0 20 20" aria-hidden="true"><circle cx="10" cy="10" r="8.6" fill="none" stroke="currentColor" stroke-width="2"/>'
        '<path d="M6.2 10.4l2.6 2.6 5-5.4" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>')
GRANTS = ("/watershed-map/", "/community-archive/")
WORDS = {
    "en": {
        "home": "Ackly, home", "nav": "Main", "privacy": "Privacy",
        "note": "Independent. Not affiliated with any agency, fund or company named on this site.",
        "menu": [("River maps", "/watershed-map/"), ("Archives", "/community-archive/"), ("Software", "/#software"), ("Free tools", "/#tools"), ("Contact", "/#contact")],
        "foot": [("For groups with a grant", [("River map and water numbers", "/watershed-map/"), ("Online archive", "/community-archive/")]),
                 ("For software teams", [("New French business codes", "/naf-2025/"), ("PostgreSQL help", "/postgresql/"), ("Move to European servers", "/eu-ops/"), ("PostgreSQL 14 on AWS", "/rds/"), ("Shopify app fix", "/compliance/")]),
                 ("Free tools", [("eBay stock checker", "/check/"), ("AWS bill calculator", "/aws-tax/"), ("PostgreSQL 14, host by host", "/postgresql-14/"), ("What PostgreSQL help costs", "/postgresql-cost/"), ("Unpaid database bill", "/database-unpaid-bill/"), ("Old USGS water links", "/usgs-waterservices/"), ("eBay API shutdown", "/ebay-trading-api/"), ("Shopify deadlines", "/deadlines/"), ("European company lookup", "/companygraph/"), ("New APE codes (French)", "/code-ape/")]),
                 ("Shopify apps", [("Watch", "/watch/"), ("Backup", "/backup/")])],
    },
    "grants": {  # a grant writer who sees Shopify apps and an eBay checker in the footer thinks side project (bs1, 23 Dec)
        "home": "Ackly, home", "nav": "Main", "privacy": "Privacy",
        "note": "Independent. Not affiliated with any agency, fund or company named on this site.",
        "menu": [("River maps", "/watershed-map/"), ("Archives", "/community-archive/"), ("Contact", "mailto:hello@ackly.app")],
        "foot": [("For groups with a grant", [("River map and water numbers", "/watershed-map/"), ("Online archive", "/community-archive/")]),
                 ("Ackly", [("Everything I make", "/")])],
    },
    "fr": {
        "home": "Ackly, accueil", "nav": "Menu", "privacy": "Confidentialité",
        "note": "Page indépendante, sans lien avec l'Insee ni avec les organismes cités.",
        "menu": [("Codes APE", "/code-ape/"), ("NAF 2025", "/naf-2025/"), ("Tout Ackly (en anglais)", "/")],
        "foot": [("Nouveaux codes 2027", [("Trouver son code APE", "/code-ape/"), ("Réparer un logiciel", "/naf-2025/")]),
                 ("En anglais", [("Serveurs européens", "/eu-ops/"), ("Données des entreprises", "/companygraph/"), ("Toutes les offres", "/")])],
    },
}


def header(url: str, lang: str = "en") -> str:
    w = WORDS[lang]
    items = "".join(f'<li><a href="{u}"{" aria-current=\"page\"" if u == url else ""}>{t}</a></li>' for t, u in w["menu"])
    return (f'<header class="band">\n  <div class="band__inner">\n    <a class="mark" href="/" aria-label="{w["home"]}">{MARK}<span>Ackly</span></a>\n'
            f'    <nav aria-label="{w["nav"]}"><ul>{items}</ul></nav>\n  </div>\n</header>')


def footer(lang: str = "en") -> str:
    w = WORDS[lang]
    cols = "\n".join(f'    <div><p class="foot__title">{t}</p><ul>{"".join(f"<li><a href=\"{u}\">{n}</a></li>" for n, u in links)}</ul></div>' for t, links in w["foot"])
    return (f'<footer class="foot">\n  <div class="foot__inner">\n{cols}\n    <div class="foot__who"><p>Ackly · Stephane Toue<br>3 Rue 1900, L-2157 Luxembourg</p>'
            f'<p><a href="mailto:hello@ackly.app">hello@ackly.app</a> · <a href="/privacy.html">{w["privacy"]}</a></p><p>{w["note"]}</p></div>\n  </div>\n</footer>')


def w_skip(lang: str) -> str:
    return {"fr": "Aller au contenu"}.get(lang, "Skip to content")


def frame(html: str, url: str) -> str:
    lang = "fr" if re.search(r'<html[^>]*lang="fr"', html) else "grants" if url in GRANTS else "en"
    head, foot = header(url, lang), footer(lang)
    html, n = re.subn(r'<header class="(?:band|top)">.*?</header>', lambda _: head, html, count=1, flags=re.S)
    if not n:
        html = re.sub(r"<main\b", lambda _: head + "\n\n<main", html, count=1)
    html, n = re.subn(r'<footer class="foot">.*?</footer>', lambda _: foot, html, count=1, flags=re.S)
    if not n:
        html = html.replace("</main>", "</main>\n\n" + foot, 1)
    if not re.search(r"<main[^>]*\bid=", html):
        html = re.sub(r"<main\b", '<main id="main"', html, count=1)
    if 'class="skip"' not in html:
        target = re.search(r'<main[^>]*\bid="([^"]+)"', html)[1]
        html = re.sub(r"(<body[^>]*>)", rf'\1\n<a class="skip" href="#{target}">{w_skip(lang)}</a>\n', html, count=1)
    return html


def pages():
    for p in sorted(ROOT.rglob("*.html")):
        rel = p.relative_to(ROOT)
        if rel.parts[0] not in DEMOS + (".git", "node_modules") and rel.parent.name != "example":  # an example is a finished document
            yield p, "/" + rel.as_posix().removesuffix("index.html")


def main(argv: list[str]) -> int:
    off = []
    for p, url in pages():
        old = p.read_text()
        new = frame(old, url)
        if new != old:
            off.append(url)
            if "--check" not in argv:
                p.write_text(new)
    print(f"{len(off)} pages {'are off' if '--check' in argv else 'updated'}", *off[:8])
    return 1 if off and "--check" in argv else 0


if __name__ == "__main__":
    raise SystemExit(main(sys.argv[1:]))
