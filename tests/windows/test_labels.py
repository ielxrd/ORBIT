"""Desktop HUD regressions against the actual Windows web resource. No real file operations."""
import os
from pathlib import Path
from playwright.sync_api import sync_playwright
base = Path(__file__).resolve().parents[2] / "windows"
release=base/'target/x86_64-pc-windows-gnu/release'
exe=(release/'ORBIT.exe').read_bytes()
app=next(v for p in (release/'build').glob('orbit-desktop-*/out/app.html') if (v:=p.read_bytes()) in exe)
url='https://orbit.invalid/index.html'
with sync_playwright() as pw:
 b=pw.chromium.launch(executable_path=os.environ.get('CHROMIUM','/usr/bin/chromium'),args=['--no-sandbox','--enable-unsafe-swiftshader'])
 p=b.new_page(viewport={'width':1366,'height':768},reduced_motion="reduce")
 errors=[]
 p.on('pageerror',lambda e: (errors.append(str(e)),print('ERR',e,e.stack[:420])))
 p.set_default_timeout(12000)
 p.add_init_script('''
 window.chrome??={};
 window.chrome.webview={postMessage(q){},addEventListener(key,fn){window.receive=fn}};
 window.loadDisks=(letter="D:")=>{
 const send=(type,id,more={})=>receive({data:{type,id,...more}});
 send('drives',0,{items:[{drive:'C:',serial:10,capacity:80000,free:40000},{drive:letter,serial:11,capacity:40000,free:15000}]});
 for(const tree of mounted.values()){
 const id=tree.scan;
 send('start',id);
 send('rows',id,{items:[[0,"Data",null,100,0],[1,"test.exe",500,1000,2000],[1,"A.png",200,3000,4000]],files:2});
 send('totals',id,{offset:0,items:[[700,2,1,3000,4000],[700,2,0,3000,4000]]});
 send('done',id,{skipped:0});
 }
 window.burst=()=>{for(let i=0;i<32;i++)send('delta',root.scan,{items:[['Data/tmp',750+i,5000,6000]]})};
 };
 ''')
 p.route(url,lambda r:r.fulfill(status=200,content_type='text/html; charset=utf-8',body=app))
 p.goto(url)
 E=p.evaluate
 E('loadDisks()')
 p.wait_for_timeout(800)
 assert E('''()=>{const c=clusters[0],x=c.el.style.transform;
 burst();return c.el.isConnected&&clusters[0]===c&&c.el.style.transform===x&&c.el.lastChild.textContent===bytes(1481)&&getComputedStyle(c.el).animationName==='none'}''')
 E('showAtlas();atlas.p=1;atlas.direction=0;frame.key=null')
 p.wait_for_timeout(650)
 assert E('''()=>{const b=atlas.labels[0],l=b.style.left;burst();return b===atlas.labels[0]&&l&&l===b.style.left&&!b.hidden}''')
 print('PASS stable folder and disk labels under 64 delta updates')
 E("preferences()")
 assert E("dlg.querySelectorAll('fieldset').length===2 && diskColor(root)!==diskColor(mounted.get('D:'))")
 for i in range(4):
  p.click(f'input[name=hue0][value="{i}"]')
  assert E(f"dlg.querySelector('output').textContent===spectraNames[{i}]")
 p.click('input[name=hue1][value="2"]')
 if os.getenv('ORBIT_TEST_OUT'):p.screenshot(path=Path(os.environ['ORBIT_TEST_OUT'])/'ORBIT-2.0.4-Settings.png')
 p.select_option('#pref-spiral','true')
 assert E("dlg.querySelector('.palette').hidden")
 p.select_option('#pref-spiral','false')
 p.click('#applySettings')
 assert E("diskColor(root)===3&&diskColor(mounted.get('D:'))===2")
 p.reload()
 E("loadDisks('G:')")
 p.wait_for_timeout(700)
 assert E("diskColor(root)===3 && diskColor(mounted.get('G:'))===2 && render.gl.getError()===0")
 assert not errors,errors
 print('PASS four choices, settings, reload, drive letter reassignment, WebGL')
 b.close()
