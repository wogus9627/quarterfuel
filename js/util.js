/* QuarterFuel — small utilities: formatting, CSV parsing, DOM, storage. */
(function () {
  "use strict";
  const QF = (window.QF = window.QF || {});

  const MINUS = "\u2212";
  const NBSP = "\u00A0";

  function num(n, dp = 0) {
    if (n === null || n === undefined || n === "" || Number.isNaN(Number(n))) return "—";
    const v = Number(n);
    return v.toLocaleString("en-US", { minimumFractionDigits: dp, maximumFractionDigits: dp });
  }

  function money(n, dp = 2) {
    if (n === null || n === undefined || Number.isNaN(Number(n))) return "—";
    const v = Number(n);
    const s = Math.abs(v).toLocaleString("en-US", { minimumFractionDigits: dp, maximumFractionDigits: dp });
    return (v < 0 ? MINUS + "$" : "$") + s;
  }

  function signedMoney(n, dp = 2) {
    if (n === null || n === undefined || Number.isNaN(Number(n))) return "—";
    const v = Number(n);
    if (v === 0) return "$0.00";
    return (v < 0 ? MINUS : "+") + "$" + Math.abs(v).toLocaleString("en-US", { minimumFractionDigits: dp, maximumFractionDigits: dp });
  }

  function gal(n, dp = 2) {
    if (n === null || n === undefined || Number.isNaN(Number(n))) return "—";
    return num(n, dp) + NBSP + "gal";
  }

  function rateLabel(r) {
    if (r === null || r === undefined) return "—";
    return "$" + Number(r).toFixed(4);
  }

  /* Parses "1,234.56", "$1,234.56", "(123.45)", "-12", "12 gal", " 4 1/2" (rejects) */
  function parseNum(value) {
    if (value === null || value === undefined) return null;
    if (typeof value === "number") return Number.isFinite(value) ? value : null;
    let s = String(value).trim();
    if (!s || s === "-" || s === "—" || s === ".") return null;
    let neg = false;
    if (/^\(.*\)$/.test(s)) { neg = true; s = s.slice(1, -1); }
    s = s.replace(/[$£€₩\s]/g, "").replace(/,/g, "");
    if (s.startsWith("-")) { neg = true; s = s.slice(1); }
    if (!/^\d*\.?\d+$/.test(s) && !/^\d+\.?\d*$/.test(s)) return null;
    const v = parseFloat(s);
    if (!Number.isFinite(v)) return null;
    return neg ? -v : v;
  }

  /* Tolerant date parsing for US fuel cards / ELD exports.
     Accepts YYYY-MM-DD, MM/DD/YYYY, MM/DD/YY, M-D-YYYY, DD-MMM-YYYY, ISO datetime. */
  const MONTHS = { jan: 0, feb: 1, mar: 2, apr: 3, may: 4, jun: 5, jul: 6, aug: 7, sep: 8, oct: 9, nov: 10, dec: 11 };

  function parseDate(value) {
    if (!value) return null;
    const s = String(value).trim();
    if (!s) return null;
    let m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
    if (m) return new Date(+m[1], +m[2] - 1, +m[3]);
    m = s.match(/^(\d{1,2})[\/\-.](\d{1,2})[\/\-.](\d{2,4})/);
    if (m) {
      let a = +m[1], b = +m[2], y = +m[3];
      if (y < 100) y += y > 60 ? 1900 : 2000;
      let mo = a, d = b;
      if (a > 12 && b <= 12) { mo = b; d = a; }
      const dt = new Date(y, mo - 1, d);
      return Number.isNaN(dt.getTime()) ? null : dt;
    }
    m = s.match(/^(\d{1,2})[\-\s]([A-Za-z]{3})[a-z]*[\-\s](\d{2,4})/);
    if (m) {
      const mo = MONTHS[m[2].toLowerCase()];
      if (mo !== undefined) {
        let y = +m[3]; if (y < 100) y += 2000;
        return new Date(y, mo, +m[1]);
      }
    }
    const d = new Date(s);
    return Number.isNaN(d.getTime()) ? null : d;
  }

  /* ---------------------------------------------------------------- CSV */
  function detectDelimiter(text) {
    const head = text.split(/\r?\n/).slice(0, 30).join("\n");
    const counts = { ",": (head.match(/,/g) || []).length, "\t": (head.match(/\t/g) || []).length, ";": (head.match(/;/g) || []).length, "|": (head.match(/\|/g) || []).length };
    let best = ",", bestN = -1;
    for (const d in counts) if (counts[d] > bestN) { bestN = counts[d]; best = d; }
    return bestN > 0 ? best : ",";
  }

  /* RFC4180-ish parser: quoted fields, embedded delimiters, CRLF, stray quotes. */
  function parseCSV(text, delimiter) {
    const delim = delimiter || detectDelimiter(text);
    const src = String(text).replace(/^\uFEFF/, "");
    const rows = [];
    let row = [], field = "", inQuotes = false;
    for (let i = 0; i < src.length; i++) {
      const c = src[i];
      if (inQuotes) {
        if (c === '"') {
          if (src[i + 1] === '"') { field += '"'; i++; }
          else inQuotes = false;
        } else field += c;
      } else if (c === '"') {
        inQuotes = true;
      } else if (c === delim) {
        row.push(field); field = "";
      } else if (c === "\n") {
        row.push(field); field = "";
        rows.push(row); row = [];
      } else if (c === "\r") {
        if (src[i + 1] === "\n") i++;
        row.push(field); field = "";
        rows.push(row); row = [];
      } else {
        field += c;
      }
    }
    if (field.length || row.length) { row.push(field); rows.push(row); }
    return rows.filter((r) => r.some((c) => String(c).trim() !== ""));
  }

  function toCSV(rows) {
    return rows.map((r) => r.map((cell) => {
      const s = cell === null || cell === undefined ? "" : String(cell);
      return /[",\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
    }).join(",")).join("\r\n");
  }

  /* ---------------------------------------------------------------- DOM */
  const $ = (sel, root) => (root || document).querySelector(sel);
  const $$ = (sel, root) => Array.from((root || document).querySelectorAll(sel));

  function escapeHtml(s) {
    return String(s === null || s === undefined ? "" : s)
      .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;").replace(/'/g, "&#39;");
  }

  function debounce(fn, ms) {
    let t;
    return function (...args) {
      clearTimeout(t);
      t = setTimeout(() => fn.apply(this, args), ms);
    };
  }

  function download(filename, text, mime) {
    const blob = new Blob([text], { type: mime || "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url; a.download = filename;
    document.body.appendChild(a); a.click();
    setTimeout(() => { URL.revokeObjectURL(url); a.remove(); }, 400);
  }

  let toastTimer = null;
  function toast(message, kind) {
    const wrap = $("#toastWrap");
    if (!wrap) return;
    const box = document.createElement("div");
    box.className = "toast " + (kind || "");
    box.textContent = message;
    wrap.appendChild(box);
    setTimeout(() => { box.style.opacity = "0"; box.style.transition = "opacity .25s"; }, 3600);
    setTimeout(() => box.remove(), 4000);
  }

  const store = {
    get(key, fallback) {
      try {
        const raw = localStorage.getItem(key);
        return raw ? JSON.parse(raw) : fallback;
      } catch (e) { return fallback; }
    },
    set(key, value) {
      try { localStorage.setItem(key, JSON.stringify(value)); return true; } catch (e) { return false; }
    },
    del(key) { try { localStorage.removeItem(key); } catch (e) {} }
  };

  function daysBetween(a, b) {
    return Math.abs((a.getTime() - b.getTime()) / 86400000);
  }

  QF.util = { num, money, signedMoney, gal, rateLabel, parseNum, parseDate, parseCSV, toCSV, detectDelimiter, $, $$, escapeHtml, debounce, download, toast, store, daysBetween, MINUS, NBSP };
})();
