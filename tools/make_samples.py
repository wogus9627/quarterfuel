#!/usr/bin/env python3
"""Generate the demo fleet files shipped in samples/ (ELD + fuel card).

Deterministic: same numbers every run, so screenshots and tests stay stable.
The fuel rows deliberately include DEF, reefer, a scale charge, a cash advance,
a gasoline purchase, a blank-state row, an out-of-quarter row and a duplicate,
so the importer's classification and warnings are visible on first load.
"""
import csv, os, random, datetime

random.seed(20261212)
HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
OUT = os.path.join(ROOT, "samples")
os.makedirs(OUT, exist_ok=True)

START = datetime.date(2026, 10, 1)
END = datetime.date(2026, 12, 10)

MILES = {
    "TX": 11240, "NM": 4610, "AZ": 1880, "CA": 1340, "OK": 3120, "AR": 2980,
    "TN": 4240, "KY": 2360, "VA": 3180, "WV": 1120, "PA": 2870, "OH": 2940,
    "IN": 1760, "IL": 1980, "MO": 2410, "GA": 3640, "FL": 2120, "SC": 1480,
    "NC": 2640, "NY": 1050, "MD": 620, "NJ": 780, "DE": 320,
}
GALLONS = {
    # Buy where fuel tax is cheap, run where it is expensive — that is what makes an
    # IFTA return show an amount due instead of a rounding error.
    "TX": 2600.00, "NM": 900.00, "OK": 700.00, "GA": 900.00, "SC": 500.00,
    "VA": 700.00, "TN": 700.00, "AR": 500.00, "MO": 500.00, "FL": 400.00,
    "NC": 295.01,
}
UNITS = {"101": 0.38, "204": 0.33, "317": 0.29}
NAMES = {"TX": "Texas", "NM": "New Mexico", "AZ": "Arizona", "CA": "California",
         "OK": "Oklahoma", "AR": "Arkansas", "TN": "Tennessee", "KY": "Kentucky",
         "VA": "Virginia", "WV": "West Virginia", "PA": "Pennsylvania", "OH": "Ohio",
         "IN": "Indiana", "IL": "Illinois", "MO": "Missouri", "GA": "Georgia",
         "FL": "Florida", "SC": "South Carolina", "NC": "North Carolina",
         "NY": "New York", "MD": "Maryland", "NJ": "New Jersey", "DE": "Delaware"}


def rand_date():
    span = (END - START).days
    return START + datetime.timedelta(days=random.randint(0, span))


# ---------------------------------------------------------------- ELD file
eld_rows = []
state_codes = list(MILES.keys())
for i, (unit, share) in enumerate(UNITS.items()):
    for code in state_codes:
        target = round(MILES[code] * share)
        # split into 1-3 legs
        n = 3 if target > 900 else 2 if target > 250 else 1
        cuts = sorted(random.sample(range(40, max(41, target - 40)), n - 1)) if n > 1 and target > 120 else []
        parts, prev = [], 0
        for c in cuts:
            parts.append(c - prev)
            prev = c
        parts.append(target - prev)
        if any(p <= 0 for p in parts):
            parts = [target]
        for p in parts:
            if p <= 0:
                continue
            d = rand_date()
            eld_rows.append([unit, "Truck " + unit, d.isoformat(), NAMES[code], p])

# make each state's fleet total exact
for code in state_codes:
    want = MILES[code]
    have = sum(r[4] for r in eld_rows if r[3] == NAMES[code])
    diff = want - have
    if diff:
        for r in eld_rows:
            if r[3] == NAMES[code]:
                r[4] += diff
                break

eld_rows.sort(key=lambda r: (r[2], r[0]))
with open(os.path.join(OUT, "eld-sample.csv"), "w", newline="", encoding="utf-8") as f:
    f.write("Sample ELD export\n")
    f.write("Report: IFTA distance by jurisdiction (sample data, not a real carrier)\n")
    f.write("Period: 2026-10-01 to 2026-12-10\n")
    w = csv.writer(f)
    w.writerow(["Unit", "Vehicle", "Date", "Jurisdiction", "Distance (mi)"])
    for r in eld_rows:
        w.writerow(r)

# ---------------------------------------------------------------- fuel card
fuel_rows = []
for code, total in GALLONS.items():
    for unit, share in UNITS.items():
        target = round(total * share, 2)
        if target <= 0:
            continue
        n = 3 if target > 300 else 2 if target > 90 else 1
        cuts = sorted(random.sample(range(20, max(21, int(target) - 20)), n - 1)) if n > 1 and target > 60 else []
        parts, prev = [], 0
        for c in cuts:
            parts.append(c - prev)
            prev = c
        parts.append(round(target - prev, 2))
        if any(p <= 0 for p in parts):
            parts = [target]
        for p in parts:
            d = rand_date()
            price = round(random.uniform(3.72, 4.18), 3)
            fuel_rows.append([f"7084{random.randint(100000, 999999)}", d.strftime("%m/%d/%Y"), unit,
                              code, random.choice(["Loves", "Pilot", "TA", "Petro", "Sapp Bros", "QuikTrip"]),
                              "Diesel", f"{p:.2f}", f"{round(p * price, 2):.2f}"])

# exact state totals
for code, total in GALLONS.items():
    rows = [r for r in fuel_rows if r[3] == code and r[5] == "Diesel"]
    have = sum(float(r[6]) for r in rows)
    diff = round(total - have, 2)
    if rows and abs(diff) >= 0.01:
        rows[0][6] = f"{float(rows[0][6]) + diff:.2f}"
        rows[0][7] = f"{round(float(rows[0][6]) * random.uniform(3.8, 4.1), 2):.2f}"

extras = [
    # date, unit, state, city, product, qty, amount
    ["11/18/2026", "204", "PA", "Carlisle", "Reefer", "42.00", "168.00"],
    ["12/03/2026", "101", "TX", "Amarillo", "DEF", "5.50", "24.75"],
    ["10/22/2026", "317", "OH", "Toledo", "Scale", "0.00", "15.50"],
    ["11/05/2026", "101", "", "Laredo", "Diesel", "62.40", "249.60"],
    ["07/15/2026", "204", "GA", "Atlanta", "Diesel", "88.00", "352.00"],
    ["10/30/2026", "317", "TX", "El Paso", "Unleaded", "18.20", "62.90"],
    ["11/27/2026", "204", "TN", "Knoxville", "Cash Advance", "0.00", "300.00"],
]
for d, unit, state, city, product, qty, amt in extras:
    fuel_rows.append([f"7084{random.randint(100000, 999999)}", d, unit, state, city, product, qty, amt])

fuel_rows.sort(key=lambda r: datetime.datetime.strptime(r[1], "%m/%d/%Y"))

# one duplicated diesel row (double swipe)
dup = min((r for r in fuel_rows if r[5] == "Diesel" and r[3] == "TX"), key=lambda r: float(r[6]))
fuel_rows.insert(fuel_rows.index(dup) + 1, dup[:])

with open(os.path.join(OUT, "fuelcard-sample.csv"), "w", newline="", encoding="utf-8") as f:
    f.write("Comdata fuel card statement (sample data, not a real carrier)\n")
    f.write("Cardholder: SAMPLE FLEET LLC\n")
    f.write("Period: 10/01/2026 - 12/10/2026\n")
    w = csv.writer(f)
    w.writerow(["Card Number", "Transaction Date", "Unit Number", "Merchant State", "City", "Product", "Quantity", "Amount"])
    for r in fuel_rows:
        w.writerow(r)

total_miles = sum(MILES.values())
total_gallons = sum(GALLONS.values())
print(f"eld rows: {len(eld_rows)}  miles: {total_miles:,}")
print(f"fuel rows: {len(fuel_rows)}  gallons: {total_gallons:,.2f}  MPG: {total_miles/total_gallons:.2f}")
