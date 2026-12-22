#!/usr/bin/env python3
"""Build naf-2025/correspondance.json and naf-2025/recherche.json from the public naf-2025 repo.

Usage: python3 scripts/naf_table.py ../naf-2025
"""
import csv
import json
import pathlib
import sys

src, out = pathlib.Path(sys.argv[1]), pathlib.Path(__file__).parent.parent / "naf-2025"
old = json.loads((src / "naf-rev2.json").read_text())
new = json.loads((src / "naf-2025.json").read_text())
page = "Insee, table de correspondance NAF rév. 2 / NAF 2025, https://www.insee.fr/fr/information/8617910"
(out / "correspondance.json").write_text(json.dumps({
    "source": page,
    "naf_rev2_vers_naf_2025": {x["id"]: x["naf2025"] for x in old},
    "naf_2025_vers_naf_rev2": {x["id"]: x["nafRev2"] for x in new},
}, ensure_ascii=False, indent=0))
part = {}
for r in csv.DictReader((src / "correspondance.csv").open()):
    part.setdefault(r["naf_rev2"], {})[r["naf_2025"]] = r["contenu_commun"]
real = {}  # what INSEE gave to active companies: total, then every new code with at least 1 % of them
for r in csv.DictReader((src / "frequences.csv").open()):
    row = real.setdefault(r["naf_rev2"], [int(r["total_ancien_code"])])
    if int(r["entreprises"]) * 100 >= row[0]:
        row.append([r["naf_2025"], int(r["entreprises"])])
(out / "recherche.json").write_text(json.dumps({
    "source": page,
    "ancien": {x["id"]: [x["label"], [[n, part[x["id"]][n]] if len(x["naf2025"]) > 1 else [n] for n in x["naf2025"]]] for x in old},
    "nouveau": {x["id"]: [x["label"], x["nafRev2"]] for x in new},
    "reel": real,
}, ensure_ascii=False, separators=(",", ":")))
