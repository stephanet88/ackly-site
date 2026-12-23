# ackly.app

The source of [ackly.app](https://ackly.app). Plain HTML, CSS and a little JavaScript, no build step, one folder per page.

A few pages worth opening:

- [river-demo](https://ackly.app/river-demo/): who measures the water in a Montana river valley, from public data
- [archive-demo](https://ackly.app/archive-demo/): a small spoken archive you can search
- [code-ape](https://ackly.app/code-ape/): the new French activity code for each of the 200 most common old ones, made by `scripts/ape_pages.py`

The tests read every page for broken links, wrong prices, missing headings and unreadable contrast:

```sh
for t in tests/*.test.mjs; do node "$t"; done
python tests/layout.py   # needs Playwright and Chrome
```

`ape-pages` and `naf-2025` expect the [naf-2025](https://github.com/stephanet88/naf-2025) repository in the folder next to this one.
