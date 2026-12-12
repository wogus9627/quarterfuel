#!/usr/bin/env python3
"""Independent recomputation of the sample quarter, compared with what the app shows.

Nothing here reuses the app's JS: rates come from data/rates.js, the inputs from
samples/*.csv, and the arithmetic is re-implemented in Python from the IFTA method
(fleet MPG to 2 dp, taxable = miles ÷ MPG, tax = (taxable − tax-paid) × rate,
surcharge = taxable × surcharge rate with no tax-paid credit).
"""
import csv, json, os, re, sys, threading, http.server, socketserver, functools, time, datetime

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
_LIBS = "/workspace/tools/chrome/sysroot/usr/lib/x86_64-linux-gnu:/workspace/tools/chrome/sysroot/lib/x86_64-linux-gnu"
os.environ["LD_LIBRARY_PATH"] = _LIBS

raw = open(os.path.join(ROOT, "data", "rates.js"), encoding="utf-8").read()
DATA = json.loads(raw[raw.index("window.IFTA_DATA = ") + len("window.IFTA_DATA = "):raw.rstrip().rindex(";")])
Q = next(q for q in DATA["quarters"] if q["quarter"] == "4Q2026")
J = {j["code"]: j for j in Q["jurisdictions"]}
START, END = datetime.date(2026, 10, 1), datetime.date(2026, 12, 31)

# ---- miles
miles = {}
with open(os.path.join(ROOT, "samples", "eld-sample.csv"), encoding="utf-8-sig") as f:
    rows = list(csv.reader(f))
hi = next(i for i, r in enumerate(rows) if r and r[0] == "Unit")
name_to_code = {j["name"].lower(): j["code"] for j in Q["jurisdictions"]}
for r in rows[hi + 1:]:
    if len(r) < 5 or not r[0]:
        continue
    code = name_to_code[r[3].lower()]
    miles[code] = miles.get(code, 0) + float(r[4])

# ---- gallons (mirror the documented exclusion rules)
gallons = {}
excluded = {}
with open(os.path.join(ROOT, "samples", "fuelcard-sample.csv"), encoding="utf-8-sig") as f:
    rows = list(csv.reader(f))
hi = next(i for i, r in enumerate(rows) if r and r[0] == "Card Number")
for r in rows[hi + 1:]:
    if len(r) < 8:
        continue
    _, date_s, unit, state, city, product, qty, amt = r[:8]
    d = datetime.datetime.strptime(date_s, "%m/%d/%Y").date()
    g = float(qty)
    if product != "Diesel":
        excluded[product] = excluded.get(product, 0) + 1
        continue
    if not state or state not in J:
        excluded["no state"] = excluded.get("no state", 0) + 1
        continue
    if not (START <= d <= END):
        excluded["out of quarter"] = excluded.get("out of quarter", 0) + 1
        continue
    gallons[state] = gallons.get(state, 0) + g

total_miles = sum(miles.values())
total_gallons = sum(gallons.values())
mpg = round(total_miles / total_gallons + 1e-12, 2)

expected = {}
for code in sorted(set(miles) | set(gallons)):
    m, paid = miles.get(code, 0), gallons.get(code, 0)
    taxable = m / mpg
    rate = J[code]["rates"].get("diesel", 0) or 0
    sur = (J[code].get("surcharge") or {}).get("rates", {}).get("diesel", 0) or 0
    base_tax = round((taxable - paid) * rate + 1e-9, 2)
    sur_tax = round(taxable * sur + 1e-9, 2)
    expected[code] = dict(miles=m, paid=paid, taxable=taxable, rate=rate, sur=sur,
                          base=base_tax, sur_tax=sur_tax, total=round(base_tax + sur_tax, 2))

exp_total = round(sum(v["total"] for v in expected.values()), 2)
print(f"python: {total_miles:,.0f} mi / {total_gallons:,.2f} gal = {mpg} mpg · net ${exp_total:,.2f}")
print("excluded:", excluded)

# ---- what the app computed
class Srv(socketserver.TCPServer):
    allow_reuse_address = True


handler = functools.partial(http.server.SimpleHTTPRequestHandler, directory=ROOT)
httpd = Srv(("127.0.0.1", 0), handler)
port = httpd.server_address[1]
threading.Thread(target=httpd.serve_forever, daemon=True).start()
time.sleep(0.3)

from playwright.sync_api import sync_playwright

CHROME = os.environ.get("QF_CHROME", "/workspace/tools/chrome/chrome-headless-shell-linux64/chrome-headless-shell")

fails = []
with sync_playwright() as p:
    b = p.chromium.launch(executable_path=CHROME)
    pg = b.new_page()
    pg.goto(f"http://127.0.0.1:{port}/index.html")
    pg.evaluate("() => localStorage.clear()")
    pg.reload()
    pg.click("#btnSample")
    pg.wait_for_selector("#resultsFilled:not(.hidden)")
    pg.wait_for_timeout(500)
    calc = pg.evaluate("() => window.QF_APP.recompute()")

    if abs(calc["mpg"] - mpg) > 1e-9:
        fails.append(f"MPG app={calc['mpg']} python={mpg}")
    if abs(calc["totals"]["total"] - exp_total) > 0.05:
        fails.append(f"total app={calc['totals']['total']} python={exp_total}")

    app_lines = {l["code"]: l for l in calc["lines"]}
    for code, exp in expected.items():
        line = app_lines.get(code)
        if not line:
            fails.append(f"{code}: missing in app")
            continue
        for key, app_key in (("miles", "miles"), ("paid", "paid"), ("rate", "rate"), ("base", "baseTax"), ("sur_tax", "surchargeTax"), ("total", "total")):
            if abs(float(line[app_key]) - float(exp[key])) > 0.011:
                fails.append(f"{code}.{key}: app={line[app_key]} python={exp[key]}")
        if abs(line["taxable"] - exp["taxable"]) > 0.01:
            fails.append(f"{code}.taxable: app={line['taxable']} python={exp['taxable']:.4f}")
    b.close()

httpd.shutdown()

if fails:
    print("\nMISMATCHES")
    for f in fails[:20]:
        print(" -", f)
    sys.exit(1)
print(f"\nOK — {len(expected)} jurisdictions matched the independent calculation exactly.")
