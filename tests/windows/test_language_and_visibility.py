"""Desktop i18n and hide/show protocol using the UI resource from ORBIT.exe."""
import os, re, tempfile
from pathlib import Path
from playwright.sync_api import sync_playwright
base = Path(__file__).resolve().parents[2] / "windows"
release=base/'target/x86_64-pc-windows-gnu/release'
exe=(release/'ORBIT.exe').read_bytes()
native=next(v for p in (release/'build').glob('orbit-desktop-*/out/app.html') if (v:=p.read_bytes()) in exe)
native=native.replace(b'<head>',b'<head><meta name="orbit-native" content="1">',1)
url='https://orbit.invalid/index.html'
web=base.parent/'out/index.html'
if not web.exists():web=base.parent/'Orbit.html'
for app in (native,web.read_bytes()):
 assert 'Демо-диск' not in app.decode() and b'function example()' not in app
 assert b'<meta name="author" content="IELXRD">' in app
with sync_playwright() as pw, tempfile.TemporaryDirectory() as tmp:
 browser=pw.chromium.launch(executable_path=os.environ.get('CHROMIUM','/usr/bin/chromium'),args=['--no-sandbox','--enable-unsafe-swiftshader'])
 for desktop in (True,False):
    p=browser.new_page(viewport={'width':1366,'height':768},reduced_motion="reduce")
    p.set_default_timeout(18000)
    p.route(url,lambda r:r.fulfill(status=200,content_type='text/html; charset=utf-8',body=native if desktop else web.read_bytes()))
    errors=[]
    p.on('pageerror',lambda e: (errors.append(str(e)),print('ERR',e,e.stack[:300])))
    if desktop:p.add_init_script('''
     window.messages=[];window.events={};window.chrome??={};
     window.chrome.webview={postMessage(q){messages.push(q)},releaseBuffer(){},addEventListener(key,fn){events[key]=fn}};
     window.shared=new ArrayBuffer(3276800*4);
     window.send=(data)=>events.message({data});
     window.minimize=(minimized)=>send({type:'windowState',minimized});
     window.frameCount=()=>messages.filter(m=>m.action==='gpuFrame').length;
    ''')
    p.goto(url)
    E,C=p.evaluate,p.click
    p.wait_for_timeout(500)
    def english():
        text=E('document.body.innerText')
        assert not re.search('[а-яё]',text.replace('Русский','').replace('Папка.log',''),re.I),text[:1300]
    assert E("ready && root.waiting && !root.files && typeof example==='undefined'")
    if desktop:
        assert E("messages.some(q=>q.action==='drives') && !dlg.open")
        E('minimize(true);events.sharedbufferreceived({getBuffer:()=>shared})')
        p.wait_for_timeout(400)
        assert E('!frameCount() && hostMinimized && frameHandle===null')
        E('minimize(false)')
        p.wait_for_timeout(350)
        assert E('frameCount()===1&&render.busy()')
        E('minimize(true);send({type:"gpuSkipped"})')
        assert E('!render.busy()&&render.native')
        E('minimize(false);minimize(false)')
        p.wait_for_timeout(350)
        assert E('frameCount()===2 && render.busy()')
        E('minimize(true)')
        p.wait_for_timeout(8800)
        assert E('render.native && frameCount()===2 && hostMinimized')
        E('send({type:"gpuDone",width:128,height:128});minimize(false)')
        p.wait_for_timeout(350)
        assert E('frameCount()===3 && !render.presented')
        E('send({type:"gpuDone",width:128,height:128});minimize(true);playing=true')
        assert E('render.frames===1')
        E('send({id:0,type:"drives",items:[{drive:"C:",serial:42,capacity:80000,free:40000}]})')
        assert E('messages.some(q=>q.action==="volume")')
        E('''()=>{let id=root.scan;send({type:'start',id});send({type:'rows',id,items:[[0,"Code",null,100,0],[1,"Папка.log",500,1000,2000]],files:1});send({type:'totals',id,offset:0,items:[[500,1,1,1000,2000],[500,1,0,1000,2000]]});send({type:'done',id,skipped:0});}''')
        p.wait_for_timeout(400)
        assert E('frameCount()===3 && root.files===1 && frameHandle===null')
        E('minimize(false)')
        p.wait_for_timeout(450)
        assert E('frameCount()===4 && playing')
        E('playing=false;send({type:"gpuDone",width:128,height:128})')
        print('PASS minimized startup, dropped packet, watchdog, no new frames during scan, resume')
        C('#help');C('#settings')
    else:
        assert E("dlg.open && document.querySelectorAll('.choice').length===3")
        C('#sourceSettings')
    assert p.locator('#content .credit').inner_text() == 'ORBIT 2.0.6 · Автор IELXRD'
    p.select_option('#pref-language','en')
    C('#applySettings')
    assert E("document.documentElement.lang==='en' && $('modes').textContent==='GalaxyTreemapExplorerAnalysis' && bytes(1536)==='1.5 KB' && plural(21,['file','files','files'])==='files'")
    if not desktop:
        data=Path(tmp)/'Local';data.mkdir();(data/'Папка.log').write_text('IELXRD')
        p.set_input_files('#files',str(data))
        p.wait_for_function('root.files===1 && !dlg.open')
    assert E("Array.from(descend(root)).some(n=>n.name==='Папка.log') && !root.waiting")
    english()
    for i in [2,3,4,1]:
        C(f'nav button:nth-child({i})')
        english()
    C('#help');english()
    assert p.locator('#content .credit').inner_text() == 'ORBIT 2.0.6 · Author IELXRD'
    C('#settings');english()
    assert E("dlg.textContent.includes('Great Attractor') && dlg.textContent.includes('Author IELXRD')")
    p.select_option('#pref-language','ru');C('#applySettings')
    assert E('language==="ru" && root.files===1 && $("modes").innerText.includes("Галактика")')
    C('#help')
    assert p.locator('#content .credit').inner_text() == 'ORBIT 2.0.6 · Автор IELXRD'
    C('#settings');p.select_option('#pref-language','en');C('#applySettings')
    p.reload();p.wait_for_timeout(450)
    assert E('language==="en" && document.title.includes("Disk map")')
    if desktop:C('#open')
    english()
    assert E("document.querySelectorAll('.choice').length===3")
    assert not errors,errors
    print('PASS', 'Native' if desktop else 'Web', 'EN/RU, language persistence, real paths, all views, no sample drives')
    p.close()
 browser.close()
