"""Desktop clean mode and sky settings. Real WebGL2 and keyboard/pointer events."""
import os
from pathlib import Path
from playwright.sync_api import sync_playwright
base = Path(__file__).resolve().parents[2]
url='https://orbit.invalid/index.html'
html=base/'out/index.html'
if not html.exists(): html=base/'Orbit.html'
with sync_playwright() as pw:
    browser=pw.chromium.launch(executable_path=os.environ.get('CHROMIUM','/usr/bin/chromium'),args=['--no-sandbox','--enable-unsafe-swiftshader'])
    p=browser.new_page(viewport={'width':1280,'height':768},reduced_motion="reduce")
    p.set_default_timeout(16000)
    p.route(url,lambda r:r.fulfill(status=200,content_type='text/html; charset=utf-8',body=html.read_bytes()))
    errors=[]
    p.on('pageerror',lambda e: errors.append(str(e)))
    p.goto(url)
    E=p.evaluate
    C=p.click
    K=p.keyboard.press
    wait=p.wait_for_function
    wait('ready && black')
    E((base/"tests/fixtures/disks.js").read_text())
    assert E("""()=>{
      const left={px:100,py:200,r:25,depth:3}, right={...left,px:200};
      const star=(x,z,L)=>{const p={px:x,py:200,depth:z};bendStar(p,L);return p.px};
      const both=[left,right];
      return star(150,10,both)===150 && star(150,10,[left])>150 &&
             star(150,10,[right])<150 && star(150,2,[left])===150 &&
             star(360,10,both)===360 && star(155,10,both)===star(155,10,[right,left]);
    }""")
    assert E("settings.attractor && !settings.brightSky && !playing")
    C('#help')
    C('#settings')
    p.select_option('#pref-brightSky','true')
    p.uncheck('#pref-attractor')
    C('#applySettings')
    p.reload()
    wait('ready && black')
    E((base/"tests/fixtures/disks.js").read_text())
    assert E("!settings.attractor && settings.brightSky && render.gl.getError()===0")
    C('#help')
    C('#settings')
    p.check('#pref-attractor')
    C('#applySettings')
    p.wait_for_timeout(500)
    assert E("""()=>{
      const left={px:100,py:200,r:25,depth:3}, right={...left,px:200};
      const star=(x,z,L)=>{const p={px:x,py:200,depth:z};bendStar(p,L);return p.px};
      const both=[left,right];
      return star(150,10,both)===150 && star(150,10,[left])>150 &&
             star(150,10,[right])<150 && star(150,2,[left])===150 &&
             star(360,10,both)===360 && star(155,10,both)===star(155,10,[right,left]);
    }""")
    assert E("settings.attractor && settings.brightSky && render.gl.getError()===0")
    C('#names')
    C('#hud')
    K('h')
    assert E('!uiHidden && !labels')
    K('h')
    E("toast('test')")
    assert E("cleanView && !document.fullscreenElement && ['app','marks','hint','toast','exit'].every(k=>getComputedStyle($(k)).display==='none')")
    p.mouse.move(600,340)
    p.mouse.down()
    p.mouse.move(712,390,steps=2)
    p.mouse.up()
    p.mouse.wheel(0,-95)
    wait("angle>.2 && tilt>.1 && goal>1")
    assert E("!dlg.open && $('hint').hidden && cleanView")
    K('Escape')
    assert E("!uiHidden && !cleanView && !labels && !document.fullscreenElement")
    C('#hud')
    p.mouse.dblclick(400,200)
    assert E("!cleanView && !uiHidden && !transition && !dlg.open")
    C('#full')
    wait('fullView && document.fullscreenElement && uiHidden')
    K('h')
    assert E("cleanView && $('exit').hidden")
    K('h')
    assert E("!cleanView && !$('exit').hidden")
    C('#exit')
    wait('!uiHidden && !document.fullscreenElement')
    K('h')
    K('2')
    wait("mode===1 && !$('app').hidden && !uiHidden")
    K('1')
    wait("!mode && ready && !cleanView")
    assert E("render.gl.getError()===0 && !$('tools').hidden && !labels")
    assert not errors,errors
    print('PASS saved sky and attractor, HUD button and keyboard, camera, mouse restore, Esc, fullscreen and flat view')
    browser.close()
