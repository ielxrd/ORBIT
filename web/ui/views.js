const dlg = $('dialog');
let cancelTask = null;
function close() {
  if (typeof busy !== 'undefined' && busy) return;
  if (cancelTask) {
    cancelTask();
    cancelTask = null;
  }
  if (dlg.open) dlg.close();
}
dlg.oncancel = (e) => {
  e.preventDefault();
  close();
};
dlg.onclick = (e) => {
  if (e.target === dlg) close();
};
function dialog(title, html, wide = false) {
  $('hint').hidden = true;
  dlg.classList.toggle('wide', wide);
  $('content').innerHTML =
    '<div class="head"><h2>' +
    esc(title) +
    ("</h2><button aria-label=\"" + tr("Закрыть") + "\" id=\"dismiss\">") +
    icon('close') +
    '</button></div>' +
    html;
  $('dismiss').onclick = close;
  if (!dlg.open) dlg.showModal();
  dlg.scrollTop = 0;
}
function line(name, value) {
  return '<div class="detail"><span>' + esc(name) + '</span><b>' + esc(value) + '</b></div>';
}
function authorCredit() {
  const author = document.querySelector('meta[name="author"]').content;
  return '<p class="credit">ORBIT 2.0.6 · '+tr('Автор')+' <b>'+esc(author)+'</b></p>';
}
function help() {
  dialog(
    tr("Управление"),
    ("<button class=\"pill\" id=\"settings\">" + tr("Настройки графики и дисков") + "</button><p>" + tr("Выберите планету, звезду или подпись, чтобы подлететь к папке или файлу. Повторный щелчок по файлу открывает сведения. В полёте можно перехватить управление колесом или перетаскиванием.") + "</p><p>" + tr("Чёрная дыра обозначает корень. В корне она открывает аналитику, а из вложенной папки возвращает к общему виду. На карте видны крупнейшие элементы. Полное дерево доступно через список и поиск.") + "</p>") +
      [
        [tr("Вращать карту"), tr("Левая кнопка мыши")],
        [tr("Перемещать карту"), tr("Правая кнопка мыши")],
        [tr("Открыть источник"), 'Ctrl O / ⌘ O'],
        [tr("Масштаб"), tr("Колесо у курсора")],
        [tr("К папке выше"), tr("Esc / ← в заголовке")],
        [tr("В корень"), tr("Логотип ORBIT")],
        [tr("Вид"), '1 / 2 / 3 / 4'],
        [tr("Поиск"), 'Ctrl K / ⌘ K'],
        [tr("Пауза"), tr("Пробел")],
        [tr("Подписи / сброс ракурса"), 'L / R'],
        [tr("Скрыть интерфейс"), 'H'],
        [tr("Вернуть интерфейс"), tr("H, Esc или двойной щелчок")],
        [tr("Во весь экран"), 'F'],
      ]
        .map(([a, b]) => line(a, b))
        .join('') +
      ("<p>" + tr("Проводник и мозаика поддерживают выделение через Ctrl и Shift, правую кнопку мыши и перенос в папку. В Проводнике двойной щелчок открывает объект. Ctrl+T создаёт вкладку, Ctrl+L открывает путь, F2 меняет имя.") + "</p><p>" + tr("Данные хранятся в этой вкладке. Для повторного открытия сохраните снимок в меню «Открыть». Единицы размеров двоичные, 1 КБ = 1024 Б.") + "</p>")
  );
  $('settings').onclick=preferences;
  $('content').insertAdjacentHTML('beforeend',authorCredit());
}
function entry(n, i, total = 0, path = false, color = colors[i % colors.length]) {
  const amount = total ? (n.size / total) * 100 : 0;
  return (
    '<button class="entry" style="--c:' +
    color +
    '" data-index="' +
    i +
    '">' +
    icon(n.items ? 'folder' : 'file') +
    '<div>' +
    esc(n.name) +
    (path
      ? '<small>' + esc(pathOf(n.parent)) + '</small>'
      : n.items
        ? '<small>' + num(n.files) + ' ' + plural(n.files, [tr("файл"), tr("файла"), tr("файлов")]) + '</small>'
        : '') +
    '</div>' +
    (total
      ? '<span class="track"><i style="width:' +
        clamp(amount, 0, 100) +
        '%"></i></span><em>' +
        amount.toFixed(1).replace('.',language==='en'?'.':',') +
        '%</em>'
      : '') +
    '<b>' +
    bytes(n.size) +
    '</b></button>'
  );
}
function bindEntries(container, items) {
  q('[data-index]', container).forEach((b) => (b.onclick = () => openNode(items[b.dataset.index])));
}
function details(n) {
  const url = pathOf(n);
  dialog(
    n.name,
    line(tr("Размер"), bytes(n.size)) +
      line(tr("Байт"), num(n.size)) +
      line(tr("Тип"), ext(n)) +
      (n.access ? line(tr("Последний доступ"), new Date(n.access).toLocaleString(locale())) : '') +
      (n.time && !isNaN(new Date(n.time)) ? line(tr("Изменён"), new Date(n.time).toLocaleString(locale())) : '') +
      line(tr("Путь"), url) +
      '<button class="pill" id="copy">' +
      icon('copy') +
      (tr("Скопировать путь") + "</button><button id=\"locate\" class=\"primary\">") +
      icon('folder') +
      (tr("К папке файла") + "</button>")
  );
  attachPreview(n);
  $('copy').onclick = async () => {
    try {
      await navigator.clipboard.writeText(url);
      $('copy').textContent = tr("Скопировано");
    } catch {
      const sel = getSelection();
      sel.removeAllRanges();
      sel.selectAllChildren(q('.detail b', dlg).at(-1));
      $('copy').textContent = tr("Скопируйте выделенный путь");
    }
  };
  $('locate').onclick = () => {
    close();
    transition = null;
    enter(n.parent);
    setMode(2);
    let i = sortedItems().indexOf(n);
    page = Math.floor(i / 100);
    drawData();
    const el = q('.fileRow', $('data'))[i % 100];
    if (!el) return;
    selectOnly(n);
    el.style.background = '#7186e32b';
    el.focus();
    el.scrollIntoView({ block: 'nearest' });
  };
}
function analysisData() {
  const extensions = new Map(),
    big = [];
  for (const n of descend(here)) {
    if (n.items) continue;
    if (big.length < 10 || n.size > big[9].size) {
      big.push(n);
      big.sort((x, y) => y.size - x.size);
      if (big.length > 10) big.pop();
    }
    let k = ext(n);
    extensions.set(k, (extensions.get(k) || 0) + n.size);
  }
  return { big, types: [...extensions.entries()].sort((a, b) => b[1] - a[1]).slice(0, 8) };
}
function analytics() {
  const { big, types } = analysisData();
  dialog(
    (tr("Аналитика ·") + " ") + here.name,
    '<div class="cards">' +
      [
        [bytes(here.size), tr("Объём")],
        [num(here.files), tr("Файлы")],
        [num(here.dirs), tr("Папки")],
      ]
        .map(([v, k]) => '<div><strong>' + v + '</strong><span class="info">' + k + '</span></div>')
        .join('') +
      '</div>' +
      ("<div class=\"cols\"><div><h3>" + tr("По расширению") + "</h3>") +
      types
        .map(
          ([k, v], i) =>
            '<button class="entry type" style="--c:' +
            colors[i] +
            '"><i class="dot"></i><div>' +
            esc(k === '—' ? tr("Без расширения") : '.' + k) +
            '</div><span class="track"><i style="width:' +
            (v / (types[0][1] || 1)) * 100 +
            '%"></i></span><b>' +
            bytes(v) +
            '</b></button>'
        )
        .join('') +
      ("</div><div><h3>" + tr("Крупнейшие папки") + "</h3><div id=\"topDirs\"></div></div></div><h3>" + tr("Самые большие файлы") + "</h3><div id=\"topFiles\"></div>") +
      ("<button id=\"viewAll\" class=\"primary\">" + tr("Все файлы") + " ") +
      icon('right') +
      '</button>',
    true
  );
  for (const [id, items] of [
    ['topDirs', here.items.filter((n) => n.items).slice(0, 6)],
    ['topFiles', big],
  ]) {
    $(id).innerHTML = items.map((n, i) => entry(n, i, 0, !n.items)).join('') || ("<p>" + tr("Нет элементов") + "</p>");
    bindEntries($(id), items);
  }
  q('.type').forEach((el, i) => (el.onclick = () => search(types[i][0])));
  $('viewAll').onclick = () => {
    close();
    setMode(2);
    allFiles = true;
    sortBy = 'size';
    descending = true;
    drawData();
  };
}
function search(extension = null) {
  if (typeof extension !== 'string') extension = null;
  const scope = extension ? here : root;
  dialog(
    extension ? (tr("Расширение ·") + " ") + extension : (tr("Поиск по") + " ") + scope.name,
    ("<input type=\"search\" autocomplete=\"off\" id=\"term\" placeholder=\"" + tr("Имя файла или папки") + "\" aria-label=\"" + tr("Поиск") + "\"><p id=\"found\"></p><div class=\"scroll\" id=\"results\"></div>")
  );
  let input = $('term');
  input.focus();
  let timeout;
  function update() {
    const s = input.value.trim().toLowerCase();
    let count = 0,
      items = [];
    for (const n of descend(scope)) {
      if (extension && (n.items || ext(n) !== extension)) continue;
      if (s && !n.name.toLowerCase().includes(s)) continue;
      count++;
      if (items.length < 100 || n.size > items[99].size) {
        items.push(n);
        items.sort((a, b) => b.size - a.size);
        if (items.length > 100) items.pop();
      }
    }
    $('found').textContent = (tr("Найдено") + " ") + num(count) + (count > 100 ? (" " + tr("· 100 крупнейших")) : '');
    $('results').innerHTML = items.map((n, i) => entry(n, i, 0, true)).join('');
    bindEntries($('results'), items);
  }
  input.oninput = () => {
    clearTimeout(timeout);
    timeout = setTimeout(() => {
      if ($('term') === input) update();
    }, 120);
  };
  input.onkeydown = (e) => {
    if (e.key === 'Enter') {
      clearTimeout(timeout);
      update();
      $('results').firstElementChild?.click();
    }
  };
  update();
}
function sortedItems() {
  let items = allFiles ? Array.from(descend(here)).filter((x) => !x.items) : here.items.slice();
  return items.sort(
    (a, b) =>
      (descending ? -1 : 1) *
      (sortBy === 'name' ? a.name.localeCompare(b.name, locale(), { numeric: true }) : a[sortBy] - b[sortBy])
  );
}
