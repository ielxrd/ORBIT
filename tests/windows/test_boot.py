"""Test the actual Windows release's embedded page under its virtual URL in Chromium."""

import os
from pathlib import Path
from playwright.sync_api import sync_playwright

base = Path(__file__).resolve().parents[2] / "windows"
release = base / "target/x86_64-pc-windows-gnu/release"
binary = (release / "ORBIT.exe").read_bytes()
app = next(
    data
    for f in release.glob("build/orbit-desktop-*/out/app.html")
    if (data := f.read_bytes()) in binary
).decode()
url = "https://orbit.invalid/index.html"
assert url.encode() in binary
assert "NavigateToString(" not in (base / "src/win/mod.rs").read_text(encoding="utf-8")
with sync_playwright() as pw:
    for variant in ["normal", "safe", "missing-gl", "boot-error"]:
        safe = variant == "safe"
        b = pw.chromium.launch(
            executable_path=os.environ.get("CHROMIUM", "/usr/bin/chromium"),
            args=[
                "--no-sandbox",
                "--disable-gpu" if safe else "--enable-unsafe-swiftshader",
            ],
        )
        page = b.new_page(viewport={"width": 3440, "height": 1440})
        page.set_default_timeout(15000)
        page.add_init_script("""
        window.messages=[];
        window.chrome ??= {};
        window.chrome.webview={postMessage(p){messages.push(p)},addEventListener(_,fn){window.receive=fn}};
        window.glRequests=0;
        const original=HTMLCanvasElement.prototype.getContext;
        HTMLCanvasElement.prototype.getContext=function(type,...args) {
            if(type.includes('webgl')) {glRequests++; if(window.blockGL)return null;}
            return original.call(this,type,...args);
        };
        """)
        if variant == "missing-gl":
            page.add_init_script("window.blockGL=true;")
        html = app
        if safe:
            html = html.replace(
                "<head>", '<head><meta name="orbit-safe" content="1">', 1
            )
        if variant == "boot-error":
            html = html.replace(
                "function boot() {", "function boot() {throw Error('test');", 1
            )
        page.route(
            url,
            lambda r: r.fulfill(
                status=200, content_type="text/html; charset=utf-8", body=html
            ),
        )
        page.goto(url)
        # Playwright's wait_for_function can rely on eval, forbidden by the app CSP.
        for _ in range(150):
            if page.evaluate("messages.length"):
                break
            page.wait_for_timeout(100)
        else:
            raise AssertionError(f"{variant} gave no startup signal")
        msg = page.evaluate("messages[0]")
        print(variant, msg, "WebGL calls", page.evaluate("glRequests"))
        if variant == "boot-error":
            assert msg["action"] == "startup-error" and msg["line"] > 0
        else:
            assert msg["action"] == "ready" and msg["mode"] == (
                0 if variant == "normal" else 2
            )
            if variant == "normal":
                assert page.evaluate("black && ready && render.gl.getError() === 0")
                page.click("#play")
            if safe:
                assert page.evaluate("glRequests===0")
                page.click("nav button:nth-child(2)")
                assert page.evaluate("mode===1")
            page.click("#open")
            assert page.evaluate("messages.at(-1).action === 'drives' && dlg.open")
        b.close()
