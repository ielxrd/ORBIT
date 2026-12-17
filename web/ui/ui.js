const modes = ['Галактика', 'Мозаика', 'Проводник', 'Анализ'];
let page = 0,
  allFiles = false,
  focused = null;
function hover(n) {
  active = n;
  for (const c of clusters) c.el.classList.toggle('hot', n === c.node);
  for (const b of q('.row')) b.classList.toggle('hot', here.items[b.dataset.id] === n);
}
function show(rootNode) {
  close();
  if(root?.waiting && !rootNode.waiting){
    library.delete(catalogKey(root));
    // Replace the initial placeholder in every open tab without leaving
    // an empty history stack or a link back to a non-existent drive.
    for(const tab of tabs)tab.stack=tab.stack.map(n=>originOf(n).waiting?rootNode:n);
    for(const pinned of favorites)if(originOf(pinned).waiting)favorites.delete(pinned);
  }
  registerRoot(rootNode);
  root = rootNode;
  transition = null;
  enter(root);
}
function enter(n, arrived = false) {
  focusBody = n.items ? null : n;
  here = focusBody ? n.parent : n;
  recordLocation();
  if (!arrived) setPose(standard(n));
  active = null;
  page = 0;
  allFiles = false;
  $('hint').hidden = true;
  populate();
  drawSide();
  drawData();
}
function navigate(n) {
  if (!n) return;
  close();
  $('hint').hidden = true;
  if (atlas.active) {
    if (n === root) return focusSystem(root);
    leaveAtlas();
    drawSide();
  }
  if (mode) {
    if (n.items) enter(n);
    else details(n);
    return;
  }
  if (n === focusBody) return details(n);
  fly(n);
}
function openNode(n) {
  if (n.items || (!mode && !dlg.open)) navigate(n);
  else details(n);
}
function stepUp() {
  if (atlas.active) return focusSystem(root);
  navigate(transition || pivot !== zero || focusBody ? here : here.parent);
}
function drawSide() {
  const cap = here.capacity || here.size,
    top = here.items.slice(0, 7);
  const percent = cap ? min(100, (here.size * 100) / cap) : 0;
  $('status').innerHTML =
    '<i class="dot" style="--c:' +
    '#74dec1' +
    '"></i>' +
    esc(sourceText(root.source)) +
    icon('down');
  $('side').innerHTML =
    '<button class="source" id="drive" title="' +
    esc(pathOf(here)) +
    '">' +
    icon(here.parent ? 'back' : root.github ? 'git' : 'disk') +
    '<span>' +
    esc(here.name) +
    '</span>' +
    (here.parent ? '' : '<i>' + icon('down') + '</i>') +
    '</button>' +
    '<h1>' +
    bytes(here.size, true) +
    '</h1><div class="sub">' +
    (here.capacity
      ? here.native
        ? (tr("Объём файлов · диск") + " ") + bytes(cap)
        : (tr("из") + " ") + bytes(cap) + ' · ' + Math.round(percent) + tr("% занято")
      : here.parent
        ? ((here.size * 100) / (here.parent.size || 1)).toFixed(1).replace('.',language==='en'?'.':',') +
          (tr("% от") + " ") +
          esc(clip(here.parent.name, 20))
        : tr("Объём файлов")) +
    '</div>' +
    '<div class="meter">' +
    top
      .map((x, i) => '<div style="--c:' + colors[i] + ';width:' + (x.size * 100) / (cap || 1) + '%"></div>')
      .join('') +
    (here.items.length > 7 ? '<div style="--c:#727782;flex:1"></div>' : '') +
    '</div>' +
    '<div class="nums"><span>' +
    num(here.files) +
    ' ' +
    plural(here.files, [tr("файл"), tr("файла"), tr("файлов")]) +
    '</span><i></i><span>' +
    num(here.dirs) +
    ' ' +
    plural(here.dirs, [tr("папка"), tr("папки"), tr("папок")]) +
    '</span></div>' +
    '<div class="sep"></div><div class="sec">' +
    (top.every((n) => n.items) ? tr("Папки") : tr("По размеру")) +
    ("<button id=\"listAll\" aria-label=\"" + tr("Все элементы") + "\">") +
    icon('sort') +
    '</button></div>' +
    top
      .map(
        (x, i) =>
          '<button data-id="' +
          i +
          '" class="row"><i class="dot" style="--c:' +
          colors[i] +
          '"></i><span>' +
          esc(x.name) +
          '</span><small>' +
          bytes(x.size) +
          '</small></button>'
      )
      .join('') +
    '<button id="stats">' +
    icon('chart') +
    (tr("Аналитика") + "</button>");
  if (focusBody) {
    $('side').insertAdjacentHTML(
      'beforeend',
      '<section class="fileInfo"><span>' +
        esc(focusBody.name) +
        '</span><small>' +
        bytes(focusBody.size) +
        ("</small><button class=\"pill\" id=\"fileOpen\">" + tr("Сведения о файле") + "</button></section>")
    );
    $('fileOpen').onclick = () => details(focusBody);
    $('drive').innerHTML = icon('back') + esc(clip(here.name, 22));
  }
  $('drive').onclick = () => (focusBody || here.parent ? stepUp() : sources());
  $('listAll').onclick = () => setMode(2);
  $('stats').onclick = analytics;
  sidebarLinks();
  if(root.drive&&typeof scanControls==='function')scanControls();
  for (const b of q('.row')) {
    let n = here.items[b.dataset.id];
    b.onclick = () => openNode(n);
    b.onpointerenter = () => hover(n);
    b.onpointerleave = () => hover(null);
  }
}
function plural(k, words) {
  if(language==="en")return words[k===1?0:1];
  return words[k % 100 > 10 && k % 100 < 20 ? 2 : k % 10 === 1 ? 0 : k % 10 >= 2 && k % 10 <= 4 ? 1 : 2];
}
function setMode(m) {
  if(m && uiHidden){
    fullView=cleanView=false;
    syncHud();
    if(document.fullscreenElement)document.exitFullscreen().catch(()=>{});
  }
  if (!m && mode && !ready) {
    toast(
      document.querySelector('meta[name="orbit-safe"]')
        ? tr("Для 3D закройте это окно и запустите ORBIT.exe в обычном режиме.")
        : tr("Для галактики нужен WebGL 2. Проверьте аппаратное ускорение браузера.")
    );
    return;
  }
  if (transition) {
    let n = transition.node;
    transition = null;
    enter(n);
  }
  if (m && focusBody) enter(here);
  frame.key = null;
  if (atlas.active) leaveAtlas();
  mode = m;
  clearSelection();
  drawSide();
  page = 0;
  allFiles = false;
  hover(null);
  drawModes();
  $('marks').hidden = $('space').hidden = $('tools').hidden = !!mode;
  $('data').hidden = !mode;
  document.body.classList.toggle('flat', !!mode);
  if (!m) document.fonts.ready.then(measure);
  drawData();
}
function drawModes(){
  $('modes').innerHTML = modes
    .map(
      (x, i) =>
        '<button class="' +
        (mode === i ? 'on' : '') +
        '" aria-pressed="' +
        (mode === i) +
        '">' +
        icon(['stars', 'grid', 'folder', 'chart'][i]) +
        tr(x) +
        '</button>'
    )
    .join('');
  q('#modes button').forEach((el, i) => (el.onclick = () => setMode(i)));
}
function reset() {
  if (!mode) fly(focusBody || here);
}
function togglePlay() {
  playing = !playing;
  syncPlay();
}
function syncPlay() {
  let el = $('play');
  el.innerHTML = icon(playing ? 'pause' : 'play');
  el.title = playing ? tr("Пауза (пробел)") : tr("Продолжить (пробел)");
  el.setAttribute('aria-label', el.title);
}
// Clean view is independent of the window's fullscreen state. Fullscreen
// alone retains the traditional exit button. Clean view hides every overlay.
let cleanView=false, fullView=false;
function syncHud(){
  uiHidden=cleanView||fullView;
  document.body.classList.toggle('cleanView',cleanView);
  $('app').hidden=uiHidden;
  $('marks').hidden=uiHidden||!!mode;
  $('exit').hidden=cleanView||!fullView;
  $('hint').hidden=true;
  surface.style.cursor='';
  hover(null);
  if(uiHidden){
    dismissMenu();
    surface.focus({preventScroll:true});
  }
  resize();
  if(!uiHidden)measure();
}
function toggleHud(){
  if(mode)return;
  cleanView=!cleanView;
  syncHud();
}
async function fullscreen(){
  if(mode)return;
  if(document.fullscreenElement){
    await document.exitFullscreen();
    return;
  }
  try{
    await document.documentElement.requestFullscreen();
  }catch{
    if(!cleanView)toggleHud();
  }
}
document.onfullscreenchange=()=>{
  fullView=!!document.fullscreenElement;
  if(!fullView)cleanView=false;
  syncHud();
};
function scale(s, px = cx, py = cy) {
  if (mode) return;
  takeControl();
  const next = clamp(goal * s, 0.4, 9.5);
  targetX = clamp((px - cx) * (1 - next / goal) + (targetX * next) / goal, -1.4 * R * next, 1.4 * R * next);
  targetY = clamp((py - cy) * (1 - next / goal) + (targetY * next) / goal, -1.4 * R * next, 1.4 * R * next);
  goal = next;
  $('hint').hidden = true;
}
$('less').onclick = () => scale(0.8);
$('more').onclick = () => scale(1.25);
$('center').onclick = reset;
$('play').onclick = togglePlay;
$('names').onclick = () => {
  labels = !labels;
  $('names').classList.toggle('off', !labels);
  $('names').setAttribute('aria-pressed', String(labels));
};
$('hud').onclick = toggleHud;
$('full').onclick = $('exit').onclick = fullscreen;
$('brand').onclick = () => navigate(root);
$('searchBtn').onclick = () => search();
$('status').onclick = $('open').onclick = () => sources();
$('help').onclick = () => help();
function pick(x, y) {
  if (atlas.active) {
    const i = atlas.projected.findIndex((p) => p && hypot(x - p.px, y - p.py) < max(20, p.r * 1.6));
    return atlas.systems[i] || null;
  }
  let nearest = null,
    best = 8;
  for (let p of stars) {
    const dist = hypot(x - p.px, y - p.py);
    if (dist < max(p.r * (p.kind === 2 ? 1.55 : 1), 5) && (!nearest || p.depth < nearest.depth)) {
      nearest = p;
      best = 0;
    } else if (dist < best) {
      best = dist;
      nearest = p;
    }
  }
  if (nearest) return nearest.node;
  if(atlas.linked){
    const i=atlas.projected.findIndex((p,i)=>atlas.systems[i]!==root && p && hypot(x-p.px,y-p.py)<p.r);
    if(i>=0)return atlas.systems[i];
  }
  if (black && hypot(x - X, y - Y) < black.r * 1.08) return root;
  return null;
}
let lastPoint = null,
  start = null,
  panning = false;
surface.oncontextmenu = (e) => e.preventDefault();
surface.ondblclick = (e) => {
  if(cleanView)return toggleHud();
  if (!pick(e.clientX, e.clientY)) reset();
};
surface.onpointerdown = (e) => {
  panning = e.button !== 0 || e.shiftKey;
  surface.setPointerCapture(e.pointerId);
  lastPoint = start = [e.clientX, e.clientY];
  $('hint').hidden = true;
  hover(null);
};
surface.onpointermove = (e) => {
  const x = e.clientX,
    y = e.clientY,
    old = lastPoint;
  if (old) {
    if (start && hypot(start[0] - x, start[1] - y) < 4) return;
    start = null;
    takeControl();
    if (panning) {
      targetX = clamp(targetX + x - old[0], -1.4 * R * goal, 1.4 * R * goal);
      targetY = clamp(targetY + y - old[1], -1.4 * R * goal, 1.4 * R * goal);
    } else {
      angle += (x - old[0]) * 0.005;
      tilt = clamp(tilt + (y - old[1]) * 0.005, -1.55, 1.55);
    }
    lastPoint = [x, y];
    return;
  }
  if (transition||cleanView) return;
  let n = pick(x, y);
  let hint = $('hint');
  hint.hidden = !n;
  surface.style.cursor = n ? 'pointer' : '';
  if (n) {
    hint.innerHTML =
      esc(clip(n.name, 48)) +
      '<br><span class="sub">' +
      bytes(n.size) +
      (n.items ? ' · ' + num(n.files) + ' ' + plural(n.files, [tr("файл"), tr("файла"), tr("файлов")]) : '') +
      '</span>';
    hint.style.left = min(x + 15, W - hint.offsetWidth - 8) + 'px';
    hint.style.top = min(y + 14, H - hint.offsetHeight - 8) + 'px';
  }
};
surface.onpointerleave = () => {
  $('hint').hidden = true;
};
surface.onpointerup = (e) => {
  if (!cleanView && start && !panning && !transition) {
    let n = pick(e.clientX, e.clientY);
    if (atlas.active || (atlas.linked && n && n!==root && atlas.systems.includes(n))) focusSystem(n);
    else if (n === here && !focusBody) analytics();
    else if (n) openNode(n);
  }
  lastPoint = null;
  start = null;
};
surface.onpointercancel = surface.onlostpointercapture = (e) => {
  lastPoint = null;
  start = null;
};
surface.onwheel = $('marks').onwheel = (e) => {
  e.preventDefault();
  scale(exp(-clamp(e.deltaY * (e.deltaMode === 1 ? 0.035 : 0.0015), -0.35, 0.35)), e.clientX, e.clientY);
};
window.onkeydown = (e) => {
  if ($('dialog').open || managerKeys(e)) return;
  if(!mode && e.code==='KeyH' && !e.ctrlKey && !e.metaKey && !e.altKey){
    e.preventDefault();
    if(!e.repeat)toggleHud();
    return;
  }
  if(cleanView && (e.ctrlKey || e.metaKey || ['Slash','Backspace','KeyL'].includes(e.code)))return;
  if (e.ctrlKey || e.metaKey) {
    if (e.code === 'KeyK') {
      e.preventDefault();
      search();
    } else if (e.code === 'KeyO') {
      e.preventDefault();
      sources();
    }
    return;
  }
  if (e.code === 'Space' && (document.activeElement?.matches('button:focus-visible') || mode)) return;
  const actions = {
    Escape: () => {
      if(fullView)fullscreen();
      else if(cleanView)toggleHud();
      else stepUp();
    },
    Backspace: stepUp,
    Slash: search,
    Digit1: () => setMode(0),
    Digit2: () => setMode(1),
    Digit3: () => setMode(2),
    Digit4: () => setMode(3),
    Space: togglePlay,
    KeyL: () => $('names').click(),
    KeyF: fullscreen,
    KeyR: reset,
    Equal: () => scale(1.25),
    Minus: () => scale(0.8),
  };
  if (actions[e.code]) {
    e.preventDefault();
    actions[e.code]();
  }
};
