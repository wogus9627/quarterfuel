#!/usr/bin/env python3
"""Browser verification for QuarterFuel: load, sample data, gating, export, print."""
import json, os, subprocess, sys, time, threading, http.server, socketserver, functools

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, "tests", "artifacts")
os.makedirs(OUT, exist_ok=True)
PORT = 0  # ephemeral; assigned below

CHROME = os.environ.get("QF_CHROME", "/workspace/tools/chrome/chrome-headless-shell-linux64/chrome-headless-shell")
_LIBS = "/workspace/tools/chrome/sysroot/usr/lib/x86_64-linux-gnu:/workspace/tools/chrome/sysroot/lib/x86_64-linux-gnu"
os.environ["LD_LIBRARY_PATH"] = _LIBS + (":" + os.environ["LD_LIBRARY_PATH"] if os.environ.get("LD_LIBRARY_PATH") else "")

handler = functools.partial(http.server.SimpleHTTPRequestHandler, directory=ROOT)
socketserver.TCPServer.allow_reuse_address = True


class Server(socketserver.TCPServer):
    allow_reuse_address = True


httpd = Server(("127.0.0.1", PORT), handler)
PORT = httpd.server_address[1]
threading.Thread(target=httpd.serve_forever, daemon=True).start()
time.sleep(0.4)

from playwright.sync_api import sync_playwright

results = {"console": [], "pageerrors": [], "steps": []}


def step(name, ok, detail=""):
    results["steps"].append({"name": name, "ok": bool(ok), "detail": detail})
    print(("PASS " if ok else "FAIL ") + name + (("  — " + str(detail)) if detail else ""))


with sync_playwright() as p:
    browser = p.chromium.launch(executable_path=CHROME)
    ctx = browser.new_context(viewport={"width": 1440, "height": 960}, device_scale_factor=1)
    page = ctx.new_page()
    page.on("console", lambda m: results["console"].append({"type": m.type, "text": m.text}) if m.type in ("error", "warning") else None)
    page.on("pageerror", lambda e: results["pageerrors"].append(str(e)))

    page.goto(f"http://127.0.0.1:{PORT}/index.html", wait_until="load")
    page.wait_for_timeout(600)

    step("page loads with no JS errors", not results["pageerrors"], results["pageerrors"][:3])
    step("rate table rendered", page.locator("#rateRows tr").count() == 48, page.locator("#rateRows tr").count())
    step("quarter select populated", page.locator("#quarterSelect option").count() == 5)

    # ---- sample data
    page.click("#btnSample")
    page.wait_for_selector("#resultsFilled:not(.hidden)", timeout=10000)
    page.wait_for_timeout(700)
    net = page.inner_text("#statNet")
    taxable = page.inner_text("#statTaxable")
    paid = page.inner_text("#statTaxpaid")
    mpg = page.inner_text("#statMpg")
    miles = page.inner_text("#statMiles")
    states = page.inner_text("#statStates")
    step("sample computes a total", net not in ("", "$0.00"), f"net={net}")
    step("fleet MPG is realistic", 6.5 <= float(mpg) <= 7.2, mpg)
    print("  sample →", dict(net=net, taxable=taxable, paid=paid, mpg=mpg, miles=miles, states=states))

    # tie-out + warnings
    ties = page.locator("#tieList .tie").count()
    step("tie-out checks rendered", ties >= 5, ties)
    bad = page.locator("#tieList .tie.bad").count()
    warn_items = page.locator("#warnList .warn-item").count()
    step("no failing tie-out checks", bad == 0, bad)
    step("exclusions listed", warn_items >= 4, warn_items)

    rows = page.locator("#stateRows tr").count()
    blurred = page.locator("#stateRows .blurred").count()
    step("free tier blurs rows beyond top 3", blurred > 0, f"rows={rows} blurred cells={blurred}")
    step("lock note visible for free tier", page.locator("#lockNote").is_visible())

    page.screenshot(path=os.path.join(OUT, "01-desktop-sample.png"), full_page=True)
    page.screenshot(path=os.path.join(OUT, "02-workbench.png"), clip={"x": 0, "y": 380, "width": 1440, "height": 1500})

    # ---- quarter / fuel switching
    page.select_option("#quarterSelect", "3Q2026")
    page.wait_for_timeout(500)
    q3net = page.inner_text("#statNet")
    step("quarter switch recalculates with that quarter's rates", q3net != net and q3net.startswith("$"), f"4Q={net} 3Q={q3net}")
    page.select_option("#fuelSelect", "gasoline")
    page.wait_for_timeout(500)
    step("fuel switch explains the missing gallons", "gasoline" in page.inner_text("#warnList").lower())
    page.select_option("#fuelSelect", "diesel")
    page.select_option("#quarterSelect", "4Q2026")
    page.wait_for_timeout(600)

    # ---- manual add a jurisdiction
    before_rows = page.locator("#manualBody tr").count()
    page.click("#btnAddState")
    page.wait_for_timeout(400)
    step("add jurisdiction adds a line", page.locator("#manualBody tr").count() == before_rows + 1,
         f"{before_rows} -> {page.locator('#manualBody tr').count()}")

    # ---- pro modal (free)
    page.click("#btnExportCsv")
    page.wait_for_timeout(400)
    step("export opens the Pro modal", page.locator("#proBackdrop.open").count() == 1)
    page.screenshot(path=os.path.join(OUT, "03-pro-modal.png"))
    page.click("#proBackdrop [data-close='pro']")
    page.wait_for_timeout(250)

    # ---- mapping modal via real file upload
    page.set_input_files("#fileEld", os.path.join(ROOT, "samples", "eld-sample.csv"))
    page.wait_for_selector("#mapBackdrop.open", timeout=5000)
    rows_in_map = page.locator("#mapPreview tbody tr").count()
    step("mapping modal opens on upload", rows_in_map > 0, f"preview rows={rows_in_map}")
    page.screenshot(path=os.path.join(OUT, "04-mapping.png"))
    page.click("#btnApplyMap")
    page.wait_for_timeout(600)
    step("import applies without errors", page.locator("#mapBackdrop.open").count() == 0)
    step("ELD status shows the file", "eld-sample.csv" in page.inner_text("#eldStatus"))

    # ---- gumroad licence (mocked)
    def gumroad_ok(route):
        route.fulfill(status=200, content_type="application/json", body=json.dumps({
            "success": True,
            "uses": 1,
            "purchase": {"sale_id": "TEST-SALE-1", "refunded": False, "chargebacked": False,
                         "variants": {"annual": True}, "product_id": "qfpro"}
        }))
    page.route("https://api.gumroad.com/**", gumroad_ok)
    page.evaluate("""() => { window.QF_CONFIG.gumroad.productId='qfpro';
        window.QF_CONFIG.gumroad.annualUrl='https://example.gumroad.com/l/qf-pro';
        window.QF_CONFIG.gumroad.lifetimeUrl='https://example.gumroad.com/l/qf-pro-lifetime'; }""")
    page.click("#proBtn")
    page.wait_for_timeout(300)
    page.fill("#licenseInput", "11111111-22222222-33333333-44444444")
    page.click("#btnActivate")
    page.wait_for_timeout(1400)
    step("licence activates and unlocks", page.locator("#stateRows .blurred").count() == 0)
    step("pro badge shown", "Pro plan" in page.inner_text("#proStateBadge"))
    page.screenshot(path=os.path.join(OUT, "05-pro-unlocked.png"), full_page=True)

    # ---- CSV export
    with page.expect_download() as dl:
        page.click("#btnExportCsv")
    path = os.path.join(OUT, "filing-summary.csv")
    dl.value.save_as(path)
    text = open(path, encoding="utf-8-sig").read()
    step("CSV export downloads", os.path.getsize(path) > 500, os.path.getsize(path))
    import csv as _csv, io as _io
    rows_csv = list(_csv.reader(_io.StringIO(text)))
    n_states = sum(1 for r in rows_csv if len(r) > 3 and r[3] == "Fuel tax")
    n_sur = sum(1 for r in rows_csv if len(r) > 3 and r[3].startswith("Surcharge"))
    step("CSV has every jurisdiction", n_states == 23, f"states={n_states} surcharge_lines={n_sur}")
    step("CSV carries surcharge lines", n_sur >= 2, n_sur)
    total_row = [r for r in rows_csv if r and r[0] == "TOTAL"][0]
    step("CSV total matches the screen", abs(float(total_row[9]) - float(net.replace("$", "").replace(",", ""))) < 0.02,
         f"csv={total_row[9]} screen={net}")

    # ---- print report (the button fills the report, then the print stylesheet renders it)
    page.click("#btnPrint")
    page.wait_for_timeout(400)
    page.emulate_media(media="print")
    page.wait_for_timeout(200)
    pdf_path = os.path.join(OUT, "06-print-report.pdf")
    page.pdf(path=pdf_path, format="Letter", print_background=True)
    step("print PDF generated", os.path.getsize(pdf_path) > 8000, os.path.getsize(pdf_path))
    try:
        import fitz  # PyMuPDF
        doc = fitz.open(pdf_path)
        pdf_text = "\n".join(p.get_text() for p in doc)
        step("print PDF contains the schedule", "Pennsylvania" in pdf_text and "Total" in pdf_text and "verify before filing" in pdf_text and "surcharge line" in pdf_text,
             f"pages={doc.page_count} chars={len(pdf_text)}")
        step("print PDF is a single page", doc.page_count == 1, doc.page_count)
        doc.close()
    except ImportError:
        pass
    page.emulate_media(media="screen")

    # ---- rate search
    page.fill("#rateSearch", "texas")
    page.wait_for_timeout(300)
    step("rate filter works", page.locator("#rateRows tr").count() == 1, page.locator("#rateRows tr").count())
    page.fill("#rateSearch", "")
    page.wait_for_timeout(200)

    # ---- persistence
    page.reload(wait_until="load")
    page.wait_for_timeout(800)
    step("state persists across reload", page.locator("#stateRows .blurred").count() == 0 and "Pro" in page.inner_text("#proBtnText"))

    # ---- mobile
    page.set_viewport_size({"width": 390, "height": 844})
    page.wait_for_timeout(400)
    page.screenshot(path=os.path.join(OUT, "07-mobile.png"), full_page=True)

    # horizontal overflow check
    overflow = page.evaluate("() => document.documentElement.scrollWidth - document.documentElement.clientWidth")
    step("no horizontal overflow on mobile", overflow <= 1, overflow)

    browser.close()

httpd.shutdown()
errs = [c for c in results["console"] if c["type"] == "error"]
step("no browser console errors", not errs, errs[:4])
json.dump(results, open(os.path.join(OUT, "results.json"), "w"), indent=2)
fails = [s for s in results["steps"] if not s["ok"]]
print("\n%d/%d checks passed" % (len(results["steps"]) - len(fails), len(results["steps"])))
if fails:
    print("FAILURES:", [f["name"] for f in fails])
    sys.exit(1)
