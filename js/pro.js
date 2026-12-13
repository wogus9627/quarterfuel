/* QuarterFuel — Pro license handling (Gumroad license key verification).
 *
 * Flow: buy on Gumroad → Gumroad issues a license key → buyer pastes it here →
 * we POST it to Gumroad's verify endpoint → cache the result on this device.
 * The cached license is re-checked at most once every `reverifyDays`, and keeps
 * working offline for `offlineGraceDays` after that.
 */
(function () {
  "use strict";
  const QF = (window.QF = window.QF || {});
  const U = QF.util;
  const CFG = window.QF_CONFIG.gumroad;
  const KEY = "qf_license_v1";

  let listeners = [];

  function load() {
    const rec = U.store.get(KEY, null);
    if (!rec || !rec.key) return null;
    return rec;
  }

  function save(rec) { U.store.set(KEY, rec); }

  function ageDays(rec) {
    if (!rec || !rec.verifiedAt) return Infinity;
    return (Date.now() - new Date(rec.verifiedAt).getTime()) / 86400000;
  }

  function planAgeDays(rec) {
    const from = rec.activatedAt || rec.verifiedAt;
    if (!from) return Infinity;
    return (Date.now() - new Date(from).getTime()) / 86400000;
  }

  function isPro() {
    const rec = load();
    if (!rec) return false;
    if (rec.plan === "lifetime") return true;
    // a one-quarter pass covers the quarter it was bought in, plus a grace month
    if (rec.plan === "quarter") return planAgeDays(rec) <= (window.QF_CONFIG.quarterDays || 120);
    // annual / unknown: trust a recent check, plus offline grace after that
    return ageDays(rec) <= (window.QF_CONFIG.reverifyDays || 30) + (window.QF_CONFIG.offlineGraceDays || 45);
  }

  function status() {
    const rec = load();
    if (!rec) return { pro: false, plan: null };
    return { pro: isPro(), plan: rec.plan, key: rec.key, verifiedAt: rec.verifiedAt, activatedAt: rec.activatedAt || rec.verifiedAt };
  }

  function emit() { listeners.forEach((fn) => { try { fn(isPro()); } catch (e) {} }); }
  function onChange(fn) { listeners.push(fn); }

  function configured() { return !!(CFG && CFG.productId); }

  async function verify(key, plan) {
    if (!configured()) {
      const err = new Error("License checking is not configured on this build (config.js → gumroad.productId).");
      err.code = "unconfigured";
      throw err;
    }
    const body = new URLSearchParams();
    body.set("product_id", CFG.productId);
    body.set("license_key", key);
    body.set("increment_uses_count", "false");

    let res;
    try {
      res = await fetch(CFG.verifyUrl, {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json" },
        body: body.toString()
      });
    } catch (e) {
      const err = new Error("Could not reach Gumroad. Check your connection and try again — or activate later; the app keeps working offline.");
      err.code = "network";
      throw err;
    }
    let data = null;
    try { data = await res.json(); } catch (e) { data = null; }
    if (!res.ok || !data || data.success !== true || !data.purchase) {
      const err = new Error((data && data.message) ? data.message : "That key was not recognised by Gumroad.");
      err.code = "invalid";
      throw err;
    }
    const p = data.purchase;
    if (p.refunded) { const e = new Error("This purchase was refunded, so the license is no longer active."); e.code = "refunded"; throw e; }
    if (p.chargebacked) { const e = new Error("This purchase was charged back, so the license is no longer active."); e.code = "chargeback"; throw e; }
    if (p.subscription_ended_at && new Date(p.subscription_ended_at) < new Date()) {
      const e = new Error("This subscription has ended. Renew it and paste the new key."); e.code = "ended"; throw e;
    }

    const resolvedPlan = plan || (p.variants ? "annual" : "annual");
    const prev = load();
    const rec = {
      key,
      plan: resolvedPlan,
      // kept across re-checks so a one-quarter pass cannot renew itself by re-verifying
      activatedAt: (prev && prev.key === key && prev.activatedAt) || new Date().toISOString(),
      verifiedAt: new Date().toISOString(),
      saleId: p.sale_id || null,
      variant: (p.variants && Object.keys(p.variants)[0]) || (p.variant_name || null)
    };
    save(rec);
    emit();
    return rec;
  }

  async function revalidate() {
    const rec = load();
    if (!rec || rec.plan === "lifetime") return;
    if (ageDays(rec) < (window.QF_CONFIG.reverifyDays || 30)) return;
    if (!configured()) return;
    try { await verify(rec.key, rec.plan); } catch (e) { /* keep working offline within grace */ }
  }

  function revoke() {
    U.store.del(KEY);
    emit();
  }

  QF.pro = { isPro, status, verify, revalidate, revoke, onChange, configured };
})();
