// Messages are handled only by the embedded WebView2 host. The renderer
// references a scan id and relative names. Rust validates all components.
let desktopId = 0,
  desktopScan = null;
function hostRequest(action, id, extra = {}) {
  window.chrome.webview.postMessage({ action, id, ...extra });
}
function desktopSources() {
  close();
  const id = ++desktopId;
  dialog(
    tr("Открыть"),
    ("<div id=\"volumes\" aria-live=\"polite\"><p>" + tr("Поиск дисков…") + "</p></div>") +
      [
        ['folder', tr("Папка на устройстве"), tr("Выбрать папку через Проводник")],
        ['git', tr("Репозиторий GitHub"), tr("Дерево файлов публичного репозитория")],
        ['upload', tr("Импорт снимка"), tr("CSV из WizTree или JSON из ORBIT")],
        ...(root.waiting?[]:[['export', tr("Сохранить снимок"), tr("Имена, размеры и даты в JSON")]]),
      ]
        .map(
          ([glyph, title, sub]) =>
            '<button class="choice">' +
            icon(glyph) +
            '<span>' +
            title +
            '<small>' +
            sub +
            '</small></span>' +
            icon('right') +
            '</button>'
        )
        .join('') +
       ("<button id=\"nativePrefs\" class=\"pill\">" + tr("Настройки графики и дисков") + "</button><p>" + tr("Выбери диск или папку, чтобы построить карту. Сканер читает только метаданные. Недоступные записи и ссылки пропускаются.") + "</p>")
  );
  q('.choice').forEach(
    (el, i) =>
      (el.onclick = [() => beginScan(), github, () => $('load').click(), saveSnapshot][
        i
      ])
  );
  $('nativePrefs').onclick=preferences;
  hostRequest('drives', id);
}
function volumesAvailable(items) {
  const panel = $('volumes');
  if (!panel || !dlg.open) return;
  if(!mounted.size)driveMap(items);
  panel.innerHTML = items
    .map(
      (d) =>
        '<button class="choice" data-drive="' +
        esc(d.drive) +
        '">' +
        icon('disk') +
        '<span>' +
        (d.removable ? (tr("Съёмный диск") + " ") : (tr("Диск") + " ")) +
        esc(d.drive) +
        ("<small>" + tr("Свободно") + " ") +
        bytes(d.free) +
        (" " + tr("из") + " ") +
        bytes(d.capacity) +
        '</small>' +
        '<i style="width:100%;display:block;background:#ffffff1a;height:4px;border-radius:4px;margin-top:8px"><i style="display:block;height:4px;border-radius:4px;width:' +
        clamp(100 * (1 - d.free / d.capacity), 0, 100) +
        '%;background:#a6c5dc"></i></i>' +
        '</span>' +
        icon('right') +
        '</button>'
    )
    .join('');
  q('[data-drive]', panel).forEach((b) => (b.onclick = () => {
    const tree=mounted.get(b.dataset.drive);
    if(tree)visitVolume(tree);else beginScan(b.dataset.drive);
  }));
}
function beginScan(drive, previous = null, after = null) {
  close();
  const id = ++desktopId;
  desktopScan = { id, dirs: [], drive, after };
  dialog(
    tr("Сканирование"),
    '<p id="scanName" style="overflow-wrap:anywhere">' +
      (previous ? esc(previous.name) : drive ? (tr("Диск") + " ") + esc(drive) : tr("Выберите папку в Проводнике")) +
      '</p>' +
      ("<h2 id=\"bytesFound\">" + tr("Подготовка…") + "</h2><p id=\"filesFound\" aria-live=\"polite\"></p><progress id=\"progress\"></progress>") +
      ("<button id=\"stop\" class=\"pill\">" + tr("Отмена") + "</button>")
  );
  cancelTask = () => {
    hostRequest('cancel', id);
    desktopScan = null;
  };
  $('stop').onclick = close;
  hostRequest(previous ? 'refresh' : drive ? 'volume' : 'folder', id, { drive, scan: previous?.scan,slow:settings.slow });
}
window.chrome.webview.addEventListener('message', ({ data: packet }) => {
  if(packet.type==='windowState'){
    hostMinimized=!!packet.minimized;
    visibilityChanged();
    return;
  }
  if(packet.type==='gpuError')packet.text=hostText(packet.text);
  if(packet.type==='gpuSkipped'||packet.type==='gpuDone'||packet.type==='gpuError')return render?.receive?.(packet);
  if(typeof packet.text==='string')packet.text=hostText(packet.text);
  if(typeof packet.error==='string')packet.error=hostText(packet.error);
  if (packet.type === 'fs') return receiveFileOp(packet);
  if(packet.type==='notice')return toast(packet.text);
  if(packet.type==='drives'&&packet.id===0)return watchVolumes(packet.items);
  if(sessions.has(packet.id)){
    const session=sessions.get(packet.id);
    try{livePacket(session,packet)}catch(error){
      livePacket(session,{type:'error',id:packet.id,text:error.message});
    }
    return;
  }
  if (packet.id !== desktopId) return;
  if (packet.type === 'drives') {
    volumesAvailable(packet.items);
    return;
  }
  const scan = desktopScan;
  if (!scan || packet.id !== scan.id) return;
  const dirs = scan.dirs;
  try {
    switch (packet.type) {
      case 'cancelled':
        desktopSources();
        return;
      case 'error':
        throw Error(packet.text);
      case 'start': {
        const top = {
          name: packet.name,
          parent: null,
          items: [],
          source: 'На компьютере',
          native: true,
          scan: scan.id,
          drive: scan.drive,
        };
        if (packet.capacity) top.capacity = packet.capacity;
        dirs.push(top);
        $('scanName').textContent = top.name;
        $('bytesFound').textContent = tr("Чтение метаданных…");
        break;
      }
      case 'rows': {
        for (const [parentIndex, name, size, time, access] of packet.items) {
          const parent = dirs[parentIndex];
          if (size === null) {
            const dir = { name, parent, items: [] };
            dirs.push(dir);
            parent.items.push(dir);
          } else parent.items.push({ name, parent, size, time, access });
        }
        $('bytesFound').textContent = bytes(packet.bytes);
        $('filesFound').textContent =
          num(packet.files) +
          ' ' +
          plural(packet.files, [tr("файл"), tr("файла"), tr("файлов")]) +
          ' · ' +
          num(dirs.length - 1) +
          ' ' +
          plural(dirs.length - 1, [tr("папка"), tr("папки"), tr("папок")]) +
          (" " + tr("· пропущено") + " ") +
          num(packet.skipped);
        break;
      }
      case 'totals': {
        for (let j = 0; j < packet.items.length; j++) {
          const d = dirs[packet.offset + j];
          [d.size, d.files, d.dirs, d.time, d.access] = packet.items[j];
        }
        $('bytesFound').textContent = tr("Построение карты…");
        $('progress').value = (packet.offset + packet.items.length) / dirs.length;
        break;
      }
      case 'done': {
        const tree = dirs[0];
        tree.skipped = packet.skipped;
        for (let i = 0; i < dirs.length; i++)
          dirs[i].items.sort((a, b) => b.size - a.size || (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
        hostRequest('cancel', scan.id);
        desktopScan = null;
        cancelTask = null;
        if (scan.after) {
          close();
          scan.after(tree);
          return;
        }
        show(tree);
        toast(
          num(tree.files) +
            ' ' +
            plural(tree.files, [tr("файл"), tr("файла"), tr("файлов")]) +
            ' · ' +
            bytes(tree.size) +
            (tree.skipped ? (" " + tr("· пропущено") + " ") + num(tree.skipped) : '')
        );
        return;
      }
    }
    hostRequest('ack', scan.id);
  } catch (e) {
    close();
    errorScreen(e);
  }
});

// A scan owns its directory table until the final totals packet. Unplugging a
// device invalidates its id before any delayed packet can update a new volume.
const sessions = new Map(), mounted = new Map();
let backgroundId=1000000000;
const bySize=(a,b)=>b.size-a.size||(a.name<b.name?-1:a.name>b.name?1:0);
function startVolume(info,force=false){
  if(info.scan)return;
  info.scan=++backgroundId;
  info.cached=true;
  info.pending=false;
  info.source='Сканирование…';
  sessions.set(info.scan,{tree:info,dirs:[],busy:true,watch:settings.watch});
  hostRequest('volume',info.scan,{drive:info.drive,...settings,readCache:!force});
}
function watchVolumes(items){
  let changed=false;
  for(const [letter,tree] of mounted){
    if(items.some(v=>v.drive===letter&&v.serial===tree.serial&&v.capacity===tree.capacity))continue;
    tree.detached=true;
    if(tree.scan){hostRequest('cancel',tree.scan,{forget:true});sessions.delete(tree.scan)}
    mounted.delete(letter);library.delete(catalogKey(tree));changed=true;
    if(atlas.destination===tree)atlas.destination=null;
    for(const n of favorites)if(originOf(n)===tree)favorites.delete(n);
    if(clipBoard?.picks.some(n=>originOf(n)===tree))clipBoard=null;
    toast(letter+(" " + tr("отключён")));
  }
  for(const disk of items){
    let tree=mounted.get(disk.drive);
    if(!tree){
      tree={...disk,name:disk.drive,native:true,items:[],cached:true,files:0,dirs:0,pending:true,
        time:0,size:disk.capacity-disk.free,source:'Выберите для сканирования'};
      mounted.set(disk.drive,tree);library.set(catalogKey(tree),tree);
      if(!disk.removable||settings.autoUSB)startVolume(tree);
      changed=true;
    }else tree.free=disk.free;
  }
  if(!changed&&!root.waiting)return;
  if(root.detached||root.waiting){
    const first=[...mounted.values()].find(n=>!n.removable)||mounted.values().next().value;
    if(!first){
      if(!root.waiting)show(waitingDisk());
      root.source='Нет доступных дисков';drawSide();return;
    }
    const overview=atlas.active;
    disconnectAtlas();transition=null;
    const former=root;
    root=first;
    library.delete(catalogKey(former));
    tabs=tabs.filter(t=>originOf(t.stack[t.i])!==former);
    if(!tabs.length)tabs=[{stack:[],i:-1}];
    tabIndex=0;
    enter(first);
    if(overview&&mounted.size>1)showAtlas();
  }
  for(const t of tabs){
    const current=t.stack[t.i];
    t.stack=t.stack.filter(n=>!originOf(n).detached&&!originOf(n).waiting);
    if(!t.stack.length)t.stack=[here];
    t.i=max(0,t.stack.indexOf(current));
  }
  if(root.native){
    atlas.linked=!!root.drive&&mounted.size>1||atlas.active;
    driveMap(items);
    if(atlas.linked)setupSystems();
    if(!atlas.active){drawSide();if(mode)drawData()}
    frame.key=null;
  }else driveMap(items);
  if($('volumes')&&dlg.open)volumesAvailable(items);
}
function visitVolume(tree){
  close();
  if(tree.pending||tree.failed){tree.failed=false;startVolume(tree,true)}
  if(mode===0&&root.native&&atlas.linked&&root!==tree){focusSystem(tree);return}
  switchTo(tree);
  atlas.linked=mounted.size>1;
  if(atlas.linked)setupSystems();
  drawSide();frame.key=null;
}
function scanControls(){
  const session=sessions.get(root.scan);
  if(!session?.busy&&!root.pending&&!root.failed)return;
  const btn=document.createElement('button');btn.className='pill';btn.id='pauseIndex';
  btn.textContent=session?.busy?(session.paused?tr("Продолжить"):tr("Пауза сканирования")):tr("Сканировать");
  btn.onclick=()=>{
    if(!session?.busy){visitVolume(root);return}
    session.paused=!session.paused;
    btn.textContent=session.paused?tr("Продолжить"):tr("Пауза сканирования");
    hostRequest('pause',root.scan,{paused:session.paused});
  };
  $('side').append(btn);
}
function readBatch(dirs,p){
  if(p.type==='start'){
    dirs.length=0;dirs.push({items:[],time:0});
  }else if(p.type==='rows'){
    for(const [i,name,size,time,access]of p.items){
      const parent=dirs[i],n={name,parent,size,time,access};
      if(size===null){n.items=[];n.ownTime=time;dirs.push(n)}
      parent.items.push(n);
    }
  }else if(p.type==='totals'){
    p.items.forEach((v,j)=>{
      const d=dirs[p.offset+j];
      [d.size,d.files,d.dirs,d.time,d.access]=v;
      d.items.sort(bySize);
    });
  }else if(p.type==='done'){
    const result=dirs[0];dirs.length=0;return result;
  }
}
function patchTree(tree,items,branch=null){
  const dirty=new Set();
  for(const [rel,size,time,access]of items){
    const cut=rel.lastIndexOf('/'),name=rel.slice(cut+1);
    const parent=cut<0?tree:choosePath(tree,rel.slice(0,cut));
    if(!parent?.items)continue;
    const i=parent.items.findIndex(n=>n.name===name);
    if(i>=0)parent.items.splice(i,1);
    if(branch||size!==undefined)parent.items.push(Object.assign(branch||{size,time,access},{name,parent}));
    for(let n=parent;n;n=n.parent)dirty.add(n);
  }
  const touched=[...dirty].sort((a,b)=>chain(b).length-chain(a).length);
  for(const n of touched){
    n.size=n.files=n.dirs=n.access=0;n.time=n.ownTime||0;
    n.items.sort(bySize);
    for(const c of n.items){
      n.size+=c.size;n.files+=c.files??1;n.dirs+=c.items?1+c.dirs:0;
      n.time=max(n.time,c.time||0);n.access=max(n.access,c.access||0);
    }
  }
  return dirty;
}
function redrawIndex(tree,dirty){
  const map=n=>n&&originOf(n)===tree?choosePath(tree,relative(n)):n;
  for(const t of tabs)t.stack=t.stack.map(n=>map(n)||tree);
  for(const n of [...favorites])if(originOf(n)===tree){
    favorites.delete(n);const target=map(n);if(target?.items)favorites.add(target);
  }
  if(root===tree){
    const old=here;
    here=map(here)||tree;
    if(!here.items)here=tree;
    const next=map(focusBody);
    if(next!==focusBody||old!==here||map(pose.node)!==pose.node||transition&&map(transition.node)!==transition.node){
      transition=null;focusBody=next||null;setPose(standard(focusBody||here));
    }
    for(const n of [...selected])if(map(n)!==n)selected.delete(n);
    if(!atlas.active && (!dirty||dirty.has(here)||here!==old||mode===3)){
      const scroll=$('rows')?.scrollTop||0;
      if(!dirty||dirty.has(here)||here!==old)populate();
      drawSide();drawData();
      if($('rows'))$('rows').scrollTop=scroll;
    }
  }
  if(root.native&&atlas.active)setupSystems();
  frame.key=null;
}
function livePacket(session,p){
  const tree=session.tree;
  if(tree.detached)return;
  if(p.type==='error'){
    sessions.delete(p.id);hostRequest('cancel',p.id,{forget:true});
    tree.scan=null;tree.failed=true;tree.cached=true;tree.source='Ошибка сканирования';
    if(root===tree&&!atlas.active)drawSide();
    toast(tree.name+' · '+p.text);return;
  }
  if(p.type==='watchError'){
    tree.watching=false;toast(tree.name+(" " + tr("· Автообновление недоступно. Для сверки нажмите F5.")));
  }else if(p.type==='delta'){
    const changed=patchTree(tree,p.items);
    if(changed.size)redrawIndex(tree,changed);
  }else if(p.type==='subtree'){
    session.branch??=[];
    const result=readBatch(session.branch,p.data);
    if(result)redrawIndex(tree,patchTree(tree,[[p.rel]],result));
  }else{
    if(p.type==='start')session.busy=true;
    const result=readBatch(session.dirs,p);
    if(p.type==='rows'&&!p.cached&&performance.now()-(session.progress||0)>450){
      session.progress=performance.now();tree.source='Сканирование · '+num(p.files);
      if(root===tree&&!atlas.active)$('status').innerHTML=esc(sourceText(tree.source))+icon('down');
    }
    if(result){
      Object.assign(tree,result,{skipped:p.skipped,cached:!!p.cached,watching:session.watch&&!p.cached,
        source:p.cached?'Кэш · идёт проверка':'На компьютере'});
      for(const child of tree.items)child.parent=tree;
      session.busy=!!p.cached;
      redrawIndex(tree);
    }
  }
  hostRequest('ack',p.id);
}

// Wait for one paint of the HUD only. Drive discovery and scanning
// must continue even if the native context is still warming up.
function desktopReady(){
 if(desktopReady.sent || !$('open').offsetWidth || $('modes').children.length!==modes.length)return;
 desktopReady.sent=true;
 hostRequest('ready',0,{mode,language});
 hostRequest('drives',0);
}
requestAnimationFrame(desktopReady);
setTimeout(desktopReady,250);
