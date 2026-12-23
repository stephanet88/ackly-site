"""Is every quote on /postgresql-14/ and /database-unpaid-bill/, and the words behind every price on /postgresql-cost/, still on the firm's page?
python3 scripts/pg14_quotes.py
Prints what changed. Run it before touching the "read on" date."""
import concurrent.futures, html, pathlib, re, subprocess

site = pathlib.Path(__file__).resolve().parents[1]
pages = "".join((site / d / "index.html").read_text() for d in ("postgresql-14", "postgresql-cost", "database-unpaid-bill"))
found = re.findall(r'<q cite="([^"]+)">(.*?)</q>', pages) + re.findall(r'href="([^"]+)" data-says="([^"]+)"', pages)
quotes = [(html.unescape(u), html.unescape(q)) for u, q in found]
flat = lambda s: re.sub(r"[\s\u200b]+", "", html.unescape(re.sub(r"<[^>]+>", "", s))).replace("’", "'").lower()


def look(row):
    url, quote = row
    got = subprocess.run(["curl", "-sL", "--compressed", "-m", "25", "-A", "Mozilla/5.0", url], capture_output=True).stdout
    if got.startswith(b"%PDF"):
        got = subprocess.run(["pdftotext", "-", "-"], input=got, capture_output=True).stdout
    got = got.decode("utf8", "replace")
    return url, quote, flat(quote) in flat(got.replace("\\u0026", "&"))


bad = [r for r in concurrent.futures.ThreadPoolExecutor(8).map(look, quotes) if not r[2]]
bad = [r for r in map(look, [r[:2] for r in bad]) if not r[2]]  # a cut download is not a changed page, so look twice
for url, quote, _ in bad:
    print("NOT FOUND", url, "|", quote)
print(len(quotes) - len(bad), "of", len(quotes), "quotes still there")
raise SystemExit(bool(bad))
