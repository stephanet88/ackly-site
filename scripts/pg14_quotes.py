"""Is every quote on /postgresql-14/, and the words behind every price on /postgresql-cost/, still on the firm's page?
python3 scripts/pg14_quotes.py
Prints what changed. Run it before touching the "read on" date."""
import concurrent.futures, html, pathlib, re, subprocess

site = pathlib.Path(__file__).resolve().parents[1]
found = re.findall(r'<q cite="([^"]+)">(.*?)</q>', (site / "postgresql-14/index.html").read_text())
found += re.findall(r'href="([^"]+)" data-says="([^"]+)"', (site / "postgresql-cost/index.html").read_text())
quotes = [(html.unescape(u), html.unescape(q)) for u, q in found]
flat = lambda s: re.sub(r"[\s\u200b]+", "", html.unescape(re.sub(r"<[^>]+>", "", s))).replace("’", "'").lower()


def look(row):
    url, quote = row
    got = subprocess.run(["curl", "-sL", "--compressed", "-m", "25", "-A", "Mozilla/5.0", url], capture_output=True).stdout.decode("utf8", "replace")
    return url, quote, flat(quote) in flat(got.replace("\\u0026", "&"))


bad = [r for r in concurrent.futures.ThreadPoolExecutor(8).map(look, quotes) if not r[2]]
for url, quote, _ in bad:
    print("NOT FOUND", url, "|", quote)
print(len(quotes) - len(bad), "of", len(quotes), "quotes still there")
raise SystemExit(bool(bad))
