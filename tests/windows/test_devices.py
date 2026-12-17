"""WebView2 integration test with simulated OS device events. No shell actions."""
from pathlib import Path
from playwright.sync_api import sync_playwright
import os
base = Path(__file__).resolve().parents[2] / "windows"
exe=(base/'target/x86_64-pc-windows-gnu/release/ORBIT.exe').read_bytes()
app=next(v for p in (base/'target/x86_64-pc-windows-gnu/release/build').glob('orbit-desktop-*/out/app.html') if (v:=p.read_bytes()) in exe)
with sync_playwright() as pw:
 b=pw.chromium.launch(executable_path=os.environ.get('CHROMIUM','/usr/bin/chromium'),args=['--no-sandbox','--enable-unsafe-swiftshader'])
 p=b.new_page(viewport={'width':1366,'height':768})
 p.set_default_timeout(12000)
 errors=[]
 p.on('pageerror',lambda e: (errors.append(str(e)),print('ERR',e,e.stack[:420])))
 p.add_init_script('''window.messages=[];window.chrome ??= {};window.chrome.webview={postMessage(q){messages.push(q)},addEventListener(_,fn){window.receive=fn}}''')
 url='https://orbit.invalid/index.html'
 p.route(url,lambda r:r.fulfill(status=200,content_type='text/html; charset=utf-8',body=app))
 p.goto(url)
 E=p.evaluate
 p.click('#play')
 assert E('root.waiting&&!root.demo')
 E('''() => {
 window.vols=[{drive:"C:",serial:10,capacity:80000,free:40000},{drive:"D:",serial:11,capacity:40000,free:15000},{drive:"E:",serial:12,capacity:1000,free:500,removable:true}];
 window.send=(type,id,more={})=>receive({data:{type,id,...more}});
 window.mount=n=>send("drives",0,{items:vols.slice(0,n)});
 window.indexDrive=(drive,cached=false)=>{
 const id=mounted.get(drive).scan;
 send("start",id,{cached});
 send("rows",id,{cached,items:[[0,"Data",null,100,0],[1,"test.exe",500,1000,2000],[1,"A.png",200,3000,4000]],files:2});
 send("totals",id,{cached,offset:0,items:[[700,2,1,3000,4000],[700,2,0,3000,4000]]});
 send("done",id,{cached,skipped:0});
 };
 mount(2);indexDrive("C:",true);
 }''')
 assert E('root.name==="C:"&&root.cached&&!writable(root)&&root.size===700')
 E('indexDrive("C:");indexDrive("D:");mount(3);window.stale=mounted.get("E:").scan')
 p.wait_for_timeout(650)
 assert E('atlas.frames.length===3&&atlas.frames[2].scale<atlas.frames[1].scale&&writable(root)&&messages.filter(x=>x.action==="volume").length===3')
 E('mount(2);vols[2].serial=99;mount(3);send("error",stale,{text:"OLD"});indexDrive("E:")')
 assert E('mounted.get("E:").serial===99&&mounted.get("E:").scan!==stale&&!mounted.get("E:").failed')
 E('setMode(2);switchTo(root.items[0]);selectOnly(here.items[0]);send("delta",root.scan,{items:[["Data/tmp",750,5000,6000]]})')
 assert E('root.size===1450&&root.files===3&&here.size===1450&&selected.size===1&&[...selected][0].name==="test.exe"')
 E('send("delta",root.scan,{items:[["Data/tmp"],["Data/test.exe",400,1600,2000]]})')
 assert E('root.size===600 && selected.size===0 && here.files===2')
 E('switchTo(mounted.get("E:"));mount(2)')
 assert E('!root.detached&&root.name==="C:"&&mounted.size===2&&tabs.every(t=>!originOf(t.stack[t.i]).detached)')
 E('setMode(0);showAtlas();atlas.p=1;frame.key=null')
 p.wait_for_timeout(700)
 assert E('atlas.frames.length===2&&atlas.projected.length===2&&render.gl.getError()===0')
 E('mount(0)')
 assert E('root.waiting && !mounted.size')
 E('settings.autoUSB=false;mount(3)')
 assert E('mounted.get("E:").pending&&!mounted.get("E:").scan')
 E('visitVolume(mounted.get("E:"))')
 assert E('mounted.get("E:").scan>0')
 assert not errors,errors
 print('PASS native auto scan, cache guard, hotplug, replacement, incremental totals, focus, unplug and manual USB')
 b.close()
