#!/usr/bin/env python3
"""Fetch / parse IFTA, Inc. official quarterly tax matrices into a bundled JS data file.

Source: https://www.iftach.org/taxmatrix/charts/{Q}.csv (linked from
https://www.iftach.org/taxmatrix4/TaxDownload.php)

Matrix layout (per jurisdiction, US rates only):
    NAME #taxid ,"U.S.", Gasoline, Special(Diesel), Gasohol, Propane, LNG, CNG, ...
    ""         ,"Can",  ... (Canadian-dollar rates - skipped for this tool)
A second block with the same name and an effective date in the first column of
the "Can" row marks a mid-quarter rate change.
"XXX SurChg" blocks are surcharge lines for the same jurisdiction and are merged
into that jurisdiction's surcharge object (never summed into the base rate).
"""
import csv, json, re, sys, os, datetime, urllib.request

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
RAW = os.path.join(ROOT, "data", "raw")

QUARTERS = ["4Q2025", "1Q2026", "2Q2026", "3Q2026", "4Q2026"]
BASE = "https://www.iftach.org/taxmatrix/charts/{}.csv"

FUELS = [
    ("gasoline", "Gasoline"),
    ("diesel", "Special"),      # "Special" column = diesel / special fuel
    ("gasohol", "Gasohol"),
    ("propane", "Propane"),
    ("lng", "LNG"),
    ("cng", "CNG"),
    ("ethanol", "Ethanol"),
    ("methanol", "Methanol"),
    ("e85", "E-85"),
    ("m85", "M-85"),
    ("a55", "A55"),
    ("biodiesel", "Biodiesel"),
    ("electricity", "Electricity"),
    ("hydrogen", "Hydrogen"),
    ("hythane", "Hythane"),
]

STATES = {
    "ALABAMA": "AL", "ARIZONA": "AZ", "ARKANSAS": "AR", "CALIFORNIA": "CA",
    "COLORADO": "CO", "CONNECTICUT": "CT", "DELAWARE": "DE", "FLORIDA": "FL",
    "GEORGIA": "GA", "IDAHO": "ID", "ILLINOIS": "IL", "INDIANA": "IN",
    "IOWA": "IA", "KANSAS": "KS", "KENTUCKY": "KY", "LOUISIANA": "LA",
    "MAINE": "ME", "MARYLAND": "MD", "MASSACHUSETTS": "MA", "MICHIGAN": "MI",
    "MINNESOTA": "MN", "MISSISSIPPI": "MS", "MISSOURI": "MO", "MONTANA": "MT",
    "NEBRASKA": "NE", "NEVADA": "NV", "NEW HAMPSHIRE": "NH", "NEW JERSEY": "NJ",
    "NEW MEXICO": "NM", "NEW YORK": "NY", "NORTH CAROLINA": "NC",
    "NORTH DAKOTA": "ND", "OHIO": "OH", "OKLAHOMA": "OK", "OREGON": "OR",
    "PENNSYLVANIA": "PA", "RHODE ISLAND": "RI", "SOUTH CAROLINA": "SC",
    "SOUTH DAKOTA": "SD", "TENNESSEE": "TN", "TEXAS": "TX", "UTAH": "UT",
    "VERMONT": "VT", "VIRGINIA": "VA", "WASHINGTON": "WA",
    "WEST VIRGINIA": "WV", "WISCONSIN": "WI", "WYOMING": "WY",
}

QUARTER_LABEL = {
    "1Q": "1st Quarter", "2Q": "2nd Quarter", "3Q": "3rd Quarter", "4Q": "4th Quarter",
}


def money(v):
    if v is None:
        return None
    s = str(v).replace("$", "").replace(",", "").strip()
    if s in ("", "-"):
        return None
    try:
        return round(float(s), 4)
    except ValueError:
        return None


def fetch(q):
    os.makedirs(RAW, exist_ok=True)
    path = os.path.join(RAW, f"{q}.csv")
    if os.path.exists(path) and os.path.getsize(path) > 1000:
        return path
    req = urllib.request.Request(BASE.format(q), headers={"User-Agent": "QuarterFuel-data-builder/1.0"})
    with urllib.request.urlopen(req, timeout=60) as r, open(path, "wb") as f:
        f.write(r.read())
    return path


def parse_rows(path):
    with open(path, encoding="utf-8-sig", newline="") as f:
        return list(csv.reader(f))


def parse_quarter(q):
    rows = parse_rows(os.path.join(RAW, f"{q}.csv"))
    title = rows[0][0].strip() if rows else q
    year = 2000 + int(q[-2:])
    qn = int(q[0])
    start = datetime.date(year, 3 * (qn - 1) + 1, 1)
    end = (datetime.date(year + (1 if qn == 4 else 0), 1 if qn == 4 else 3 * qn + 1, 1)
           - datetime.timedelta(days=1))
    published = None
    entries = []  # (name, kind, rates, effective_date_or_None, raw_date_text)
    i = 0
    while i < len(rows):
        r = rows[i]
        if len(r) > 2 and r[1].strip() in ("U.S.", "Can") and r[1].strip() == "U.S.":
            name = r[0].strip()
            # skip repeated header blocks
            if name.upper().startswith(("GASOLINE", "SPECIAL")) or (not name and str(r[2]).strip() == "Gasoline"):
                i += 1
                continue
            vals = r[2:]
            rates = {}
            for idx, (key, _label) in enumerate(FUELS):
                rates[key] = money(vals[idx]) if idx < len(vals) else None
            # look for the matching Can row (and possible effective date in col 0)
            eff = None
            date_text = None
            if i + 1 < len(rows) and len(rows[i + 1]) > 1 and rows[i + 1][1].strip() == "Can":
                cand = rows[i + 1][0].strip()
                if cand and re.match(r"^\d{1,2}/\d{1,2}/\d{4}$", cand):
                    mm, dd, yy = cand.split("/")
                    eff = datetime.date(int(yy), int(mm), int(dd))
                    date_text = cand
                    if not published or eff < published:
                        published = None
            entries.append({"name": name, "rates": rates, "effective": eff, "dateText": date_text})
        i += 1

    jurisdictions = {}
    order = []
    for e in entries:
        name = re.sub(r"\s+", " ", e["name"]).strip()
        if not name:
            continue
        is_surcharge = bool(re.search(r"sur\s*chg|surcharge", name, re.I))
        base_name = re.sub(r"sur\s*chg.*$|surcharge.*$", "", name, flags=re.I).strip()
        tax_id = None
        m = re.search(r"#\s*(\d+)$", base_name)
        if m:
            tax_id = int(m.group(1))
            base_name = base_name[: m.start()].strip()
        key = re.sub(r"[^A-Z ]", "", base_name.upper()).strip()
        code = STATES.get(key)
        if not code:
            continue  # Canadian province or unknown -> out of scope for this tool
        j = jurisdictions.get(code)
        if j is None:
            j = jurisdictions[code] = {
                "code": code,
                "name": base_name.title().replace("Of", "of"),
                "taxId": tax_id,
                "rates": {},
                "changes": [],
                "surcharge": None,
            }
            order.append(code)
        if is_surcharge:
            if e["effective"] and j["surcharge"] and j["surcharge"]["rates"]:
                j["surcharge"].setdefault("changes", []).append(
                    {"effective": e["effective"].isoformat(), "rates": e["rates"]}
                )
            else:
                j["surcharge"] = {"rates": e["rates"]}
            continue
        if e["effective"]:
            j["changes"].append({"effective": e["effective"].isoformat(), "rates": e["rates"],
                                 "dateText": e["dateText"]})
        else:
            if not j["rates"]:
                j["rates"] = e["rates"]
            else:
                # duplicate undated block -> keep the first, note the duplicate
                j.setdefault("duplicateBlocks", 0)
                j["duplicateBlocks"] += 1

    # Sanity + anomaly flags -------------------------------------------------
    for code, j in jurisdictions.items():
        # only the fuels that carry a real rate are "applicable"
        j["rates"] = {k: v for k, v in j["rates"].items() if v is not None}
        if j["surcharge"]:
            j["surcharge"]["rates"] = {k: v for k, v in j["surcharge"]["rates"].items() if v is not None}
        kept = []
        for ch in j.get("changes", []):
            rates = {k: v for k, v in ch["rates"].items() if v is not None}
            if not rates:
                continue
            anomalies = []
            # A mid-quarter change that zeroes diesel/gasoline is almost certainly
            # a matrix error; keep the prior rate and flag it for the user.
            for fuel in ("diesel", "gasoline"):
                if rates.get(fuel) == 0 and j["rates"].get(fuel, 0) > 0:
                    anomalies.append(fuel)
                    del rates[fuel]
            if rates:
                ch["rates"] = rates
                ch["anomalyFuels"] = anomalies
                kept.append(ch)
            elif anomalies:
                j.setdefault("dataNotes", []).append(
                    "Matrix lists a $0.00 " + "/".join(anomalies) + " rate effective "
                    + ch["effective"] + "; treated as a data error and ignored."
                )
        j["changes"] = kept
        if not j["rates"]:
            # Oregon is an IFTA member but levies no fuel tax (weight-mile tax instead).
            j["noRate"] = True

    data = {
        "quarter": q,
        "label": f"{QUARTER_LABEL[str(qn)+'Q']} {year}",
        "start": start.isoformat(),
        "end": end.isoformat(),
        "source": BASE.format(q),
        "sourcePage": "https://www.iftach.org/taxmatrix4/TaxDownload.php",
        "title": title,
        "jurisdictions": [jurisdictions[c] for c in order],
    }
    return data


def main():
    out = []
    for q in QUARTERS:
        fetch(q)
        d = parse_quarter(q)
        missing = [s for s in STATES.values() if s not in {j["code"] for j in d["jurisdictions"]}]
        sur = [j["code"] for j in d["jurisdictions"] if j["surcharge"]]
        chg = [(j["code"], [c["effective"] for c in j["changes"]]) for j in d["jurisdictions"] if j["changes"]]
        print(f"{q}: {len(d['jurisdictions'])} US jurisdictions, surcharge={sur}, changes={chg}, missing={missing}")
        out.append(d)

    bundle = {
        "generated": datetime.date.today().isoformat(),
        "retrieved": datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "publisher": "IFTA, Inc.",
        "quarters": out,
    }
    path = os.path.join(ROOT, "data", "rates.js")
    with open(path, "w", encoding="utf-8") as f:
        f.write("/* Official IFTA, Inc. quarterly tax matrices - bundled for offline use.\n")
        f.write("   Source: https://www.iftach.org/taxmatrix4/TaxDownload.php (CSV files per quarter)\n")
        f.write(f"   Retrieved {bundle['retrieved']} by tools/build_data.py. Do not hand-edit. */\n")
        f.write("window.IFTA_DATA = ")
        json.dump(bundle, f, ensure_ascii=False, separators=(",", ":"))
        f.write(";\n")
    print("wrote", path, os.path.getsize(path), "bytes")


if __name__ == "__main__":
    main()
