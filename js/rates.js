/* QuarterFuel — official rate lookups + jurisdiction name normalisation. */
(function () {
  "use strict";
  const QF = (window.QF = window.QF || {});
  const U = QF.util;
  const DATA = window.IFTA_DATA || { quarters: [] };

  const QUARTERS = DATA.quarters.slice().sort((a, b) => (a.start < b.start ? 1 : -1));

  const ABBR = {
    ALABAMA: "AL", ALASKA: "AK", ARIZONA: "AZ", ARKANSAS: "AR", CALIFORNIA: "CA",
    COLORADO: "CO", CONNECTICUT: "CT", DELAWARE: "DE", FLORIDA: "FL", GEORGIA: "GA",
    HAWAII: "HI", IDAHO: "ID", ILLINOIS: "IL", INDIANA: "IN", IOWA: "IA",
    KANSAS: "KS", KENTUCKY: "KY", LOUISIANA: "LA", MAINE: "ME", MARYLAND: "MD",
    MASSACHUSETTS: "MA", MICHIGAN: "MI", MINNESOTA: "MN", MISSISSIPPI: "MS",
    MISSOURI: "MO", MONTANA: "MT", NEBRASKA: "NE", NEVADA: "NV",
    NEWHAMPSHIRE: "NH", NEWJERSEY: "NJ", NEWMEXICO: "NM", NEWYORK: "NY",
    NORTHCAROLINA: "NC", NORTHDAKOTA: "ND", OHIO: "OH", OKLAHOMA: "OK",
    OREGON: "OR", PENNSYLVANIA: "PA", RHODEISLAND: "RI", SOUTHCAROLINA: "SC",
    SOUTHDAKOTA: "SD", TENNESSEE: "TN", TEXAS: "TX", UTAH: "UT", VERMONT: "VT",
    VIRGINIA: "VA", WASHINGTON: "WA", WESTVIRGINIA: "WV", WISCONSIN: "WI",
    WYOMING: "WY", DISTRICTOFCOLUMBIA: "DC"
  };
  const NAME_BY_CODE = {};
  Object.keys(ABBR).forEach((n) => { NAME_BY_CODE[ABBR[n]] = n; });

  const CANADA = {
    ON: "Ontario", ONT: "Ontario", ONTARIO: "Ontario",
    QC: "Quebec", QUE: "Quebec", QUEBEC: "Quebec",
    BC: "British Columbia", BRITISHCOLUMBIA: "British Columbia",
    AB: "Alberta", ALTA: "Alberta", ALBERTA: "Alberta",
    MB: "Manitoba", MAN: "Manitoba", MANITOBA: "Manitoba",
    SK: "Saskatchewan", SASK: "Saskatchewan", SASKATCHEWAN: "Saskatchewan",
    NS: "Nova Scotia", NOVASCOTIA: "Nova Scotia",
    NB: "New Brunswick", NEWBRUNSWICK: "New Brunswick",
    NL: "Newfoundland and Labrador", NEWFOUNDLAND: "Newfoundland and Labrador", NEWFOUNDLANDANDLABRADOR: "Newfoundland and Labrador",
    PE: "Prince Edward Island", PEI: "Prince Edward Island", PRINCEEDWARDISLAND: "Prince Edward Island"
  };

  const WEIGHT_DISTANCE = {
    OR: "No IFTA fuel tax — Oregon levies a weight-mile tax instead, filed separately.",
    KY: "Kentucky also files a weight-distance (KYU) tax separately above 59,999 lb.",
    NM: "New Mexico also files a weight-distance tax separately."
  };

  function normKey(raw) {
    return String(raw || "")
      .toUpperCase()
      .replace(/[^A-Z ]/g, " ")
      .replace(/\s+/g, " ")
      .trim();
  }

  const index = new Map(); // quarterId -> {byCode:Map}
  QUARTERS.forEach((q) => {
    const byCode = new Map();
    (q.jurisdictions || []).forEach((j) => byCode.set(j.code, j));
    index.set(q.quarter, { q, byCode });
  });

  function getQuarter(id) {
    const hit = index.get(id);
    return hit ? hit.q : null;
  }

  function quarterList() {
    return QUARTERS.map((q) => ({
      id: q.quarter, label: q.label, start: q.start, end: q.end,
      source: q.source, jurisdictions: (q.jurisdictions || []).length
    }));
  }

  function jurisdiction(code, quarterId) {
    const hit = index.get(quarterId);
    if (!hit) return null;
    return hit.byCode.get(code) || null;
  }

  function states(quarterId) {
    const hit = index.get(quarterId);
    if (!hit) return [];
    return hit.q.jurisdictions.map((j) => ({ code: j.code, name: j.name, taxId: j.taxId }));
  }

  function dayMs(d) { return d.getTime(); }

  /* Effective per-gallon rate for a fuel under the chosen mid-quarter policy. */
  function effectiveRate(j, fuel, policy, quarter) {
    if (!j) return { rate: null, note: "", changed: false };
    const base = j.rates && j.rates[fuel] !== undefined ? j.rates[fuel] : null;
    const changes = (j.changes || []).filter((c) => c.rates && c.rates[fuel] !== undefined);
    if (!changes.length) {
      return {
        rate: base,
        baseRate: base,
        note: (j.rates && Object.keys(j.rates).length === 0) ? "No fuel tax rate published (weight-distance jurisdiction)." : "",
        changed: false
      };
    }
    const start = new Date(quarter.start + "T00:00:00");
    const end = new Date(quarter.end + "T00:00:00");
    const last = changes[changes.length - 1];
    const lastDate = new Date(last.effective + "T00:00:00");
    const note = "Rate changed mid-quarter (effective " + fmtDate(lastDate) + "): was " + U.rateLabel(base) + ", now " + U.rateLabel(last.rates[fuel]) + ".";

    if (policy === "end") return { rate: last.rates[fuel], baseRate: base, note, changed: true, changeDate: last.effective };
    if (policy === "start" || base === null) return { rate: base, baseRate: base, note, changed: true, changeDate: last.effective };

    // day-weighted average
    const totalDays = Math.round((dayMs(end) - dayMs(start)) / 86400000) + 1;
    let cursor = new Date(start);
    let current = base === null ? 0 : base;
    let acc = 0, days = 0;
    changes.forEach((c) => {
      const cd = new Date(c.effective + "T00:00:00");
      const segDays = Math.max(0, Math.round((dayMs(cd) - dayMs(cursor)) / 86400000));
      if (segDays > 0) { acc += current * segDays; days += segDays; }
      current = c.rates[fuel];
      cursor = cd;
    });
    const rest = Math.max(0, totalDays - days);
    acc += current * rest; days += rest;
    const avg = days ? acc / days : current;
    return { rate: Math.round(avg * 10000) / 10000, baseRate: base, note: note + " Blend shown is day-weighted across the quarter.", changed: true, changeDate: last.effective };
  }

  function surchargeRate(j, fuel) {
    if (!j || !j.surcharge || !j.surcharge.rates) return null;
    const r = j.surcharge.rates;
    if (r[fuel] !== undefined) return r[fuel];
    if (fuel === "diesel" && r.special !== undefined) return r.special;
    return null;
  }

  function fmtDate(d) {
    if (!(d instanceof Date) || Number.isNaN(d.getTime())) return "";
    return d.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
  }

  /* --------------------------------------------------- jurisdiction parsing */
  function normalize(raw) {
    const original = String(raw === null || raw === undefined ? "" : raw).trim();
    if (!original) return { kind: "empty", raw: original, code: null, name: "" };
    let s = original.toUpperCase()
      .replace(/[.,;:'"()]/g, " ")
      .replace(/\s+/g, " ")
      .trim();

    // "TX-77", "TEXAS 12", "VA / 19" → leading token
    let m = s.match(/^([A-Z]{2})\b/);
    if (m && /^[A-Z]{2}$/.test(m[1])) {
      const code = m[1];
      if (ABBR[NAME_BY_CODE[code]] || NAME_BY_CODE[code]) {
        const kind = (code === "AK" || code === "HI" || code === "DC") ? "other" : "us";
        return { kind, raw: original, code, name: title(NAME_BY_CODE[code] || code) };
      }
      if (CANADA[code]) return { kind: "ca", raw: original, code, name: CANADA[code] };
    }

    const key = s.replace(/ /g, "");
    if (ABBR[key]) {
      const code = ABBR[key];
      const kind = (code === "AK" || code === "HI" || code === "DC") ? "other" : "us";
      return { kind, raw: original, code, name: title(NAME_BY_CODE[code]) };
    }
    if (CANADA[key] || CANADA[s]) return { kind: "ca", raw: original, code: key, name: CANADA[key] || CANADA[s] };

    // "WEST VA", "W VIRGINIA"
    if (/^W(EST)?\s?VA$/.test(s)) return { kind: "us", raw: original, code: "WV", name: "West Virginia" };
    if (/^(N|NORTH)\s?(CAROLINA|CAR)$/.test(s)) return { kind: "us", raw: original, code: "NC", name: "North Carolina" };
    if (/^(S|SOUTH)\s?(CAROLINA|CAR)$/.test(s)) return { kind: "us", raw: original, code: "SC", name: "South Carolina" };
    if (/^(N|NORTH)\s?DAKOTA$/.test(s)) return { kind: "us", raw: original, code: "ND", name: "North Dakota" };
    if (/^(S|SOUTH)\s?DAKOTA$/.test(s)) return { kind: "us", raw: original, code: "SD", name: "South Dakota" };
    if (/^(N|NEW)\s?(MEX|MEXICO)$/.test(s)) return { kind: "us", raw: original, code: "NM", name: "New Mexico" };
    if (/^(N|NEW)\s?(YORK|Y)$/.test(s)) return { kind: "us", raw: original, code: "NY", name: "New York" };
    if (/^(N|NEW)\s?(JERSEY|J)$/.test(s)) return { kind: "us", raw: original, code: "NJ", name: "New Jersey" };
    if (/^(N|NEW)\s?(HAMPSHIRE|H)$/.test(s)) return { kind: "us", raw: original, code: "NH", name: "New Hampshire" };

    return { kind: "unknown", raw: original, code: null, name: "" };
  }

  function title(s) {
    if (!s) return "";
    return s.toLowerCase().replace(/\b([a-z])/g, (m) => m.toUpperCase())
      .replace(/\bOf\b/g, "of").replace(/\bAnd\b/g, "and");
  }

  QF.rates = {
    all: QUARTERS,
    list: quarterList,
    get: getQuarter,
    jurisdiction,
    states,
    effectiveRate,
    surchargeRate,
    normalize,
    weightDistance: WEIGHT_DISTANCE,
    fmtDate,
    title,
    retrieved: DATA.retrieved || "",
    publisher: DATA.publisher || "IFTA, Inc."
  };
})();
