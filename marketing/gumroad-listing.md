# Gumroad listing — QuarterFuel Pro

Ready-to-paste copy for the product page. Everything here is written for a US trucking
audience; keep the tone plain and specific, no hype.

---

## Product name

**QuarterFuel Pro — IFTA quarterly fuel tax calculator**

## Short tagline (product card subtitle)

ELD miles + fuel-card statement in, a state-by-state IFTA return out. Official rates, no
spreadsheet, no upload.

## Price

| Plan | Price | Notes |
|---|---|---|
| 1-Quarter pass | **$9** | one quarter's filing — no subscription |
| Annual | **$19 / year** | every truck, every quarter, no per-return fee |
| Lifetime | **$29 once** | all future quarters' rates included |

Gumroad: one product with three versions, **cheapest first** (the first version is preselected).
Enable *license keys* on the product.

---

## Description (main body)

### Stop rebuilding the same four columns every quarter.

You already have the two things an IFTA return needs: the mileage report your ELD exports and
the statement from your fuel card. The work is reconciling them — state by state, gallon by
gallon, with a rate that changes every quarter and two states that bill a surcharge on top.

QuarterFuel does that reconciliation in your browser:

- **Drop in both files.** Comdata, WEX, EFS, Fuelmaster statements; Motive, Samsara, Geotab,
  KeepTruckin mileage exports. It reads the header even when there are title rows above it,
  and if it guesses a column wrong you fix the mapping in one click before importing.
- **It shows what it left out.** DEF, reefer fuel, APU fuel, dyed/off-road diesel, scale
  charges, cash advances, rows dated outside the quarter, rows with no jurisdiction — each
  excluded group is listed with its gallons and dollars. Nothing disappears silently.
- **It ties out.** Total miles, total gallons, fleet MPG to two decimals, every row of the
  file accounted for. Type the totals your ELD and your card provider report and it shows the
  difference instead of assuming it reconciles.
- **It knows the awkward parts.** Kentucky and Virginia surcharges are calculated on all
  taxable gallons with no pump credit and printed as their own lines. Oregon's weight-mile
  state of affairs is flagged rather than treated as a zero rate. Mid-quarter rate changes are
  shown with their effective date.
- **It produces the paper.** A filing summary CSV for your base jurisdiction's portal, and a
  one-page workpaper PDF you can sign and keep with the quarter.

Rates come from IFTA, Inc.'s official quarterly tax matrix, bundled into the app and stamped
with the retrieval date. No scraping, no third-party API, no rate you have to type in.

### Why it is priced this low

The alternatives charge per quarter ($19–$25) or per month. QuarterFuel is $9 for one quarter,
$19 a year for every truck you run, or $29 once. There is no account to create and no server
holding your fuel-card statement.

### What you get

- The web app at the current address, updated each quarter with the new official rates
- All 48 IFTA jurisdictions, per-truck breakdown, filing CSV, print workpaper
- Works offline after the first load (the license check is the only thing that ever goes out)
- A license key that activates on any browser you use; re-enter it after clearing site data

### What it is not

It is a calculator and workpaper generator, not tax advice, and it is not a filing service.
It does not file for you, does not compute weight-distance taxes (Oregon, Kentucky KYU, New
Mexico), and does not include Canadian provinces in this version. Verify the numbers before
you file — every figure is shown with its arithmetic so you can.

### Refunds

30 days, no questions. Reply to your Gumroad receipt.

---

## Bullet list (for the card / ads)

- Reads Comdata, WEX, EFS, Fuelmaster and any CSV — with column mapping you can correct
- Reads Motive, Samsara, Geotab, KeepTruckin mileage exports
- State-by-state taxable gallons, tax-paid gallons, net gallons, rate, tax due
- Kentucky & Virginia surcharge lines handled the way the return requires
- Excludes DEF, reefer, APU, dyed diesel, scales and cash advances — and lists them
- Fleet MPG from your own totals, with tie-out checks against your ELD/card totals
- Filing CSV + print-ready PDF workpaper
- Official IFTA, Inc. rates bundled, updated each quarter
- Nothing uploaded, no account, works offline
- $9 for one quarter, $19/year, or $29 lifetime — every truck, every quarter

---

## FAQ block (paste into the product page)

**Does it file my return?**
No. It produces the schedule and the workpaper; you enter or upload the numbers into your base
jurisdiction's filing system.

**Which files does it read?**
Any CSV or tab-delimited export with a jurisdiction column plus distance and/or gallons. The
common Comdata, WEX, EFS, Fuelmaster, Motive, Samsara, Geotab and KeepTruckin layouts are
recognised automatically, and you can re-map any column yourself.

**Do you see my fuel-card data?**
No. The file is parsed in your browser tab. There is no upload, no server, no analytics.

**What about DEF and reefer fuel?**
They are excluded (they do not propel the truck) and listed separately so you can see exactly
what was left out and why.

**Kentucky and Virginia look strange.**
Those two charge a surcharge on top of the fuel rate. It is applied to all taxable gallons
with no credit for fuel bought in-state, so it is shown as a separate line — that is how the
return reports it.

**How current are the rates?**
Bundled from IFTA, Inc.'s quarterly matrix; each quarter's page states the retrieval date and
links the exact CSV the rates came from.

**What happens if I change computers?**
Paste the same license key. There is no device limit that matters in practice; the key is
verified with Gumroad.

**Refunds?**
30 days, reply to the receipt.

---

## Tags / keywords

IFTA calculator, IFTA fuel tax, quarterly fuel tax, trucking spreadsheet, owner operator
taxes, fuel tax reporting, Comdata IFTA, WEX IFTA, EFS IFTA, ELD mileage, truck tax software,
carrier compliance, IFTA return, fuel tax reconciliation

## SEO page targets (for the site itself, already partially in the page copy)

- ifta calculator
- ifta tax rates 4q2026 / 1q2027
- ifta spreadsheet template
- how to calculate ifta tax
- comdata to ifta / wex statement to ifta
- kentucky ifta surcharge / virginia ifta surcharge
- oregon weight mile tax vs ifta

---

## Launch notes (order of operations)

1. Deploy the site (GitHub Pages or Cloudflare Pages) and confirm the sample flow works on a
   phone.
2. Create the Gumroad product with license keys, paste the ids into `config.js`, redeploy, and
   make a $1 test purchase to confirm the key activates and the CSV/PDF unlock.
3. Post where the question is already being asked, answering it first:
   - r/Truckers, r/owneroperators — read the self-promotion rules; answer "how do you do
     IFTA" threads with the free calculator, mention Pro only when asked.
   - sleepercabforum.com and similar owner-operator forums.
   - Facebook groups: "Owner Operator", "Trucking Business", "Small Fleet".
4. Timing matters more than volume: the two weeks before each quarterly deadline (Jan 31,
   Apr 30, Jul 31, Oct 31) is when people search.
5. Do not buy ads before the free tier converts at all — watch whether visitors load the
   sample, and whether the top-3 lock is what pushes them to Pro.
