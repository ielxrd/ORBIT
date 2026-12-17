function sources() {
  if (typeof desktopSources === 'function') return desktopSources();
  dialog(
    tr("Открыть"),
    [
      ['folder', tr("Папка на устройстве"), tr("Локальный проект или каталог")],
      ['git', tr("Репозиторий GitHub"), tr("Дерево файлов публичного репозитория")],
      ['upload', tr("Импорт снимка"), tr("CSV из WizTree или JSON из ORBIT")],
      ...(root.waiting?[]:[['export', tr("Сохранить снимок"), tr("Имена, размеры и даты в JSON")]]),
    ]
      .map(
        ([i, k, v]) =>
          '<button class="choice">' +
          icon(i) +
          '<span>' +
          k +
          '<small>' +
          v +
          '</small></span>' +
          icon('right') +
          '</button>'
      )
      .join('') +
      ("<p>" + tr("Папки и снимки обрабатываются в браузере. Содержимое читается локально при предпросмотре и сравнении. Для целого диска экспортируйте дерево файлов из WizTree или запустите scan.py из архива ORBIT на своём компьютере.") + "</p>")
  );
  $('content').insertAdjacentHTML('beforeend','<button class="pill" id="sourceSettings">'+tr("Настройки графики и дисков")+(language==='ru'?' · English':'')+'</button>');
  $('sourceSettings').onclick=preferences;
  q('.choice').forEach(
    (el, i) =>
      (el.onclick = [
        () => $('files').click(),
        github,
        () => $('load').click(),
        saveSnapshot,
      ][i])
  );
}
function errorScreen(e) {
  dialog(
    tr("Не удалось открыть"),
    '<p>' + esc(e.message || e) + ("</p><button id=\"again\" class=\"primary\">" + tr("Выбрать другой источник") + "</button>")
  );
  $('again').onclick = sources;
}
const tick = () => new Promise((r) => setTimeout(r, 0));
async function importTask(name, task) {
  close();
  dialog(
    name,
    ("<p id=\"step\">" + tr("Подготовка дерева файлов…") + "</p><progress id=\"progress\"></progress><button id=\"stop\" class=\"pill\">" + tr("Отмена") + "</button>")
  );
  const controller = new AbortController();
  cancelTask = () => controller.abort();
  $('stop').onclick = close;
  const report = async (i, total) => {
    if (controller.signal.aborted) throw Error(tr("Отменено"));
    $('step').textContent = (tr("Обработано") + " ") + num(i) + (total ? (" " + tr("из") + " ") + num(total) : '');
    if (total) $('progress').value = i / total;
    await tick();
  };
  try {
    await tick();
    const obj = await task(report, controller.signal);
    if (controller.signal.aborted) return;
    if (!obj || !obj.children.size) throw Error(tr("В источнике нет доступных папок и файлов."));
    cancelTask = null;
    show(finish(obj));
    toast(
      num(obj.files) +
        ' ' +
        plural(obj.files, [tr("файл"), tr("файла"), tr("файлов")]) +
        ' · ' +
        bytes(obj.size) +
        (obj.skipped ? (" " + tr("· пропущено") + " ") + obj.skipped : '')
    );
  } catch (e) {
    if (!controller.signal.aborted) {
      cancelTask = null;
      errorScreen(
        e.message === 'Failed to fetch'
          ? new Error(
              tr("Браузер не смог связаться с GitHub. Проверьте соединение или откройте локальную копию репозитория.")
            )
          : e
      );
    }
  }
}
function localFiles(list) {
  if (!list.length) return;
  importTask(tr("Открытие папки"), async (report) => {
    const name = list[0].webkitRelativePath.split('/')[0] || tr("Выбранные файлы"),
      d = folder(name);
    d.source = 'Локально';
    for (let i = 0; i < list.length; i++) {
      const f = list[i],
        path = f.webkitRelativePath;
      put(d, path ? path.slice(path.indexOf('/') + 1) : f.name, f.size, f.lastModified, false, f);
      if (i % 3000 === 0) await report(i, list.length);
    }
    return d;
  });
}
$('files').onchange = (e) => {
  localFiles(Array.from(e.target.files));
  e.target.value = '';
};
function github() {
  dialog(
    tr("Репозиторий GitHub"),
    ("<input id=\"repo\" placeholder=\"" + tr("владелец/репозиторий") + "\" aria-label=\"" + tr("Репозиторий GitHub") + "\" spellcheck=\"false\"><p>" + tr("Вставьте ссылку или имя публичного репозитория. Браузер запросит дерево основной ветки напрямую у api.github.com. Размеры указаны без истории Git. Подмодули и содержимое Git LFS не загружаются.") + "</p><button class=\"primary\" id=\"fetch\">" + tr("Построить карту") + "</button>")
  );
  $('repo').focus();
  $('repo').onkeydown = (e) => {
    if (e.key === 'Enter') $('fetch').click();
  };
  $('fetch').onclick = () => {
    const text = $('repo')
      .value.trim()
      .replace(/^https?:\/\/(www\.)?github\.com\//i, '')
      .replace(/\/$/, '')
      .replace(/\.git$/i, '');
    if (!/^[a-zA-Z0-9_-]+\/[a-zA-Z0-9._-]+$/.test(text) || /\/(\.|\.\.)$/.test(text)) {
      $('repo').setCustomValidity(tr("Введите владельца и имя проекта через /"));
      $('repo').reportValidity();
      $('repo').oninput = () => $('repo').setCustomValidity('');
      return;
    }
    importTask(tr("Получение дерева GitHub"), async (report, signal) => {
      const response = await fetch('https://api.github.com/repos/' + text + '/git/trees/HEAD?recursive=1', {
        signal,
        credentials: 'omit',
        referrerPolicy: 'no-referrer',
      });
      if (!response.ok)
        throw Error(
          response.status === 403 || response.status === 429
            ? tr("Достигнут лимит GitHub API. Откройте локальную копию проекта.")
            : (tr("GitHub не вернул дерево. Проверьте адрес и публичный доступ. Код") + " ") + response.status
        );
      const meta = await response.json();
      if (meta.truncated)
        throw Error(tr("GitHub прислал неполное дерево. Для точного анализа выберите локальную папку проекта."));
      const d = folder(text);
      d.github = true;
      d.source = 'GitHub';
      for (let i = 0; i < meta.tree.length; i++) {
        const n = meta.tree[i];
        if (n.type === 'blob' || n.type === 'tree') put(d, n.path, n.size, 0, n.type === 'tree');
        if (i % 5000 === 0) await report(i, meta.tree.length);
      }
      return d;
    });
  };
}
function saveSnapshot() {
  const rows = [];
  for (const n of descend(root))
    if (!n.items || !n.items.length)
      rows.push([
        chain(n)
          .slice(1)
          .map((x) => x.name)
          .join('/'),
        n.items ? null : n.size,
        n.time,
      ]);
  let file = new Blob(
    [
      JSON.stringify({
        orbit: 1,
        saved: Date.now(),
        name: root.name,
        capacity: root.capacity,
        skipped: root.skipped,
        rows,
      }),
    ],
    { type: 'application/json' }
  );
  let a = document.createElement('a');
  a.href = URL.createObjectURL(file);
  a.download = 'Orbit.json';
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 3000);
  close();
}
function splitCSV(line, sep) {
  let quoted = false,
    word = '',
    parts = [];
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (c === '"') {
      if (quoted && line[i + 1] === '"') {
        word += '"';
        i++;
      } else quoted = !quoted;
    } else if (c === sep && !quoted) {
      parts.push(word.trim());
      word = '';
    } else word += c;
  }
  parts.push(word.trim());
  return parts;
}
async function wizTree(text, report) {
  const lines = text.split(/\r?\n/);
  let header, delim, start, idx;
  for (let i = 0; i < min(18, lines.length) && !header; i++) {
    for (let sep of [',', ';', '\t']) {
      const fields = splitCSV(lines[i], sep).map((x) => x.toLowerCase().replace(/\s+/g, ' '));
      let size = fields.findIndex((x) => /^(size|размер)(\b|\s|$)/.test(x));
      let file = fields.findIndex((x) =>
        /^(file ?name|name|full path|file path|path|имя файла|полное имя|имя|путь|полный путь)$/.test(x)
      );
      if (size >= 0 && file >= 0) {
        header = fields;
        delim = sep;
        start = i + 1;
        idx = {
          size,
          file,
          attr: fields.findIndex((x) => /attr|атриб/.test(x)),
          date: fields.findIndex((x) => /modifi|измен/.test(x)),
        };
        break;
      }
    }
  }
  if (!header)
    throw Error(
      tr("Нужен CSV с полным путём и размером в байтах. В WizTree выберите экспорт всех файлов в CSV.")
    );
  const d = folder('WizTree'),
    bad = () => d.skipped++;
  d.source = 'WizTree CSV';
  d.skipped = 0;
  for (let i = start; i < lines.length; i++) {
    if (i % 4000 === 0) await report(i, lines.length);
    if (!lines[i].trim()) continue;
    const cols = splitCSV(lines[i], delim),
      raw = cols[idx.file]?.replaceAll('\\', '/');
    if (!raw) {
      bad();
      continue;
    }
    const attr = cols[idx.attr] || '',
      isDir = raw.endsWith('/') || /D/i.test(attr) || (/^\d+$/.test(attr) && +attr & 16);
    const digits = String(cols[idx.size]).replace(/[\s.,]/g, '');
    if (!isDir && !/^\d+$/.test(digits)) {
      bad();
      continue;
    }
    const date = Date.parse(cols[idx.date]) || 0;
    put(d, raw, +digits, date, !!isDir);
  }
  if (d.children.size === 1) {
    const first = [...d.children.values()][0];
    if (first.children) {
      first.parent = null;
      first.source = d.source;
      first.skipped = d.skipped;
      return first;
    }
  }
  return d;
}
function importFile(file) {
  if (!file) return;
  importTask(tr("Чтение снимка"), async (report) => {
    const buf = await file.arrayBuffer(),
      bytes = new Uint8Array(buf);
    let text = new TextDecoder(bytes[0] === 255 && bytes[1] === 254 ? 'utf-16le' : 'utf-8').decode(buf);
    if (text.includes('�') && !/json$/i.test(file.name)) text = new TextDecoder('windows-1251').decode(buf);
    if (!text.trimStart().startsWith('{')) return wizTree(text, report);
    const a = JSON.parse(text);
    if (a.orbit !== 1 || typeof a.name !== 'string' || !Array.isArray(a.rows))
      throw Error(tr("Это не снимок ORBIT."));
    const d = folder(a.name);
    d.source = 'Снимок JSON';
    d.skipped = Number(a.skipped) || 0;
    if (Number.isFinite(a.capacity) && a.capacity > 0) d.capacity = a.capacity;
    let i = 0;
    for (let [path, size, time] of a.rows) {
      if (typeof path !== 'string' || (size !== null && (!Number.isFinite(size) || size < 0)))
        throw Error(tr("Повреждённая строка в снимке."));
      put(d, path, size, time, size === null);
      if (++i % 4000 === 0) await report(i, a.rows.length);
    }
    return d;
  });
}
$('load').onchange = (e) => {
  importFile(e.target.files[0]);
  e.target.value = '';
};
document.ondragover = (e) => e.preventDefault();
document.ondrop = (e) => {
  e.preventDefault();
  const items = Array.from(e.dataTransfer.items),
    first = items[0]?.webkitGetAsEntry?.();
  if (first?.isDirectory) {
    importTask(tr("Открытие папки"), async (report) => {
      const d = folder(first.name);
      d.source = 'Локально';
      let count = 0;
      const queue = [[first, '']];
      for (const [dir, base] of queue) {
        const reader = dir.createReader();
        for (;;) {
          const entries = await new Promise((ok, fail) => reader.readEntries(ok, fail));
          if (!entries.length) break;
          await Promise.all(
            entries.map(async (e) => {
              let p = base + e.name;
              if (e.isDirectory) {
                put(d, p, 0, 0, true);
                queue.push([e, p + '/']);
              } else {
                const f = await new Promise((yes, no) => e.file(yes, no));
                put(d, p, f.size, f.lastModified, false, f);
              }
            })
          );
          count += entries.length;
          if (count % 500 < entries.length) await report(count);
        }
      }
      return d;
    });
  } else if (e.dataTransfer.files.length === 1 && /\.(csv|json)$/i.test(e.dataTransfer.files[0].name))
    importFile(e.dataTransfer.files[0]);
  else localFiles(Array.from(e.dataTransfer.files));
};
