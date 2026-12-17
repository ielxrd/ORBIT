let idleFolders = false,
  auditPage = 0,
  auditFilter = 'idle',
  ageLimit = 180,
  minMB = 100,
  baseline = null;

const auditFilters = [
  ['idle', 'По давности'],
  ['large', 'Крупные файлы'],
  ['dirs', 'Папки'],
  ['dups', 'Возможные копии'],
  ['cache', 'Кэши и сборки'],
  ['setup', 'Архивы и установка'],
  ['changes', 'Изменения'],
];
const dayMs = 86400000;
// Calendar boundaries use the local date, including during DST changes.
function calendarDay(t){
  const d=new Date(t);
  return Date.UTC(d.getFullYear(),d.getMonth(),d.getDate())/dayMs;
}
const localISO=t=>new Date(calendarDay(t)*dayMs).toISOString().slice(0,10);
let ageMode='older', dateSource='latest', firstDay=localISO(Date.now()-180*dayMs),lastDay=localISO(Date.now());
function analyzeTree() {
  const today=calendarDay(Date.now()),
    from=Date.parse(firstDay)/dayMs,to=Date.parse(lastDay)/dayMs,
    ageMatches=t=>{
      if(!t)return false;
      const d=calendarDay(t),age=today-d;
      if(ageMode==='range') return from<=d && d<=to;
      return ageMode==='older'?age>ageLimit:age>=0&&age<=ageLimit;
    },
    threshold = minMB * 1048576,
    items = [],
    same = new Map(),
    notes = new Map();
  let deleted = 0,
    delta = 0,
    missing = null;
  if (auditFilter === 'changes' && baseline?.origin === root.name) {
    const prefix = relative(here) + (here === root ? '' : '/');
    missing = new Map([...baseline.rows].filter(([p]) => p.startsWith(prefix)));
  }
  function consider(n, reason) {
    items.push(n);
    notes.set(n, reason);
  }
  for (const n of descend(here)) {
    if (missing && !n.items) {
      let key = relative(n),
        prev = missing.get(key);
      missing.delete(key);
      const diff = n.size - (prev ?? 0);
      delta += diff;
      if (abs(diff) >= threshold && (diff || prev === undefined))
        consider(
          n,
          (prev === undefined ? tr("Новый файл") : diff > 0 ? tr("Вырос") : tr("Уменьшился")) +
            ' · ' +
            (diff >= 0 ? '+' : '−') +
            bytes(abs(diff))
        );
      continue;
    }
    if (n.size < threshold || n.size === 0) continue;
    if (auditFilter === 'dirs' && n.items) {
      if(!ageMatches(n.time))continue;
      consider(
        n,
        (tr("Последнее изменение")) + ' · ' + itemDate(n.time)
      );
      continue;
    }
    if (
      auditFilter === 'cache' &&
      n.items &&
      /^(cache|caches|\.cache|code cache|gpucache|__pycache__|node_modules|target|\.next|dist|build|temp|tmp)$/i.test(
        n.name
      )
    ) {
      consider(n, tr("Проверьте содержимое · может понадобиться пересборка"));
      continue;
    }
    if(auditFilter==='idle' && !!n.items===idleFolders){
      const t=dateSource==='access'?n.access:dateSource==='modified'?n.time:max(n.access||0,n.time||0);
      if(ageMatches(t)){
        const ago=today-calendarDay(t);
        const reason=t===n.access && dateSource!=='modified'?tr("Доступ"):tr("Изменение");
        consider(n, reason+' · '+itemDate(t)+' · '+ago+(" " + tr("дн."))+(!n.access?(" " + tr("· доступ неизвестен")):''));
      }
    }
    if(n.items) continue;
    if(auditFilter==='large')consider(n,(tr("Изменён") + " ")+itemDate(n.time));
    if (
      auditFilter === 'setup' &&
      n.time &&
      ageMatches(n.time) &&
      (/\.(iso|msi|dmg|zip|7z|rar|tar|gz|cab|msix)$/i.test(n.name) ||
        /^(setup|install).*\.exe$/i.test(n.name))
    )
      consider(n, (tr("Архив или установщик ·") + " ") + itemDate(n.time));
    if (auditFilter === 'dups') {
      const first = same.get(n.size);
      if (!first) same.set(n.size, n);
      else {
        if (!notes.has(first)) consider(first, tr("Одинаковый размер"));
        consider(n, tr("Одинаковый размер"));
      }
    }
  }
  if (missing)
    for (const size of missing.values()) {
      delta -= size;
      deleted++;
    }
  items.sort((a, b) => b.size - a.size);
  const matches = new Set(items);
  let total = 0;
  for (const n of items) if (!n.items || !chain(n.parent).some((x) => matches.has(x))) total += n.size;
  const possible=auditFilter==='dups'?total-[...same.values()].reduce((sum,n)=>sum+(notes.has(n)?n.size:0),0):total;
  return { items, notes, total, delta, deleted, possible };
}
function analysisView() {
  const { items, notes, total, delta, deleted, possible } = analyzeTree();
  const history = auditFilter === 'changes',
    compare = auditFilter === 'dups';
  const age = ['idle', 'setup', 'dirs'].includes(auditFilter);
  const risk = ['setup', 'cache'].includes(auditFilter) ? tr("Средний риск") : tr("Нужна проверка");
  const header = history
    ? baseline?.origin === root.name
      ? (tr("Снимок от") + " ") +
        itemDate(baseline.saved) +
        (" " + tr("· изменений на") + " ") +
        (delta < 0 ? '−' : '+') +
        bytes(abs(delta)) +
        (" " + tr("· исчезло") + " ") +
        num(deleted) +
        (" " + tr("файлов"))
      : tr("Выберите прошлый снимок ORBIT этого же источника.")
    : compare
      ? root.native || root.source === 'Локально'
        ? tr("Выберите два файла одного размера для побайтовой проверки.")
        : tr("Совпадение размера не доказывает идентичность. Для сверки откройте локальную папку.")
      : auditFilter === 'idle'
        ? tr("Дата доступа в Windows может быть неточной. Старые файлы могут быть важны.")
        : auditFilter === 'dirs'
          ? tr("Для папки учитывается последняя известная дата изменения внутри неё.")
          : auditFilter === 'cache'
            ? tr("Имена папок дают лишь подсказку. Внутри могут находиться исходные данные.")
            : tr("Сначала проверьте содержимое и путь. Системные файлы могут быть необходимы.");
  $('pane').innerHTML =
    '<div class="filterTabs">' +
    auditFilters
      .map(
        ([id, label]) =>
          '<button class="' +
          (id === auditFilter ? 'lit' : '') +
          '" data-filter="' +
          id +
          '">' +
          tr(label) +
          '</button>'
      )
      .join('') +
    '</div><div class="bar filterLine"><div><strong>' +
    bytes(total) +
    ("</strong><span> " + tr("в выборке ·") + " ") +
    num(items.length) +
    (" " + tr("объектов") + "</span></div><label>" + tr("От") + " <select id=\"threshold\">") +
    [0, 1, 10, 50, 100, 500, 1024, 5120]
      .map(
        (x) =>
          '<option value="' +
          x +
          '" ' +
          (x === minMB ? 'selected' : '') +
          '>' +
          (x ? bytes(x * 1048576) : tr("1 Б")) +
          '</option>'
      )
      .join('') +
    '</select></label>' +
    (auditFilter === 'idle'
      ? '<button class="pill ' +
        (idleFolders ? 'on' : '') +
        ("\" id=\"idleFolders\" title=\"" + tr("Переключить между файлами и папками") + "\">") +
        (idleFolders ? tr("Папки") : tr("Файлы")) +
        icon('refresh') +
        '</button>'
      : '') +
    (auditFilter==='idle'?("<select id=\"dateSource\" aria-label=\"" + tr("Какая дата учитывается") + "\">")+
      [['latest',tr("Последняя активность")],['modified',tr("Изменение")],['access',tr("Доступ")]].map(([v,n])=>'<option value="'+v+'" '+(v===dateSource?'selected':'')+'>'+n+'</option>').join('')+'</select>':'')+
    (age
      ? ("<select id=\"ageMode\" aria-label=\"" + tr("Период") + "\">")+[['older',tr("Старше")],['recent',tr("За последние")],['range',tr("Период")]].map(([v,n])=>'<option value="'+v+'" '+(v===ageMode?'selected':'')+'>'+n+'</option>').join('')+'</select>'+
       (ageMode==='range'?("<input id=\"fromDay\" type=\"date\" aria-label=\"" + tr("С") + "\" value=\"")+firstDay+("\"> — <input id=\"toDay\" type=\"date\" aria-label=\"" + tr("По") + "\" value=\"")+lastDay+'">':
      ("<select id=\"age\" aria-label=\"" + tr("Возраст") + "\">") +
        [30, 90, 91, 180, 365, 730]
          .map(
            (x) =>
              '<option ' + (x === ageLimit ? 'selected' : '') + ' value="' + x + '">' + x + ' '+plural(x,[tr("день"),tr("дня"),tr("дней")])+'</option>'
          )
          .join('') +
        '</select>')
      : '') +
    (history
      ? ("<input id=\"compareFile\" type=\"file\" accept=\".json\" hidden><button class=\"pill\" id=\"loadPrevious\">" + tr("Сравнить") + "</button><button id=\"now\" class=\"pill\">" + tr("Сохранить") + "</button>")
      : '') +
    (compare && (root.native || root.source === 'Локально')
      ? ("<button class=\"pill\" id=\"verify\">" + tr("Сверить пару") + "</button>")
      : '') +
    '</div><div class="note">' +
    (age && ageMode==='range'&&(!firstDay||!lastDay||lastDay<firstDay)?(tr("Проверьте границы периода.") + " "):'')+
    (compare?(tr("Можно освободить до") + " ")+bytes(possible)+(" " + tr("при совпадении содержимого.") + " "):auditFilter==='idle'?(tr("Объём выборки не гарантирует освобождение места.") + " "):'')+
    esc(header) +
    ("</div><div class=\"fileGrid columnLabels\"><input id=\"pickAll\" type=\"checkbox\" title=\"" + tr("Выбрать страницу") + "\"><span>" + tr("Имя и путь") + "</span><span class=\"reason\">" + tr("Причина и риск") + "</span><span>" + tr("Размер") + "</span><span>" + tr("Доля") + "</span></div><div id=\"rows\" class=\"scroll\"></div>");
  auditPage = min(auditPage, max(0, Math.ceil(items.length / 100) - 1));
  rows(items.slice(auditPage * 100, auditPage * 100 + 100), $('rows'), true, (n) => {
    const high =
      /(^|\/)(windows|program files( \(x86\))?|programdata|system volume information|\.git|appdata|boot|efi)(\/|$)|\.(sys|dll)$/i.test(
        pathOf(n)
      );
    return (
      '<small class="' +
      (high ? 'high' : '') +
      '">' +
      (high ? tr("Высокий риск") : risk) +
      '</small>' +
      esc(notes.get(n))
    );
  });
  $('pickAll').onchange = (e) => selectPage(e.target.checked);
  paginate(items.length, auditPage, (p) => {
    auditPage = p;
    drawData();
  });
  const rerun = () => {
    clearSelection();
    auditPage = 0;
    drawData();
  };
  q('[data-filter]').forEach(
    (b) =>
      (b.onclick = () => {
        auditFilter = b.dataset.filter;
        rerun();
      })
  );
  $('threshold').onchange = (e) => {
    minMB = Number(e.target.value);
    rerun();
  };
  if ($('idleFolders'))
    $('idleFolders').onclick = () => {
      idleFolders = !idleFolders;
      rerun();
    };
  if($('ageMode'))$('ageMode').onchange=e=>{ageMode=e.target.value;rerun()};
  if($('dateSource'))$('dateSource').onchange=e=>{dateSource=e.target.value;rerun()};
  if($('fromDay')){
    $('fromDay').onchange=e=>{firstDay=e.target.value;rerun()};
    $('toDay').onchange=e=>{lastDay=e.target.value;rerun()};
  }
  if ($('age'))
    $('age').onchange = (e) => {
      ageLimit = Number(e.target.value);
      rerun();
    };
  if ($('verify')) $('verify').onclick = verifyPair;
  if (history) {
    $('now').onclick = saveSnapshot;
    $('loadPrevious').onclick = () => $('compareFile').click();
    $('compareFile').onchange = async (e) => {
      try {
        let f = e.target.files[0];
        if (!f) return;
        const obj = JSON.parse(await f.text());
        if (obj.orbit !== 1 || obj.name !== root.name || !Array.isArray(obj.rows))
          throw Error(tr("Нужен снимок того же диска или папки."));
        const rows = new Map();
        for (const [k, size] of obj.rows)
          if (size !== null) {
            if (typeof k !== 'string' || !Number.isFinite(size) || size < 0) throw Error(tr("Ошибка данных."));
            rows.set(k, size);
          }
        baseline = { origin: root.name, rows, saved: obj.saved || f.lastModified };
        rerun();
      } catch (err) {
        toast(err.message);
      }
    };
  }
}
async function verifyPair() {
  const [a, b] = selected;
  if (selected.size !== 2 || a.size !== b.size) return toast(tr("Выберите два файла одинакового размера."));
  if (!root.native && (!a.blob || !b.blob)) return toast(tr("Для сверки откройте исходную папку на компьютере."));
  dialog(tr("Сравнение содержимого"), ("<progress id=\"compareWait\"></progress><p>" + tr("Читаем оба файла…") + "</p>"));
  try {
    let match = true;
    if (root.native) match = await requestFiles('compare', [a, b]);
    else
      for (let i = 0; i < a.size; i += 1048576) {
        const [x, y] = await Promise.all(
          [a, b].map(async (n) => new Uint8Array(await n.blob.slice(i, i + 1048576).arrayBuffer()))
        );
        if (!x.every((v, k) => v === y[k])) {
          match = false;
          break;
        }
      }
    if (!dlg.open || !$('compareWait')) return;
    dialog(
      match ? tr("Содержимое совпадает") : tr("Файлы отличаются"),
      line(tr("Первый"), pathOf(a)) +
        line(tr("Второй"), pathOf(b)) +
        ("<p>" + tr("Побайтовая проверка завершена. Обе копии сохранены.") + "</p>")
    );
    selectOnly(null);
  } catch (e) {
    errorScreen(e);
  }
}
