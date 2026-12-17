"""Desktop ORBIT 2. UI actions run only on a temporary browser demo."""

import json, tempfile, os
from pathlib import Path
from playwright.sync_api import sync_playwright

base = Path(__file__).resolve().parents[2]
html = (
    base / "out/index.html"
    if (base / "out/index.html").exists()
    else base / "Orbit.html"
).read_text(encoding="utf-8")
with tempfile.TemporaryDirectory() as tmp, sync_playwright() as pw:
    b = pw.chromium.launch(
        executable_path=os.environ.get("CHROMIUM", "/usr/bin/chromium"),
        args=["--no-sandbox", "--enable-unsafe-swiftshader"],
    )
    p = b.new_page(viewport={"width": 1366, "height": 768})
    p.set_default_timeout(12000)
    errors = []
    p.on("pageerror", lambda e: (errors.append(str(e)), print("ERR", e, e.stack[:550])))
    p.set_content(html)
    p.evaluate((base/'tests/fixtures/disks.js').read_text())
    C = p.click
    D = p.dblclick
    E = p.evaluate
    K = p.keyboard.press
    W = p.wait_for_function
    W("ready && black")
    C("#play")
    C("#allDisks")
    E("atlas.p=.99;frame.key=null")
    W("atlas.active && atlas.p===1 && atlas.projected.length===2")
    assert E("atlas.projected.every(x=>x.r>15) && render.gl.getError()===0")
    C(".systemLabel:nth-child(2)")
    E("atlas.p=.01;frame.key=null")
    W('!atlas.active && here.name==="Диск D:"')
    print("PASS dual lens, second disk")
    C("nav button:nth-child(3)")
    C("#side .quick")
    assert E('here.name==="Диск C:"')
    D(".fileRow:nth-child(1)")
    assert E('here.name==="Видео"')
    C("#pinPath")
    C("#newTab")
    C("#upNav")
    C("#backNav")
    C("#nextNav")
    assert E("tabs.length===2 && here===root")
    C(".tabName")
    assert E('here.name==="Видео"&&favorites.has(here)')
    C(".closeTab")
    assert E("here===root")
    C("#editPath")
    p.fill("#pathInput", "Диск C:/Загрузки")
    K("Enter")
    assert E('here.name==="Загрузки"')
    C("#mkdir")
    p.fill("#newName", "Тест")
    C("#acceptName")
    assert E('here.items.some(n=>n.name==="Тест")')
    p.locator(".fileRow").filter(has_text="Тест").click()
    K("F2")
    p.fill("#newName", "Проверка")
    C("#acceptName")
    assert E('here.items.some(n=>n.name==="Проверка")')
    C(".fileRow")
    K("Control+c")
    p.locator(".fileRow").filter(has_text="Проверка").dblclick()
    K("Control+v")
    C("#confirmChange")
    assert E("here.items.length===1")
    C(".fileRow")
    K("Delete")
    C("#cancelChange")
    assert E("here.items.length===1")
    K("Delete")
    C("#confirmChange")
    assert E("here.items.length===0")
    print("PASS tabs, pins, location, mkdir, rename, copy, delete + cancel")
    K("Control+l")
    p.fill("#pathInput", "Диск C:")
    K("Enter")
    C("nav button:nth-child(2)")
    C('.tile[data-tile="0"]', position={"x": 18, "y": 14})
    C('.tile[data-tile="1"]', position={"x": 18, "y": 14}, modifiers=["Control"])
    assert E('selected.size===2 && !$("discard").hidden')
    C("#pickedActions")
    assert p.locator(".menu button").count() > 4
    K("Escape")
    K("Escape")
    D('.tile[data-tile="0"]', position={"x": 18, "y": 14})
    assert E('here.name==="Видео"')
    C("nav button:nth-child(4)")
    assert E(
        'here.name==="Видео"&&visibleItems.length>0&&visibleItems.every(v=>v.time<Date.now()-180*86400000)'
    )
    p.select_option("#age", "365")
    assert E("visibleItems.every(v=>v.time<Date.now()-365*86400000)")
    C("#upNav")
    for key in ["large", "dirs", "cache", "setup", "dups", "changes"]:
        C("[data-filter=" + key + "]")
        assert E("auditFilter") == key
    print("PASS mosaic selection + actions, shared folder, all analysis filters")
    data = Path(tmp) / "Sample"
    data.mkdir()
    for n, v in [("a.txt", b"abcd"), ("b.txt", b"abcd"), ("c.txt", b"1111")]:
        (data / n).write_bytes(v)
    p.set_input_files("#files", str(data))
    W('root.name==="Sample"')
    p.select_option("#threshold", "0")
    C("[data-filter=dups]")
    assert E("visibleItems.length===3&&!!visibleItems[0].blob")
    E(
        "selected.add(here.items.find(n=>n.name==='a.txt'));selected.add(here.items.find(n=>n.name==='b.txt'));updateSelection()"
    )
    C("#verify")
    W(
        '!!document.querySelector("dialog h2") && document.querySelector("dialog h2").textContent==="Содержимое совпадает"'
    )
    C("#dismiss")
    D(".fileRow")
    W("!!document.querySelector('.preview pre')")
    C("#dismiss")
    C("[data-filter=changes]")
    snap = Path(tmp) / "old.json"
    snap.write_text(
        json.dumps(
            {
                "orbit": 1,
                "name": "Sample",
                "rows": [["a.txt", 2], ["b.txt", 4], ["gone.txt", 1]],
            }
        )
    )
    p.set_input_files("#compareFile", snap)
    W("visibleItems.length===2 && analyzeTree().delta===5 && analyzeTree().deleted===1")
    assert E('!writable(root)&&$("discard").hidden')
    print(
        "PASS real file byte comparison, preview, baseline changes, browser is read only"
    )
    assert not errors, errors
    b.close()
