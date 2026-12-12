/* QuarterFuel — CSV import: header detection, column mapping, row classification. */
(function () {
  "use strict";
  const QF = (window.QF = window.QF || {});
  const U = QF.util;

  const SYNONYMS = {
    state: ["jurisdiction", "state", "state province", "state or province", "province", "state code", "state name", "juris", "jurisdiction code", "purch state", "purchase state", "merchant state", "transaction state", "tx state", "location", "region", "state abbr", "st"],
    miles: ["distance", "miles", "total miles", "distance mi", "mi", "mileage", "distance miles", "miles driven", "taxable miles", "total distance", "mile", "distance miles mi", "miles mi"],
    gallons: ["quantity", "gallons", "qty", "fuel qty", "volume", "net gallons", "gallons gal", "qty gal", "quantity gal", "gal", "gals", "fuel gallons", "total gallons", "units", "unit qty", "quantity gallons"],
    date: ["date", "transaction date", "post date", "invoice date", "trx date", "purchase date", "start date", "trans date", "transaction dt", "datetime", "service date", "date time", "transaction timestamp"],
    unit: ["unit", "unit number", "unit no", "vehicle", "vehicle id", "truck", "tractor", "asset", "asset id", "card number", "card no", "card", "unit id", "equipment", "vehicle number", "truck number", "power unit"],
    product: ["product", "product description", "product name", "item", "description", "fuel type", "product code", "item description", "sku", "fuel"],
    amount: ["amount", "total", "total amount", "cost", "invoice amount", "price", "total cost", "line total", "amount usd"]
  };

  const ROLE_LABEL = {
    state: "Jurisdiction / state",
    miles: "Distance (miles)",
    gallons: "Gallons",
    date: "Transaction date",
    unit: "Truck / unit",
    product: "Product / fuel type",
    amount: "Amount ($)"
  };

  function key(s) {
    return String(s || "").toLowerCase().replace(/[^a-z0-9 ]/g, " ").replace(/\s+/g, " ").trim();
  }

  function scoreHeader(header, role) {
    const h = key(header);
    if (!h) return 0;
    let best = 0;
    SYNONYMS[role].forEach((syn) => {
      if (h === syn) best = Math.max(best, 4);
      else if (h.replace(/ /g, "") === syn.replace(/ /g, "")) best = Math.max(best, 4);
      else if (h.startsWith(syn + " ") || h.endsWith(" " + syn)) best = Math.max(best, 3);
      else if (h.includes(syn)) best = Math.max(best, 2);
    });
    // "Card Number" is a card, not a truck: let "Unit Number" win the unit role.
    if (role === "unit" && /card/.test(h) && best > 2) best = 2;
    return best;
  }

  function detectHeader(rows) {
    let best = { index: 0, score: 0, mapping: {} };
    const limit = Math.min(rows.length, 30);
    for (let i = 0; i < limit; i++) {
      const row = rows[i];
      if (!row || row.length < 2) continue;
      const mapping = {};
      let total = 0, found = 0;
      Object.keys(SYNONYMS).forEach((role) => {
        let bi = -1, bs = 0;
        row.forEach((cell, idx) => {
          if (mapping[role] === idx) return;
          const sc = scoreHeader(cell, role);
          if (sc > bs) { bs = sc; bi = idx; }
        });
        if (bs >= 3) { mapping[role] = bi; total += bs; found++; }
      });
      // a header needs at least 2 recognised columns, and must not look like data
      const numericCells = row.filter((c) => U.parseNum(c) !== null).length;
      if (found >= 2 && numericCells < Math.max(2, row.length / 2) && total > best.score) {
        best = { index: i, score: total, mapping };
      }
    }
    return best;
  }

  function detectMapping(headers) {
    const mapping = {};
    const used = new Set();
    const scored = [];
    Object.keys(SYNONYMS).forEach((role) => {
      headers.forEach((h, idx) => {
        const s = scoreHeader(h, role);
        if (s > 0) scored.push({ role, idx, s });
      });
    });
    scored.sort((a, b) => b.s - a.s || a.idx - b.idx);
    scored.forEach(({ role, idx, s }) => {
      if (mapping[role] !== undefined || used.has(idx) || s < 2) return;
      mapping[role] = idx; used.add(idx);
    });
    return mapping;
  }

  function confidence(mapping, role) {
    return mapping[role] === undefined ? "lo" : "hi";
  }

  /* --------------------------------------------------------- fuel classes */
  const NONFUEL = /(scale|cash adv|atm|wash|lube|oil change|\boil\b|tire|tyre|shop|service|maint|repair|part|parking|toll|permit|fee|food|shower|merch|brake|misc|tax|discount|additive|antifreeze|coolant|propane cyl|freight|detention|lumper|weigh|weighing|chain|glove|wipes|fluid|transflo|dispatch|insurance|rental|mount)/;
  const DEF = /(\bdef\b|d\.e\.f|exhaust fluid|diesel exhaust|urea)/;
  const REEFER = /(reefer|rfr|genset|trailer fuel|trlr|electric standby|\bapu\b|auxiliary power)/;
  const DYED = /(dyed|off road|off-road|non.?tax|untaxed|red diesel|heating oil)/;
  const GASOLINE = /(unleaded|regular|premium|\bgas\b|gasoline|petrol|87|89|91|93|\be10\b|\be15\b)/;
  const DIESEL = /(diesel|dsl|dzl|special|\bno\.? ?2\b|#2|ulsd|motor fuel|\bds\b|\bd2\b)/;

  function classify(product) {
    const p = key(product);
    if (!p) return "unknown";
    if (DEF.test(p)) return "def";
    if (REEFER.test(p)) return "reefer";
    if (DYED.test(p)) return "dyed";
    if (NONFUEL.test(p)) return "nonfuel";
    if (GASOLINE.test(p)) return "gasoline";
    if (DIESEL.test(p)) return "diesel";
    return "unknown";
  }

  function blanks() { return { state: 0, miles: 0, gallons: 0, rows: 0 }; }

  /**
   * rows: full parsed CSV (2-D array)
   * mapping: role -> column index
   * ctx: { kind: "eld"|"fuel", quarter: {start,end}, fuel, fileName }
   */
  function ingest(rows, headerIndex, mapping, ctx) {
    const start = new Date(ctx.quarter.start + "T00:00:00");
    const end = new Date(ctx.quarter.end + "T23:59:59");
    const dataRows = rows.slice(headerIndex + 1);
    const ex = new Map();
    const warnMap = new Map();
    const milesByState = {}, gallonsByState = {};
    const unitMiles = {}, unitGallons = {};
    const nonIfta = { miles: 0, gallons: 0 };
    const duplicates = { count: 0, gallons: 0 };
    let used = 0, usedGallons = 0, usedMiles = 0, negative = 0;
    let minDate = null, maxDate = null;
    const seen = new Set();
    const missingProduct = mapping.product === undefined;
    const noDate = mapping.date === undefined;

    function excl(key, reason, severity, row, amounts) {
      let e = ex.get(key);
      if (!e) {
        e = { key, reason, severity: severity || "warn", rows: 0, gallons: 0, miles: 0, amount: 0, samples: [] };
        ex.set(key, e);
      }
      e.rows++;
      if (amounts) {
        e.gallons += amounts.gallons || 0;
        e.miles += amounts.miles || 0;
        e.amount += amounts.amount || 0;
      }
      if (e.samples.length < 3) {
        e.samples.push({
          state: mapping.state !== undefined ? String(row[mapping.state] || "").trim() : "",
          product: mapping.product !== undefined ? String(row[mapping.product] || "").trim() : "",
          gallons: amounts && amounts.gallons !== undefined ? amounts.gallons : null,
          amount: amounts && amounts.amount !== undefined ? amounts.amount : null
        });
      }
    }

    function warn(key, title, detail, severity) {
      if (!warnMap.has(key)) warnMap.set(key, { key, title, detail, severity: severity || "info" });
    }

    dataRows.forEach((row) => {
      if (!row || !row.length) return;
      if (row.every((c) => String(c).trim() === "")) return;

      const stateRaw = mapping.state !== undefined ? row[mapping.state] : "";
      const st = QF.rates.normalize(stateRaw);
      const unit = (mapping.unit !== undefined && String(row[mapping.unit] || "").trim()) || "Unit 1";
      const dateRaw = mapping.date !== undefined ? row[mapping.date] : "";
      const date = dateRaw ? U.parseDate(dateRaw) : null;
      const amountVal = mapping.amount !== undefined ? U.parseNum(row[mapping.amount]) : null;
      const productRaw = mapping.product !== undefined ? row[mapping.product] : "";
      const productClass = missingProduct ? ctx.fuel : classify(productRaw);

      if (date) {
        if (!minDate || date < minDate) minDate = date;
        if (!maxDate || date > maxDate) maxDate = date;
      }

      if (ctx.kind === "eld") {
        const miles = U.parseNum(row[mapping.miles]);
        if (miles === null || miles === 0) {
          if (miles === null) excl("badmiles", "Rows with no readable distance", "warn", row, { miles: 0 });
          return;
        }
        if (date && (date < start || date > end)) {
          excl("outq", "Rows dated outside the quarter", "warn", row, { miles });
          return;
        }
        if (!date && dateRaw && !noDate) {
          excl("baddate", "Rows with an unreadable date", "warn", row, { miles });
          return;
        }
        if (st.kind === "us") {
          milesByState[st.code] = (milesByState[st.code] || 0) + miles;
          unitMiles[unit] = unitMiles[unit] || {};
          unitMiles[unit][st.code] = (unitMiles[unit][st.code] || 0) + miles;
          used++; usedMiles += miles;
        } else if (st.kind === "other") {
          nonIfta.miles += miles; used++; usedMiles += miles;
          warn("other-miles", "Miles outside IFTA counted as non-IFTA", (st.raw || "AK/HI/DC") + " is not an IFTA jurisdiction, so its miles are added to the non-IFTA total instead of a rate line.", "info");
        } else if (st.kind === "ca") {
          excl("canada", "Canadian provinces (not in this version)", "warn", row, { miles });
        } else if (st.kind === "empty") {
          excl("nostate", "Rows with no jurisdiction", "bad", row, { miles });
        } else {
          excl("unknownstate:" + key(stateRaw), "Unrecognised jurisdiction: " + (String(stateRaw).trim() || "(blank)"), "bad", row, { miles });
        }
        return;
      }

      // ---- fuel card rows
      let gallons = U.parseNum(row[mapping.gallons]);
      const g = gallons === null ? 0 : gallons;

      // Classify before looking at quantity: a $15 scale fee has no gallons but still
      // has to appear in the audit trail.
      if (productClass === "def") { excl("def", "DEF (diesel exhaust fluid)", "info", row, { gallons: g, amount: amountVal || 0 }); return; }
      if (productClass === "reefer") { excl("reefer", "Reefer / APU fuel (not propulsive)", "info", row, { gallons: g, amount: amountVal || 0 }); return; }
      if (productClass === "dyed") { excl("dyed", "Dyed / off-road diesel (not tax-paid)", "warn", row, { gallons: g, amount: amountVal || 0 }); return; }
      if (productClass === "nonfuel") { excl("nonfuel", "Non-fuel purchases (scale, cash advance, shop, fees…)", "info", row, { gallons: 0, amount: amountVal || 0 }); return; }

      if (gallons === null) {
        excl("nogallons", "Rows with no readable gallons", "warn", row, { amount: amountVal || 0 });
        return;
      }
      if (gallons < 0) {
        negative++;
        warn("negative", "Negative gallons (credits / returns)", negative + " row(s) subtract fuel. Confirm they are genuine refunds before filing.", "warn");
      }
      if (gallons === 0) return;

      if (productClass === "unknown") {
        excl("unknownproduct:" + key(productRaw), "Unclassified product: " + (String(productRaw).trim() || "(blank)"), "warn", row, { gallons, amount: amountVal || 0 });
        return;
      }
      if (productClass !== ctx.fuel) {
        excl("otherfuel:" + productClass, "Other fuel type (" + productClass + ")", "info", row, { gallons, amount: amountVal || 0 });
        warn("otherfuel", "The file contains " + productClass + " gallons", "This calculation is set to " + ctx.fuel + ". Switch the fuel type if you meant to file that fuel.", "info");
        return;
      }
      if (date && (date < start || date > end)) {
        excl("outq", "Rows dated outside the quarter", "warn", row, { gallons, amount: amountVal || 0 });
        return;
      }
      if (st.kind === "us") {
        gallonsByState[st.code] = (gallonsByState[st.code] || 0) + gallons;
        unitGallons[unit] = unitGallons[unit] || {};
        unitGallons[unit][st.code] = (unitGallons[unit][st.code] || 0) + gallons;
        used++; usedGallons += gallons;
        const sig = [date ? date.toISOString().slice(0, 10) : "", unit, st.code, gallons.toFixed(2)].join("|");
        if (seen.has(sig)) { duplicates.count++; duplicates.gallons += gallons; }
        seen.add(sig);
      } else if (st.kind === "ca") {
        excl("canada", "Canadian provinces (not in this version)", "warn", row, { gallons, amount: amountVal || 0 });
      } else if (st.kind === "empty") {
        excl("nostate", "Rows with no jurisdiction", "bad", row, { gallons, amount: amountVal || 0 });
      } else if (st.kind === "other") {
        excl("other", "Purchases in non-IFTA jurisdictions (" + st.raw + ")", "warn", row, { gallons, amount: amountVal || 0 });
      } else {
        excl("unknownstate:" + key(stateRaw), "Unrecognised jurisdiction: " + (String(stateRaw).trim() || "(blank)"), "bad", row, { gallons, amount: amountVal || 0 });
      }
    });

    if (duplicates.count) {
      warn("dupes", duplicates.count + " identical fuel line(s) found", duplicates.gallons.toFixed(2) + " gallons appear twice with the same date, truck and state. They are included — check for a double swipe.", "warn");
    }
    if (ctx.kind === "fuel" && missingProduct) {
      warn("noproduct", "No product column found", "Every row was treated as " + ctx.fuel + ". If the file mixes DEF, reefer or non-fuel purchases, add the product column in the mapping.", "warn");
    }
    if (noDate) {
      warn("nodate", "No date column found", "Quarter filtering was skipped. Confirm the file only contains the reporting quarter.", "info");
    }

    const exclusions = Array.from(ex.values())
      .filter((e) => e.rows > 0)
      .sort((a, b) => (a.severity === b.severity ? b.rows - a.rows : (a.severity === "bad" ? -1 : a.severity === "warn" ? (b.severity === "bad" ? 1 : -1) : 1)));

    return {
      kind: ctx.kind,
      fileName: ctx.fileName || "",
      headerIndex,
      headerRow: rows[headerIndex] || [],
      mapping,
      rowsTotal: dataRows.filter((r) => r && r.some((c) => String(c).trim() !== "")).length,
      rowsUsed: used,
      milesByState,
      gallonsByState,
      unitMiles,
      unitGallons,
      nonIfta,
      exclusions,
      warnings: Array.from(warnMap.values()),
      totalMiles: usedMiles,
      totalGallons: usedGallons,
      duplicates,
      dateRange: minDate ? { min: minDate, max: maxDate } : null,
      negative
    };
  }

  function readFile(file) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onerror = () => reject(new Error("Could not read the file."));
      reader.onload = () => {
        const text = String(reader.result || "");
        const rows = U.parseCSV(text);
        resolve({ name: file.name, text, rows });
      };
      reader.readAsText(file);
    });
  }

  QF.importers = { readFile, detectHeader, detectMapping, confidence, ingest, classify, ROLE_LABEL, SYNONYMS };
})();
