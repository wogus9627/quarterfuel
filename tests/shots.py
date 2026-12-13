#!/usr/bin/env python3
"""Produces the marketing/support screenshots and the social share image."""
import os, threading, http.server, socketserver, functools, time

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, "tests", "artifacts")
os.makedirs(OUT, exist_ok=True)
CHROME = os.environ.get("QF_CHROME", "/workspace/tools/chrome/chrome-headless-shell-linux64/chrome-headless-shell")
os.environ["LD_LIBRARY_PATH"] = ("/workspace/tools/chrome/sysroot/usr/lib/x86_64-linux-gnu:/workspace/tools/chrome/sysroot/lib/x86_64-linux-gnu:"
                                 + os.environ.get("LD_LIBRARY_PATH", ""))


class Srv(socketserver.TCPServer):
    allow_reuse_address = True


handler = functools.partial(http.server.SimpleHTTPRequestHandler, directory=ROOT)
httpd = Srv(("127.0.0.1", 0), handler)
port = httpd.server_address[1]
threading.Thread(target=httpd.serve_forever, daemon=True).start()
time.sleep(0.3)

from playwright.sync_api import sync_playwright

with sync_playwright() as p:
    b = p.chromium.launch(executable_path=CHROME, args=["--no-sandbox", "--force-color-profile=srgb"])

    # ---------- desktop, dark
    ctx = b.new_context(viewport={"width": 1440, "height": 900}, device_scale_factor=2)
    page = ctx.new_page()
    page.goto(f"http://127.0.0.1:{port}/index.html", wait_until="load")
    page.evaluate("() => localStorage.clear()")
    page.reload(wait_until="load")
    page.wait_for_timeout(500)
    page.screenshot(path=os.path.join(OUT, "shot-hero.png"), clip={"x": 0, "y": 0, "width": 1440, "height": 900})

    page.click("#btnSample")
    page.wait_for_selector("#resultsFilled:not(.hidden)")
    page.wait_for_timeout(4200)
    page.screenshot(path=os.path.join(OUT, "shot-workbench-free.png"), clip={"x": 0, "y": 150, "width": 1440, "height": 1750})

    # pro view for the polished shots (mock licence)
    page.evaluate("""() => {
        localStorage.setItem('qf_license_v1', JSON.stringify({key:'11111111-22222222-33333333-44444444', plan:'annual', verifiedAt:new Date().toISOString()}));
        window.QF_CONFIG.gumroad.productId='qfpro';
        window.QF_CONFIG.gumroad.annualUrl='https://quarterfuel.gumroad.com/l/qf-pro';
        window.QF_CONFIG.gumroad.lifetimeUrl='https://quarterfuel.gumroad.com/l/qf-pro-lifetime';
    }""")
    page.reload(wait_until="load")
    page.wait_for_timeout(900)
    page.screenshot(path=os.path.join(OUT, "shot-full-pro.png"), full_page=True)
    page.locator("#statePanel").screenshot(path=os.path.join(OUT, "shot-state-table-pro.png"))
    page.locator("#tieList").screenshot(path=os.path.join(OUT, "shot-tieout.png"))
    page.locator("#warnPanel").screenshot(path=os.path.join(OUT, "shot-warnings.png"))

    page.click("#proBtn")
    page.wait_for_timeout(400)
    page.screenshot(path=os.path.join(OUT, "shot-pro-modal.png"))
    page.keyboard.press("Escape")

    # ---------- light theme
    page.evaluate("() => { document.documentElement.setAttribute('data-theme','light'); localStorage.setItem('qf_theme','light'); }")
    page.wait_for_timeout(300)
    page.screenshot(path=os.path.join(OUT, "shot-light.png"), clip={"x": 0, "y": 0, "width": 1440, "height": 1400})
    page.evaluate("() => { document.documentElement.setAttribute('data-theme','dark'); localStorage.setItem('qf_theme','dark'); }")
    ctx.close()

    # ---------- mobile
    m = b.new_context(viewport={"width": 390, "height": 844}, device_scale_factor=3, is_mobile=True, has_touch=True)
    mp = m.new_page()
    mp.goto(f"http://127.0.0.1:{port}/index.html", wait_until="load")
    mp.evaluate("() => localStorage.clear()")
    mp.reload(wait_until="load")
    mp.wait_for_timeout(400)
    mp.screenshot(path=os.path.join(OUT, "shot-mobile-hero.png"))
    mp.click("#btnSample")
    mp.wait_for_selector("#resultsFilled:not(.hidden)")
    mp.wait_for_timeout(900)
    mp.evaluate("() => document.querySelector('#results').scrollIntoView({block:'start'})")
    mp.wait_for_timeout(400)
    mp.screenshot(path=os.path.join(OUT, "shot-mobile-results.png"))
    mp.evaluate("() => document.querySelector('#statePanel').scrollIntoView({block:'start'})")
    mp.wait_for_timeout(400)
    mp.screenshot(path=os.path.join(OUT, "shot-mobile-table.png"))
    m.close()

    # ---------- social share image
    og = b.new_context(viewport={"width": 1200, "height": 630}, device_scale_factor=1)
    op = og.new_page()
    op.set_content("""
    <html><body style="margin:0;font-family:system-ui,-apple-system,'Segoe UI',Roboto,sans-serif;background:#0a0e13;color:#e9eff7">
      <div style="position:absolute;inset:0;background:
          radial-gradient(700px 340px at 82% -10%, rgba(255,176,32,.22), transparent 62%),
          radial-gradient(620px 300px at 5% 110%, rgba(108,184,255,.14), transparent 60%), #0a0e13;"></div>
      <div style="position:relative;padding:64px 70px;height:100%;box-sizing:border-box;display:flex;flex-direction:column;justify-content:space-between">
        <div style="display:flex;align-items:center;gap:14px">
          <div style="width:46px;height:46px;border-radius:13px;background:linear-gradient(150deg,#ffc247,#ff7a1f);display:grid;place-items:center;color:#221403">
            <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round"><path d="M3 17h2l2-6h8l2 6h2"/><path d="M9 11V6h6v5"/><circle cx="7.5" cy="19" r="1.6"/><circle cx="16.5" cy="19" r="1.6"/></svg>
          </div>
          <div style="font-size:26px;font-weight:750;letter-spacing:-.02em">QuarterFuel<span style="display:block;font-size:11px;letter-spacing:.18em;color:#8b9cb1;font-weight:700">IFTA CALCULATOR</span></div>
        </div>
        <div>
          <div style="font-size:60px;line-height:1.06;font-weight:800;letter-spacing:-.035em;max-width:900px">Your IFTA quarter,<br><span style="color:#ffb020">without the spreadsheet.</span></div>
          <div style="margin-top:22px;font-size:22px;color:#a9bacd;max-width:820px">ELD miles + fuel-card statement in. A state-by-state return that ties out, out. Official IFTA rates, surcharge lines, no upload.</div>
        </div>
        <div style="display:flex;gap:12px;align-items:center;font-size:16px;color:#8b9cb1">
          <span style="padding:7px 14px;border:1px solid #233040;border-radius:999px;background:#111821">Nothing uploaded</span>
          <span style="padding:7px 14px;border:1px solid #233040;border-radius:999px;background:#111821">Official 4Q2026 matrix</span>
          <span style="padding:7px 14px;border:1px solid #233040;border-radius:999px;background:#111821">No account</span>
          <span style="margin-left:auto;font-family:ui-monospace,monospace;color:#ffb020">$9 / quarter</span>
        </div>
      </div>
    </body></html>""")
    op.wait_for_timeout(300)
    op.screenshot(path=os.path.join(ROOT, "og.png"))
    og.close()
    b.close()

httpd.shutdown()
print("shots written to", OUT)
