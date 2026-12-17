let menu = null,
  busy = false,
  operationSeq = 0;
const pendingOps = new Map();
function descriptor(n) {
  return { scan: originOf(n).scan, rel: relative(n), dir: !!n.items, size: n.size, time: n.time };
}
function requestFiles(op, nodes, dest, name, text = false) {
  return new Promise((resolve, reject) => {
    const id = ++operationSeq;
    const request = { op, items: nodes.map(descriptor), dest: dest ? descriptor(dest) : null, name, text };
    if (JSON.stringify(request).length > 300000) return reject(Error(tr("Выберите меньше объектов.")));
    pendingOps.set(id, { resolve, reject });
    hostRequest('fs', id, request);
  });
}
function receiveFileOp(p) {
  const h = pendingOps.get(p.id);
  if (!h) return;
  pendingOps.delete(p.id);
  if (p.error) h.reject(Error(p.error));
  else h.resolve(p.value);
}
function clearSelection() {
  selected.clear();
  anchorNode = null;
  dismissMenu();
}
function selectOnly(n) {
  clearSelection();
  if (n) selected.add(n);
  anchorNode = n;
  updateSelection();
}
function selectPage(on) {
  for (let n of visibleItems) {
    if (on) selected.add(n);
    else selected.delete(n);
  }
  updateSelection();
}
function selectionRoots() {
  return [...selected].filter((n) => !chain(n.parent).some((parent) => selected.has(parent)));
}
function updateSelection() {
  if (!mode || !$('summary')) return;
  const picks = selectionRoots(),
    total = picks.reduce((v, n) => v + n.size, 0),
    ok = writable(root);
  q('[data-node]', $('pane')).forEach((el) => {
    const active = selected.has(el.nodeRef);
    el.classList.toggle('picked', active);
    const check = el.querySelector('input');
    if (check) check.checked = active;
  });
  if ($('pickAll'))
    $('pickAll').checked = visibleItems.length > 0 && visibleItems.every((v) => selected.has(v));
  $('summary').textContent =
    (picks.length
      ? (tr("Выбрано") + " ") + num(picks.length) + ' · ' + bytes(total)
      : num(here.files) + (" " + tr("файлов ·") + " ") + bytes(here.size)) +
    (!ok ? ("   " + tr("/   Только чтение")) : '');
  $('pickedActions').hidden = !picks.length;
  $('discard').hidden = !ok || !picks.length;
  for (const id of ['cutIt', 'copyIt', 'renameIt', 'trashIt'])
    if ($(id)) $(id).disabled = !ok || !selected.size || (id === 'renameIt' && selected.size !== 1);
}
function bindNode(el, n) {
  el.nodeRef = n;
  el.dataset.node = 'true';
  el.onclick = (e) => {
    if (e.shiftKey && anchorNode && visibleItems.includes(anchorNode)) {
      const a = visibleItems.indexOf(anchorNode),
        b = visibleItems.indexOf(n);
      if (!e.ctrlKey) selected.clear();
      visibleItems.slice(min(a, b), max(a, b) + 1).forEach((v) => selected.add(v));
    } else if (e.ctrlKey || e.metaKey || e.target.matches('input')) {
      if (selected.has(n)) selected.delete(n);
      else selected.add(n);
      anchorNode = n;
    } else selectOnly(n);
    updateSelection();
  };
  el.ondblclick = (e) => {
    if (!e.target.matches('input')) openNode(n);
  };
  el.onkeydown = (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      e.stopPropagation();
      openNode(n);
    }
  };
  el.oncontextmenu = (e) => {
    e.preventDefault();
    if (!selected.has(n)) selectOnly(n);
    openMenu(e, n);
  };
  el.draggable = writable(n);
  el.ondragstart = (e) => {
    if (!selected.has(n)) selectOnly(n);
    dragging = selectionRoots();
    e.dataTransfer.effectAllowed = 'copyMove';
    e.dataTransfer.setData('text/plain', pathOf(n));
  };
  el.ondragend = () => (dragging = null);
  if (n.items) dropOn(el, n);
}
function dropOn(el, n) {
  el.ondragover = (e) => {
    if (!dragging) return;
    e.preventDefault();
    e.stopPropagation();
    el.classList.add('drop');
    e.dataTransfer.dropEffect = e.ctrlKey ? 'copy' : 'move';
  };
  el.ondragleave = () => el.classList.remove('drop');
  el.ondrop = (e) => {
    if (!dragging) return;
    e.preventDefault();
    e.stopPropagation();
    el.classList.remove('drop');
    let picks = dragging;
    dragging = null;
    confirmChange(e.ctrlKey ? 'copy' : 'move', picks, n);
  };
}
function dismissMenu() {
  menu?.remove();
  menu = null;
}
document.addEventListener(
  'pointerdown',
  (e) => {
    if (menu && !menu.contains(e.target)) dismissMenu();
  },
  true
);
window.addEventListener('blur', dismissMenu);
function canLaunch(n) {
  return (
    root.native &&
    !n.items &&
    /^(txt|pdf|rtf|docx|xlsx|pptx|odt|ods|jpg|jpeg|png|bmp|heic|gif|webp|mp4|mov|mkv|avi|webm|wav|ogg|mp3|m4a|flac)$/.test(
      ext(n)
    )
  );
}
function openMenu(e, n) {
  dismissMenu();
  if (!n) return;
  let commands = [
    ['folder', n.items ? tr("Открыть папку") : tr("Сведения и просмотр"), () => openNode(n)],
    n.items && [
      'plus',
      tr("В новой вкладке"),
      () => {
        openTab(n);
        setMode(2);
      },
    ],
    ['focus', tr("В Проводнике ORBIT"), () => locateNode(n)],
    [
      'stars',
      tr("Показать в галактике"),
      () => {
        switchTo(n.parent);
        setMode(0);
        if (!mode) fly(n);
      },
    ],
    canLaunch(n) && ['file', tr("Открыть в приложении"), () => requestFiles('open', [n]).catch(errorScreen)],
    root.native && ['disk', tr("Показать в Windows"), () => requestFiles('reveal', [n]).catch(errorScreen)],
    [
      'copy',
      tr("Скопировать путь"),
      async () => {
        try {
          await navigator.clipboard.writeText(pathOf(n));
          toast(tr("Путь скопирован"));
        } catch {
          details(n);
        }
      },
    ],
    writable(n) && ['copy', tr("Копировать"), () => stash('copy')],
    writable(n) && ['cut', tr("Вырезать"), () => stash('move')],
    writable(n) && n.items && clipBoard && ['paste', tr("Вставить сюда"), () => pasteInto(n)],
    writable(n) && selected.size === 1 && ['rename', tr("Переименовать"), () => nameDialog('rename')],
    writable(n) && ['trash', tr("В корзину"), trashDialog],
  ].filter(Boolean);
  menu = document.createElement('div');
  menu.className = 'menu glass';
  menu.innerHTML = commands
    .map(
      ([key, label]) =>
        '<button class="' + (key === 'trash' ? 'danger' : '') + '">' + icon(key) + label + '</button>'
    )
    .join('');
  document.body.append(menu);
  q('button', menu).forEach(
    (b, i) =>
      (b.onclick = () => {
        dismissMenu();
        commands[i][2]();
      })
  );
  menu.style.left = clamp(e.clientX, 8, innerWidth - menu.offsetWidth - 8) + 'px';
  menu.style.top = clamp(e.clientY, 8, innerHeight - menu.offsetHeight - 8) + 'px';
}
function locateNode(n) {
  switchTo(n.parent);
  setMode(2);
  const idx = sortedItems().indexOf(n);
  page = Math.floor(idx / 100);
  drawData();
  selectOnly(n);
  q('.fileRow')[idx % 100]?.scrollIntoView({ block: 'nearest' });
}
function managerKeys(e) {
  if (busy || e.target.matches('input,textarea,select')) return true;
  if (menu && e.code === 'Escape') {
    dismissMenu();
    return true;
  }
  if (!mode) return false;
  const ctrl = e.ctrlKey || e.metaKey;
  const keys = ctrl
    ? {
        KeyA: () => selectPage(true),
        KeyT: () => {
          openTab();
          setMode(2);
        },
        KeyW: () => closeTab(tabIndex),
        KeyL: editPath,
        KeyC: () => stash('copy'),
        KeyX: () => stash('move'),
        KeyV: () => pasteInto(here),
        KeyN: () => nameDialog('mkdir'),
      }
    : e.altKey
      ? { ArrowLeft: () => historyGo(-1), ArrowRight: () => historyGo(1) }
      : {
          F2: () => nameDialog('rename'),
          Delete: trashDialog,
          ...(root.native ? { F5: () => refreshTree(root) } : {}),
          ...(selected.size ? { Escape: () => selectOnly(null) } : {}),
        };
  if (!keys[e.code]) return false;
  e.preventDefault();
  keys[e.code]();
  return true;
}
function stash(op) {
  if (!selected.size || !writable(root)) return;
  clipBoard = { op, picks: selectionRoots() };
  if ($('pasteIt')) $('pasteIt').disabled = false;
  toast((op === 'move' ? (tr("К перемещению ·") + " ") : (tr("К копированию ·") + " ")) + clipBoard.picks.length + (" " + tr("объектов")));
}
function pasteInto(dest) {
  if (clipBoard) confirmChange(clipBoard.op, clipBoard.picks, dest);
}
function nameDialog(op) {
  if (!writable(root) || (op === 'rename' && selected.size !== 1)) return;
  let n = op === 'rename' ? [...selected][0] : null;
  dialog(
    n ? tr("Переименовать") : tr("Новая папка"),
    '<p>' +
      esc(pathOf(n || here)) +
      ("</p><input id=\"newName\" placeholder=\"" + tr("Имя") + "\" maxlength=\"255\" value=\"") +
      esc(n?.name || '') +
      '"><button class="primary" id="acceptName">' +
      (n ? tr("Переименовать") : tr("Создать")) +
      '</button>'
  );
  const input = $('newName');
  input.select();
  input.onkeydown = (e) => {
    if (e.key === 'Enter') $('acceptName').click();
  };
  $('acceptName').onclick = () => {
    const name = input.value.trim();
    if (!name || /[<>:"/\\|?*]|\.$/.test(name) || (here.items.some((x) => x.name === name) && !n)) {
      input.setCustomValidity(tr("Введите допустимое свободное имя"));
      input.reportValidity();
      return;
    }
    runChange(op, n ? [n] : [], n ? null : here, name);
  };
}
function trashDialog() {
  if (selected.size && writable(root)) confirmChange('trash', selectionRoots());
}
function confirmChange(op, nodes, dest = null) {
  if (
    !nodes.length ||
    !nodes.every(writable) ||
    (dest &&
      (!writable(dest) ||
        nodes.some((n) => chain(dest).includes(n))))
  )
    return toast(tr("Выберите другую папку назначения."));
  const label = { trash: tr("Переместить в корзину"), copy: tr("Копировать"), move: tr("Переместить") }[op];
  dialog(
    label + ' · ' + bytes(nodes.reduce((v, n) => v + n.size, 0)),
    ("<p>" + tr("Объектов выбрано") + " ") +
      nodes.length +
      '</p><div class="scroll review">' +
      nodes.map((n) => line(pathOf(n), bytes(n.size))).join('') +
      '</div>' +
      (dest
        ? line(tr("Куда"), pathOf(dest))
        : ("<p>" + tr("Папки будут перемещены со всем содержимым, включая недоступные при сканировании файлы. Если Windows предложит безвозвратное удаление, отмените операцию.") + "</p>")) +
      ("<div class=\"bar\"><button id=\"cancelChange\" class=\"pill\">" + tr("Отмена") + "</button><button class=\"primary ") +
      (dest ? '' : 'warn') +
      '" id="confirmChange">' +
      label +
      '</button></div>'
  );
  $('cancelChange').onclick = close;
  $('cancelChange').focus();
  $('confirmChange').onclick = () => runChange(op, nodes, dest);
}
function transferFlow(from, to) {
  return (
    '<div class="transfer"><b>' +
    esc(clip(from.name, 14)) +
    '</b><span>' +
    Array.from(
      { length: 42 },
      (_, i) =>
        '<i style="--dy:' + Math.round(sin(i * 48) * 11) + 'px;animation-delay:-' + i * 0.137 + 's"></i>'
    ).join('') +
    '</span><b>' +
    esc(clip(to.name, 14)) +
    '</b></div>'
  );
}
function refreshTree(base, after = null) {
  if(base.drive && typeof mounted!=='undefined' && mounted.get(base.drive)===base){
    if(base.scan){
      hostRequest('cancel',base.scan,{forget:true});sessions.delete(base.scan);base.scan=null;
    }
    startVolume(base,true);
    if(!atlas.active){drawSide();drawData()}
    after?.();return;
  }
  const path = relative(here),
    current = root;
  beginScan(base.drive, base, (tree) => {
    registerRoot(tree);
    if (current === base) {
      root = tree;
      switchTo(choosePath(tree, path) || tree, false);
    } else {
      drawSide();
      drawData();
    }
    after?.();
  });
}
async function runChange(op, nodes, dest, name) {
  if (busy) return;
  if (nodes.length > 256) return errorScreen(Error(tr("За раз можно обработать до 256 объектов.")));
  if (!root.native) return;
  if(!writable(root)||nodes.some(n=>!writable(n))||(dest&&!writable(dest)))return toast(tr("Дождитесь проверки карты."));
  const crossing = dest && nodes.length && originOf(nodes[0]) !== originOf(dest);
  close();
  busy = true;
  dialog(
    tr("Файловая операция"),
    (crossing ? transferFlow(originOf(nodes[0]), originOf(dest)) : '') +
      ("<progress></progress><p>" + tr("Дождитесь завершения операции Windows.") + "</p>")
  );
  $('dismiss').hidden = true;
  const targets = [
    ...new Set([...(dest ? [originOf(dest)] : []), ...(op === 'copy' ? [] : nodes.map(originOf))]),
  ];
  let reason = '';
  try {
    await requestFiles(op, nodes, dest, name);
  } catch (e) {
    reason = e.message;
  }
  busy = false;
  clipBoard = null;
  close();
  const next = () => {
    let base = targets.shift();
    if(base?.watching)next();
    else if (base) refreshTree(base, next);
    else if (reason) dialog(tr("Проверьте результат"), '<p>' + esc(reason) + '</p>');
    else toast(tr("Операция завершена"));
  };
  next();
}
async function attachPreview(n) {
  if (!n.blob && !root.native) return;
  if (root.native) {
    const reveal = document.createElement('button');
    reveal.className = 'pill';
    reveal.textContent = tr("Показать в Windows");
    reveal.onclick = () => requestFiles('reveal', [n]).catch(errorScreen);
    if (canLaunch(n)) {
      const launch = document.createElement('button');
      launch.className = 'pill';
      launch.textContent = tr("Открыть в приложении");
      launch.onclick = () => requestFiles('open', [n]).catch(errorScreen);
      $('content').append(launch);
    }
    $('content').append(reveal);
  }
  const media = {
    jpg: 'image/jpeg',
    jpeg: 'image/jpeg',
    webp: 'image/webp',
    png: 'image/png',
    gif: 'image/gif',
    mp4: 'video/mp4',
    webm: 'video/webm',
    mp3: 'audio/mpeg',
    wav: 'audio/wav',
    ogg: 'audio/ogg',
  }[ext(n)];
  const text = /^(txt|csv|json|js|css|html|py|rs|md|log|xml|yaml|toml|tsx|ts|ini)$/i.test(ext(n));
  if (!text && typeof media !== 'string') return;
  const el = document.createElement('div');
  el.className = 'preview';
  $('content').insertBefore(el, $('copy'));
  if (!text && n.size > 16777216 && root.native) {
    el.textContent = tr("Файл больше 16 МБ. Откройте его в приложении Windows.");
    return;
  }
  try {
    const file =
      n.blob ||
      new Blob(
        [Uint8Array.from(atob(await requestFiles('preview', [n], null, null, text)), (c) => c.charCodeAt(0))],
        { type: media || 'text/plain' }
      );
    if (!el.isConnected) return;
    if (text) {
      const pre = document.createElement('pre');
      pre.textContent = (await file.slice(0, 131072).text()) + (n.size > 131072 ? '\n…' : '');
      el.append(pre);
    } else {
      const tag = document.createElement(media.startsWith('image') ? 'img' : media.split('/')[0]);
      tag.controls = true;
      tag.src = URL.createObjectURL(file);
      tag.onerror = () => (el.textContent = tr("Формат не поддерживается."));
      el.append(tag);
      const obs = new MutationObserver(() => {
        if (!dlg.open || !el.isConnected) {
          URL.revokeObjectURL(tag.src);
          tag.removeAttribute('src');
          obs.disconnect();
        }
      });
      obs.observe(dlg, { attributes: true, childList: true, subtree: true });
    }
  } catch (e) {
    el.textContent = e.message;
  }
}
