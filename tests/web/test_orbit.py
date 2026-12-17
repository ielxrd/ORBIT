"""Desktop smoke and integration tests. Requires Python Playwright and Chromium."""

import json
import os
import sys
import tempfile
from pathlib import Path

from playwright.sync_api import sync_playwright

base = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(base / 'tools'))
from scan import scan

html = base / "out" / "index.html"
if not html.exists():
    html = base / "Orbit.html"
with tempfile.TemporaryDirectory() as tmp, sync_playwright() as pw:
    t = Path(tmp)
    folder = t / "Local"
    folder.mkdir()
    (folder / "test.js").write_bytes(b"a" * 500)
    (folder / "src").mkdir()
    (folder / "src" / "main.py").write_bytes(b"b" * 43)
    (folder / "src" / "empty").mkdir()
    (folder / "src" / "zero").write_bytes(b"")
    snap = t / "scan.json"
    assert scan(folder, snap) == (5, 0)
    b = pw.chromium.launch(
        executable_path=os.environ.get("CHROMIUM", "/usr/bin/chromium"),
        args=["--no-sandbox"],
    )
    p = b.new_page(viewport={"width": 1366, "height": 768}, accept_downloads=True)
    p.set_default_timeout(25000)
    errors = []
    external = []
    p.on("pageerror", lambda e: errors.append(str(e)))
    p.on("request", lambda r: external.append(r.url))
    p.context.set_offline(True)
    p.set_content(html.read_text(encoding="utf-8"))
    p.evaluate((base/'tests/fixtures/disks.js').read_text().replace("Диск C:", "Disk C:"))
    C = p.click
    E = p.evaluate
    K = p.keyboard.press
    wait = p.wait_for_function
    wait("ready && !!clusters[0].w")

    def check(msg):
        assert not errors, errors
        print("PASS", msg, flush=True)

    assert E("root.files===19877 && clusters.length===7 && here.dirs===734")
    C("#play")
    assert not E("playing")
    # Verify an edge-on view, not just the initial projection. Check that the
    # systems span all three spatial axes and don't collapse after rotation.
    assert E("""() => {
      const coords=root.items.map(n=>spec(n).at);
      const ranges=[0,1,2].map(k=>Math.max(...coords.map(p=>p[k]))-Math.min(...coords.map(p=>p[k])));
      return Math.min(...ranges)>1.3 && new Set(root.items.map(n=>spec(n).kind)).size>=5
    }""")
    E("angle=orbitYaw=PI/2;frame.key=null")
    wait("Math.abs(cam.right[2]+1)<.00001")
    assert E("""() => {
      const locations=root.items.map(n=>project(locate(n).at));
      const xs=locations.map(p=>p.px);
      return Math.max(...xs)-Math.min(...xs)>R*1.72 && render.gl.getError()===0
    }""")
    E("setPose(standard(root))")
    wait("Math.abs(cam.right[0]-1)<.00001")
    check("3D extent, side view and distinct planet types")
    C("#less")
    wait("zoom<.95")
    C("#more")
    wait("zoom>.97")
    p.mouse.move(640, 350)
    p.mouse.down()
    p.mouse.move(730, 400, steps=4)
    p.mouse.up()
    assert E("angle>0&&tilt>0")
    p.mouse.down(button="right")
    p.mouse.move(830, 415, steps=4)
    p.mouse.up(button="right")
    wait("panX>90&&panY>0")
    p.mouse.wheel(0, -100)
    wait("zoom>1.06")
    C("#center")
    wait("!transition&&angle===0&&tilt===0&&zoom<1.005&&Math.abs(panX)<1")
    C("#names")
    wait("!document.querySelector('.star:not([hidden])')")
    C("#names")
    wait("document.querySelector('.star:not([hidden])')")
    C("#full")
    wait("uiHidden && document.fullscreenElement")
    C("#exit")
    wait("!uiHidden&&!document.fullscreenElement")
    C("#help")
    C("#dismiss")
    check("pause, zoom, rotation, labels, fullscreen, help")
    E("""() => {
      window.track = [[X, Y, black.r]];
      function sample() {
        if (transition || here !== root) track.push([X, Y, black.r]);
        if (transition || here === root) requestAnimationFrame(sample)
      }
      requestAnimationFrame(sample)
    }""")
    C(".star:nth-child(3)")
    wait('here.name==="Репозитории"&&!transition')
    wait("track.length > 10 && Math.abs(track.at(-1)[0]-X)<.01")
    assert E("""track[0][0]-X>W*.2 && black.r>track[0][2]*1.6 &&
      track.slice(1).every((p,i)=> Math.hypot(p[0]-track[i][0],p[1]-track[i][1]) < W*.055)""")
    assert E(
        "nLines>0 && solids.length>0 && render.gl.getError()===0 && !document.querySelector('img,video')"
    )
    check("continuous camera motion, black hole displacement and magnification, WebGL")
    C("#drive")
    wait("here===root&&!transition")
    x, y = E("[X,Y]")
    p.mouse.click(x, y)
    wait('dlg.open && $("topFiles")')
    C(".type")
    wait('!!$("term")')
    K("Escape")
    C("#stats")
    C("#viewAll")
    wait("mode===2&&allFiles")
    C("#next")
    assert E("page===1")
    C("#prev")
    C("#order")
    p.select_option("#sort", "name")
    assert E('sortBy==="name"')
    C("#recursive")
    C("nav button:nth-child(2)")
    wait("mode===1")
    p.dblclick('.tile[data-tile="1"]', position={"x": 17, "y": 14})
    assert E('here.name==="Приложения"')
    C("#paths button")
    assert E("here===root")
    K("1")
    wait("mode===0")
    C("#searchBtn")
    p.fill("#term", "project-horizon")
    wait(
        'document.querySelector("#results .entry").textContent.startsWith("project-horizon")'
    )
    C("#results .entry")
    wait("here.name==='project-horizon'&&!transition")
    C("#brand")
    wait("here===root&&!transition")
    check("drill down, analytics, list, pagination, sorting, treemap, search")

    def choose(i, file):
        C("#open")
        with p.expect_file_chooser() as picker:
            p.locator(".choice").nth(i).click()
        picker.value.set_files(file)
        wait("!dlg.open")

    choose(0, folder)
    assert E("root.name==='Local'&&root.size===543&&root.files===3")
    C(".row[data-id='0']")
    wait("!transition && focusBody && focusBody.name==='test.js'")
    assert E(
        "stars.some(s=>s.node===focusBody && Math.hypot(s.px-cx,s.py-cy)<.1 && s.r>30)"
    )
    C("#fileOpen")
    wait("dlg.open && !!$('locate')")
    K("Escape")
    K("Backspace")
    wait("!transition && !focusBody && here===root")
    C(".row[data-id='1']")
    wait("!!transition && transition.elapsed > .3")
    p.mouse.move(810, 430)
    p.mouse.wheel(0, -80)
    wait("!transition && goal>1 && pivot!==zero")
    K("r")
    wait("!transition && pivot===zero && here===root && zoom===1")
    check("file approach, details, return, manual steering during a flight")
    K("Control+k")
    p.fill("#term", "main.py")
    K("Enter")
    wait("!!$('locate')")
    C("#locate")
    assert E("mode===2&&here.name==='src'")
    C("#open")
    with p.expect_download() as download:
        p.locator(".choice").nth(3).click()
    out = t / "roundtrip.json"
    download.value.save_as(out)
    assert len(json.loads(out.read_text())["rows"]) == 3
    choose(2, snap)
    assert E("root.size===543&&root.dirs===2&&root.files===3")
    choose(2, out)
    assert E("root.size===543&&root.dirs===1&&root.files===3")
    check("folder selection, file details, locate, scanner, JSON round trip")
    csv = t / "wiz.csv"
    csv.write_text(
        r"""Generated by WizTree
"File Name","Size","Allocated","Modified","Attributes","Files","Folders"
"C:\","7168",8192,,16,3,1
"C:\Фото\","6144",8192,,16,2,0
"C:\Фото\IMG,1.png",2048,4096,,32,,
"C:\Фото\<img onerror=alert()>.png",4096,4096,,32,,
"C:\readme.txt",1024,4096,,32,,""",
        encoding="utf-8-sig",
    )
    choose(2, csv)
    assert E(
        "root.size===7168&&root.dirs===1&&root.files===3&&!document.querySelector('img')"
    ), E("[root.name,root.size,root.dirs,root.files]")
    csv.write_text(
        "Имя файла;Размер;Атрибуты\nD:\\Музыка\\Песня.wav;384;32", encoding="utf-16"
    )
    choose(2, csv)
    assert E("root.size===384&&root.items[0].name==='Музыка'")
    C("#status")
    assert p.locator(".choice").count()==4 and E("typeof example==='undefined'")
    assert not external, external
    check("WizTree CSV samples, Russian UTF-16, offline and no demo option")
    fallback = b.new_page()
    fallback.evaluate("HTMLCanvasElement.prototype.getContext = () => null")
    fallback.set_content(html.read_text(encoding="utf-8"))
    fallback.evaluate((base/'tests/fixtures/disks.js').read_text())
    fallback.wait_for_function("mode===2")
    fallback.keyboard.press("2")
    fallback.keyboard.press("1")
    assert fallback.evaluate("mode===1 && !!document.querySelector('.tile')")
    check("list and treemap remain available without WebGL 2")
    b.close()
