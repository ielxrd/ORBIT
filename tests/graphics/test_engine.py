"""EGL integration of the compiled Rust renderer with the Windows build's HUD.
The WebView message transport is simulated, shaders and RGBA pixels are real.
Run on Linux after both the GNU Windows release and release example render.
"""
from pathlib import Path
import base64, os, subprocess, tempfile
from playwright.sync_api import sync_playwright
base = Path(__file__).resolve().parents[2] / "windows"
release=base/'target/x86_64-pc-windows-gnu/release'
exe=(release/'ORBIT.exe').read_bytes()
app=next(v for p in (release/'build').glob('orbit-desktop-*/out/app.html') if (v:=p.read_bytes()) in exe)
app=app.replace(b'<head>',b'<head><meta name="orbit-native" content="1">',1)
url='https://orbit.invalid/index.html'
with tempfile.TemporaryDirectory() as work, sync_playwright() as pw:
 out=Path(os.environ.get('ORBIT_TEST_OUT',work))
 b=pw.chromium.launch(executable_path=os.environ.get('CHROMIUM','/usr/bin/chromium'),args=['--no-sandbox','--enable-unsafe-swiftshader'])
 p=b.new_page(viewport={'width':1440,'height':840})
 errors=[]
 p.on('pageerror',lambda e: (errors.append(str(e)),print('ERR',e,e.stack[:420])))
 p.set_default_timeout(12000)
 p.add_init_script('''
 window.messages=[];window.events={};window.chrome??={};
 window.chrome.webview={postMessage(q){messages.push(q)},releaseBuffer(){},addEventListener(key,fn){events[key]=fn}};
 window.shared=new ArrayBuffer(3276800*4);
 window.glUsed=0;
 const get=HTMLCanvasElement.prototype.getContext;
 HTMLCanvasElement.prototype.getContext=function(t,...a){if(t.includes('webgl'))glUsed++;return get.call(this,t,...a)};
 ''')
 p.route(url,lambda r:r.fulfill(status=200,content_type='text/html; charset=utf-8',body=app))
 p.goto(url)
 E=p.evaluate
 p.wait_for_timeout(200)
 assert E("messages.some(q=>q.action==='gpuStart')&&glUsed===0&&render.native")
 E((base.parent/'tests/fixtures/disks.js').read_text())
 E("""()=>{
 playing=false;clock=0;advanceDrift(-driftTime);syncPlay();
 window.sendGPU=(data)=>events.message({data});
 events.sharedbufferreceived({getBuffer:()=>shared});
 const pass=document.createElement('input');pass.type='file';pass.id='transport';pass.hidden=true;document.body.append(pass)
 }""")
 def exchange(name):
  for _ in range(60):
   count=E("messages.find(q=>q.action==='gpuFrame')?.count")
   if count:break
   p.wait_for_timeout(50)
  assert count,(name,E("messages"))
  assert E("messages.filter(q=>q.action==='gpuFrame').length") == 1
  data=E('''n=>{let b=new Uint8Array(shared,0,n*4);let r='';for(let i=0;i<b.length;i+=32768)r+=String.fromCharCode(...b.subarray(i,i+32768));messages.length=0;return btoa(r)}''',count)
  f=Path(work)/name
  f.write_bytes(base64.b64decode(data))
  w,h=E('Array.from(new Float32Array(shared,0,2))')
  subprocess.run([base/'target/release/examples/render',f],check=True)
  result=Path(str(f)+'.rgba')
  assert result.stat().st_size==w*h*4
  p.set_input_files('#transport',result)
  E("""async ([width,height])=>{
   const bytes=new Uint8Array(shared);
   bytes.set(new Uint8Array(await document.getElementById('transport').files[0].arrayBuffer()));
   sendGPU({type:'gpuDone',width,height});
  }""",[w,h])
  assert E('render.native&&glUsed===0&&document.getElementById("nativeScene").style.visibility==="visible"')
  p.screenshot(path=out/(name+'.png'))
  return result.read_bytes()
 first=exchange('ORBIT-2.0.6')
 assert E("getComputedStyle(document.getElementById('nativeScene')).pointerEvents==='none'")
 assert E('document.elementFromPoint(511,169)===surface')
 p.mouse.click(511,169)
 assert E("here===root&&!transition&&!dlg.open")
 E("""()=>{
  const pose0=root.items.map(n=>spec(n).at.slice());
  advanceDrift(6);
  window.delta=root.items.map((n,i)=>length3(sub(spec(n).at,pose0[i])));
  advanceDrift(18);
  if(!root.items.every((n,i)=>length3(sub(spec(n).at,pose0[i]))<1e-10))throw Error('drift seam');
  advanceDrift(10);clock=10;frame.key=null;
 }""")
 assert E("delta.every(x=>x>0&&x<.04)")
 second=exchange('ORBIT-2.0.6-Motion')
 assert first!=second
 E("document.getElementById('allDisks').click();atlas.p=1;atlas.direction=0;frame.key=null")
 exchange('ORBIT-2.0.6-Double')
 p.click('#galaxyType')
 exchange('ORBIT-2.0.6-Spirals')
 assert E("render.frames===4 && !playing")
 p.wait_for_timeout(175)
 assert E("!render.busy() && driftTime===10")
 E("preferences()")
 assert E("dlg.textContent.includes('OpenGL (Rust) · кадров 4')")
 p.select_option('#pref-spiral','false')
 p.click('input[name=hue0][value="2"]')
 p.click('input[name=hue1][value="3"]')
 p.click('#applySettings')
 exchange('ORBIT-2.0.6-Crimson')
 assert E("diskColor(root)===2 && diskColor(atlas.systems.find(d=>d!==root))===3")
 # Retain the same pose to compare the two sky options on Rust.
 E("preferences()")
 p.click('input[name=hue0][value="0"]')
 p.click('input[name=hue1][value="1"]')
 p.select_option('#pref-brightSky','true')
 p.click('#applySettings')
 bright=exchange('ORBIT-2.0.6-Bright')
 p.click('#hud')
 assert E("cleanView && uiHidden && !document.fullscreenElement && $('marks').hidden && $('exit').hidden")
 clean=exchange('ORBIT-2.0.6-Clean')
 p.keyboard.press('h')
 assert E("!uiHidden && !cleanView && !$('marks').hidden")
 restored=exchange('ORBIT-2.0.6-Restored')
 assert bright==restored
 E("preferences()")
 p.uncheck('#pref-attractor')
 p.click('#applySettings')
 off=exchange('ORBIT-2.0.6-Off')
 assert off!=bright and E('!settings.attractor&&settings.brightSky')
 E("preferences()")
 p.check('#pref-attractor')
 p.select_option('#pref-brightSky','false')
 p.click('#applySettings')
 normal=exchange('ORBIT-2.0.6-Classic')
 assert normal!=bright
 print('PASS native HUD, restoration, both skies, toggling attractor on pause')
 E('setMode(1)')
 assert E("getComputedStyle(document.getElementById('nativeScene')).display==='none'")
 E("setMode(0);sendGPU({type:'gpuError',text:'simulated driver error'})")
 assert E("ready && render.gl && glUsed===1 && !document.getElementById('nativeScene')")
 E("preferences()")
 assert E("dlg.textContent.includes('simulated driver error')")
 p.set_viewport_size({'width':2560,'height':1030})
 p.reload()
 p.wait_for_timeout(310)
 assert E("root.waiting&&!render.presented&&messages.filter(m=>m.action==='drives').length===1")
 E("""()=>{
   playing=false;clock=0;advanceDrift(-driftTime);syncPlay();settings.spiral=true;
   window.sendGPU=(data)=>events.message({data});
   sendGPU({type:'drives',id:0,items:['C:','D:'].map((drive,i)=>({drive,serial:4+i,free:2e10,capacity:1e12}))});
   const pass=document.createElement('input');pass.type='file';pass.id='transport';pass.hidden=true;document.body.append(pass);
   events.sharedbufferreceived({getBuffer:()=>shared});
 }""")
 assert E("messages.filter(q=>q.action==='volume').length===2")
 exchange("unindexed")
 assert E("root.name==='C:' && !strands.length")
 E("""()=>{
   for (let disk of mounted.values()) {
    const id=disk.scan;
    const names=disk.name==='C:'?['Приложения','Видео','Репозитории','Проекты','Музыка','Снимки','Документы']:['Архив','Игры','Библиотека','Загрузки'];
    const items=[], totals=[[0,0,names.length,0,0]];
    names.forEach((name,i)=>{
     items.push([0,name,null,0,0]);
     const count=82-i*9, bytes=1000000000;
     for(let j=0;j<count;j++)items.push([i+1,'item-'+j+'.bin',bytes,0,0]);
     totals.push([bytes*count,count,0,0,0]);
     totals[0][0]+=bytes*count;totals[0][1]+=count;
    });
    sendGPU({id,type:'start'});sendGPU({id,type:'rows',files:totals[0][1],items});
    sendGPU({id,type:'totals',offset:0,items:totals});sendGPU({id,type:'done',skipped:0});
   }
 }""")
 exchange('ORBIT-2.0.6-Wide')
 assert E("strands.length>3000 && nLines>300 && atlas.frames.length===2 && root.files>300")
 p.keyboard.press('Space')
 p.wait_for_timeout(200)
 assert E("driftTime>0 && render.busy()")
 print("PASS 24s drift loop, pause/resume, driver diagnostics, cold scan, 2560px dual drive")
 assert not errors,errors
 print('PASS native output, picking, animation, both styles, flat view, WebGL recovery')
 b.close()
