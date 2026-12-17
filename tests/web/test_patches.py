"""Focused 2.0.1 regression checks. Software WebGL works in headless Chromium."""
from pathlib import Path
import os
from playwright.sync_api import sync_playwright
base = Path(__file__).resolve().parents[2]
with sync_playwright() as pw:
 b=pw.chromium.launch(executable_path=os.environ.get("CHROMIUM","/usr/bin/chromium"),args=['--no-sandbox','--enable-unsafe-swiftshader'])
 p=b.new_page(viewport={"width":1280,"height":740},timezone_id='America/New_York')
 p.set_default_timeout(12000)
 E=p.evaluate
 errors=[]
 p.on('pageerror',lambda e:(errors.append(str(e)),print(e,e.stack[:400])))
 p.set_content((base/'out/index.html').read_text())
 p.evaluate((base/'tests/fixtures/disks.js').read_text())
 p.wait_for_function('ready && black')
 p.click('#play')
 E('clock=0;setPose(standard(root));frame.key=null')
 p.wait_for_timeout(500)
 check=E('''() => {
 // Force a planet centred on a black hole. A foreground planet must be
 // visible and an equally sized background planet must not alter any pixels.
 const gl=render.gl, blank=solids,original=[nLines,nPoints];
 solids=[];nPoints=nLines=0;
 const read=()=>{render(cam,false,0);const v=new Uint8Array(24*24*4);
 gl.readPixels(Math.round(X*gl.drawingBufferWidth/W)-12,Math.round((H-Y)*gl.drawingBufferHeight/H)-12,24,24,gl.RGBA,gl.UNSIGNED_BYTE,v);return v};
 const reference=read();
 function place(depth){
 const r=depth*.022;solids=[{kind:1,depth,C:mul(cam.back,-depth/r),worldRadius:r,r:r*cam.focal/depth,px:X,py:Y,seed:.3,tone:[1,.8,.2],light:cam.back,alpha:1}];
 return read()
 }
 const far=place(5),near=place(2);
 solids=blank;[nLines,nPoints]=original;frame.key=null;
 return [Math.max(...reference.map((n,i)=>Math.abs(n-far[i]))),Math.max(...reference.map((n,i)=>Math.abs(n-near[i]))),gl.getError(),Array.from(reference.slice(0,8)),Array.from(far.slice(0,8)),Array.from(near.slice(0,8)),gl.getParameter(gl.DEPTH_BITS)]
 }''')
 print(check,flush=True)
 assert check[0]==0 and check[1]>50 and check[2]==0
 print('PASS foreground and obscured planet pixel readback')
 p.click('#allDisks');E('atlas.p=1;frame.key=null');p.wait_for_timeout(550)
 p.click('#galaxyType');p.wait_for_timeout(500)
 assert E('settings.spiral&&atlas.frames.length===2&&render.gl.getError()===0')
 p.click('#galaxyType');p.click('.systemLabel:nth-child(2)');E('atlas.p=.01;frame.key=null')
 p.wait_for_function('!atlas.active')
 assert E('atlas.frames.length===2&&atlas.projected.every(p=>p&&p.r>12)&&nLines>0')
 E('fly(root.items[0]);transition.elapsed=transition.seconds;frame.key=null')
 p.wait_for_function('!transition')
 assert E('atlas.frames.length===2&&frameCache.has(root)&&render.gl.getError()===0')
 p.click('#help');p.click('#settings');p.select_option('#pref-fps','30');p.select_option('#pref-resolution','0.85');p.click('#applySettings')
 assert E('settings.fps===30&&settings.resolution===.85')
 print('PASS persistent systems in both styles, deep flight, graphics controls')
 E('''() => {
 const t=folder("Test");
 const date=n=>{const d=new Date();d.setHours(0,1,0,0);d.setDate(d.getDate()-n);return +d};
 for(const n of [0,89,90,91,92,729,730,731])put(t,"age"+n+".exe",123,date(n));
 put(t,"Photo.PNG",123,0);
 show(finish(t));minMB=0;setMode(3);window.ages=()=>visibleItems.map(n=>parseInt(n.name.slice(3))).sort((a,b)=>a-b);
 }''')
 p.select_option('#age','90')
 assert E('ages()')==[91,92,729,730,731]
 p.select_option('#age','91')
 assert E('ages()')==[92,729,730,731]
 p.select_option('#age','730')
 assert E('ages()')==[731]
 p.select_option('#ageMode','recent')
 assert E('ages()')==[0,89,90,91,92,729,730]
 p.select_option('#ageMode','range')
 E("firstDay=localISO(root.items[2].time);lastDay=localISO(root.items[1].time);drawData()")
 assert E('ages()')==[89,90]
 E("setMode(1)")
 assert E('new Set(q(".tile").map(n=>n.style.getPropertyValue("--c"))).size===2')
 E("setMode(3);auditFilter='dups';drawData()")
 assert E('analyzeTree().possible===123*8')
 print('PASS date thresholds 90, 91, 730, inclusive range, duplicate estimate, executable and image colors')
 assert not errors,errors
 b.close()
