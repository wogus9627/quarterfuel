# QuarterFuel

A zero-server IFTA quarterly fuel-tax calculator. Everything runs in the browser: the ELD
mileage export and the fuel-card statement are parsed locally, the official IFTA rate matrix
is bundled with the page, and the output is a state-by-state return that ties out, with CSV
and print-ready PDF export.

**Live site:** https://wogus9627.github.io/quarterfuel/

---

## What is in here

```
index.html            the whole app (markup + copy)
styles.css            design system, dark/light themes, @media print report layout
config.js             Gumroad product id + checkout links (the only file to edit before selling)
js/util.js            number/date formatting, RFC4180 CSV parser, storage, toasts
js/rates.js           official rate lookups, mid-quarter rate policy, jurisdiction name matching
js/importers.js       header detection, column mapping, fuel classification, exclusions
js/calc.js            IFTA calculation engine + tie-out checks
js/pro.js             Gumroad license verification + local license cache
js/app.js             state, rendering, imports, exports, gating
data/rates.js         bundled official matrices (4Q2025–4Q2026), generated — do not hand-edit
data/raw/*.csv        the source CSVs as downloaded from IFTA, Inc.
samples/              demo ELD + fuel-card files (also served to visitors)
tools/build_data.py   downloads the quarterly matrix CSVs and rebuilds data/rates.js
tools/make_samples.py regenerates samples/ deterministically
tests/verify_ui.py    Playwright: sample flow, gating, licence, CSV, print, mobile
tests/check_math.py   independent Python recomputation compared with the app, per jurisdiction
tests/shots.py        marketing screenshots + og.png
marketing/            Gumroad listing copy, launch notes
```

## Run it locally

```bash
cd quarterfuel
python3 -m http.server 8080
# open http://localhost:8080
```

No build step, no dependencies, no network calls at runtime except the optional license check.

## Deploy (free)

### GitHub Pages

```bash
git init && git add -A && git commit -m "QuarterFuel"
git branch -M main
git remote add origin https://github.com/<user>/quarterfuel.git
git push -u origin main
```

Then **Settings → Pages → Source: Deploy from a branch → main / (root)**. (If git-over-HTTPS
auth is not available in your environment, `GITHUB_PAT=… python3 tools/deploy_github.py <owner>/<repo>`
publishes the folder and turns Pages on through the GitHub API instead.) The site appears at
`https://<user>.github.io/quarterfuel/` within a minute. `.nojekyll` is included so the
`data/` and `samples/` folders are served as-is.

### Cloudflare Pages

Create a project → connect the repo → framework preset **None**, build command empty,
output directory `/`. Same files, same behaviour, `*.pages.dev` subdomain.

### Custom domain (optional, later)

Buy the domain, add a `CNAME` file containing the hostname at the repo root for Pages, or set
it in the Cloudflare Pages dashboard, then point DNS. Update the `og:image`/canonical URLs in
`index.html` from relative to absolute once the domain is final.

## Turn on payments (one-time setup)

1. Create a Gumroad product (e.g. **QuarterFuel Pro**) with three versions, cheapest first
   (**$9** one quarter, **$19** / year, **$29** lifetime). Gumroad preselects the first version.
2. In the product settings enable **"Generate a unique license key per sale"** (`license_key`
   must be on — the verify endpoint returns 404 for products without it).
3. Copy the product id from the product URL (`gumroad.com/l/<product-id>`) into
   `config.js → gumroad.productId`, and the checkout URLs into `quarterUrl` / `annualUrl` /
   `lifetimeUrl` (each one carries the Gumroad version id).
4. Redeploy. The purchase modal then shows a live "Buy on Gumroad" button, and buyers paste
   their key once; `api.gumroad.com/v2/licenses/verify` is called from their browser
   (CORS is open on that endpoint), and the result is cached in `localStorage`.

License handling details:

- refunded / charged-back purchases are rejected;
- an annual license re-checks at most once every `reverifyDays` (30) and keeps working
  offline for `offlineGraceDays` (45) after that;
- a lifetime license is trusted after the first successful check;
- clearing site data removes the license, and it can be re-activated with the same key.

### Pricing in the page

`config.js → prices` feeds the modal; the static copy in `index.html` (`#pricing`, hero,
FAQ) also mentions $9/$19/$29 — keep them in sync if you change the numbers.

## Quarterly rate updates

When IFTA, Inc. publishes a new quarter:

```bash
python3 tools/build_data.py     # downloads any missing Q from iftach.org, rebuilds data/rates.js
```

Add the new quarter id (e.g. `"1Q2027"`) to the `QUARTERS` list at the top of
`tools/build_data.py` first. Commit the regenerated `data/rates.js`; the site picks it up on
the next deploy. The parser handles:

- preamble/header rows inside the matrix,
- the `XXXX SurChg` surcharge lines (kept separate, never added into the base rate),
- mid-quarter republished rates (stored with their effective date; the app can blend,
  use quarter-start, or use the latest),
- and anomalies (a mid-quarter change that zeroes a fuel rate is ignored and surfaced as a
  data note instead of silently zeroing a state).

## Tests

```bash
python3 tests/check_math.py    # independent recomputation vs the app, every jurisdiction
python3 tests/verify_ui.py     # browser flow: sample, mapping, gating, licence, CSV, PDF, mobile
python3 tests/shots.py         # screenshots + og.png
```

The browser tests use a local Chromium build; set `QF_CHROME=/path/to/chrome-headless-shell`
if it is not at the default path. Artifacts land in `tests/artifacts/` (not committed).

## Data source and limits

- Rates: [IFTA, Inc. quarterly tax matrix](https://www.iftach.org/taxmatrix4/TaxDownload.php),
  bundled at build time and stamped with the retrieval date.
- Method: fleet MPG = total miles ÷ total gallons (2 dp); taxable gallons per jurisdiction =
  in-jurisdiction miles ÷ fleet MPG; net = taxable − tax-paid; tax = net × rate, rounded to
  the cent per line; surcharges (KY, VA) are charged on all taxable gallons with no tax-paid
  credit.
- Weight-distance taxes (Oregon, Kentucky KYU, New Mexico) are not computed — Oregon has no
  IFTA fuel rate at all.
- Canadian provinces are IFTA members but are not in this version.
- **Not tax advice.** The user is responsible for their records and the filing.

## Privacy

No server, no analytics, no fonts or scripts from third parties. Files never leave the
browser. The only outbound request the app can make is the Gumroad license check, and only
when a key is submitted.

## Licence

Source is public for transparency and self-hosting by the owner of this repository.
The QuarterFuel name and brand are not licensed for reuse. See `LICENSE`.
