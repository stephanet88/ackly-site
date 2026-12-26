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

from frame import footer, header

ROOT = pathlib.Path(__file__).resolve().parent.parent
HOW_MANY = 200
# Counted by hand in the Insee stock file of 1 December 2026, second read 23 December.
MORE = {"56.10A": " Sur ces 2 884 codes inattendus, 932 sont 56.30Y, celui des bars : près d'un sur trois."}
CHECKED, CHECKED_FR = "2026-12-23", "23 décembre 2026"  # the day the official pages were last read
STOCK = "https://www.data.gouv.fr/datasets/base-sirene-des-entreprises-et-de-leurs-etablissements-siren-siret"
TABLE = "https://www.insee.fr/fr/information/8617910"
NAF = "https://www.insee.fr/fr/information/8181066"
INSEE = "https://www.insee.fr/fr/information/9167164"
COMM = "https://www.insee.fr/fr/information/8727948"
BERCY = "https://www.economie.gouv.fr/actualites/nouveau-code-ape-entreprises-verifiez-le-avant-le-1er-janvier"
FAQ_BASE = "https://www.insee.fr/fr/information/6790269?question="
FAQ = FAQ_BASE + "est-ce-que-je-peux-modifier-le-code-naf-2025-de-mon-entreprise"
FAQ_DEMARCHES = FAQ_BASE + "ai-je-des-demarches-a-effectuer-suite-a-l-entree-en-vigueur-de-la-naf-2025"
FAQ_CONNAITRE = FAQ_BASE + "comment-connaitre-un-code-ape-en-nouvelle-naf"
FAQ_MODIFIER = FAQ
FAQ_QUI = FAQ_BASE + "qui-est-concerne-par-la-revision-de-la-naf-et-un-changement-de-code-ape"
FAQ_CONSEIL = FAQ_BASE + "l-insee-peut-il-me-conseiller-sur-mon-code-ape"
REVISION = "https://www.insee.fr/fr/information/7614104"
ANNUAIRE = "https://annuaire-entreprises.data.gouv.fr/"
A18780 = "https://entreprendre.service-public.gouv.fr/actualites/A18780"
A19192 = "https://entreprendre.service-public.gouv.fr/actualites/A19192"
F33050 = "https://entreprendre.service-public.gouv.fr/vosdroits/F33050"
F33665 = "https://entreprendre.service-public.gouv.fr/vosdroits/F33665"
F31808 = "https://entreprendre.service-public.gouv.fr/vosdroits/F31808"
F37351 = "https://entreprendre.service-public.gouv.fr/vosdroits/F37351"
R75416 = "https://entreprendre.service-public.gouv.fr/vosdroits/R75416"
BOFIP = "https://bofip.impots.gouv.fr/bofip/11833-PGP.html/identifiant%3DBOI-BIC-CHAMP-80-10-85-20260708"
TABLE_XLSX = "https://www.insee.fr/fr/statistiques/fichier/8181066/Correspondances_NAFrev2-NAF2025.xlsx"
ARTISANAT = "https://www.artisanat.fr/magazine/actus/refonte-nafa-ce-qui-change-artisans-en-2027"
SIMU_NAFA = "https://data.artisanat.fr/simulateur/"
QUESTIONS = "code-ape/questions/"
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
  .more { margin: .9rem 0 0; }
  .faq { margin-top: 1.5rem; }
"""

ICON = "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 20 20'%3E%3Ccircle cx='10' cy='10' r='8.6' fill='none' stroke='%23996100' stroke-width='2'/%3E%3Cpath d='M6.2 10.4l2.6 2.6 5-5.4' fill='none' stroke='%23996100' stroke-width='2.2' stroke-linecap='round' stroke-linejoin='round'/%3E%3C/svg%3E"


NOINDEX = '\n<meta name="robots" content="noindex, follow">'
CLEAR = 0.97  # from here on nearly everybody got the same code: the hub answers it, see hidden()


def clear(d):
    return d["shown"][0][1] >= CLEAR * d["total"]


def hidden(d):
    """Plain answer and few companies: thin page, out of search. Big ones stay in, people type the exact number (sq1, 23 Dec)."""
    return clear(d) and d["total"] < 100_000


def breadcrumb(items):
    return {
        "@context": "https://schema.org",
        "@type": "BreadcrumbList",
        "itemListElement": [{"@type": "ListItem", "position": i + 1, "name": name, "item": url}
                            for i, (name, url) in enumerate(items)],
    }


def shell(path, title, description, main, script="", index=True, ld=None):
    up = "../" * path.count("/")
    url = f"https://ackly.app/{path}"
    main = re.sub(r"(?<=«) | (?=[»?:])", NBSP, main)  # French spacing: never a lone quote or "?" on a new line
    hub = "./" if path == "code-ape/" else "../"
    ld_tag = f'<script type="application/ld+json">{json.dumps(ld, ensure_ascii=False, separators=(",", ":"))}</script>\n' if ld else ""
    return f"""<!doctype html>
<html lang="fr">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>{esc(title)}</title>
<meta name="description" content="{esc(description)}">
<link rel="canonical" href="{url}">{"" if index else NOINDEX}
<meta name="theme-color" content="#f5c242">
<meta property="og:type" content="website">
<meta property="og:locale" content="fr_FR">
<meta property="og:url" content="{url}">
<meta property="og:title" content="{esc(title)}">
<meta property="og:description" content="{esc(description)}">
<meta property="og:image" content="https://ackly.app/assets/og-ackly.png">
<meta name="twitter:card" content="summary_large_image">
{ld_tag}<link rel="preload" href="{up}assets/fonts/barlow-600-latin.woff2" as="font" type="font/woff2" crossorigin>
<link rel="stylesheet" href="{up}assets/ackly.css">
<link rel="icon" href="{ICON}">
<style>{STYLE}</style>
</head>
<body class="watch">
<a class="skip" href="#main">Aller au contenu</a>

{header("/" + path, "fr")}

<main id="main" class="sheet">
{main}
</main>

{footer("fr")}
{script}<script>window.goatcounter={{no_onload:navigator.webdriver===true||Intl.DateTimeFormat().resolvedOptions().timeZone==="Europe/Luxembourg"}}</script>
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
                 f'Elle indique {joined(table)}. En réalité, {num(first)} entreprises sur {num(total)} ont reçu {to}. '
                 f'Ce n\'est pas forcément une erreur : l\'Insee attribue le code à partir de l\'activité déclarée. '
                 f'Vérifiez le libellé ; s\'il ne correspond pas à votre activité, demandez la correction. '
                 f'Nous n\'avons pas trouvé d\'explication officielle de cet écart.</p>')
    rows = ""
    for n, k in d["shown"]:
        off = "" if n in table else "<small>Hors table officielle (pas forcément une erreur)</small>"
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

    recent, early, (before, odd_before, since, odd_since) = "", "", d["young"]
    if since >= 100 and odd_since >= 0.03 * since and odd_since * before > odd_before * since and to in table:
        recent = (f'<p class="alert"><strong>Votre entreprise est née depuis septembre 2025 ? Regardez de près.</strong> Parmi les entreprises en {code} '
                  f"créées depuis cette date, {pct(odd_since, since)} ont reçu un code que la table officielle ne prévoit pas, contre {pct(odd_before, before)} des plus anciennes.{MORE.get(code, "")}</p>")
        early = (f'\n    <p>Entreprise créée depuis septembre 2025 ? {pct(odd_since, since)} ont reçu un code que la table officielle ne prévoit pas. '
                 '<a href="#mon-entreprise">Regardez de près</a>.</p>')

    copro = ('\n    <p>Vous cherchez le code d\'une copropriété ? 81.10Z est celui de nombreux syndicats de copropriété. '
             'La table officielle indique 81.10Y, mais le stock Insee montre surtout 94.99Y.</p>') if code == "81.10Z" else ""
    near = "".join(f'<li><a href="../{slug(c)}/"><b>{c}</b> {esc(codes[c]["label"])}</a></li>\n' for c in neighbours)
    main = f"""  <section aria-labelledby="hero-title">
    <dl class="waybill">
      <div><dt>Ancien code</dt><dd>{code} ou {bare}</dd></div>
      <div><dt>Nouveau code le plus fréquent</dt><dd>{to}</dd></div>
      <div><dt>À partir du</dt><dd>1er janvier 2027</dd></div>
    </dl>
    <h1 id="hero-title">{headline(code, d)}</h1>
    <p class="lede">Le code APE (ou NAF) {code}, « {esc(label)} », change le 1er janvier 2027. {most} {to}, « {esc(new[to])} »{nca}. Le changement est automatique. Pour être sûr du vôtre, regardez ce que l'Insee a donné à votre entreprise.</p>{early}{copro}
    <a class="btn" href="#mon-entreprise">Vérifier le mien</a>
  </section>

  <section aria-labelledby="counts-title">
    <h2 id="counts-title">Quel code ont reçu les entreprises en {code} ?</h2>
    <p>Au 1er décembre 2026, {num(total)} entreprises actives avaient le code {code}. Voici le nouveau code que l'Insee leur a donné.</p>
    {alert}
    <ul class="counts">
{rows}</ul>
    {official}
    <p class="source">Source : Insee, <a href="{STOCK}">fichier stock des entreprises</a> du 1er décembre 2026, unités légales actives du répertoire Sirene (sociétés, indépendants, associations, organismes publics, collectivités locales…) ayant l'ancien et le nouveau code. Comptage Ackly.</p>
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
    <p>Correction en ligne du code NAF 2025 sur <a href="https://sirene.gouv.fr/">sirene.gouv.fr</a> : jusqu'au 31 décembre 2026, en choisissant parmi les codes proposés. Avec un compte ProConnect, la demande est <a href="{FAQ}">traitée sous 24 heures</a> (délai valable pour les demandes en ligne via ProConnect). Sans compte ProConnect, téléchargez le document récapitulatif, signez-le et déposez-le en pièce jointe sur le <a href="{REVISION}">formulaire en ligne « Demander la modification du code APE »</a> (bouton « Tableau d'activité ») : délai maximum de 20 jours ouvrés.</p>
    <p>Après le 31 décembre 2026, la modification du code APE passe par ce même formulaire de l'Insee et un tableau d'activité.</p>
    <p>Aucun code proposé ne convient, et votre code actuel ne reflétait déjà pas votre activité ? Vous pouvez <a href="{REVISION}">demander à l'Insee de réviser le code actuel</a> (voir aussi <a href="{F33050}">Service-Public</a>).</p>
    <p>L'Insee précise que le code APE est attribué à des fins statistiques et n'a pas de valeur juridique ; il ne crée aucun droit ni aucune obligation pour l'entreprise (<a href="{A19192}">Service-Public</a>, 18 décembre 2026).</p>
    <p>Démarches, micro-entrepreneur, SCI, association, paie, factures, aides, artisans : <a href="../questions/">les réponses aux questions fréquentes sur le nouveau code APE</a>.</p>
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
    sure = to in table and first >= 0.7 * total
    title = f"Code APE {bare} ({code}) en 2027 : {f'{to} en' if sure else 'le nouveau code'} NAF 2025"
    if to not in table:
        description = f"{code} ou {bare}, {short(label)} : {pct(first, total)} ont reçu {to}, hors table officielle (l'Insee indique {joined(table)})."
    else:
        description = f"{code} ou {bare}, {short(label)} : {pct(first, total)} des entreprises actives ont reçu {to}. Vérifiez le vôtre."
    if code == "81.10Z":  # condominiums search the word, not the number
        title = "Code APE 8110Z (81.10Z), copropriété : 94.99Y en 2027 ?"
        description = "Copropriété en 81.10Z ? 98,2 % des unités avec ce code ont reçu 94.99Y, la table Insee indiquant 81.10Y. Vérifiez le vôtre."
    ld = breadcrumb([("Ackly", "https://ackly.app/"), ("Codes APE", "https://ackly.app/code-ape/"),
                     (f"Code APE {code}", f"https://ackly.app/code-ape/{slug(code)}/")])
    return shell(f"code-ape/{slug(code)}/", title, description, main, index=not hidden(d), ld=ld)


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
        items = ""
        for c in members:
            d = codes[c]
            small = f'Le plus souvent {d["shown"][0][0]} en 2027'
            if d["shown"][0][0] not in d["table"]:
                small += f' (hors table officielle : l\'Insee indique {joined(d["table"])})'
            items += f'<li data-code="{c}"><a href="{slug(c)}/"><b>{c}</b> {esc(d["label"])}<small>{esc(small)}</small></a></li>\n'
        body += f"""
  <section data-section aria-labelledby="s-{letter}">
    <h2 id="s-{letter}">{esc(name)}</h2>
    <ul class="fixes">
{items}</ul>
  </section>"""
    share_fr = f"{100 * share:.1f}".replace(".", ",")
    main = f"""  <section aria-labelledby="hero-title">
    <h1 id="hero-title">Quel est votre nouveau code APE en 2027 ?</h1>
    <p class="lede">Tous les codes APE (ou NAF) changent le 1er janvier 2027. Trouvez votre ancien code : la page montre quel nouveau code l'Insee a donné aux entreprises qui l'avaient. Voici les {len(codes)} codes les plus courants, qui couvrent {share_fr}{NBSP}% des entreprises actives (calcul Ackly sur le stock Insee du 1er décembre 2026).</p>
    <p class="more"><strong>Rien à demander :</strong> l'Insee change votre code tout seul. Il se lit sur <a href="https://sirene.gouv.fr/">sirene.gouv.fr</a> avec votre numéro SIREN, et la correction en ligne y est prévue jusqu'au 31 décembre 2026 (ensuite, elle passe par le <a href="{REVISION}">formulaire de l'Insee</a>). Vous avez des salariés ? Le nouveau code de leur établissement va sur les bulletins de paie à partir du 1er janvier 2027. <a href="questions/">Toutes les questions fréquentes</a></p>
    <div class="lookup" id="recherche" hidden>
      <label for="q">Votre ancien code, ou un mot de votre métier</label>
      <input id="q" type="search" autocomplete="off" spellcheck="false" placeholder="56.10C ou boulangerie">
      <p id="nombre" aria-live="polite"></p>
    </div>
    <p class="source">Les codes sont classés par section de la nouvelle NAF 2025.</p>
  </section>{body}

  <section aria-labelledby="other-title">
    <h2 id="other-title">Votre code n'est pas dans la liste ?</h2>
    <p>La <a href="../naf-2025/#verifier">recherche complète</a> connaît tous les anciens codes. Et pour le code exact de votre entreprise, allez sur <a href="https://sirene.gouv.fr/">sirene.gouv.fr</a> avec votre numéro SIREN.</p>
    <p class="alert"><strong>Votre entreprise est née depuis septembre 2025 ? Regardez de près.</strong> 8,9{NBSP}% de ces entreprises ont reçu un code absent de la table officielle de l'Insee, contre 0,8{NBSP}% des plus anciennes (hors copropriétés). Un code absent de la table n'est pas forcément une erreur : la table sert à préparer le reclassement et l'Insee attribue le code selon l'activité déclarée.</p>
    <p class="source">Source : Insee, <a href="{STOCK}">fichier stock des entreprises</a> du 1er décembre 2026. Calculs Ackly. Page indépendante, sans lien avec l'Insee. Vérifiée le {CHECKED_FR}.</p>
  </section>"""
    ld = breadcrumb([("Ackly", "https://ackly.app/"), ("Codes APE", "https://ackly.app/code-ape/")])
    return shell("code-ape/", "Nouveau code APE 2027 : cherchez votre ancien code",
                 "Tous les codes APE changent le 1er janvier 2027. Cherchez votre ancien code ou votre métier et voyez le nouveau code que l'Insee a donné aux entreprises.",
                 main, SEARCH, ld=ld)


QUESTIONS_FR = [
    {
        "id": "faire",
        "q": "Faut-il faire quelque chose pour recevoir mon nouveau code APE ?",
        "a": "Non : l'Insee attribue votre nouveau code APE automatiquement, sans démarche obligatoire, même si votre activité ne change pas. "
             "Vous pouvez vérifier le code proposé sur sirene.gouv.fr et, s'il ne correspond pas à votre activité, demander sa correction jusqu'au 31 décembre 2026. "
             "Jusqu'au 31 décembre 2026, l'ancien code reste le seul à utiliser pour les démarches administratives et réglementaires ; le nouveau code s'applique à partir du 1er janvier 2027.",
        "sources": [("Insee, « Ai-je des démarches à faire avec la NAF 2025 ? »", FAQ_DEMARCHES, "4 février 2025"),
                    ("Insee, « Code APE : vérifier, modifier, préparer le changement de 2027 »", INSEE, "11 décembre 2026")],
    },
    {
        "id": "ou-voir",
        "q": "Où puis-je voir mon nouveau code APE ?",
        "a": "Sur sirene.gouv.fr, avec le numéro SIREN de l'entreprise : le site affiche le code actuel et le code en NAF 2025, qui entre en vigueur le 1er janvier 2027. "
             "Si vous ne connaissez pas le SIREN, cherchez-le sur l'Annuaire des Entreprises. "
             "Jusqu'au 31 décembre 2026, seul le code actuel (NAF 2008) reste officiel pour les démarches administratives et réglementaires.",
        "sources": [("Insee, « Quel sera mon code APE au 1er janvier 2027 en NAF 2025 ? »", FAQ_CONNAITRE, "4 février 2025"),
                    ("Insee, communiqué du 14 janvier 2026", COMM, "14 janvier 2026")],
    },
    {
        "id": "gratuit",
        "q": "Le changement ou la correction du code APE est-il payant ?",
        "a": "Non, c'est gratuit : le service officiel pour consulter et rectifier son code APE en NAF 2025 est un « Service gratuit », et l'Insee attribue le nouveau code automatiquement. "
             "Aucune page officielle consultée n'indique de frais pour ce changement ou cette correction.",
        "sources": [("Service-Public, « Consulter et rectifier son code APE en NAF 2025 »", R75416, "vérifié le 21 décembre 2026"),
                    ("Insee, « Code APE : vérifier, modifier, préparer le changement de 2027 »", INSEE, "11 décembre 2026")],
    },
    {
        "id": "corriger-avant",
        "q": "Mon nouveau code ne correspond pas à mon activité : que faire d'ici au 31 décembre 2026 ?",
        "a": "Signalez-le sur sirene.gouv.fr : si le nouveau code ne correspond pas à l'activité réellement exercée, vous pouvez sélectionner une activité plus adaptée parmi les codes proposés. "
             "Avec un compte ProConnect, la demande est traitée sous 24 heures. "
             "Sans compte ProConnect, téléchargez le document récapitulatif, signez-le et déposez-le en pièce jointe sur le formulaire en ligne « Demander la modification du code APE » (bouton « Tableau d'activité ») : le traitement prend au maximum 20 jours ouvrés. "
             "Si aucun code proposé ne convient et que le code actuel (NAF 2008) ne reflète pas votre activité, vous pouvez en demander la révision.",
        "sources": [("Insee, « Puis-je modifier le code APE en NAF 2025 ? »", FAQ_MODIFIER, "4 février 2025"),
                    ("Service-Public, « Votre code APE change au 1er janvier 2027 »", A18780, "mis à jour le 22 décembre 2026"),
                    ("Insee, « Demander la modification du code APE »", REVISION, "11 décembre 2023")],
    },
    {
        "id": "corriger-apres",
        "q": "Et si mon code ne correspond toujours pas après le 31 décembre 2026 ?",
        "a": "Nous n'avons pas trouvé de réponse officielle sur le maintien, après le 31 décembre 2026, du formulaire simplifié de sirene.gouv.fr. "
             "La procédure de droit commun reste la demande de modification du code APE auprès de l'Insee : remplir un tableau d'activité, le signer et l'envoyer sur le formulaire dédié, avec un délai de 20 jours ouvrés pour l'instruction. "
             "Vérifiez d'abord les activités déclarées et le contenu du code dans la NAF avant de déposer la demande.",
        "sources": [("Insee, « Demander la modification du code APE »", REVISION, "11 décembre 2023"),
                    ("Insee, « Puis-je modifier le code APE en NAF 2025 ? »", FAQ_MODIFIER, "4 février 2025")],
    },
    {
        "id": "changer-activite",
        "q": "Mon activité principale a changé : comment changer mon code APE ?",
        "a": "Si votre activité principale a changé, la demande de modification se fait sur le Guichet des formalités des entreprises ; pour une société, pensez aussi à changer son objet social. "
             "Si votre activité n'a pas changé mais que le code attribué par l'Insee ne correspond pas, adressez un signalement à l'Insee avec le service en ligne « Demander la modification du code d'activité principale (code APE, NAF) ». "
             "Ces deux situations sont distinctes : l'une suit l'activité réelle, l'autre corrige le code attribué.",
        "sources": [("Service-Public, « À quoi correspond le code APE (code NAF) ? »", F33050, "vérifié le 21 janvier 2026")],
    },
    {
        "id": "hors-table",
        "q": "Mon code n'est pas dans la table officielle, ou il me paraît étrange : est-ce une erreur ?",
        "a": "Non, pas forcément : la table de correspondance sert à préparer le reclassement des activités dans la nouvelle nomenclature, et l'Insee attribue le code à partir de l'activité déclarée dans votre formalité. "
             "Vérifiez le libellé exact de votre code sur sirene.gouv.fr ; s'il ne décrit pas votre activité réelle, demandez sa correction. "
             "Nous n'avons pas trouvé d'explication officielle sur le cas 81.10Z, le code de nombreux syndicats de copropriété, qui devient 94.99Y pour la grande majorité des entreprises concernées alors que la table indique 81.10Y.",
        "sources": [("Insee, « Vers une nouvelle nomenclature : la NAF 2025 »", NAF, "2 décembre 2026"),
                    ("Insee, « L'Insee peut-il me conseiller sur mon code APE ? »", FAQ_CONSEIL, "4 février 2025"),
                    ("Insee, « Puis-je modifier le code APE en NAF 2025 ? »", FAQ_MODIFIER, "4 février 2025")],
    },
    {
        "id": "micro-entrepreneur",
        "q": "Les micro-entrepreneurs sont-ils concernés ?",
        "a": "Oui : toutes les unités inscrites au répertoire Sirene, y compris les micro-entrepreneurs, reçoivent un nouveau code APE au 1er janvier 2027, automatiquement et sans droit ni obligation supplémentaire par rapport à l'ancien code. "
             "Vous pouvez vérifier votre code sur sirene.gouv.fr avec votre SIREN. "
             "Aucune page officielle spécifique ne prévoit de changement de cotisations ou de régime du seul fait de ce nouveau code ; le code APE est statistique et n'a pas de valeur juridique.",
        "sources": [("Insee, communiqué du 14 janvier 2026", COMM, "14 janvier 2026"),
                    ("Service-Public, « À quoi correspond le code APE (code NAF) ? »", F33050, "vérifié le 21 janvier 2026")],
    },
    {
        "id": "sci",
        "q": "Les SCI sont-elles concernées, et quel sera leur nouveau code ?",
        "a": "Oui : toutes les unités légales actives du répertoire Sirene, dont les SCI immatriculées, auront un code APE modifié au 1er janvier 2027. "
             "Dans la table officielle, 68.20A devient 68.20G ou 55.90Y, et 68.20B devient 68.20H. "
             "Vérifiez le code exact de votre SCI sur sirene.gouv.fr avec son numéro SIREN.",
        "sources": [("Insee, « Vers une nouvelle nomenclature : la NAF 2025 »", NAF, "2 décembre 2026"),
                    ("Insee, table de correspondances NAF rév. 2 vers NAF 2025", TABLE_XLSX, "éditée en octobre 2026")],
    },
    {
        "id": "association",
        "q": "Les associations sont-elles concernées ?",
        "a": "Oui : la révision concerne toutes les entreprises, les associations et les organismes publics, et toutes les unités légales actives du répertoire Sirene auront un code APE modifié au 1er janvier 2027. "
             "Une association peut consulter son code sur sirene.gouv.fr et en demander la correction jusqu'au 31 décembre 2026, comme les entreprises.",
        "sources": [("Insee, « Qui est concerné par la révision de la NAF ? »", FAQ_QUI, "4 février 2025"),
                    ("Insee, « Vers une nouvelle nomenclature : la NAF 2025 »", NAF, "2 décembre 2026")],
    },
    {
        "id": "convention-collective",
        "q": "Le changement de code APE modifie-t-il ma convention collective ?",
        "a": "Non, pas automatiquement : le code APE peut aider à déterminer la convention collective applicable aux salariés, mais il s'agit d'un indicateur et non d'une correspondance automatique. "
             "Le code APE n'a pas de valeur juridique et ne peut pas être avancé pour justifier ou non l'application de certains droits. "
             "La convention applicable dépend de l'activité principale réellement exercée.",
        "sources": [("Service-Public, « À quoi correspond le code APE (code NAF) ? »", F33050, "vérifié le 21 janvier 2026")],
    },
    {
        "id": "bulletin-de-paie",
        "q": "Quel code APE doit figurer sur les bulletins de paie au 1er janvier 2027 ?",
        "a": "Les employeurs doivent faire figurer sur les bulletins de paie le nouveau code APE correspondant à l'activité de l'établissement dans lequel le salarié est employé, dès le 1er janvier 2027. "
             "Le code APE figure parmi les mentions obligatoires du bulletin de paie ; chaque établissement peut avoir son propre code. "
             "Pour un bulletin de décembre 2026 payé en janvier 2027, nous n'avons pas trouvé de réponse officielle explicite.",
        "sources": [("Service-Public, « Bulletins de paie : changements à anticiper au 1er janvier 2027 »", A19192, "18 décembre 2026"),
                    ("Service-Public, « À quoi correspond le code APE (code NAF) ? »", F33050, "vérifié le 21 janvier 2026")],
    },
    {
        "id": "factures-site",
        "q": "Faut-il mettre le nouveau code sur mes factures, mon site ou mes tampons ?",
        "a": "Le code APE ne figure pas parmi les mentions obligatoires d'une facture ni parmi celles d'un site internet professionnel. "
             "L'Insee rappelle que le passage à la NAF 2025 n'impose pas aux entreprises de mettre à jour dès le 1er janvier l'ensemble des supports, comme les tampons ou les bons de commande, et que le décret ne prévoit ni sanction liée à cette mise à jour ni période générale de tolérance. "
             "Seuls les bulletins de paie doivent porter le nouveau code de l'établissement d'emploi dès le 1er janvier 2027.",
        "sources": [("Service-Public, « Bulletins de paie : changements à anticiper au 1er janvier 2027 »", A19192, "18 décembre 2026"),
                    ("Service-Public, « Mentions obligatoires sur une facture »", F31808, "vérifié le 11 août 2026"),
                    ("Service-Public, « Mentions obligatoires sur le site internet d'une entreprise »", F37351, "vérifié le 13 octobre 2026")],
    },
    {
        "id": "at-mp-assurance",
        "q": "Le changement de code APE change-t-il mon taux AT/MP ou mon assurance professionnelle ?",
        "a": "Le taux de la cotisation AT/MP est fixé par la Carsat et varie selon l'activité de l'entreprise, la taille de l'établissement et la fréquence et la gravité des sinistres ; aucun texte officiel consulté n'annonce qu'un changement de code APE le modifie à lui seul. "
             "Pour l'assurance professionnelle, nous n'avons pas trouvé de réponse officielle : le code APE n'a pas de valeur juridique, et il est prudent de vérifier avec votre assureur si votre contrat cite votre code.",
        "sources": [("Service-Public, « Cotisations sociales accidents du travail et maladies professionnelles (AT/MP) »", F33665, "vérifié le 14 octobre 2026"),
                    ("Service-Public, « À quoi correspond le code APE (code NAF) ? »", F33050, "vérifié le 21 janvier 2026")],
    },
    {
        "id": "aides",
        "q": "Le changement de code APE peut-il me faire perdre des aides ou des exonérations ?",
        "a": "Le code APE ne crée aucun droit ni aucune obligation pour les entreprises. "
             "Le BOFIP rappelle que seule l'activité réellement exercée est prise en compte et que le code APE ne peut constituer qu'un indice pour apprécier les conditions d'éligibilité à un dispositif. "
             "Nous n'avons pas trouvé de liste officielle des aides ou exonérations mise à jour pour la NAF 2025 : demandez à l'organisme qui gère l'aide.",
        "sources": [("Service-Public, « Bulletins de paie : changements à anticiper au 1er janvier 2027 »", A19192, "18 décembre 2026"),
                    ("BOFIP, BOI-BIC-CHAMP-80-10-85", BOFIP, "version en vigueur du 8 juillet 2026")],
    },
    {
        "id": "artisan",
        "q": "Artisan : mon code NAFA/APRM change-t-il aussi ?",
        "a": "Oui : en complément du code APE, les entreprises artisanales ont un code APRM (activité principale au répertoire des métiers) issu de la NAFA, la nomenclature d'activités française du secteur des métiers et de l'artisanat. "
             "La NAFA 2025 entre en vigueur au 1er janvier 2027 et le simulateur de l'Open Data de l'Artisanat permet de vérifier votre code NAFA/APRM avec votre SIRET. "
             "En cas de doute, votre Chambre de métiers et de l'artisanat peut vous accompagner.",
        "sources": [("Service-Public, « Votre code APE change au 1er janvier 2027 »", A18780, "mis à jour le 22 décembre 2026"),
                    ("Artisanat.fr, « Refonte de la NAFA : ce qui change pour les artisans en 2027 »", ARTISANAT, "22 janvier 2026"),
                    ("Open Data de l'Artisanat, simulateur NAFA/APRM", SIMU_NAFA, "consulté le 23 décembre 2026")],
    },
]


def questions_page():
    blocks = ""
    for item in QUESTIONS_FR:
        srcs = " ; ".join(f'<a href="{url}">{esc(label)}</a> ({date})' for label, url, date in item["sources"])
        blocks += f"""    <details id="{item["id"]}">
      <summary>{esc(item["q"])}</summary>
      <p>{esc(item["a"])}</p>
      <p class="source">Sources : {srcs}.</p>
    </details>
"""
    main = f"""  <section aria-labelledby="hero-title">
    <h1 id="hero-title">Nouveau code APE 2027 : faut-il faire quelque chose ?</h1>
    <p class="lede">Seize questions fréquentes sur le nouveau code APE, dans l'ordre où elles se posent. Chaque réponse renvoie à la page officielle qui la fonde, avec sa date.</p>
  </section>

  <section aria-labelledby="faq-title">
    <h2 id="faq-title">Les questions les plus fréquentes</h2>
    <div class="faq">
{blocks}    </div>
  </section>

  <section aria-labelledby="fin-title">
    <h2 id="fin-title">Pour aller plus loin</h2>
    <p><a href="../">Chercher votre ancien code APE</a></p>
    <p>Vous développez un logiciel ou un fichier clients avec les codes APE ? La liste complète et la table de correspondance sont sur la page <a href="../../naf-2025/">NAF 2025</a>.</p>
    <p class="source">Page indépendante, sans lien avec l'Insee ni avec les organismes cités. Vérifiée le {CHECKED_FR}.</p>
  </section>"""
    ld = {
        "@context": "https://schema.org",
        "@graph": [
            {
                "@type": "FAQPage",
                "@id": "https://ackly.app/code-ape/questions/#faq",
                "mainEntity": [{"@type": "Question", "name": item["q"],
                                "acceptedAnswer": {"@type": "Answer", "text": item["a"]}} for item in QUESTIONS_FR],
            },
            breadcrumb([("Ackly", "https://ackly.app/"), ("Codes APE", "https://ackly.app/code-ape/"),
                        ("Questions sur le nouveau code APE", "https://ackly.app/code-ape/questions/")]),
        ],
    }
    return shell(QUESTIONS, "Nouveau code APE 2027 : faut-il faire quelque chose ?",
                 "Nouveau code APE 2027 : démarches, correction jusqu'au 31 décembre 2026, paie, factures, aides. 16 réponses courtes et leurs sources officielles.",
                 main, ld=ld)


def sitemap(codes):
    path = ROOT / "sitemap.xml"
    lines = [x for x in path.read_text().splitlines(keepends=True) if "ackly.app/code-ape/" not in x]
    urls = ["code-ape/", QUESTIONS] + [f"code-ape/{slug(c)}/" for c, d in codes.items() if not hidden(d)]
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
    qfolder = out / "questions"
    qfolder.mkdir(parents=True, exist_ok=True)
    (qfolder / "index.html").write_text(questions_page())
    if not only:
        sitemap(codes)
    print(f"{len(only or codes)} code pages, {100 * share:.1f} % of companies")


if __name__ == "__main__":
    main(sys.argv[1])
