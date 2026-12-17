Object.assign(paths, {
  up: '<path d="M12 21V3m-7 7 7-7 7 7"/>',
  forward: '<path d="M3 12h18m-8-7 8 7-8 7"/>',
  pin: '<path d="m12 2 3 6 7 1-5 5 1 7-6-3-6 3 1-7-5-5 7-1z"/>',
  trash: '<path d="M3 6h18M9 6V3h6v3m4 0-1 15H6L5 6m5 4v7m4-7v7"/>',
  rename: '<path d="m4 16 13-13 4 4L8 20l-5 1zM14 6l4 4"/>',
  cut: '<circle cx="6" cy="6" r="3"/><circle cx="6" cy="18" r="3"/><path d="M8 8l13 13M8 16 21 3"/>',
  paste: '<path d="M9 5H5v16h14V5h-4M9 3h6v5H9z"/>',
  refresh: '<path d="M20 5v6h-6M4 19v-6h6M5 8a8 8 0 0 1 15 3m-1 5a8 8 0 0 1-15-3"/>',
  more: '<path stroke-width="3" d="M5 12h.1m6.8 0h.1m6.8 0h.1"/>',
  check: '<path d="m4 12 5 5L20 6"/>',
  newdir: '<path d="M4 20V4h6l3 3h7v13zM8 13h8m-4-4v8"/>',
});
const library = new Map(),
  favorites = new Set(),
  selected = new Set();
let tabs = [],
  tabIndex = 0,
  browsing = false,
  visibleItems = [],
  clipBoard = null,
  anchorNode = null,
  dragging = null;
const originOf = (n) => chain(n)[0],
  relative = (n) =>
    chain(n)
      .slice(1)
      .map((x) => x.name)
      .join('/');
const writable = (n) => !!n && !originOf(n).detached && !originOf(n).cached && (originOf(n).native);
const itemDate = (t) => (t ? new Date(t).toLocaleDateString(locale()) : '—');
const choosePath = (base, path) => {
  let n = base;
  for (const key of path.split('/').filter(Boolean)) {
    n = n.items?.find((v) => v.name.toLowerCase() === key.toLowerCase());
    if (!n) return null;
  }
  return n;
};
const catalogKey = (n) => (n.native ? 'disk' : n.source) + '|' + n.name;
function registerRoot(n) {
  disconnectAtlas();
  clearSelection();
  if (
    !n.native ||
    clipBoard?.picks.some((x) => !originOf(x).native || catalogKey(originOf(x)) === catalogKey(n))
  )
    clipBoard = null;
  const k = catalogKey(n),
    old = library.get(k);
  if (old && old !== n) {
    for (const v of [...favorites])
      if (originOf(v) === old) {
        favorites.delete(v);
        const refreshed = choosePath(n, relative(v));
        if (refreshed?.items) favorites.add(refreshed);
      }
    for (const t of tabs) {
      t.stack = t.stack.map((v) => (originOf(v) === old ? choosePath(n, relative(v)) || n : v));
    }
  }
  library.set(k, n);
  if (!tabs.length) tabs = [{ stack: [], i: -1 }];
}
function recordLocation() {
  clearSelection();
  auditPage = 0;
  tileFilter = -1;
  const t = tabs[tabIndex];
  if (!browsing && t && t.stack[t.i] !== here) {
    t.stack.splice(++t.i, Infinity, here);
  }
}
function switchTo(n, record = true) {
  if (!n) return;
  if(n.detached)return toast(tr("Диск отключён"));
  if(n.pending && n.native && typeof visitVolume==='function')return visitVolume(n);
  if (n.pending) return beginScan(n.drive);
  if (!n.items) return details(n);
  leaveAtlas();
  transition = null;
  root = originOf(n);
  if(root.native&&root.drive&&atlas.drives.length>1){atlas.linked=true;setupSystems()}
  else if(!atlas.systems.includes(root))disconnectAtlas();
  browsing = !record;
  enter(n);
  browsing = false;
}
function historyGo(delta) {
  let t = tabs[tabIndex];
  if (t.stack[t.i + delta]) switchTo(t.stack[(t.i += delta)], false);
}
function openTab(n = here) {
  tabs.push({ stack: [n], i: 0 });
  activateTab(tabs.length - 1);
}
function activateTab(i) {
  tabIndex = i;
  let t = tabs[i];
  switchTo(t.stack[t.i], false);
  q('.tab')[i]?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
}
function closeTab(i) {
  if (tabs.length === 1) return;
  tabs.splice(i, 1);
  activateTab(min(tabIndex - (i < tabIndex ? 1 : 0), tabs.length - 1));
}
function navButton(id, key, title, disabled = false) {
  return (
    '<button class="tool" id="' +
    id +
    '" title="' +
    title +
    '" aria-label="' +
    title +
    '" ' +
    (disabled ? 'disabled' : '') +
    '>' +
    icon(key) +
    '</button>'
  );
}
function sidebarLinks() {
  const side = $('side');
  if (mode === 2) {
    let group = (title, list, key) =>
      '<h4>' +
      title +
      '</h4>' +
      list
        .map(
          (n) =>
            '<button class="quick ' +
            (n === here ? 'current' : '') +
            '">' +
            icon(key) +
            '<span class="cut">' +
            esc(n.name) +
            '</span></button>'
        )
        .join('');
    const roots = Array.from(library.values());
    const pinned = [...favorites];
    const links = [...roots, ...pinned, ...here.items.filter((n) => n.items).slice(0, 8)];
    side.innerHTML =
      group(tr("Источники"), roots, 'disk') +
      '<button id="addRoot" class="quick">' +
      icon('plus') +
      (tr("Добавить источник") + "</button>") +
      group(tr("Избранное"), pinned, 'pin') +
      (!pinned.length ? ("<p class=\"tiny\">" + tr("Нажмите звезду рядом с путём, чтобы закрепить папку.") + "</p>") : '') +
      group(tr("В этой папке"), links.slice(roots.length + pinned.length), 'folder') +
      '<button id="stats">' +
      icon('chart') +
      (tr("Статистика") + "</button>");
    $('stats').onclick = analytics;
    $('addRoot').onclick = sources;
    q('.quick:not(#addRoot)', side).forEach((el, i) => {
      const n = links[i];
      el.title = pathOf(n);
      el.onclick = () => switchTo(n);
      if (n.items) dropOn(el, n);
    });
  } else if (!mode) {
    side.insertAdjacentHTML(
      'beforeend',
      '<button id="allDisks" class="pill">' + icon('stars') + (tr("Все диски") + "</button>")
    );
    $('allDisks').onclick = showAtlas;
  }
}
function address() {
  let a = chain(here).slice(-4),
    t = tabs[tabIndex];
  return (
    '<div class="bar address">' +
    navButton('backNav', 'back', tr("Назад"), !t.i) +
    navButton('nextNav', 'forward', tr("Вперёд"), !t.stack[t.i + 1]) +
    navButton('upNav', 'up', tr("Уровнем выше"), !here.parent) +
    '<div id="paths">' +
    a
      .map((n) => '<button class="cut" title="' + esc(pathOf(n)) + '">' + esc(clip(n.name, 26)) + '</button>')
      .join(icon('right')) +
    '</div>' +
    navButton('editPath', 'rename', tr("Ввести путь · Ctrl+L")) +
    navButton('pinPath', 'pin', tr("Добавить или убрать из избранного")) +
    (root.native ? navButton('reload', 'refresh', tr("Сканировать снова · F5")) : '') +
    '</div>'
  );
}
function editPath() {
  const bar = $('paths');
  bar.innerHTML = ("<input id=\"pathInput\" aria-label=\"" + tr("Путь") + "\">");
  const input = $('pathInput');
  input.value = pathOf(here);
  input.focus();
  input.select();
  input.onkeydown = (e) => {
    if (e.key === 'Escape') drawData();
    if (e.key !== 'Enter') return;
    let path = input.value.replaceAll('\\', '/').replace(/\/+$/, '');
    const base = [root, ...library.values()].find(
      (x) =>
        path.toLowerCase() === x.name.toLowerCase() ||
        path.toLowerCase().startsWith(x.name.toLowerCase() + '/')
    );
    const n = base ? choosePath(base, path.slice(base.name.length)) : choosePath(here, path);
    if (n) {
      drawData();
      switchTo(n);
    } else toast(tr("Путь не найден в открытых источниках."));
  };
}
function addressBind() {
  let a = chain(here).slice(-4);
  q('#paths button').forEach((b, i) => {
    b.onclick = () => switchTo(a[i]);
    dropOn(b, a[i]);
  });
  $('backNav').onclick = () => historyGo(-1);
  $('nextNav').onclick = () => historyGo(1);
  $('upNav').onclick = () => switchTo(here.parent);
  $('pinPath').classList.toggle('lit', favorites.has(here));
  $('pinPath').onclick = () => {
    if (favorites.has(here)) favorites.delete(here);
    else favorites.add(here);
    drawSide();
    drawData();
  };
  $('editPath').onclick = editPath;
  if ($('reload')) $('reload').onclick = () => refreshTree(root);
}
const categories = [
  ['Видео', '#679cdb', 'mp4 mkv mov avi webm m4v'],
  ['Изображения', '#b77be8', 'jpg jpeg webp gif png raw heic heif avif svg tif tiff bmp ico psd cr2 dng'],
  ['Аудио', '#df87a1', 'wav flac mp3 ogg m4a'],
  ['Архивы', '#e29b5f', 'zip tar rar gz iso 7z dmg'],
  ['Документы', '#77b6c8', 'pdf docx doc xls xlsx csv txt pptx md'],
  ['Код', '#5dbda6', 'js jsx ts tsx py json rs html css glsl wasm cpp java'],
  ['Программы', '#d2bb53', 'exe pak bin dll msi sys appx msix apk com msp appxbundle msixbundle cab so dylib'],
  ['Другое', '#8c9aaa', ''],
];
function category(n) {
  let a = ext(n);
  let i = categories.findIndex((c) => c[2].split(' ').includes(a));
  return i === -1 ? 7 : i;
}
function fileTint(n) {
  return n.items ? '#dcb781' : categories[category(n)][1];
}
function drawData() {
  dismissMenu();
  $('hint').hidden = true;
  if (!mode) {
    $('data').replaceChildren();
    return;
  }
  let d = $('data');
  d.className = 'view' + mode;
  visibleItems = [];
  d.innerHTML =
    (mode === 2
      ? '<div class="tabs">' +
        tabs
          .map(
            (t, i) =>
              '<div class="tab ' +
              (i === tabIndex ? 'chosen' : '') +
              '"><button class="tabName cut">' +
              icon('folder') +
              '<span class="cut">' +
              esc(t.stack[t.i].name) +
              '</span></button>' +
              (tabs.length > 1
                ? ("<button class=\"closeTab\" aria-label=\"" + tr("Закрыть вкладку") + "\">") + icon('close') + '</button>'
                : '') +
              '</div>'
          )
          .join('') +
        navButton('newTab', 'plus', tr("Новая вкладка · Ctrl+T")) +
        '</div>'
      : '') +
    address() +
    '<div id="pane"></div><div class="bar foot" id="foot"></div>';
  addressBind();
  if (mode === 1) mosaic();
  else if (mode === 2) explorer();
  else analysisView();
  updateSelection();
}
function explorer() {
  $('newTab').onclick = () => openTab();
  q('.tab').forEach((el, i) => {
    el.querySelector('.tabName').onclick = () => activateTab(i);
    const x = el.querySelector('.closeTab');
    if (x) x.onclick = () => closeTab(i);
    dropOn(el, tabs[i].stack[tabs[i].i]);
  });
  let nodes = sortedItems();
  page = min(page, max(0, Math.ceil(nodes.length / 100) - 1));
  let shown = nodes.slice(page * 100, page * 100 + 100);
  $('pane').innerHTML =
    '<div class="bar ribbon">' +
    navButton('mkdir', 'newdir', tr("Создать папку"), !writable(root)) +
    navButton('cutIt', 'cut', tr("Вырезать · Ctrl+X")) +
    navButton('copyIt', 'copy', tr("Копировать · Ctrl+C")) +
    navButton('pasteIt', 'paste', tr("Вставить · Ctrl+V"), !clipBoard || !writable(root)) +
    navButton('renameIt', 'rename', tr("Переименовать · F2")) +
    navButton('trashIt', 'trash', tr("В корзину · Delete")) +
    '<button class="pill ' +
    (allFiles ? 'on' : '') +
    ("\" id=\"recursive\">" + tr("Все файлы") + "</button><select aria-label=\"" + tr("Сортировка") + "\" id=\"sort\">") +
    [
      ['size', tr("Размер")],
      ['name', tr("Имя")],
      ['time', tr("Дата")],
    ]
      .map(
        ([k, v]) => '<option value="' + k + '" ' + (sortBy === k ? 'selected' : '') + '>' + v + '</option>'
      )
      .join('') +
    ("</select><button class=\"tool\" id=\"order\" title=\"" + tr("Обратить сортировку") + "\">") +
    (descending ? '↓' : '↑') +
    ("</button></div><div class=\"fileGrid columnLabels\"><input id=\"pickAll\" type=\"checkbox\" title=\"" + tr("Выделить страницу") + "\"><button data-sort=\"name\">" + tr("Имя") + "</button><button data-sort=\"time\">" + tr("Изменён") + "</button><span>" + tr("Тип") + "</span><button data-sort=\"size\">" + tr("Размер") + "</button><span>" + tr("Доля") + "</span></div><div id=\"rows\" class=\"scroll\"></div>");
  rows(shown, $('rows'), allFiles);
  paginate(nodes.length, page, (p) => {
    page = p;
    drawData();
  });
  $('recursive').onclick = () => {
    allFiles = !allFiles;
    page = 0;
    clearSelection();
    drawData();
  };
  function sort(k, desc) {
    sortBy = k;
    descending = desc;
    page = 0;
    drawData();
  }
  $('order').onclick = () => sort(sortBy, !descending);
  $('sort').onchange = (e) => sort(e.target.value, e.target.value !== 'name');
  q('[data-sort]').forEach((b) => {
    let k = b.dataset.sort;
    if (sortBy === k) b.append(descending ? ' ↓' : ' ↑');
    b.onclick = () => sort(k, k === sortBy ? !descending : k !== 'name');
  });
  $('pickAll').onchange = (e) => selectPage(e.target.checked);
  $('mkdir').onclick = () => nameDialog('mkdir');
  $('copyIt').onclick = () => stash('copy');
  $('cutIt').onclick = () => stash('move');
  $('pasteIt').onclick = () => pasteInto(here);
  $('renameIt').onclick = () => nameDialog('rename');
  $('trashIt').onclick = trashDialog;
}
function rows(nodes, box, full = false, note = null) {
  visibleItems = nodes;
  box.innerHTML =
    nodes
      .map((n, i) => {
        const pct = (100 * n.size) / (here.size || 1);
        return (
          '<div tabindex="0" role="button" class="fileGrid fileRow" title="' +
          esc(pathOf(n)) +
          ("\"><input type=\"checkbox\" aria-label=\"" + tr("Выбрать") + "\"><span class=\"filename\">") +
          icon(n.items ? 'folder' : 'file') +
          '<span class="cut">' +
          esc(n.name) +
          (full ? '<small class="cut">' + esc(pathOf(n.parent)) + '</small>' : '') +
          '</span></span>' +
          (note
            ? '<span class="reason">' + note(n) + '</span>'
            : '<span>' +
              itemDate(n.time) +
              '</span><span class="cut">' +
              (n.items ? tr("Папка") : esc(ext(n).toUpperCase())) +
              '</span>') +
          '<b>' +
          bytes(n.size) +
          '</b><span class="share"><i style="width:' +
          clamp(pct, 0, 100) +
          '%"></i>' +
          pct.toFixed(1).replace('.',language==='en'?'.':',') +
          '%</span></div>'
        );
      })
      .join('') || ("<p class=\"empty\">" + tr("Нет подходящих объектов") + "</p>");
  q('.fileRow', box).forEach((el, i) => {
    el.style.setProperty('--tone', fileTint(nodes[i]));
    bindNode(el, nodes[i]);
  });
}
function paginate(count, current, go) {
  const el = $('foot');
  el.innerHTML =
    ("<span id=\"summary\" class=\"cut\"></span><button id=\"pickedActions\" class=\"pill\" hidden>" + tr("Действия") + " ") +
    icon('more') +
    '</button><button class="pill danger" id="discard" hidden>' +
    icon('trash') +
    (tr("В корзину") + "</button>") +
    (count > 100
      ? '<div class="pages"><button class="tool" id="prev" ' +
        (!current ? 'disabled' : '') +
        '>' +
        icon('back') +
        '</button>' +
        num(current + 1) +
        ' / ' +
        num(Math.ceil(count / 100)) +
        '<button class="tool" id="next" ' +
        ((current + 1) * 100 >= count ? 'disabled' : '') +
        '>' +
        icon('forward') +
        '</button></div>'
      : '');
  if ($('prev')) {
    $('prev').onclick = () => go(current - 1);
    $('next').onclick = () => go(current + 1);
  }
  $('pickedActions').onclick = (e) => openMenu(e, [...selected][0]);
  $('discard').onclick = trashDialog;
}
let tileFilter = -1,
  tileDepth = 2;
function mosaic() {
  $('pane').innerHTML =
    '<div class="bar legend"><button id="depth" class="pill">' +
    (tileDepth === 2 ? tr("Вложенные") : tr("Один уровень")) +
    '</button>' +
    categories.map(([name,color,extensions])=>[tr(name),color,extensions])
      .map(
        ([label, color], i) =>
          '<button data-legend="' +
          i +
          '" style="--tone:' +
          color +
          '" class="' +
          (tileFilter === i ? 'lit' : '') +
          '"><i></i>' +
          label +
          '</button>'
      )
      .join('') +
    '</div><div id="blocks"></div><div id="mapInfo" class="cut"></div>';
  const box = $('blocks'),
    info = $('mapInfo');
  const explain = () => {
    info.textContent =
      tr("Щелчок — выбрать  ·  Двойной — открыть  ·  Правая кнопка — действия  ·  Ctrl — несколько объектов");
  };
  explain();
  $('depth').onclick = () => {
    tileDepth = 3 - tileDepth;
    drawData();
  };
  q('[data-legend]').forEach(
    (el, i) =>
      (el.onclick = () => {
        tileFilter = tileFilter === i ? -1 : i;
        drawData();
      })
  );
  const group = new WeakMap();
  function dominant(n) {
    if (!n.items) return category(n);
    if (!group.has(n)) {
      let a = new Array(8).fill(0);
      for (const child of n.items.slice(0, 40)) a[dominant(child)] += child.size;
      group.set(n, a.indexOf(max(...a)));
    }
    return group.get(n);
  }
  const areas = [];
  function lay(parent, left, top, width, height, depth) {
    const cutoff = depth ? 70 : 150;
    const items = parent.items.slice(0, cutoff).filter((n) => n.size > 0);
    const more = parent.size - items.reduce((s, n) => s + n.size, 0);
    if (more > 0) items.push({ more: true, name: tr("Остальные"), size: more, parent });
    if (!items.length) return;
    function split(start, end, sum, x, y, w, h) {
      if (w < 1 || h < 1) return;
      if (end - start === 1) {
        let n = items[start],
          type = n.more ? 7 : dominant(n),
          inside = depth === 0 && n.items?.length && w > 139 && h > 112 && tileDepth === 2;
        const el = document.createElement('button');
        el.className =
          'tile' +
          (inside ? ' group' : '') +
          (tileFilter !== -1 && type !== tileFilter && !inside ? ' dimmed' : '');
        el.dataset.tile = depth ? 'c' + areas.length : start;
        el.style.cssText =
          'left:' + x + 'px;top:' + y + 'px;width:' + w + 'px;height:' + h + 'px;--c:' + categories[type][1];
        if (w > 51 && h > 23)
          el.innerHTML =
            '<span class="cut">' +
            (n.items && w > 90 ? icon('folder') : '') +
            esc(n.name) +
            '</span>' +
            (h > 47
              ? '<small>' +
                bytes(n.size) +
                (w > 135 ? ' · ' + ((n.size / (here.size || 1)) * 100).toFixed(1) + '%' : '') +
                '</small>'
              : '');
        el.title = n.more ? tr("Показать в Проводнике") : pathOf(n) + ' · ' + bytes(n.size);
        box.append(el);
        areas.push(el);
        if (!n.more) {
          visibleItems.push(n);
          bindNode(el, n);
          el.onmouseenter = () => {
            info.textContent = pathOf(n) + '   ·   ' + bytes(n.size) + ("   " + tr("·   Изменён") + " ") + itemDate(n.time);
            info.title = info.textContent;
          };
          el.onmouseleave = explain;
        } else
          el.onclick = () => {
            switchTo(parent);
            setMode(2);
          };
        if (inside) lay(n, x + 4, y + 52, w - 8, h - 56, depth + 1);
        return;
      }
      let i = start,
        v = 0;
      while (i < end - 1 && (i === start || abs(sum * 0.5 - v - items[i].size) < abs(sum * 0.5 - v)))
        v += items[i++].size;
      const t = v / sum;
      if (w > h) {
        split(start, i, v, x, y, w * t, h);
        split(i, end, sum - v, x + w * t, y, w * (1 - t), h);
      } else {
        split(start, i, v, x, y, w, h * t);
        split(i, end, sum - v, x, y + h * t, w, h * (1 - t));
      }
    }
    split(0, items.length, parent.size, left, top, width, height);
  }
  paginate(0);
  lay(here, 0, 0, box.clientWidth, box.clientHeight, 0);
  if (!areas.length) box.textContent = tr("В этой папке нет данных с ненулевым размером.");
}
