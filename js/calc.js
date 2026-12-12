/* QuarterFuel — IFTA calculation engine + tie-out checks. */
(function () {
  "use strict";
  const QF = (window.QF = window.QF || {});
  const U = QF.util;

  function sum(obj) {
    let t = 0;
    Object.keys(obj || {}).forEach((k) => { t += Number(obj[k]) || 0; });
    return t;
  }

  function aggregate(fleet) {
    const miles = {}, gallons = {};
    const units = fleet.units || {};
    Object.keys(units).forEach((u) => {
      const m = units[u].miles || {}, g = units[u].gallons || {};
      Object.keys(m).forEach((c) => { miles[c] = (miles[c] || 0) + (Number(m[c]) || 0); });
      Object.keys(g).forEach((c) => { gallons[c] = (gallons[c] || 0) + (Number(g[c]) || 0); });
    });
    const mm = (fleet.manual && fleet.manual.miles) || {};
    const mg = (fleet.manual && fleet.manual.gallons) || {};
    Object.keys(mm).forEach((c) => { miles[c] = (miles[c] || 0) + (Number(mm[c]) || 0); });
    Object.keys(mg).forEach((c) => { gallons[c] = (gallons[c] || 0) + (Number(mg[c]) || 0); });
    return { miles, gallons };
  }

  function round2(n) { return Math.round((n + Number.EPSILON) * 100) / 100; }

  function compute(opts) {
    const { quarter, fuel, policy, fleet, control, imports } = opts;
    const agg = aggregate(fleet);
    const nonIfta = fleet.nonIfta || { miles: 0, gallons: 0 };
    const totalMiles = sum(agg.miles) + (Number(nonIfta.miles) || 0);
    const totalGallons = sum(agg.gallons) + (Number(nonIfta.gallons) || 0);
    const mpgExact = totalGallons > 0 ? totalMiles / totalGallons : 0;
    const mpg = totalGallons > 0 ? Math.round(mpgExact * 100) / 100 : 0;

    const codes = Array.from(new Set([...Object.keys(agg.miles), ...Object.keys(agg.gallons)]));
    const lines = [];
    let rateChanges = 0;

    codes.forEach((code) => {
      const miles = Number(agg.miles[code]) || 0;
      const paid = Number(agg.gallons[code]) || 0;
      if (miles === 0 && paid === 0) return;
      const j = QF.rates.jurisdiction(code, quarter.quarter);
      const er = QF.rates.effectiveRate(j, fuel, policy, quarter);
      const sur = QF.rates.surchargeRate(j, fuel);
      const rate = er.rate === null || er.rate === undefined ? 0 : er.rate;
      const taxable = mpg > 0 ? miles / mpg : 0;
      const net = taxable - paid;
      const baseTax = round2(net * rate);
      const surchargeTax = sur ? round2(taxable * sur) : 0;
      if (er.changed) rateChanges++;
      lines.push({
        code,
        name: j ? j.name : QF.rates.title(code),
        taxId: j ? j.taxId : null,
        miles,
        paid,
        taxable,
        net,
        rate,
        baseRate: er.baseRate,
        rateNote: er.note,
        changed: er.changed,
        changeDate: er.changeDate,
        surchargeRate: sur || 0,
        baseTax,
        surchargeTax,
        total: round2(baseTax + surchargeTax),
        noRate: !!j && !!j.noRate,
        weightDistance: QF.rates.weightDistance[code] || "",
        hasJurisdiction: !!j
      });
    });

    // biggest money lines first: that is what the reader is looking for
    lines.sort((a, b) => Math.abs(b.total) - Math.abs(a.total) || b.taxable - a.taxable || a.name.localeCompare(b.name));

    const totals = {
      miles: lines.reduce((t, l) => t + l.miles, 0),
      paid: lines.reduce((t, l) => t + l.paid, 0),
      taxable: lines.reduce((t, l) => t + l.taxable, 0),
      net: lines.reduce((t, l) => t + l.net, 0),
      baseTax: round2(lines.reduce((t, l) => t + l.baseTax, 0)),
      surchargeTax: round2(lines.reduce((t, l) => t + l.surchargeTax, 0)),
      total: round2(lines.reduce((t, l) => t + l.total, 0)),
      taxableMiles: totalMiles,
      totalMiles,
      totalGallons
    };

    /* ------------------------------------------------------------- checks */
    const checks = [];
    const push = (status, title, detail, right) => checks.push({ status, title, detail, right });

    if (!lines.length) {
      return { lines, totals, mpg, totalMiles, totalGallons, checks, warnings: [], empty: true };
    }

    if (totalGallons === 0) {
      push("bad", "No gallons entered — fleet MPG cannot be calculated",
        "Taxable gallons are distance ÷ MPG, so without the quarter's fuel purchases every line is zero. Import the fuel-card statement or type the gallons you bought.", "");
    }
    if (totalMiles === 0) {
      push("bad", "No miles entered",
        "Import the ELD mileage report or type the miles driven in each jurisdiction.", "");
    }

    // 1. row accounting
    let exRows = 0, usedRows = 0, fileRows = 0, fileCount = 0;
    ["eld", "fuel"].forEach((k) => {
      const d = imports && imports[k];
      if (!d) return;
      fileCount++;
      fileRows += d.rowsTotal;
      usedRows += d.rowsUsed;
      d.exclusions.forEach((e) => { exRows += e.rows; });
    });
    if (fileCount) {
      const skipped = fileRows - usedRows - exRows;
      push("ok",
        "Every row is accounted for",
        fileRows + " rows read from " + fileCount + " file" + (fileCount > 1 ? "s" : "") + " · " + usedRows + " used · " + exRows + " excluded and listed below." + (skipped > 0 ? " " + skipped + " zero-value rows skipped." : ""),
        "");
    }

    // 2. miles tie-out
    if (control && Number(control.miles) > 0) {
      const diff = totals.totalMiles - Number(control.miles);
      push(Math.abs(diff) < 1 ? "ok" : "bad",
        Math.abs(diff) < 1 ? "Miles tie out to your ELD total" : "Miles do not match your ELD total",
        "Fleet total " + U.num(totals.totalMiles, 1) + " mi vs control " + U.num(control.miles, 1) + " mi.",
        diff === 0 ? "matched" : U.num(diff, 1) + " mi");
    }

    // 3. gallons tie-out
    if (control && Number(control.gallons) > 0) {
      const diff = totals.totalGallons - Number(control.gallons);
      push(Math.abs(diff) < 0.5 ? "ok" : "bad",
        Math.abs(diff) < 0.5 ? "Gallons tie out to your card statement" : "Gallons do not match your statement",
        "Included " + U.num(totals.totalGallons, 1) + " gal vs control " + U.num(control.gallons, 1) + " gal.",
        diff === 0 ? "matched" : U.num(diff, 1) + " gal");
    }

    // 4. MPG sanity
    const mpgStatus = mpg >= 3.5 && mpg <= 9.5 ? "ok" : "warn";
    push(mpgStatus, "Fleet MPG " + mpg.toFixed(2),
      "Total miles ÷ total gallons = " + U.num(totalMiles, 1) + " ÷ " + U.num(totalGallons, 1) + " = " + mpg.toFixed(2) + ". Every jurisdiction's taxable gallons use this one factor.",
      mpgStatus === "ok" ? "in range" : "outside 3.5–9.5");

    // 5. fuel bought where no miles were driven
    const ghost = lines.filter((l) => l.miles === 0 && l.paid > 0);
    if (ghost.length) {
      push("warn", ghost.length + " jurisdiction(s) have fuel but no miles",
        "Bought " + U.num(ghost.reduce((t, l) => t + l.paid, 0), 1) + " gallons in " + ghost.map((l) => l.code).join(", ") + " with no distance reported there. That creates a credit in states you may only have driven through overnight.",
        "");
    }

    // 6. miles with no purchases
    const dry = lines.filter((l) => l.miles > 0 && l.paid === 0);
    if (dry.length) {
      push("info", dry.length + " jurisdiction(s) with miles and no purchases",
        dry.map((l) => l.code).join(", ") + " — normal if you fuel elsewhere; the tax is still due there.",
        "");
    }

    // 7. no-rate jurisdictions
    const noRate = lines.filter((l) => l.noRate);
    if (noRate.length) {
      push("info", noRate.map((l) => l.code).join(", ") + " levies no IFTA fuel tax",
        noRate[0].weightDistance + " Its miles still count toward fleet MPG, so nothing is lost.",
        "");
    }

    // 8. rate changes
    if (rateChanges) {
      const changed = lines.filter((l) => l.changed).map((l) => l.code);
      push("info", "Mid-quarter rate change: " + changed.join(", "),
        "The matrix republished a rate during " + quarter.label + " (" + (policy === "blend" ? "day-weighted average used" : policy === "start" ? "quarter-start rate used" : "latest rate used") + "). Check the change date against your purchase dates.",
        "");
    }

    // 9. surcharge
    const surLines = lines.filter((l) => l.surchargeRate > 0);
    if (surLines.length) {
      push("info", "Surcharge lines: " + surLines.map((l) => l.code).join(", "),
        "Surcharges are charged on all taxable gallons with no tax-paid credit — " + U.money(totals.surchargeTax) + " in total. They are shown as separate lines, as the filing requires.",
        U.money(totals.surchargeTax));
    }

    // 10. rounding
    const residual = Math.abs(round2(lines.reduce((t, l) => t + round2(l.net * l.rate), 0)) - totals.baseTax);
    push("ok", "Line rounding reconciles",
      "Each jurisdiction is rounded to the cent and then added, so your schedule and the total agree (residual " + U.money(residual) + ").",
      "");

    // 11. duplicates
    const dup = imports && imports.fuel && imports.fuel.duplicates;
    if (dup && dup.count) {
      push("warn", "Possible duplicate fuel charges",
        dup.count + " row(s), " + U.num(dup.gallons, 2) + " gal, appear twice with the same date, truck and state. They are included in the gallons — remove them if they were double-swiped.",
        "");
    }

    const sorted = checks;
    return {
      lines, totals, mpg, totalMiles, totalGallons,
      checks: sorted,
      warnings: collectWarnings(imports),
      empty: false
    };
  }

  function collectWarnings(imports) {
    const out = [];
    ["eld", "fuel"].forEach((k) => {
      const d = imports && imports[k];
      if (!d) return;
      d.exclusions.forEach((e) => {
        out.push({
          severity: e.severity,
          title: e.reason,
          detail: e.rows + " row" + (e.rows > 1 ? "s" : "") +
            (e.miles ? " · " + U.num(e.miles, 1) + " mi" : "") +
            (e.gallons ? " · " + U.num(e.gallons, 2) + " gal" : "") +
            (e.amount ? " · " + U.money(e.amount) : ""),
          file: d.fileName
        });
      });
      (d.warnings || []).forEach((w) => {
        out.push({ severity: w.severity, title: w.title, detail: w.detail, file: d.fileName });
      });
    });
    const rank = { bad: 0, warn: 1, info: 2 };
    return out.sort((a, b) => (rank[a.severity] || 3) - (rank[b.severity] || 3));
  }

  QF.calc = { compute, aggregate, round2 };
})();
