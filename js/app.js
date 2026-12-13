/* QuarterFuel — app shell: state, rendering, imports, exports, gating. */
(function () {
  "use strict";
  const QF = (window.QF = window.QF || {});
  const U = QF.util;
  const $ = U.$, $$ = U.$$;
  const STATE_KEY = "qf_state_v1";

  const DEFAULT_QUARTER = (QF.rates.list()[0] || {}).id || "4Q2026";

  const S = {
    quarterId: DEFAULT_QUARTER,
    fuel: "diesel",
    policy: "blend",
    fleet: { units: {}, manual: { miles: {}, gallons: {} }, nonIfta: { miles: 0, gallons: 0 } },
    imports: { eld: null, fuel: null },
    nonIftaManual: { miles: 0, gallons: 0 },
    control: { miles: null, gallons: null },
    prepName: "",
    pending: null,
    calc: null
  };

  let lastUnitNames = [];

  /* ------------------------------------------------------------- persistence */
  function persist() {
    U.store.set(STATE_KEY, {
      quarterId: S.quarterId, fuel: S.fuel, policy: S.policy,
      fleet: S.fleet, imports: S.imports, nonIftaManual: S.nonIftaManual,
      control: S.control, prepName: S.prepName
    });
  }
  const persistSoon = U.debounce(persist, 400);

  function restore() {
    const saved = U.store.get(STATE_KEY, null);
    if (!saved) return;
    if (saved.quarterId && QF.rates.get(saved.quarterId)) S.quarterId = saved.quarterId;
    if (saved.fuel) S.fuel = saved.fuel;
    if (saved.policy) S.policy = saved.policy;
    if (saved.fleet) S.fleet = saved.fleet;
    if (saved.imports) S.imports = saved.imports;
    if (saved.nonIftaManual) S.nonIftaManual = saved.nonIftaManual;
    if (saved.control) S.control = saved.control;
    if (saved.prepName) S.prepName = saved.prepName;
  }

  function resetFleet(quiet) {
    S.fleet = { units: {}, manual: { miles: {}, gallons: {} }, nonIfta: { miles: 0, gallons: 0 } };
    S.imports = { eld: null, fuel: null };
    S.nonIftaManual = { miles: 0, gallons: 0 };
    S.control = { miles: null, gallons: null };
    S.pending = null;
    persist();
    renderAll();
    if (!quiet) U.toast("Cleared. Fresh quarter.", "ok");
  }

  /* ------------------------------------------------------------- imports */
  function rebuildUnits() {
    const units = {};
    ["eld", "fuel"].forEach((k) => {
      const d = S.imports[k];
      if (!d) return;
      Object.keys(d.unitMiles || {}).forEach((u) => {
        units[u] = units[u] || { miles: {}, gallons: {} };
        Object.keys(d.unitMiles[u]).forEach((c) => {
          units[u].miles[c] = (units[u].miles[c] || 0) + d.unitMiles[u][c];
        });
      });
      Object.keys(d.unitGallons || {}).forEach((u) => {
        units[u] = units[u] || { miles: {}, gallons: {} };
        Object.keys(d.unitGallons[u]).forEach((c) => {
          units[u].gallons[c] = (units[u].gallons[c] || 0) + d.unitGallons[u][c];
        });
      });
    });
    S.fleet.units = units;
    lastUnitNames = Object.keys(units);
    recomputeNonIfta();
  }

  function recomputeNonIfta() {
    let im = 0, ig = 0;
    ["eld", "fuel"].forEach((k) => {
      const d = S.imports[k];
      if (d && d.nonIfta) { im += d.nonIfta.miles || 0; ig += d.nonIfta.gallons || 0; }
    });
    S.fleet.nonIfta = {
      miles: Math.round((im + (S.nonIftaManual.miles || 0)) * 100) / 100,
      gallons: Math.round((ig + (S.nonIftaManual.gallons || 0)) * 100) / 100
    };
  }

  function applyDataset(ds, quiet) {
    S.imports[ds.kind] = ds;
    rebuildUnits();
    persist();
    renderAll();
    if (!quiet) {
      const label = ds.kind === "eld" ? "ELD miles" : "fuel-card gallons";
      U.toast("Imported " + ds.rowsUsed + " rows of " + label + " from " + ds.fileName, "ok");
    }
  }

  function autoIngest(text, kind, fileName) {
    const rows = U.parseCSV(text);
    const head = QF.importers.detectHeader(rows);
    const mapping = Object.keys(head.mapping).length ? head.mapping : QF.importers.detectMapping(rows[head.index] || []);
    const quarter = QF.rates.get(S.quarterId);
    return QF.importers.ingest(rows, head.index, mapping, { kind, quarter, fuel: S.fuel, fileName });
  }

  async function loadSample() {
    try {
      const [eldRes, fuelRes] = await Promise.all([
        fetch("samples/eld-sample.csv", { cache: "no-store" }),
        fetch("samples/fuelcard-sample.csv", { cache: "no-store" })
      ]);
      if (!eldRes.ok || !fuelRes.ok) throw new Error("sample files unavailable");
      const [eldText, fuelText] = await Promise.all([eldRes.text(), fuelRes.text()]);
      S.imports = { eld: null, fuel: null };
      S.fleet.manual = { miles: {}, gallons: {} };
      S.nonIftaManual = { miles: 0, gallons: 0 };
      const eld = autoIngest(eldText, "eld", "eld-sample.csv");
      const fuel = autoIngest(fuelText, "fuel", "fuelcard-sample.csv");
      S.imports.eld = eld;
      S.imports.fuel = fuel;
      rebuildUnits();
      persist();
      renderAll();
      document.getElementById("calculator").scrollIntoView({ behavior: "smooth", block: "start" });
      U.toast("Sample fleet loaded: " + Object.keys(S.fleet.units).length + " trucks, " + eld.rowsUsed + " mileage rows, " + fuel.rowsUsed + " fuel rows.", "ok");
    } catch (e) {
      U.toast("Couldn't load the sample files. Import your own CSV instead.", "bad");
    }
  }

  /* ------------------------------------------------------------- calc */
  function recompute() {
    const quarter = QF.rates.get(S.quarterId);
    S.calc = QF.calc.compute({
      quarter, fuel: S.fuel, policy: S.policy,
      fleet: S.fleet, control: S.control, imports: S.imports
    });
    return S.calc;
  }

  /* ------------------------------------------------------------- render */
  function renderAll() {
    const q = QF.rates.get(S.quarterId);
    $("#quarterSelect").value = S.quarterId;
    $("#fuelSelect").value = S.fuel;
    $("#ratePolicy").value = S.policy;
    const chipSub = $("#rateChipSub");
    const retrieved = QF.rates.retrieved ? new Date(QF.rates.retrieved) : null;
    chipSub.innerHTML = QF.rates.publisher + (retrieved ? " · retrieved " + QF.rates.fmtDate(retrieved) : " · bundled");
    $("#rateChipTitle").textContent = q ? q.label + " official matrix" : "Official matrix";

    recompute();
    renderSummary();
    renderTable();
    renderManual();
    renderChecks();
    renderWarnings();
    renderImportStatus();
    renderProUi();
  }

  function renderSummary() {
    const c = S.calc;
    const empty = !c || c.empty || !c.lines.length;
    $("#resultsEmpty").classList.toggle("hidden", !empty);
    $("#resultsFilled").classList.toggle("hidden", empty);
    if (empty) {
      $("#tieList").innerHTML = '<div class="muted" style="font-size:12.5px">Checks run once data is loaded.</div>';
      $("#tieSummary").textContent = "—";
      $("#warnList").innerHTML = '<div class="muted" style="font-size:12.5px">Nothing to review.</div>';
      $("#warnCount").textContent = "—";
      return;
    }
    const t = c.totals;
    const due = t.total >= 0;
    const netBox = $("#statNetBox");
    netBox.classList.toggle("due", due);
    netBox.classList.toggle("refund", !due);
    $("#statNetLabel").textContent = due ? "Net tax due" : "Net credit";
    $("#statNet").textContent = U.money(Math.abs(t.total));
    $("#statNetSub").textContent = due
      ? "One payment to your base jurisdiction · base " + U.money(t.baseTax) + (t.surchargeTax ? " + surcharge " + U.money(t.surchargeTax) : "")
      : "Refundable to you · base " + U.money(t.baseTax) + (t.surchargeTax ? " less surcharge " + U.money(t.surchargeTax) : "");
    $("#statTaxable").textContent = U.num(t.taxable, 1);
    $("#statTaxpaid").textContent = U.num(t.paid, 1);
    $("#statMpg").textContent = c.mpg.toFixed(2);
    $("#statMiles").textContent = U.num(c.totalMiles, 1);
    $("#statStates").textContent = c.lines.length;
    const withMiles = c.lines.filter((l) => l.miles > 0).length;
    const withFuel = c.lines.filter((l) => l.paid > 0).length;
    $("#statStatesSub").textContent = withMiles + " with miles · " + withFuel + " with purchases" + (lastUnitNames.length ? " · " + lastUnitNames.length + " truck" + (lastUnitNames.length > 1 ? "s" : "") : "");
    $("#summaryHint").textContent = QF.rates.get(S.quarterId).label;
  }

  function renderTable() {
    const c = S.calc;
    const body = $("#stateRows");
    const foot = $("#stateFoot");
    if (!c || c.empty || !c.lines.length) {
      body.innerHTML = '<tr><td colspan="9" style="text-align:center;color:var(--muted);padding:22px">Load data to build the state lines.</td></tr>';
      foot.classList.add("hidden");
      $("#lockNote").hidden = true;
      return;
    }
    const pro = QF.pro.isPro();
    const visible = pro ? c.lines.length : Math.min(3, c.lines.length);
    const rows = [];
    c.lines.forEach((l, i) => {
      const locked = i >= visible;
      const totalCls = l.total > 0 ? "pos" : l.total < 0 ? "neg" : "zero";
      const netCls = l.net > 0 ? "pos" : l.net < 0 ? "neg" : "zero";
      const nameExtra = l.changed ? '<span title="' + U.escapeHtml(l.rateNote) + '" style="color:var(--accent);font-size:10px;margin-left:4px">◆</span>' : "";
      const wd = l.weightDistance ? '<span title="' + U.escapeHtml(l.weightDistance) + '" style="color:var(--info);font-size:10px;margin-left:4px">WD</span>' : "";
      const cl = locked ? " blurred" : "";
      rows.push(
        '<tr class="' + (locked ? "lockedrow" : "") + '">' +
          '<td><span class="jname">' + U.escapeHtml(l.name) + '</span><span class="jcode">' + l.code + (l.taxId ? " #" + l.taxId : "") + '</span>' + nameExtra + wd + "</td>" +
          '<td class="num' + cl + '">' + U.num(l.miles, 0) + "</td>" +
          '<td class="num' + cl + '">' + U.num(l.paid, 2) + "</td>" +
          '<td class="num' + cl + '">' + U.num(l.taxable, 2) + "</td>" +
          '<td class="num ' + netCls + cl + '">' + U.num(l.net, 2) + "</td>" +
          '<td class="num' + cl + '">' + (l.rate ? U.rateLabel(l.rate) : "—") + "</td>" +
          '<td class="num' + cl + '">' + U.money(l.baseTax) + "</td>" +
          '<td class="num' + cl + '">' + U.money(l.surchargeTax) + "</td>" +
          '<td class="num ' + totalCls + cl + '">' + U.money(l.total) + "</td>" +
        "</tr>"
      );
      if (l.surchargeRate > 0 && !locked) {
        rows.push(
          '<tr class="sub"><td>↳ ' + U.escapeHtml(l.name) + " surcharge · taxable gallons × " + U.rateLabel(l.surchargeRate) + ' (no pump credit)</td>' +
            '<td colspan="4"></td><td class="num">' + U.rateLabel(l.surchargeRate) + "</td><td></td>" +
            '<td class="num' + cl + '">' + U.money(l.surchargeTax) + "</td>" +
            '<td class="num ' + (l.surchargeTax > 0 ? "pos" : "zero") + '">' + U.money(l.surchargeTax) + "</td></tr>"
        );
      }
    });
    body.innerHTML = rows.join("");
    foot.classList.remove("hidden");
    $("#footCount").textContent = c.lines.length;
    $("#footMiles").textContent = U.num(c.totals.miles, 0);
    $("#footPaid").textContent = U.num(c.totals.paid, 2);
    $("#footTaxable").textContent = U.num(c.totals.taxable, 2);
    $("#footNet").textContent = U.num(c.totals.net, 2);
    $("#footBase").textContent = U.money(c.totals.baseTax);
    $("#footSur").textContent = U.money(c.totals.surchargeTax);
    $("#footTotal").textContent = U.money(c.totals.total);

    const lock = $("#lockNote");
    lock.hidden = pro || c.lines.length <= 3;
    if (!lock.hidden) {
      $("#lockText").textContent = "Free plan shows your top 3 of " + c.lines.length + " jurisdictions. Pro unlocks all " + c.lines.length + " lines, per-truck detail and the CSV/PDF export.";
    }
    $("#calcStamp").textContent = "Calculated " + new Date().toLocaleString("en-US", { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" }) + " · " + (QF.rates.get(S.quarterId) || {}).quarter;
  }

  function renderManual() {
    const agg = QF.calc.aggregate(S.fleet);
    const codes = Array.from(new Set([...Object.keys(agg.miles), ...Object.keys(agg.gallons)]));
    const all = QF.rates.states(S.quarterId).slice().sort((a, b) => a.name.localeCompare(b.name));
    const order = new Map(all.map((s, i) => [s.code, i]));
    codes.sort((a, b) => (order.get(a) ?? 999) - (order.get(b) ?? 999));

    const body = $("#manualBody");
    if (!codes.length) {
      body.innerHTML = '<tr><td colspan="4" class="manual-empty">No lines yet — import a file, load the sample, or add a jurisdiction below.</td></tr>';
    } else {
      body.innerHTML = codes.map((code) => {
        const miles = agg.miles[code] || 0;
        const gals = agg.gallons[code] || 0;
        const opts = all.map((s) => '<option value="' + s.code + '"' + (s.code === code ? " selected" : "") + ">" + s.name + " (" + s.code + ")</option>").join("");
        return '<tr data-code="' + code + '">' +
          '<td><select class="row-state" aria-label="Jurisdiction">' + opts + "</select></td>" +
          '<td><input class="row-miles" type="number" min="0" step="1" value="' + (miles ? Math.round(miles * 100) / 100 : "") + '" aria-label="' + code + ' miles"></td>' +
          '<td><input class="row-gallons" type="number" min="0" step="0.01" value="' + (gals ? Math.round(gals * 100) / 100 : "") + '" aria-label="' + code + ' gallons"></td>' +
          '<td><button class="row-del" title="Remove this jurisdiction from the calculation" aria-label="Remove ' + code + '">✕</button></td>' +
        "</tr>";
      }).join("");
    }
    $("#manualMiles").textContent = U.num(Object.values(agg.miles).reduce((a, b) => a + b, 0), 0);
    $("#manualGallons").textContent = U.num(Object.values(agg.gallons).reduce((a, b) => a + b, 0), 2);
    const n = lastUnitNames.length;
    $("#unitInfo").textContent = n ? n + " truck" + (n > 1 ? "s" : "") + " in this fleet · " + (QF.pro.isPro() ? "per-truck detail included" : "per-truck breakdown is Pro") : "";
    $("#nonIftaMiles").value = S.fleet.nonIfta.miles || "";
    $("#nonIftaGallons").value = S.fleet.nonIfta.gallons || "";
  }

  function renderChecks() {
    const c = S.calc;
    if (!c || c.empty) return;
    const list = $("#tieList");
    const icon = { ok: "✓", warn: "!", bad: "×", info: "i" };
    list.innerHTML = c.checks.map((ch) =>
      '<div class="tie ' + ch.status + '">' +
        '<span class="tie-ico">' + (icon[ch.status] || "·") + "</span>" +
        '<span class="t">' + U.escapeHtml(ch.title) + (ch.detail ? "<small>" + U.escapeHtml(ch.detail) + "</small>" : "") + "</span>" +
        '<span class="n">' + U.escapeHtml(ch.right || "") + "</span>" +
      "</div>"
    ).join("");
    const bad = c.checks.filter((x) => x.status === "bad").length;
    const warn = c.checks.filter((x) => x.status === "warn").length;
    $("#tieSummary").textContent = bad ? bad + " to fix · " + warn + " to review" : warn ? "all tied out · " + warn + " to review" : "all tied out";
  }

  function renderWarnings() {
    const c = S.calc;
    if (!c || c.empty) return;
    const w = c.warnings;
    $("#warnCount").textContent = w.length ? w.length + " item" + (w.length > 1 ? "s" : "") : "clear";
    if (!w.length) {
      $("#warnList").innerHTML = '<div class="muted" style="font-size:12.5px">Nothing excluded, nothing to review.</div>';
      return;
    }
    $("#warnList").innerHTML = w.map((x) =>
      '<div class="warn-item"><span class="badge-w ' + x.severity + '">' + x.severity + '</span><span class="wt">' +
      U.escapeHtml(x.title) + (x.detail ? "<small>" + U.escapeHtml(x.detail) + "</small>" : "") + "</span></div>"
    ).join("");
  }

  function renderImportStatus() {
    [["eld", "#eldStatus"], ["fuel", "#fuelStatus"]].forEach(([kind, sel]) => {
      const el = $(sel);
      const d = S.imports[kind];
      if (!d) { el.hidden = true; return; }
      el.hidden = false;
      el.className = "drop-state" + (d.exclusions.some((e) => e.severity !== "info") ? " warn" : "");
      const label = kind === "eld" ? U.num(d.totalMiles, 0) + " mi" : U.num(d.totalGallons, 1) + " gal";
      el.innerHTML = "✓ " + U.escapeHtml(d.fileName) + " · " + d.rowsUsed + " rows · " + label +
        (d.exclusions.length ? " · " + d.exclusions.length + " thing(s) excluded" : "");
    });
    const any = S.imports.eld || S.imports.fuel;
    $("#importFoot").innerHTML = any
      ? "Files stay in this browser. <a href='#' id='clearFiles' style='color:var(--info)'>Remove imported files</a>"
      : 'No files yet. <a href="samples/eld-sample.csv" download style="color:var(--info)">Sample ELD file</a> · <a href="samples/fuelcard-sample.csv" download style="color:var(--info)">sample fuel-card file</a>';
    const clr = $("#clearFiles");
    if (clr) clr.addEventListener("click", (e) => { e.preventDefault(); S.imports = { eld: null, fuel: null }; rebuildUnits(); persist(); renderAll(); U.toast("Imported files removed.", "ok"); });
  }

  const PLAN_LABEL = { quarter: "1-quarter pass", annual: "annual", lifetime: "lifetime" };

  function renderProUi() {
    const pro = QF.pro.isPro();
    const st = QF.pro.status();
    const planName = PLAN_LABEL[st.plan] || "active";
    $("#proBtnText").textContent = pro ? "Pro · " + planName : "Get Pro";
    $("#proBtn").classList.toggle("btn-primary", !pro);
    $("#proBtn").classList.toggle("btn-pro", pro);
    const badge = $("#proStateBadge");
    badge.innerHTML = pro
      ? '<span class="dot"></span> Pro plan · ' + planName
      : (st.plan === "quarter"
        ? '<span class="dot" style="background:var(--dim);box-shadow:none"></span> 1-quarter pass ended · renew to unlock the full table'
        : '<span class="dot" style="background:var(--dim);box-shadow:none"></span> Free plan · top 3 jurisdictions');
    $$("[data-pro-lock]").forEach((el) => { el.style.display = pro ? "none" : "inline"; });
    $("#lockNote").hidden = pro || !(S.calc && S.calc.lines && S.calc.lines.length > 3);
  }

  /* ------------------------------------------------------------- export */
  function quarterStamp() { return (QF.rates.get(S.quarterId) || {}).quarter || "quarter"; }

  function byName(a, b) { return a.name.localeCompare(b.name); }

  function buildFilingCsv() {
    const c = S.calc;
    const q = QF.rates.get(S.quarterId);
    const rows = [];
    rows.push(["QuarterFuel — IFTA Filing Summary"]);
    rows.push(["Quarter", q.label + " (" + q.start + " to " + q.end + ")"]);
    rows.push(["Fuel type", S.fuel]);
    rows.push(["Fleet MPG", c.mpg.toFixed(2)]);
    rows.push(["Total miles", c.totalMiles.toFixed(1)]);
    rows.push(["Total gallons", c.totalGallons.toFixed(2)]);
    rows.push(["Net tax due", c.totals.total.toFixed(2)]);
    rows.push(["Rate source", q.source]);
    rows.push(["Generated", new Date().toISOString()]);
    rows.push(["Not tax advice", "Verify every figure before filing."]);
    rows.push([]);
    rows.push(["Jurisdiction", "Code", "Tax ID", "Line", "Taxable miles", "Tax-paid gallons", "Taxable gallons", "Net taxable gallons", "Rate", "Tax due", "Notes"]);
    c.lines.slice().sort(byName).forEach((l) => {
      rows.push([l.name, l.code, l.taxId || "", "Fuel tax", l.miles.toFixed(1), l.paid.toFixed(2), l.taxable.toFixed(2), l.net.toFixed(2), l.rate.toFixed(4), l.baseTax.toFixed(2), l.rateNote || ""]);
      if (l.surchargeRate > 0) {
        rows.push([l.name, l.code, l.taxId || "", "Surcharge (no credit)", l.miles.toFixed(1), "0.00", l.taxable.toFixed(2), l.taxable.toFixed(2), l.surchargeRate.toFixed(4), l.surchargeTax.toFixed(2), "Surcharge is charged on all taxable gallons."]);
      }
    });
    rows.push([]);
    rows.push(["TOTAL", "", "", "", c.totals.miles.toFixed(1), c.totals.paid.toFixed(2), c.totals.taxable.toFixed(2), c.totals.net.toFixed(2), "", c.totals.total.toFixed(2), "Base " + c.totals.baseTax.toFixed(2) + " + surcharge " + c.totals.surchargeTax.toFixed(2)]);
    return U.toCSV(rows);
  }

  function buildUnitCsv() {
    const rows = [["Unit", "Jurisdiction", "Taxable miles", "Tax-paid gallons"]];
    const codes = new Set();
    Object.keys(S.fleet.units).forEach((u) => {
      Object.keys(S.fleet.units[u].miles || {}).forEach((c) => codes.add(c));
      Object.keys(S.fleet.units[u].gallons || {}).forEach((c) => codes.add(c));
    });
    Object.keys(S.fleet.units).sort().forEach((u) => {
      Array.from(codes).sort().forEach((code) => {
        const m = (S.fleet.units[u].miles || {})[code] || 0;
        const g = (S.fleet.units[u].gallons || {})[code] || 0;
        if (!m && !g) return;
        rows.push([u, code, m.toFixed(1), g.toFixed(2)]);
      });
    });
    return U.toCSV(rows);
  }

  function exportCsv() {
    if (!requirePro("CSV export")) return;
    if (!S.calc || S.calc.empty) return U.toast("Nothing to export yet.", "bad");
    U.download("QuarterFuel_" + quarterStamp() + "_filing-summary.csv", "\uFEFF" + buildFilingCsv());
    U.toast("Filing summary CSV downloaded.", "ok");
  }

  function exportUnits() {
    if (!requirePro("per-truck breakdown")) return;
    if (!lastUnitNames.length) return U.toast("Import a file with a truck column first.", "bad");
    U.download("QuarterFuel_" + quarterStamp() + "_by-truck.csv", "\uFEFF" + buildUnitCsv());
    U.toast("Per-truck breakdown downloaded.", "ok");
  }

  function printReport() {
    if (!requirePro("printable report")) return;
    if (!S.calc || S.calc.empty) return U.toast("Nothing to print yet.", "bad");
    const c = S.calc, q = QF.rates.get(S.quarterId);
    const due = c.totals.total >= 0;
    $("#prSub").textContent = q.label + " · " + q.start + " to " + q.end + " · " + S.fuel + " · fleet MPG " + c.mpg.toFixed(2);
    $("#prMeta").innerHTML = "Generated " + new Date().toLocaleString("en-US") + "<br>" + (S.prepName ? U.escapeHtml(S.prepName) : "Prepared by ______________________") + "<br>QuarterFuel " + (window.QF_CONFIG.version || "");
    const boxes = [
      ["Net tax " + (due ? "due" : "credit"), U.money(Math.abs(c.totals.total))],
      ["Total miles", U.num(c.totalMiles, 1)],
      ["Total gallons", U.num(c.totalGallons, 1)],
      ["Fleet MPG", c.mpg.toFixed(2)]
    ];
    let html = '<div class="pr-grid">' + boxes.map(([k, v]) => '<div class="pr-box"><div class="k">' + k + '</div><div class="v">' + v + "</div></div>").join("") + "</div>";
    html += '<table class="pr-table"><thead><tr><th>Jurisdiction</th><th>Taxable miles</th><th>Tax-paid gal</th><th>Taxable gal</th><th>Net gal</th><th>Rate</th><th>Base tax</th><th>Surcharge</th><th>Line total</th></tr></thead><tbody>';
    c.lines.slice().sort(byName).forEach((l) => {
      html += "<tr><td>" + U.escapeHtml(l.name) + " (" + l.code + ")</td><td>" + U.num(l.miles, 1) + "</td><td>" + U.num(l.paid, 2) + "</td><td>" + U.num(l.taxable, 2) + "</td><td>" + U.num(l.net, 2) + "</td><td>" + (l.rate ? l.rate.toFixed(4) : "—") + "</td><td>" + U.money(l.baseTax) + "</td><td>" + U.money(l.surchargeTax) + "</td><td>" + U.money(l.total) + "</td></tr>";
      if (l.surchargeRate > 0) {
        html += '<tr class="sub"><td colspan="7">↳ surcharge line · ' + l.surchargeRate.toFixed(4) + " per taxable gallon, no tax-paid credit</td><td>" + U.money(l.surchargeTax) + "</td><td>" + U.money(l.surchargeTax) + "</td></tr>";
      }
    });
    html += "</tbody><tfoot><tr><td>Total · " + c.lines.length + " jurisdictions</td><td>" + U.num(c.totals.miles, 1) + "</td><td>" + U.num(c.totals.paid, 2) + "</td><td>" + U.num(c.totals.taxable, 2) + "</td><td>" + U.num(c.totals.net, 2) + "</td><td></td><td>" + U.money(c.totals.baseTax) + "</td><td>" + U.money(c.totals.surchargeTax) + "</td><td>" + U.money(c.totals.total) + "</td></tr></tfoot></table>";
    html += '<div class="pr-foot"><b>Rate source:</b> IFTA, Inc. quarterly tax matrix, ' + U.escapeHtml(q.source) + " (retrieved " + U.escapeHtml(QF.rates.retrieved) + "). Surcharge jurisdictions are shown as separate lines and carry no tax-paid credit. Weight-distance taxes (OR, KY, NM) are separate filings and are not included.<br><b>Method:</b> fleet MPG = total miles ÷ total gallons, rounded to two decimals; taxable gallons = in-jurisdiction miles ÷ fleet MPG; net = taxable − tax-paid; tax = net × rate, rounded to the cent per line. <b>Not tax advice — verify before filing.</b></div>";
    html += '<div class="pr-sign"><div>Signature</div><div>Date</div></div>';
    $("#prBody").innerHTML = html;
    window.print();
  }

  /* ------------------------------------------------------------- pro modal */
  let chosenPlan = "quarter";

  const PLAN_SUFFIX = { quarter: " / quarter", annual: "/year", lifetime: " once" };

  function planUrl(plan) {
    const cfg = window.QF_CONFIG.gumroad;
    return cfg[plan + "Url"] || cfg.annualUrl || "";
  }

  function planPrice(plan) {
    const p = window.QF_CONFIG.prices[plan] || window.QF_CONFIG.prices.annual || {};
    return (p.label || "") + (PLAN_SUFFIX[plan] || "");
  }

  function openPro(reason) {
    const cfg = window.QF_CONFIG.gumroad;
    $("#proSub").textContent = reason
      ? reason + " is part of Pro — one license, every truck, every quarter."
      : "One license, every truck, every quarter. No account, no subscription trap.";
    $$(".plan").forEach((b) => b.classList.toggle("sel", b.dataset.plan === chosenPlan));
    const url = planUrl(chosenPlan);
    const buy = $("#buyBtn");
    buy.href = url || "#";
    $("#buyBtnText").textContent = (url ? "Buy on Gumroad — " : "Checkout link pending — ") + planPrice(chosenPlan);
    const setup = $("#setupNote");
    if (!cfg.productId || !url) {
      setup.classList.add("show");
      setup.innerHTML = "Pro checkout isn't connected on this build yet. The calculator and the free tier work fully without it — the license field activates once the store is linked.";
    } else setup.classList.remove("show");
    $("#btnActivate").disabled = false;
    $("#proBackdrop").classList.add("open");
    setTimeout(() => $("#licenseInput").focus(), 60);
  }

  function closeModal(id) { $("#" + id + "Backdrop").classList.remove("open"); }

  function requirePro(feature) {
    if (QF.pro.isPro()) return true;
    openPro(U.escapeHtml(feature).replace(/&amp;/g, "&"));
    return false;
  }

  async function activate() {
    const key = $("#licenseInput").value.trim();
    const msg = $("#proMsg");
    msg.className = "form-msg";
    if (!key) {
      msg.className = "form-msg bad show";
      msg.textContent = "Paste the license key from your Gumroad receipt first.";
      return;
    }
    $("#btnActivate").disabled = true;
    msg.className = "form-msg info show";
    msg.textContent = "Checking the key with Gumroad…";
    try {
      await QF.pro.verify(key, chosenPlan);
      msg.className = "form-msg ok show";
      msg.textContent = "License activated on this device. Every line is unlocked.";
      setTimeout(() => { closeModal("pro"); renderAll(); U.toast("Pro activated — everything is unlocked.", "ok"); }, 700);
    } catch (e) {
      msg.className = "form-msg bad show";
      msg.textContent = e.message;
      $("#btnActivate").disabled = false;
    }
  }

  /* ------------------------------------------------------------- mapping modal */
  const ROLES_BY_KIND = {
    eld: ["state", "miles", "date", "unit"],
    fuel: ["state", "gallons", "product", "date", "unit", "amount"]
  };

  function openMapping(pending) {
    S.pending = pending;
    const headers = pending.rows[pending.headerIndex] || [];
    const map = pending.mapping;
    const fields = (ROLES_BY_KIND[pending.kind] || ROLES_BY_KIND.eld).map((role) => {
      const idx = map[role];
      const opts = ['<option value="">— not mapped —</option>'].concat(headers.map((h, i) =>
        '<option value="' + i + '"' + (i === idx ? " selected" : "") + ">" + U.escapeHtml(String(h).trim() || "Column " + (i + 1)) + "</option>"
      )).join("");
      const required = (pending.kind === "eld" ? (role === "state" || role === "miles") : (role === "state" || role === "gallons"));
      const conf = idx === undefined ? (required ? '<span class="conf lo">required</span>' : "") : '<span class="conf hi">found</span>';
      return '<div class="map-field"><label>' + QF.importers.ROLE_LABEL[role] + " " + conf + '</label><select data-role="' + role + '">' + opts + "</select></div>";
    }).join("");
    $("#mapFields").innerHTML = fields;
    $("#mapTitle").textContent = pending.kind === "eld" ? "Map your ELD columns" : "Map your fuel-card columns";
    $("#mapSub").textContent = pending.fileName + " · header found on line " + (pending.headerIndex + 1) + " · " + pending.rows.length + " lines read";
    renderMapPreview();
    $("#mapBackdrop").classList.add("open");
  }

  function currentMap() {
    const map = {};
    $$("#mapFields select").forEach((sel) => {
      if (sel.value !== "") map[sel.dataset.role] = Number(sel.value);
    });
    return map;
  }

  function renderMapPreview() {
    const p = S.pending;
    if (!p) return;
    const map = currentMap();
    const headers = p.rows[p.headerIndex] || [];
    const sample = p.rows.slice(p.headerIndex + 1, p.headerIndex + 6);
    let html = "<table><thead><tr>" + headers.map((h) => "<th>" + U.escapeHtml(String(h).trim()) + "</th>").join("") + "</tr></thead><tbody>";
    sample.forEach((r) => {
      html += "<tr>" + headers.map((_, i) => "<td>" + U.escapeHtml(String(r[i] === undefined ? "" : r[i])) + "</td>").join("") + "</tr>";
    });
    html += "</tbody></table>";
    $("#mapPreview").innerHTML = html;

    const quarter = QF.rates.get(S.quarterId);
    const test = QF.importers.ingest(p.rows, p.headerIndex, map, { kind: p.kind, quarter, fuel: S.fuel, fileName: p.fileName });
    const chips = [];
    chips.push('<span class="pill">rows read <b>' + test.rowsTotal + "</b></span>");
    chips.push('<span class="pill">will use <b>' + test.rowsUsed + "</b></span>");
    if (p.kind === "eld") chips.push('<span class="pill">miles <b>' + U.num(test.totalMiles, 0) + "</b></span>");
    else chips.push('<span class="pill">gallons <b>' + U.num(test.totalGallons, 1) + "</b></span>");
    test.exclusions.slice(0, 3).forEach((e) => chips.push('<span class="pill bad">' + U.escapeHtml(e.reason) + " · " + e.rows + "</span>"));
    if (test.exclusions.length > 3) chips.push('<span class="pill">+' + (test.exclusions.length - 3) + " more</span>");
    $("#mapSummary").innerHTML = chips.join("");

    const missing = p.kind === "eld" ? (!map.state || map.miles === undefined) : (!map.state || map.gallons === undefined);
    $("#btnApplyMap").disabled = !!missing;
    $("#mapRowInfo").textContent = missing ? "Choose the jurisdiction and " + (p.kind === "eld" ? "distance" : "gallons") + " columns to continue." : "Nothing is saved until you import.";
    return test;
  }

  function applyMapping() {
    const p = S.pending;
    if (!p) return;
    const map = currentMap();
    const quarter = QF.rates.get(S.quarterId);
    const ds = QF.importers.ingest(p.rows, p.headerIndex, map, { kind: p.kind, quarter, fuel: S.fuel, fileName: p.fileName });
    closeModal("map");
    S.pending = null;
    if (!ds.rowsUsed) {
      U.toast("No usable rows with that mapping — check the jurisdiction column.", "bad");
      return;
    }
    applyDataset(ds);
  }

  /* ------------------------------------------------------------- files */
  function handleFile(file, kind) {
    if (!file) return;
    if (file.size > 25 * 1024 * 1024) return U.toast("That file is over 25 MB — export a smaller range.", "bad");
    QF.importers.readFile(file).then(({ name, rows }) => {
      if (!rows.length) return U.toast("That file looks empty.", "bad");
      const head = QF.importers.detectHeader(rows);
      const mapping = Object.keys(head.mapping).length ? head.mapping : QF.importers.detectMapping(rows[head.index] || []);
      openMapping({ kind, fileName: name, rows, headerIndex: head.index, mapping });
    }).catch((e) => U.toast(e.message, "bad"));
  }

  /* ------------------------------------------------------------- rate table */
  function renderRateTable() {
    const sel = $("#rateQuarterSelect");
    const qid = sel.value || S.quarterId;
    const q = QF.rates.get(qid);
    if (!q) return;
    const term = ($("#rateSearch").value || "").trim().toLowerCase();
    const rows = QF.rates.states(qid).slice().sort((a, b) => a.name.localeCompare(b.name)).filter((s) =>
      !term || (s.name + " " + s.code + " " + (s.taxId || "")).toLowerCase().includes(term)
    );
    $("#rateRows").innerHTML = rows.map((s) => {
      const j = QF.rates.jurisdiction(s.code, qid);
      const er = QF.rates.effectiveRate(j, "diesel", S.policy, q);
      const sur = QF.rates.surchargeRate(j, "diesel");
      const wd = QF.rates.weightDistance[s.code];
      const changed = er.changed ? '<span title="' + U.escapeHtml(er.note) + '" style="color:var(--accent);margin-left:5px">◆</span>' : "";
      return "<tr>" +
        '<td><span class="jname">' + U.escapeHtml(s.name) + '</span><span class="jcode">' + s.code + (s.taxId ? " #" + s.taxId : "") + "</span>" + changed + "</td>" +
        '<td class="num">' + (er.rate === null ? "—" : U.rateLabel(er.rate)) + "</td>" +
        '<td class="num">' + (j && j.rates.gasoline !== undefined ? U.rateLabel(j.rates.gasoline) : "—") + "</td>" +
        '<td class="num">' + (sur ? U.rateLabel(sur) : "—") + "</td>" +
        '<td class="num">' + (er.rate === null ? "no fuel tax" : U.rateLabel((er.rate || 0) + (sur || 0))) + "</td>" +
        '<td class="num">' + (wd ? '<span title="' + U.escapeHtml(wd) + '" style="color:var(--info)">Yes</span>' : "—") + "</td>" +
        "</tr>";
    }).join("");
    $("#rateCountPill").textContent = rows.length + " jurisdiction" + (rows.length === 1 ? "" : "s");
    $("#ratesQuarterLabel").textContent = q.quarter + " (" + q.label + ")";
    const link = $("#rateSourceLink");
    link.href = q.source;
    link.textContent = q.quarter + ".csv";
  }

  /* ------------------------------------------------------------- wiring */
  function bind() {
    const qs = $("#quarterSelect");
    QF.rates.list().forEach((q) => {
      const o = document.createElement("option");
      o.value = q.id;
      o.textContent = q.label + " · " + new Date(q.start + "T00:00:00").toLocaleDateString("en-US", { month: "short", day: "numeric" }) + " – " + new Date(q.end + "T00:00:00").toLocaleDateString("en-US", { month: "short", day: "numeric" });
      qs.appendChild(o);
    });
    const rqs = $("#rateQuarterSelect");
    QF.rates.list().forEach((q) => {
      const o = document.createElement("option");
      o.value = q.id; o.textContent = q.id + " · " + q.label;
      rqs.appendChild(o);
    });
    rqs.value = S.quarterId;
    $("#ratesQuarterLabel").textContent = S.quarterId;
    $("#heroQuarter").textContent = (QF.rates.get(S.quarterId) || {}).quarter || "";
    if (QF.rates.retrieved) $("#heroRetrieved").textContent = QF.rates.fmtDate(new Date(QF.rates.retrieved));
    const all = QF.rates.list();
    if (all.length) $("#footQuarters").textContent = all[all.length - 1].id + "–" + all[0].id;

    qs.addEventListener("change", () => { S.quarterId = qs.value; rqs.value = S.quarterId; persist(); renderAll(); renderRateTable(); });
    $("#fuelSelect").addEventListener("change", (e) => { S.fuel = e.target.value; $("#heroFuelTag").textContent = e.target.options[e.target.selectedIndex].text.split(" ")[0]; persist(); renderAll(); });
    $("#ratePolicy").addEventListener("change", (e) => { S.policy = e.target.value; persist(); renderAll(); renderRateTable(); });
    $("#btnSample").addEventListener("click", loadSample);
    $("#heroSample").addEventListener("click", loadSample);
    $("#emptySample").addEventListener("click", loadSample);
    $("#btnReset").addEventListener("click", () => {
      if ((S.imports.eld || S.imports.fuel) && !confirm("Clear the imported quarter and start over?")) return;
      resetFleet();
    });

    // drops
    [["#dropEld", "eld", "#fileEld"], ["#dropFuel", "fuel", "#fileFuel"]].forEach(([dropSel, kind, inputSel]) => {
      const drop = $(dropSel), input = $(inputSel);
      drop.addEventListener("click", () => input.click());
      drop.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); input.click(); } });
      ["dragenter", "dragover"].forEach((ev) => drop.addEventListener(ev, (e) => { e.preventDefault(); drop.classList.add("drag"); }));
      ["dragleave", "drop"].forEach((ev) => drop.addEventListener(ev, (e) => { e.preventDefault(); drop.classList.remove("drag"); }));
      drop.addEventListener("drop", (e) => { const f = e.dataTransfer.files && e.dataTransfer.files[0]; handleFile(f, kind); });
      input.addEventListener("change", (e) => { const f = e.target.files && e.target.files[0]; handleFile(f, kind); e.target.value = ""; });
    });

    // manual table
    $("#manualBody").addEventListener("change", (e) => {
      if (e.target.classList.contains("row-state")) onStateChange(e);
      else onManualEdit(e, false);
    });
    $("#manualBody").addEventListener("input", U.debounce((e) => onManualEdit(e, false), 420));
    $("#manualBody").addEventListener("click", (e) => {
      const btn = e.target.closest(".row-del");
      if (!btn) return;
      const tr = btn.closest("tr");
      const code = tr.dataset.code;
      const agg = QF.calc.aggregate(S.fleet);
      const dM = -(agg.miles[code] || 0), dG = -(agg.gallons[code] || 0);
      const mm = S.fleet.manual.miles, mg = S.fleet.manual.gallons;
      mm[code] = (mm[code] || 0) + dM;
      mg[code] = (mg[code] || 0) + dG;
      if (!mm[code]) delete mm[code];
      if (!mg[code]) delete mg[code];
      persist(); renderAll();
    });
    $("#btnAddState").addEventListener("click", () => {
      const agg = QF.calc.aggregate(S.fleet);
      const next = QF.rates.states(S.quarterId).find((s) => !(agg.miles[s.code] || agg.gallons[s.code]));
      if (!next) return U.toast("Every jurisdiction is already on the sheet.", "bad");
      S.fleet.manual.miles[next.code] = 0;
      S.fleet.manual.gallons[next.code] = 0;
      persist(); renderAll();
      const row = $('#manualBody tr[data-code="' + next.code + '"]');
      if (row) row.querySelector(".row-miles").focus();
    });
    $("#btnNonIfta").addEventListener("click", () => {
      const box = $("#nonIftaBox");
      box.classList.toggle("hidden");
    });
    $("#nonIftaMiles").addEventListener("input", (e) => {
      const imported = QF.calc.aggregate ? importedNonIftaMiles() : 0;
      S.nonIftaManual.miles = Math.max(0, (U.parseNum(e.target.value) || 0) - imported);
      recomputeNonIfta(); persistSoon(); renderResults();
    });
    $("#nonIftaGallons").addEventListener("input", (e) => {
      const imported = importedNonIftaGallons();
      S.nonIftaManual.gallons = Math.max(0, (U.parseNum(e.target.value) || 0) - imported);
      recomputeNonIfta(); persistSoon(); renderResults();
    });

    // exports
    $("#btnExportCsv").addEventListener("click", exportCsv);
    $("#btnPrint").addEventListener("click", printReport);
    $("#btnExportUnits").addEventListener("click", exportUnits);
    $("#lockUpgrade").addEventListener("click", () => openPro("The full state table"));

    // pro modal
    $("#proBtn").addEventListener("click", () => openPro());
    $("#pricingBuy").addEventListener("click", () => openPro());
    $("#freeCta").addEventListener("click", () => { $("#calculator").scrollIntoView({ behavior: "smooth" }); });
    $("#lockNote").addEventListener("click", () => openPro());
    $$(".plan").forEach((b) => b.addEventListener("click", () => {
      chosenPlan = b.dataset.plan;
      $$(".plan").forEach((x) => x.classList.toggle("sel", x === b));
      const url = planUrl(chosenPlan);
      $("#buyBtn").href = url || "#";
      $("#buyBtnText").textContent = (url ? "Buy on Gumroad — " : "Checkout link pending — ") + planPrice(chosenPlan);
    }));
    $("#buyBtn").addEventListener("click", (e) => {
      const url = planUrl(chosenPlan);
      if (!url) { e.preventDefault(); U.toast("Checkout isn't configured yet (config.js).", "bad"); }
    });
    $("#btnActivate").addEventListener("click", activate);
    $("#licenseInput").addEventListener("keydown", (e) => { if (e.key === "Enter") activate(); });
    $$("[data-close]").forEach((b) => b.addEventListener("click", () => closeModal(b.dataset.close)));
    $$(".modal-backdrop").forEach((bd) => bd.addEventListener("click", (e) => { if (e.target === bd) bd.classList.remove("open"); }));
    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape") $$(".modal-backdrop.open").forEach((b) => b.classList.remove("open"));
    });

    // mapping modal
    $("#mapFields").addEventListener("change", renderMapPreview);
    $("#btnApplyMap").addEventListener("click", applyMapping);

    // rate table
    $("#rateSearch").addEventListener("input", U.debounce(renderRateTable, 150));
    $("#rateQuarterSelect").addEventListener("change", renderRateTable);

    // theme
    const savedTheme = U.store.get("qf_theme", null);
    if (savedTheme) document.documentElement.setAttribute("data-theme", savedTheme);
    $("#themeBtn").addEventListener("click", () => {
      const next = document.documentElement.getAttribute("data-theme") === "dark" ? "light" : "dark";
      document.documentElement.setAttribute("data-theme", next);
      U.store.set("qf_theme", next);
    });

    // pro state changes
    QF.pro.onChange(() => renderAll());
  }

  function importedNonIftaMiles() {
    let v = 0; ["eld", "fuel"].forEach((k) => { if (S.imports[k]) v += S.imports[k].nonIfta.miles || 0; }); return v;
  }
  function importedNonIftaGallons() {
    let v = 0; ["eld", "fuel"].forEach((k) => { if (S.imports[k]) v += S.imports[k].nonIfta.gallons || 0; }); return v;
  }

  function renderResults() {
    recompute();
    renderSummary();
    renderTable();
    renderChecks();
    renderWarnings();
    renderProUi();
  }

  function onManualEdit(e, full) {
    const tr = e.target.closest("tr");
    if (!tr) return;
    const code = tr.dataset.code;
    const field = e.target.classList.contains("row-miles") ? "miles" : e.target.classList.contains("row-gallons") ? "gallons" : null;
    if (!field) return;
    const agg = QF.calc.aggregate(S.fleet);
    const current = agg[field][code] || 0;
    const want = U.parseNum(e.target.value);
    const value = want === null ? 0 : Math.max(0, want);
    const delta = value - current;
    if (!delta) return;
    S.fleet.manual[field][code] = Math.round(((S.fleet.manual[field][code] || 0) + delta) * 100) / 100;
    persistSoon();
    renderResults();
    const agg2 = QF.calc.aggregate(S.fleet);
    $("#manualMiles").textContent = U.num(Object.values(agg2.miles).reduce((a, b) => a + b, 0), 0);
    $("#manualGallons").textContent = U.num(Object.values(agg2.gallons).reduce((a, b) => a + b, 0), 2);
  }

  function onStateChange(e) {
    const tr = e.target.closest("tr");
    if (!tr) return;
    const from = tr.dataset.code;
    const to = e.target.value;
    if (!to || to === from) return;
    const agg = QF.calc.aggregate(S.fleet);
    const m = agg.miles[from] || 0;
    const g = agg.gallons[from] || 0;
    const mm = S.fleet.manual.miles, mg = S.fleet.manual.gallons;
    mm[from] = (mm[from] || 0) - m;
    mg[from] = (mg[from] || 0) - g;
    mm[to] = (mm[to] || 0) + m;
    mg[to] = (mg[to] || 0) + g;
    [mm, mg].forEach((o) => Object.keys(o).forEach((k) => { if (!o[k]) delete o[k]; }));
    persist();
    renderAll();
  }

  /* ------------------------------------------------------------- boot */
  function init() {
    restore();
    bind();
    renderAll();
    renderRateTable();
    if (S.control && (S.control.miles || S.control.gallons)) {
      $("#ctlMiles").value = S.control.miles || "";
      $("#ctlGallons").value = S.control.gallons || "";
    }
    if (S.prepName) $("#prepName").value = S.prepName;
    if (S.imports.eld || S.imports.fuel) rebuildUnits();
    $("#ctlMiles").addEventListener("input", (e) => {
      S.control.miles = U.parseNum(e.target.value); persistSoon(); renderResults();
    });
    $("#ctlGallons").addEventListener("input", (e) => {
      S.control.gallons = U.parseNum(e.target.value); persistSoon(); renderResults();
    });
    $("#prepName").addEventListener("input", (e) => { S.prepName = e.target.value; persistSoon(); });
    QF.pro.revalidate();
    window.QF_APP = { state: S, recompute, renderAll, loadSample, applyDataset, autoIngest, buildFilingCsv, openPro };
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
  else init();
})();
