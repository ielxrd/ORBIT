// Inputs are the same visible nodes used by the hit tester and label layout.
// The host renders in a dedicated GL context. This canvas only presents bytes.
function scenePacket(buf,cam,quality) {
 const s=dpr*settings.resolution;
 const frames=(atlas.frames.length?atlas.frames:[{...locate(root),node:root}]).slice(0,26);
 const nb=Math.min(solids.length,8192);
 const size=26+7*frames.length+18*nb+nLines+nPoints;
 if(size>buf.length)throw Error(tr("Размер сцены превышен"));
 // Frame flags. A zero value keeps the classic sky and visible attractor.
 const flags=+settings.spiral | (+!settings.attractor<<1) | (+settings.brightSky<<2);
 buf.set([max(1,Math.round(W*s)),max(1,Math.round(H*s)),W,H,cx,cy,cam.focal,clock,quality,flags,
   ...cam.eye,...cam.right,...cam.down,...cam.back,frames.length,nb,nLines,nPoints]);
 let i=26;
 frames.forEach((f,j)=>{
   buf.set([...sub(f.at,cam.origin),f.scale,j===0?0:.48+.37*(j-1),+(f.node===root&&atlas.active),diskColor(f.node)],i);i+=7;
 });
 for(let j=0;j<nb;j++){
   const p=solids[j];
   buf.set([p.px,p.py,p.r,p.depth,p.worldRadius,...p.C,p.kind,...p.tone,p.seed,p.alpha,...p.light,0],i);
   i+=18;
 }
 buf.set(lineData.subarray(0,nLines),i);
 buf.set(pointData.subarray(0,nPoints),i+nLines);
 return size;
}
function nativeRenderer(){
 const host=window.chrome.webview;
 const output=document.createElement('canvas');
 output.id='nativeScene';output.setAttribute('aria-hidden','true');
 output.style.cssText='pointer-events:none;transform:scaleY(-1);visibility:hidden';
 surface.before(output);
 const display=output.getContext('2d',{alpha:false});
 let buffer,commands,pixels,pending=false,closed=false,dirty=false,quality=1,avg=.017,samples=0;
 let timer;
 function watch(){
   clearTimeout(timer);
   if(closed || graphicsHidden())return;
   if(pending || !commands || (!mode && !submit.presented)){
     timer=setTimeout(()=>{
       if(closed || graphicsHidden())return;
       if(pending)fallback(tr("Таймаут кадра"));
       else if(!commands||(!mode&&!submit.presented))fallback(tr("Таймаут OpenGL"));
     },8500);
   }
 }
 submit.visibility=()=>{avg=.017;samples=0;watch()};
 watch();
 function fallback(reason){
  if(closed)return;
  closed=true;clearTimeout(timer);
  nativeRenderer.failure=String(reason).slice(0,200);
  console.warn('ORBIT OpenGL',reason);
  hostRequest('gpuStop',0);
  output.remove();
  try{if(buffer&&host.releaseBuffer)host.releaseBuffer(buffer)}catch{}
  try{
   render=makeRenderer();frame.key=null;
   toast(tr("Нативная графика недоступна. Включён WebGL 2."));
  }catch(e){
   render=null;ready=false;setMode(2);toast(tr("Графика недоступна. Работают Проводник и мозаика."));
  }
 }
 function submit(camera,moving,dt){
  if(graphicsHidden()||!commands||pending){dirty=true;return}
  if(playing&&dt>0&&document.hasFocus()){
   avg=avg*.93+dt*.07;
   if(++samples>=48){
    quality=clamp(quality*(avg>1.86/settings.fps ? .86 : avg<1.08/settings.fps ? 1.09 : 1),.59,1);
    samples=0;
   }
  }
  try{
   const count=scenePacket(commands,camera,quality);
   pending=true;dirty=false;
   watch();
   hostRequest('gpuFrame',0,{count});
  }catch(e){fallback(e)}
 }
 submit.native=true;
 submit.busy=()=>pending;
 submit.cpu=false;
 submit.receive=(p)=>{
  if(closed)return;
  if(p.type==='gpuError'){fallback(p.text);return}
  if(!pending)return;
  clearTimeout(timer);pending=false;
  if(p.type==='gpuSkipped'||graphicsHidden()){
   frame.key=null;
   return;
  }
  try{
   if(!pixels||output.width!==p.width||output.height!==p.height){
    output.width=p.width;output.height=p.height;
    pixels=new ImageData(new Uint8ClampedArray(buffer,0,p.width*p.height*4),p.width,p.height);
   }
   display.putImageData(pixels,0,0);
   output.style.visibility='visible';submit.presented=true;
   submit.frames=(submit.frames||0)+1;
   if(dirty)frame.key=null;
  }catch(e){fallback(e)}
 };
 host.addEventListener('sharedbufferreceived',e=>{
   if(closed||buffer)return;
   try{
    buffer=e.getBuffer();commands=new Float32Array(buffer);
    // Preserve the startup watchdog until we have submitted a frame.
    frame.key=null;
   }catch(error){fallback(error)}
 });
 hostRequest('gpuStart',0);
 return submit;
}
