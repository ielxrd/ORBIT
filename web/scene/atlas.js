// Coordinates in the disk overview are illustrative. No volume is modified by
// the orbital animation. The drive letters stay attached to their own centres.
const atlas = {
  active: false,
  linked: false,
  systems: [],
  frames: [],
  p: 0,
  direction: 0,
  projected: [],
  drives: [],
};
function driveMap(items) {
  atlas.drives = items.map((d) => ({
    ...d,
    name: d.drive,
    items: [],
    pending: true,
    size: d.capacity - d.free,
    files: 0,
    dirs: 0,
  }));
  if (root.native && (atlas.linked || atlas.active)) setupSystems();
}
function setupSystems() {
  let list = root.native ? atlas.drives.map((d) => library.get('disk|' + d.drive) || d) : [];
  for (const n of library.values())
    if (!!root.native === !!n.native && !list.includes(n) && !n.detached) list.push(n);
  if (!list.includes(root)) list.unshift(root);
  atlas.systems = list.slice(0, 26);
  if (!atlas.systems.includes(root)) atlas.systems[0] = root;
  frame.key=null;
  if(!atlas.active)return;
  const panel=$('side'), rows=panel.querySelectorAll('.systemRow');
  if(atlas.labels?.length===atlas.systems.length && rows.length===atlas.systems.length &&
      atlas.systems.every((n,i)=>atlas.labels[i].disk===n)){
    const total=bytes(atlas.systems.reduce((sum,n)=>sum+n.size,0),true);
    if(panel.querySelector('h1').innerHTML!==total)panel.querySelector('h1').innerHTML=total;
    atlas.systems.forEach((n,i)=>{
      const el=atlas.labels[i].lastChild, unit=bytes(n.size), text=unit+(n.pending?(" " + tr("· сканировать")):'');
      if(el.textContent!==text)el.textContent=text;
      if(rows[i].lastChild.textContent!==unit)rows[i].lastChild.textContent=unit;
    });
    return;
  }
  const box=$('marks'), old=new Map((atlas.labels||[]).map(el=>[el.key,el]));
  if(clusters.length){box.replaceChildren();clusters=[];labelScope=''}
  atlas.labels=[];
  const s = $('side');
  s.innerHTML =
    ("<div class=\"sec\">" + tr("Карта источников") + "</div><h1>") +
    bytes(
      atlas.systems.reduce((sum, n) => sum + n.size, 0),
      true
    ) +
    '</h1><div class="sub">' +
    tr("Объём по доступным данным") +
    '</div><div class="sep"></div>';
  atlas.systems.forEach((n, i) => {
    const key=catalogKey(n), button=old.get(key)||document.createElement('button');
    if(!old.has(key)){
      button.key=key;button.hidden=true;button.className='systemLabel star';
      button.innerHTML='<span></span><small></small>';
      box.append(button);
    }
    button.disk=n;old.delete(key);
    atlas.labels.push(button);
    const name=clip(n.name,24), size=bytes(n.size)+(n.pending?(" " + tr("· сканировать")):'');
    if(button.firstChild.textContent!==name)button.firstChild.textContent=name;
    if(button.lastChild.textContent!==size)button.lastChild.textContent=size;
    button.onclick=()=>focusSystem(n);
    const el = document.createElement('button');
    el.className = 'quick systemRow';
    el.innerHTML =
      icon('disk') + '<span class="cut">' + esc(n.name) + '</span><small>' + bytes(n.size) + '</small>';
    el.onclick = button.onclick;
    s.append(el);
  });
  s.insertAdjacentHTML(
    'beforeend',
    '<button class="pill" id="returnDisk">' +
      icon('back') +
      (tr("К текущему диску") + "</button><p class=\"tiny\">" + tr("Щёлкните по ядру или названию. Для диска без карты начнётся сканирование.") + "</p>")
  );
  $('returnDisk').onclick = () => focusSystem(root);
  const swap=document.createElement('button');
  swap.className='pill';swap.id='galaxyType';
  const label=()=>swap.textContent=settings.spiral?tr("Чёрные дыры"):tr("Спиральные галактики");
  label();
  swap.onclick=()=>{
    settings.spiral=!settings.spiral;
    try{localStorage.setItem('orbit2.settings',JSON.stringify(settings))}catch{}
    frame.key=null;label();
  };
  s.append(swap);
  for(const el of old.values())el.remove();
  frame.key = null;
}
function showAtlas() {
  if (!ready) return;
  transition = null;
  setPose(standard(root));
  if (here !== root || focusBody) enter(root, true);
  atlas.active = true;
  atlas.linked = true;
  atlas.p = 0;
  atlas.direction = 1;
  setupSystems();
  if (typeof hostRequest === 'function' && root.native) hostRequest('drives', 0);
}
function leaveAtlas(rebuild=true) {
  if (!atlas.active) return;
  atlas.active = false;
  atlas.direction = 0;
  atlas.p=0;
  if(rebuild)populate();
  frame.key = null;
}
function focusSystem(n) {
  if (!n) return;
  if (n.pending&&n.native&&typeof visitVolume==='function'){
    startVolume(n,true);
  }
  if (n.pending) {
    beginScan(n.drive);
    return;
  }
  if(!atlas.active){
    if(n===root)return;
    const dest=n;
    showAtlas();
    atlas.destination=dest;
    return;
  }
  root = n;
  here = n;
  focusBody = null;
  recordLocation();
  pose.node = root;
  angle = tilt = targetX = targetY = 0;
  goal = 1;
  atlas.direction = -1;
  frame.key = null;
}
function disconnectAtlas(){
  leaveAtlas();
  atlas.linked=false;atlas.destination=null;
  atlas.frames=[];atlas.projected=[];atlas.systems=[];
  frame.key=null;
}
function animateAtlas(dt) {
  if(!atlas.active)return;
  atlas.p=clamp(atlas.p+atlas.direction*min(.08,dt)/1.45);
  if(atlas.direction<0 && atlas.p<=0){
    leaveAtlas(false);
    setPose(standard(root));
    enter(root,true);
  } else if(atlas.p===1){
    atlas.direction=0;
    if(atlas.destination){
      const target=atlas.destination;atlas.destination=null;
      if(atlas.systems.includes(target))focusSystem(target);
    }
  }
}
// Express all sources in the same floating origin as the focused directory.
// The overview slider changes the framing, never the number of sources.
function placeSystems(){
  if(!atlas.linked || !atlas.systems.includes(root)){
    atlas.frames=[];atlas.projected=[];return;
  }
  const main=atlas.systems.filter(d=>!d.removable),count=main.length;
  const phase=clock*.031,dist=.765+.19*cos(.102*clock);
  const largest=max(1,...main.map(n=>n.size));
  let satellite=0;
  const locations=atlas.systems.map((n,i)=>{
    if(n.removable){
      if(atlas.systems.length===1)return {at:zero,scale:.49};
      const a=1.61+satellite++*2.4+clock*.048;
      return {at:[cos(a)*1.24,sin(a)*.997,.39*cos(a*1.7)],scale:.235};
    }
    const j=main.indexOf(n),a=phase+(j*TAU)/count+Math.PI+.24;
    const scale=(count===1?.82:count===2?.625:1.55/count)*(.7+.3*pow(n.size/largest,.3));
    const at=count===1?zero:count===2?[cos(a)*dist,sin(a)*dist*.69,.28*sin(a+.7)]:
        [1.08*cos(a),.77*sin(a),.42*sin(2*a+j*.19)];
    return {at,scale};
  });
  const idx=atlas.systems.indexOf(root),anchor=locations[idx],t=smooth(atlas.p);
  const origin=locate(root);
  atlas.frames=locations.map(({at,scale},i)=>{
    const node=atlas.systems[i];
    const delta=sub(at,anchor.at);
    const gap=length3(delta);
    const toward=gap?mul(delta,(1.48+.165*gap)/gap):zero;
    const relative=blend(toward,at,t);
    const size=mix(node===root?1:scale,scale,t);
    return {node,at:add(origin.at,mul(relative,origin.scale)),scale:size*origin.scale};
  });
}
const tidalNoise = (() => {
  let r = rng(195);
  return Array.from({ length: 9300 }, () => [r(), r(), r(), r(), r()]);
})();
function collectAtlas() {
  stars = [];
  solids = [];
  nPoints = nLines = 0;
  const frames = atlas.frames,
    c = frames.length;
  if (!c) return;
  atlas.projected = frames.map((f) => {
    let p = project(f.at);
    if (p) p.r = p.k * f.scale * 0.184;
    return p;
  });
  const activeIndex = frames.findIndex((f) => f.node === root);
  black = atlas.projected[activeIndex];
  X = black?.px || -1000;
  Y = black?.py || -1000;
  S = black ? black.k * frames[activeIndex].scale : 0;
  const fade = atlas.active ? smooth(atlas.p) : .42;
  for(const f of frames)frameCache.set(f.node,f);
  const order=[activeIndex,...frames.map((_,i)=>i).filter(i=>i!==activeIndex)];
  for (const i of order) {
    const f = frames[i];
    frameCache.set(f.node, f);
    if (i === activeIndex) {
      galaxyField();
      ancestry = new Map();
      for(let v=pose.node;v.parent;v=v.parent)ancestry.set(v.parent,v);
      visit(root, f);
    } else if (!f.node.pending) {
      ancestry = new Map();
      const start=stars.length;
      for (const n of f.node.items.slice(0, 12)) visit(n, locate(n), 1);
      stars.length=start;
    }
    if(c===1&&!settings.spiral)continue;
    const u = unit([1, i % 2 ? -0.32 : 0.39, 0.16]),
      v = unit(cross(u, [0, 1, i % 2 ? -0.45 : 0.35]));
    const next = frames[(i + 1) % c],
      count = Math.floor((settings.spiral?27500:19000) / c);
    for (let j = 0; j < min(tidalNoise.length, count); j++) {
      let [a, b, z, h, g] = tidalNoise[(i * 1711 + j) % tidalNoise.length];
      const arm = j % 3;
      let at;
      if (j < count * 0.18 && c > 1) {
        let t = (a + clock * 0.032) % 1;
        const side = unit(cross(sub(next.at, f.at), [0, 0, 1]));
        at = add(
          blend(f.at, next.at, t),
          add(mul(side, sin(t * Math.PI) * (0.165 * cos(t * 4.8 + 0.4) + 0.065 * (b + z - 1))), [
            0,
            0,
            0.2 * sin(t * TAU) + 0.081 * (h - 0.5),
          ])
        );
      } else if(settings.spiral){
        const phase=i===0?0:.48+.37*(i-1);
        const normal=unit([.18+.45*sin(phase*6),1,.51+.65*abs(sin(phase*4))]);
        const x=unit(cross(normal,[0,0,1])),y=cross(normal,x);
        const r=.075+1.24*a**1.19;
        const theta=Math.PI*(j%2)-3.62*Math.log(.105+r)+clock*.0275-phase*6+.67*(b+z-1);
        const plane=add(mul(x,r*cos(theta)),mul(y,r*sin(theta)));
        const side=unit([1,.148,0]),norm=unit([-.148,1,-.058]),up=cross(side,norm);
        const v3=add(plane,mul(normal,(h-.5)*.064));
        at=add(f.at,mul(add(add(mul(side,v3[0]),mul(norm,v3[1])),mul(up,v3[2])),f.scale));
      } else {
        const r = 0.2 + 1.23 * a ** 1.25,
          az =
            (arm * TAU) / 3 + (i % 2 ? 1 : -1) * ((0.13 * clock) / (r + 0.41) + 4.8 * r + 0.57 * (b + z - 1));
        at = add(
          f.at,
          mul(
            add(add(mul(u, r * cos(az)), mul(v, r * sin(az))), [0, (h - 0.5) * (0.075 + 0.11 * a), 0]),
            f.scale
          )
        );
      }
      const p = project(at);
      if (!p || occulted(p) || (!settings.spiral && atlas.projected.some((h) => h && hypot(h.px - p.px, h.py - p.py) < 0.98 * h.r)))
        continue;
      const hue = settings.spiral ? (a<.24?ivory:[.51,.74,1]) : (i % 2 ? b < 0.8 : b < 0.35) ? ice : ivory;
      const intensity=(settings.spiral?1:fade)*(f.node.removable?.77:1);
      point(p, 1 + 2.35 * g ** 6, hue, intensity * (0.085 + 0.6 * h * h));
      if (g > 0.987) point(p, 13 + 17 * h, hue, fade * 0.7, 0.7);
    }
  }
  if(!atlas.active)return;
  stars = [];
  for (const [i, p] of atlas.projected.entries()) {
    const b = atlas.labels[i];
    b.hidden = !p || uiHidden || !labels || atlas.p < 0.32;
    if (!b.hidden) {
      b.style.left = p.px + 'px';
      b.style.top = p.py + p.r + 24 + 'px';
      b.style.opacity = fade;
    }
  }
}
