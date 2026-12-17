"""Integration with the real Rust index, using Chromium to drive the WebView2 message contract.
Run cargo build --example stream before this test. No Windows machine required.
"""

import json
import os
from pathlib import Path
import tempfile
import subprocess
from playwright.sync_api import sync_playwright

base = Path(__file__).resolve().parents[2] / "windows"
exe = base / "target/debug/examples" / ("stream.exe" if os.name == "nt" else "stream")
html = max(
    (base / "target/debug/build").glob("orbit-desktop-*/out/app.html"),
    key=lambda p: p.stat().st_mtime,
)
with tempfile.TemporaryDirectory() as temp, sync_playwright() as pw:
    d = Path(temp) / "Тест ORBIT"
    folder = d / "Орбита"
    folder.mkdir(parents=True)
    (folder / "empty").mkdir()
    (folder / "самый большой.js").write_bytes(b"*" * 1024)
    for i in range(4100):
        (folder / f"{i}.bin").write_bytes(b"x" * 7)
    for i in range(2080):
        (folder / f"sub{i}").mkdir()
    result = subprocess.check_output([exe, d]).decode()
    packets = [json.loads(line) for line in result.splitlines()]
    assert len([p for p in packets if p["type"] == "totals"]) > 1
    assert len([p for p in packets if p["type"] == "rows"]) > 1
    b = pw.chromium.launch(
        executable_path=os.environ.get("CHROMIUM", "/usr/bin/chromium"),
        args=["--no-sandbox", "--enable-unsafe-swiftshader"],
    )
    page = b.new_page(viewport={"width": 1366, "height": 768})
    page.set_default_timeout(10000)
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.on(
        "console", lambda msg: errors.append(msg.text) if msg.type == "error" else None
    )
    E = page.evaluate
    C = page.click
    E("""() => {
       window.messages=[];
       window.chrome ??= {};
       window.chrome.webview={postMessage(p){messages.push(p)},addEventListener(_,fn){window.receive=fn}};
    }""")
    page.set_content(html.read_text(encoding="utf-8"))
    page.locator("#modes button").first.wait_for()
    for _ in range(100):
        if E("messages.some(m => m.action==='ready' && m.mode===0)"):
            break
        page.wait_for_timeout(100)
    else:
        raise AssertionError("No startup confirmation")
    C("#play")
    C("#open")
    assert E("messages.at(-1).action") == "drives"
    E(
        """receive({data:{id:desktopId,type:'drives',items:[{drive:'C:',capacity:1000000000,free:400000000}]}})"""
    )
    C("[data-drive]")
    assert E("messages.at(-1).drive==='C:' && messages.at(-1).action==='volume'")
    C("#stop")
    assert E("messages.at(-1).action==='cancel' && root.waiting")
    C("#open")
    C(".choice")
    assert E("messages.at(-1).action==='folder'")
    for packet in packets:
        E("packet=>receive({data:{...packet,id:desktopId}})", packet)
        assert E("messages.at(-1).action") == (
            "cancel" if packet["type"] == "done" else "ack"
        )
    assert E("root.native && !dlg.open")
    assert E(
        "root.size===29724 && root.dirs===2082 && root.files===4101 && root.items[0].name==='Орбита'"
    )
    assert E(
        "root.items[0].items[0].name==='самый большой.js' && root.items[0].items[0].size===1024"
    )
    C("nav button:nth-child(3)")
    C("#stats")
    assert E("dlg.open && !!$('topFiles')")
    C("#dismiss")
    C("#open")
    with page.expect_download() as save:
        page.locator(".choice").nth(3).click()
    dest = Path(temp) / "snapshot.json"
    save.value.save_as(dest)
    assert len(json.loads(dest.read_text(encoding="UTF-8"))["rows"]) == 4101 + 2081
    # Exercise the native request boundary. No shell writes are issued.
    assert E("root.access>0&&root.items[0].access===root.access")
    page.dblclick(".fileRow")
    C(".fileRow")
    C("#trashIt")
    C("#cancelChange")
    assert E("messages.every(x=>x.action!=='fs')")
    C("#trashIt")
    C("#confirmChange")
    req = E("messages.at(-1)")
    assert req["op"] == "trash" and req["items"][0]["rel"] == "Орбита/самый большой.js"
    assert req["items"][0]["size"] == 1024 and req["items"][0]["scan"] == E("root.scan")
    E("id=>receive({data:{id,type:'fs',value:null}})", req["id"])
    assert E("messages.at(-1).action==='refresh'")
    for packet in packets:
        E("packet=>receive({data:{...packet,id:desktopId}})", packet)
    assert E("here.name==='Орбита' && here.files===4101 && !busy")
    E(
        "here.items[0].time=Date.now()-500*dayMs;here.items[0].access=Date.now();minMB=0;setMode(3)"
    )
    assert E("visibleItems.length===0")
    E("here.items[0].access=Date.now()-490*dayMs;drawData()")
    assert E("visibleItems.length===1")
    print(
        "PASS confirmation, native request, rescan, old file with recent and old access"
    )
    assert not errors, errors
    print(
        "PASS 4,101 files, 2,082 directories, multiple batches, volumes, cancellation, sort, analysis, snapshot"
    )
    b.close()
