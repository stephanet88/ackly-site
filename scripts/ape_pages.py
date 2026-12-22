#!/usr/bin/env python3
"""Build code-ape/ (hub + one French page per old APE code) and its sitemap entries from the public naf-2025 repo.

Usage: python3 scripts/ape_pages.py ../naf-2025
"""
import collections
import csv
import json
import pathlib
import re
import sys

ROOT = pathlib.Path(__file__).resolve().parent.parent
HOW_MANY = 200
CHECKED, CHECKED_FR = "2026-12-22", "22 décembre 2026"  # the day the official pages were last read
STOCK = "https://www.data.gouv.fr/datasets/base-sirene-des-entreprises-et-de-leurs-etablissements-siren-siret"
TABLE = "https://www.insee.fr/fr/information/8617910"
INSEE = "https://www.insee.fr/fr/information/9167164"
BERCY = "https://www.economie.gouv.fr/actualites/nouveau-code-ape-entreprises-verifiez-le-avant-le-1er-janvier"
FAQ = "https://www.insee.fr/fr/information/6790269?question=est-ce-que-je-peux-modifier-le-code-naf-2025-de-mon-entreprise"
REVISION = "https://www.insee.fr/fr/information/7614104"
ANNUAIRE = "https://annuaire-entreprises.data.gouv.fr/"
NBSP = "\u00a0"


def esc(text):
    return text.replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;").replace('"', "&quot;")


def num(n):
    return f"{n:,}".replace(",", NBSP)


def pct(n, total):
    s = f"{100 * n / total:.1f}".replace(".", ",")  # same rounding as frequences.csv
    if s == "100,0" and n < total:
        return f"plus de 99,9{NBSP}%"
    if s == "0,0" and n:
        return f"moins de 0,1{NBSP}%"
    return s + NBSP + "%"


def slug(code):
    return code.replace(".", "-").lower()


def short(label):
    """Official label, cut for a <title>."""
    s = re.sub(r" \(.*", "", label)
    if len(s) > 60:
        s = s[:60].rsplit(" ", 1)[0].rstrip(" ,;") + "…"
    return s if s[1:2].isupper() else s[0].lower() + s[1:]


def joined(codes):
    return codes[0] if len(codes) == 1 else ", ".join(codes[:-1]) + " et " + codes[-1]


def insee_text(text):
    """INSEE's own words, with its inline "- " and "• " bullets turned into lists."""
    head, *items = re.split(r"(?:^|(?<=\s)|(?<=,))[-–] ", text)
    head = head.strip()
    out = f"<p>{esc(head[0].upper() + head[1:])}</p>" if head else ""
    lis = []
    for item in items:
        first, *subs = item.split("•")
        sub = "".join(f"<li>{esc(s.strip(' ,;'))}</li>" for s in subs)
        lis.append(f"<li>{esc(first.strip(' ,;'))}{f'<ul>{sub}</ul>' if sub else ''}</li>")
    return out + (f"<ul>{''.join(lis)}</ul>" if lis else "")


def load(src):
    old = {x["id"]: x for x in json.loads((src / "naf-rev2.json").read_text())}
    new = {x["id"]: x["label"] for x in json.loads((src / "naf-2025.json").read_text())}
    text = {(r["naf_rev2"], r["naf_2025"]): r["contenu_commun"] for r in csv.DictReader((src / "correspondance.csv").open())}
    counts, total = collections.defaultdict(list), {}
    for r in csv.DictReader((src / "frequences.csv").open()):
        counts[r["naf_rev2"]].append((r["naf_2025"], int(r["entreprises"])))
        total[r["naf_rev2"]] = int(r["total_ancien_code"])
    young = {r["naf_rev2"]: [int(r[k]) for k in ("creees_avant", "hors_table_avant", "creees_depuis_sept_2025", "hors_table_depuis_sept_2025")]
             for r in csv.DictReader((src / "recentes.csv").open())}
    levels = list(csv.DictReader((src / "niveaux.csv").open()))
    section = {r["NIV5"]: (r["NIV1"], r["Libelle-NIV1"].capitalize()) for r in levels}
    top = sorted(total, key=lambda c: (-total[c], c))[:HOW_MANY]
    codes = {}
    for c in sorted(top):
        rows = sorted(counts[c], key=lambda x: (-x[1], x[0]))
        codes[c] = {
            "label": old[c]["label"], "table": old[c]["naf2025"], "total": total[c],
            "shown": [(n, k) for n, k in rows if k * 200 >= total[c]],  # 0.5 % and more
            "count": dict(rows), "young": young[c],
        }
    everyone = [sum(r[i] for c, r in young.items() if c != "81.10Z") for i in range(4)]  # condominiums would hide the rest
    return codes, new, text, section, sum(total[c] for c in top) / sum(total.values()), everyone


STYLE = """
  h1 { max-width: 20ch; font-size: clamp(2rem, 4.6vw, 3.4rem); }
  h2 + p, h3 + p { margin-top: .75rem; }
  h3 { margin-top: 2rem; }
  .counts { list-style: none; margin: 1.5rem 0; padding: 0; border-top: 2px solid var(--rule-strong); max-width: 40rem; }
  .counts li { display: grid; grid-template-columns: auto 1fr; gap: 0 1rem; align-items: baseline; padding: .8rem 0; border-bottom: 1px solid var(--rule); }
  .counts b { font: 600 1.35rem/1.2 var(--data); }
  .counts strong { font: 600 1.35rem/1.2 var(--data); text-align: right; }
  .counts span { grid-column: 1 / -1; }
  .counts small { grid-column: 1 / -1; color: var(--ink-2); font-size: .9rem; }
  .alert { background: var(--exception-wash); padding: 1rem; border-radius: 4px; }
  .insee { max-width: 65ch; color: var(--ink-2); }
  .insee ul { padding-left: 1.1rem; }
  .split summary { cursor: pointer; padding: .8rem 0; border-bottom: 1px solid var(--rule); max-width: 50rem; }
  .btn { display: inline-block; margin-top: 1.25rem; padding: .7rem 1.1rem; border-radius: 6px; font-weight: 600; text-decoration: none; background: var(--ink); color: #fff; }
  .lookup { margin-top: 1.5rem; max-width: 34rem; }
  .lookup label { display: block; font-weight: 600; margin-bottom: .35rem; }
  .lookup input { font: inherit; width: 100%; padding: .6rem .75rem; border: 1px solid var(--field-border); border-radius: 6px; }
  .lookup input:focus-visible { outline: 3px solid var(--focus); outline-offset: 2px; }
  .fixes b { font-family: var(--data); margin-right: .4rem; }
  .fixes small { display: block; color: var(--ink-2); font-weight: 400; }
"""

MARK = '<svg viewBox="0 0 20 20" aria-hidden="true"><circle cx="10" cy="10" r="8.6" fill="none" stroke="currentColor" stroke-width="2"/><path d="M6.2 10.4l2.6 2.6 5-5.4" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>'
ICON = "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 20 20'%3E%3Ccircle cx='10' cy='10' r='8.6' fill='none' stroke='%23996100' stroke-width='2'/%3E%3Cpath d='M6.2 10.4l2.6 2.6 5-5.4' fill='none' stroke='%23996100' stroke-width='2.2' stroke-linecap='round' stroke-linejoin='round'/%3E%3C/svg%3E"


def shell(path, title, description, main, script=""):
    up = "../" * path.count("/")
    url = f"https://ackly.app/{path}"
    main = re.sub(r"(?<=«) | (?=[»?:])", NBSP, main)  # French spacing: never a lone quote or "?" on a new line
    hub = "./" if path == "code-ape/" else "../"
    return f"""<!doctype html>
<html lang="fr">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>{esc(title)}</title>
<meta name="description" content="{esc(description)}">
<link rel="canonical" href="{url}">
<meta name="theme-color" content="#f5c242">
<meta property="og:type" content="website">
<meta property="og:locale" content="fr_FR">
<meta property="og:url" content="{url}">
<meta property="og:title" content="{esc(title)}">
<meta property="og:description" content="{esc(description)}">
<meta property="og:image" content="https://ackly.app/assets/og-ackly.png">
<meta name="twitter:card" content="summary_large_image">
<link rel="preload" href="{up}assets/fonts/barlow-600-latin.woff2" as="font" type="font/woff2" crossorigin>
<link rel="stylesheet" href="{up}assets/ackly.css">
<link rel="icon" href="{ICON}">
<style>{STYLE}</style>
</head>
<body class="watch">
<a class="skip" href="#main">Aller au contenu</a>

<header class="band">
  <div class="band__inner">
    <a class="mark" href="{up}" aria-label="Ackly, accueil">
      {MARK}
      <span>Ackly</span>
    </a>
    <nav aria-label="Codes APE">
      <ul>
        <li><a href="{hub}"{' aria-current="page"' if path == "code-ape/" else ""}>Tous les codes APE</a></li>
      </ul>
    </nav>
  </div>
</header>

<main id="main" class="sheet">
{main}
</main>

<footer class="foot">
  <div class="foot__inner">
    <p>Ackly · Stephane Toue · 3 Rue 1900, L-2157 Luxembourg</p>
    <p><a href="mailto:hello@ackly.app">hello@ackly.app</a> · <a href="{up}privacy.html">Confidentialité</a></p>
  </div>
</footer>
{script}<script>window.goatcounter={{no_onload:navigator.webdriver===true}}</script>
<script data-goatcounter="https://ackly.goatcounter.com/count" async src="https://gc.zgo.at/count.js"></script>
<script src="/assets/intent.js" defer></script>
</body>
</html>
"""


def headline(code, d):
    to, n = d["shown"][0]
    share = 100 * n / d["total"]
    if share >= 90:
        return f"{code} devient presque toujours {to}"
    if share >= 70:
        return f"{code} devient le plus souvent {to}"
    return f"{code} devient {to} dans {round(share)}{NBSP}% des cas"


def code_page(code, d, new, text, neighbours, codes):
    label, total, table = d["label"], d["total"], d["table"]
    to, first = d["shown"][0]
    bare = code.replace(".", "")
    most = "La plupart des entreprises qui l'avaient ont reçu" if first * 2 > total else "Le plus fréquent est"

    alert = ""
    if to not in table:
        alert = (f'<p class="alert"><strong>La table officielle de l\'Insee ne prévoit pas {to} pour {code}.</strong> '
                 f'Elle indique {joined(table)}. En réalité, {num(first)} entreprises sur {num(total)} ont reçu {to}.</p>')
    rows = ""
    for n, k in d["shown"]:
        off = "" if n in table else "<small>Pas prévu par la table officielle</small>"
        rows += f'<li><b>{n}</b><strong>{pct(k, total)}</strong><span>{esc(new[n])}</span><small>{num(k)} entreprises</small>{off}</li>\n'
    rest = total - sum(k for _, k in d["shown"])
    if rest:
        rows += f'<li><b>Autres codes</b><strong>{pct(rest, total)}</strong><small>{num(rest)} entreprises</small></li>\n'

    official = ""
    if not alert:
        listed = joined(table) if len(table) <= 5 else f"{len(table)} codes possibles, détaillés plus bas"
        official = f'<p>La <a href="{TABLE}">table officielle de l\'Insee</a> prévoit pour {code} : {listed}.</p>'
    nca = " (« n.c.a. » veut dire « non classé ailleurs »)" if "n.c.a" in new[to] else ""

    split = ""
    if len(table) > 1:
        blocks = ""
        for n in sorted(table, key=lambda n: (-d["count"].get(n, 0), n)):
            title = f"<b>{n}</b> {esc(new[n])}"
            body = f'<div class="insee">{insee_text(text[code, n])}</div>'
            blocks += f"<h3>{title}</h3>\n{body}\n" if len(table) <= 3 else f"<details><summary>{title}</summary>{body}</details>\n"
        hint = "Touchez un code pour lire ce qu'il contient. " if len(table) > 3 else ""
        split = f"""
  <section class="split" aria-labelledby="split-title">
    <h2 id="split-title">Quelle activité va dans quel code ?</h2>
    <p>La table officielle découpe {code} en {len(table)} codes, selon ce que vous faites. {hint}Voici les mots de l'Insee. « Sous-classe NAF rév. 2 » veut dire ancien code, « sous-classe NAF 2025 » nouveau code.</p>
{blocks}  </section>
"""

    recent, (before, odd_before, since, odd_since) = "", d["young"]
    if since >= 100 and odd_since >= 0.03 * since and odd_since * before > odd_before * since and to in table:
        recent = (f'<p class="alert"><strong>Votre entreprise est née depuis septembre 2025 ? Regardez de près.</strong> Parmi les entreprises en {code} '
                  f"créées depuis cette date, {pct(odd_since, since)} ont reçu un code que la table officielle ne prévoit pas, contre {pct(odd_before, before)} des plus anciennes.</p>")

    near = "".join(f'<li><a href="../{slug(c)}/"><b>{c}</b> {esc(codes[c]["label"])}</a></li>\n' for c in neighbours)
    main = f"""  <section aria-labelledby="hero-title">
    <dl class="waybill">
      <div><dt>Ancien code</dt><dd>{code} ou {bare}</dd></div>
      <div><dt>Nouveau code le plus fréquent</dt><dd>{to}</dd></div>
      <div><dt>À partir du</dt><dd>1er janvier 2027</dd></div>
    </dl>
    <h1 id="hero-title">{headline(code, d)}</h1>
    <p class="lede">Le code APE (ou NAF) {code}, « {esc(label)} », change le 1er janvier 2027. {most} {to}, « {esc(new[to])} »{nca}. Pour être sûr du vôtre, regardez ce que l'Insee a donné à votre entreprise.</p>
    <a class="btn" href="#mon-entreprise">Vérifier le mien</a>
  </section>

  <section aria-labelledby="counts-title">
    <h2 id="counts-title">Quel code ont reçu les entreprises en {code} ?</h2>
    <p>Au 1er décembre 2026, {num(total)} entreprises actives avaient le code {code}. Voici le nouveau code que l'Insee leur a donné.</p>
    {alert}
    <ul class="counts">
{rows}</ul>
    {official}
    <p class="source">Source : Insee, <a href="{STOCK}">fichier stock des entreprises</a> du 1er décembre 2026, entreprises actives (sociétés, indépendants, associations) ayant l'ancien et le nouveau code. Comptage Ackly.</p>
  </section>
{split}
  <section id="mon-entreprise" aria-labelledby="mine-title">
    <h2 id="mine-title">Et pour mon entreprise ?</h2>
    <p>Les chiffres plus haut parlent de l'ensemble des entreprises. Votre code exact est celui que l'Insee a donné à la vôtre. Vous pouvez le voir en ligne.</p>
    {recent}
    <ol>
      <li>Prenez votre numéro SIREN. Vous ne le connaissez pas ? Cherchez votre entreprise dans l'<a href="{ANNUAIRE}">Annuaire des Entreprises</a>.</li>
      <li>Allez sur <a href="https://sirene.gouv.fr/">sirene.gouv.fr</a> et regardez votre nouveau code APE.</li>
      <li>Vérifiez qu'il correspond à votre activité principale.</li>
    </ol>
    <h3>Le code ne va pas ?</h3>
    <p>Jusqu'au 31 décembre 2026, vous pouvez demander sa correction sur sirene.gouv.fr, en choisissant parmi les codes proposés. Avec un compte ProConnect, la demande est <a href="{FAQ}">traitée sous 24 heures</a>. Sans compte, vous téléchargez le document à la fin, vous le signez et vous l'envoyez à l'Insee : comptez jusqu'à 20 jours ouvrés.</p>
    <p>Aucun code proposé ne convient, et votre code actuel était déjà faux ? Vous pouvez <a href="{REVISION}">demander à l'Insee de réviser le code actuel</a>.</p>
    <p>L'Insee précise que le code APE sert aux statistiques et n'a pas de valeur légale.</p>
    <p>Les pages officielles : <a href="{INSEE}">l'Insee</a> et <a href="{BERCY}">le ministère de l'Économie</a>.</p>
  </section>

  <section aria-labelledby="near-title">
    <h2 id="near-title">Codes voisins</h2>
    <ul class="fixes">
{near}</ul>
    <p><a href="../">Voir tous les codes APE</a></p>
    <p class="source">Vous avez un logiciel ou un fichier clients avec ces codes ? Voyez la page <a href="../../naf-2025/">NAF 2025</a>.</p>
    <p class="source">Page indépendante, sans lien avec l'Insee. Vérifiée le {CHECKED_FR}.</p>
  </section>"""
    title = f"Code APE {code} ({short(label)}) : le nouveau code en 2027"
    description = f"{code} ou {bare}, {short(label)} : {pct(first, total)} des entreprises actives ont reçu le code {to}. Voyez les autres codes et comment vérifier le vôtre."
    return shell(f"code-ape/{slug(code)}/", title, description, main)


SEARCH = """<script>
(function () {
  var box = document.getElementById("recherche"), input = document.getElementById("q"), out = document.getElementById("nombre");
  function plain(s) { return s.normalize("NFD").replace(/[\\u0300-\\u036f]/g, "").replace(/(\\d\\d)\\./g, "$1").toLowerCase(); }
  var rows = [].map.call(document.querySelectorAll("[data-code]"), function (li) { return [li, plain(li.dataset.code + " " + li.textContent)]; });
  box.hidden = false;
  input.addEventListener("input", function () {
    var words = plain(input.value).split(/\\s+/).filter(Boolean), found = 0;
    rows.forEach(function (r) {
      var ok = words.every(function (w) { return r[1].indexOf(w) >= 0; });
      r[0].hidden = !ok; if (ok) found++;
    });
    document.querySelectorAll("[data-section]").forEach(function (s) { s.hidden = !s.querySelector("[data-code]:not([hidden])"); });
    out.textContent = !words.length ? "" : found ? found + (found > 1 ? " codes trouvés." : " code trouvé.") : "Rien parmi ces codes. Essayez un autre mot, ou la recherche complète en bas de page.";
  });
})();
</script>
"""


def hub_page(codes, section, share, everyone):
    groups = collections.defaultdict(list)
    for c, d in codes.items():
        groups[section[d["shown"][0][0]]].append(c)
    body = ""
    for (letter, name), members in sorted(groups.items()):
        items = "".join(
            f'<li data-code="{c}"><a href="{slug(c)}/"><b>{c}</b> {esc(codes[c]["label"])}<small>Le plus souvent {codes[c]["shown"][0][0]} en 2027</small></a></li>\n'
            for c in members)
        body += f"""
  <section data-section aria-labelledby="s-{letter}">
    <h2 id="s-{letter}">{esc(name)}</h2>
    <ul class="fixes">
{items}</ul>
  </section>"""
    main = f"""  <section aria-labelledby="hero-title">
    <h1 id="hero-title">Quel est votre nouveau code APE en 2027 ?</h1>
    <p class="lede">Tous les codes APE (ou NAF) changent le 1er janvier 2027. Trouvez votre ancien code : la page montre quel nouveau code l'Insee a donné aux entreprises qui l'avaient. Voici les {len(codes)} codes les plus courants, qui couvrent {round(100 * share)}{NBSP}% des entreprises actives.</p>
    <p class="alert"><strong>Votre entreprise est née depuis septembre 2025 ? Vérifiez la vôtre en premier.</strong> {pct(everyone[3], everyone[2])} de ces entreprises ont reçu un code que la table officielle de l'Insee ne prévoit pas, contre {pct(everyone[1], everyone[0])} des plus anciennes (copropriétés à part). Une correction se demande sur <a href="https://sirene.gouv.fr/">sirene.gouv.fr</a> jusqu'au 31 décembre 2026.</p>
    <div class="lookup" id="recherche" hidden>
      <label for="q">Votre ancien code, ou un mot de votre métier</label>
      <input id="q" type="search" autocomplete="off" spellcheck="false" placeholder="56.10C ou boulangerie">
      <p id="nombre" aria-live="polite"></p>
    </div>
  </section>{body}

  <section aria-labelledby="other-title">
    <h2 id="other-title">Votre code n'est pas dans la liste ?</h2>
    <p>La <a href="../naf-2025/#verifier">recherche complète</a> connaît tous les anciens codes. Et pour le code exact de votre entreprise, allez sur <a href="https://sirene.gouv.fr/">sirene.gouv.fr</a> avec votre numéro SIREN.</p>
    <p class="source">Source : Insee, <a href="{STOCK}">fichier stock des entreprises</a> du 1er décembre 2026. Page indépendante, sans lien avec l'Insee. Vérifiée le {CHECKED_FR}.</p>
  </section>"""
    return shell("code-ape/", "Nouveau code APE 2027 : cherchez votre ancien code",
                 "Tous les codes APE changent le 1er janvier 2027. Cherchez votre ancien code ou votre métier et voyez le nouveau code que l'Insee a donné aux entreprises.",
                 main, SEARCH)


def sitemap(codes):
    path = ROOT / "sitemap.xml"
    lines = [x for x in path.read_text().splitlines(keepends=True) if "ackly.app/code-ape/" not in x]
    urls = ["code-ape/"] + [f"code-ape/{slug(c)}/" for c in codes]
    end = next(i for i, x in enumerate(lines) if "</urlset>" in x)
    lines[end:end] = [f"  <url><loc>https://ackly.app/{u}</loc><lastmod>{CHECKED}</lastmod></url>\n" for u in urls]
    path.write_text("".join(lines))


def main(src, only=None):
    """only: a few codes to write for a first look; the sitemap is then left alone."""
    codes, new, text, section, share, everyone = load(pathlib.Path(src))
    out, order = ROOT / "code-ape", list(codes)
    for i, c in enumerate(order):
        if only and c not in only:
            continue
        start = min(max(i - 2, 0), len(order) - 5)
        neighbours = [x for x in order[start:start + 5] if x != c]
        folder = out / slug(c)
        folder.mkdir(parents=True, exist_ok=True)
        (folder / "index.html").write_text(code_page(c, codes[c], new, text, neighbours, codes))
    out.mkdir(exist_ok=True)
    (out / "index.html").write_text(hub_page(codes, section, share, everyone))
    if not only:
        sitemap(codes)
    print(f"{len(only or codes)} code pages, {100 * share:.1f} % of companies")


if __name__ == "__main__":
    main(sys.argv[1])
