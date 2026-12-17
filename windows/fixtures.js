// Test-only, injected by Playwright. Never bundled with the app.
() => {
function example() {
  const d = folder('C:');
  d.capacity = 512 * 1024 ** 3;
  d.source = 'Test fixture';
  d.demo = true;
  const rand = rng(219);
  const entries = [
    [
      'Видео',
      112.7,
      516,
      'Путешествия|Монтаж|Съёмки 4K|Проекты|Архив|Таймлапсы',
      'mp4 mov mkv',
      'Исландия|Океан|Панорама|Трейлер|Камера',
    ],
    [
      'Приложения',
      76.4,
      3875,
      'Blender|Steam|DaVinci Resolve|Figma|Obsidian|VS Code|Chrome',
      'dll pak exe bin',
      'resources|data|installer|engine',
    ],
    [
      'Репозитории',
      54.2,
      7382,
      'project-horizon|orbit|website|cloud-api|design-kit|bot|playground',
      'tsx js json py glsl css html wasm',
      'index|styles|shader|utils|model|graph|renderer',
    ],
    [
      'Фотографии',
      39.8,
      4601,
      'Семья|Камера|Портреты|Италия|Норвегия|Обои',
      'jpg raw png heic',
      'IMG|DSC|photo',
    ],
    [
      'Загрузки',
      26.5,
      917,
      'Софт|Дистрибутивы|Архивы|Ассеты|Макеты',
      'zip rar pdf iso dmg',
      'backup|setup|textures|assets',
    ],
    [
      'Музыка',
      15.3,
      1462,
      'Ambient|Electronic|Плейлисты|Сэмплы|Записи',
      'flac mp3 wav',
      'Night|Sunrise|Nebula|Orion',
    ],
    [
      'Документы',
      8.9,
      1124,
      'Работа|Учёба|Наука|Личные|Книги',
      'pdf docx xlsx txt',
      'Отчёт|План|Записи|Статья',
    ],
  ];
  entries.forEach(([group, gib, N, sections, extensions, names], i) => {
    let w = Array.from({ length: N }, () => 0.035 + rand() ** 9 * 2),
      sum = w.reduce((x, y) => x + y),
      taken = 0,
      total = Math.round(gib * 1024 ** 3);
    if (i === 0) {
      w[0] = w[1] = 1.7;
      sum = w.reduce((x, y) => x + y);
    }
    const pick = (a) => a[Math.floor(rand() * a.length)];
    for (let j = 0; j < N; j++) {
      let size = j === N - 1 ? total - taken : Math.round((total * w[j]) / sum);
      taken += size;
      let name =
        pick(names.split('|')) + '_' + String(j + 1).padStart(4, '0') + '.' + pick(extensions.split(' '));
      let sub = pick(sections.split('|')) + '/';
      if (i === 2)
        sub +=
          pick(['src', 'build', 'assets', 'tests', 'packages', 'docs']) +
          '/' +
          pick(['lib', 'ui', 'core', 'data', 'api', 'shared']) +
          '/';
      else if (N > 800 && rand() < 0.78) sub += 'vol-' + ((j % 14) + 1) + '/';
      if (i === 1 && sub.startsWith('Chrome/')) sub = sub.replace('vol-1/', 'Cache/');
      const age = Math.floor(rand() * 400) + (sub.startsWith('Архив/') ? 380 : 0);
      put(d, group + '/' + sub + name, size, Date.now() - age * 86400000);
    }
  });
  return finish(d);
}
function demoArchive() {
  const d = folder('D:');
  d.source = 'Test fixture';
  d.capacity = 1024 ** 4;
  d.demo = true;
  const random = rng(84310);
  for (const [type, ext, count] of [
    ['Архив', 'zip', 230],
    ['Фильмы', 'mkv', 92],
    ['Фотобанк', 'raw', 480],
    ['Звук', 'wav', 120],
    ['Резервные копии', '7z', 62],
  ]) {
    for (let i = 0; i < count; i++)
      put(
        d,
        type + '/' + (2020 + (i % 5)) + '/Orbit_' + (i + 1) + '.' + ext,
        Math.floor((random() ** 3 + 0.001) * 1024 ** 3 * (ext === 'mkv' ? 11 : 1)),
        Date.now() - Math.floor(random() * 900 + 185) * 86400000
      );
  }
  return finish(d);
}
function editDemo(op, nodes, dest, name) {
  function clone(n, parent) {
    const copy = { ...n, parent };
    delete copy.children;
    if (n.items) copy.items = n.items.map((x) => clone(x, copy));
    return copy;
  }
  if (
    (dest && nodes.some((n) => dest.items.some((x) => x.name === n.name))) ||
    (name && (dest || nodes[0].parent).items.some((n) => n.name === name))
  )
    throw Error('Это имя уже занято.');
  if (op === 'mkdir')
    dest.items.push({ name, parent: dest, items: [], size: 0, time: Date.now(), dirs: 0, files: 0 });
  for (const n of nodes) {
    if (op === 'rename') n.name = name;
    if (op === 'move' || op === 'trash') n.parent.items.splice(n.parent.items.indexOf(n), 1);
    if (op === 'move') {
      n.parent = dest;
      dest.items.push(n);
    }
    if (op === 'copy') dest.items.push(clone(n, dest));
    if (op === 'trash') {
      for (const t of tabs) t.stack = t.stack.map((x) => (chain(x).includes(n) ? n.parent : x));
      for (const f of favorites) if (chain(f).includes(n)) favorites.delete(f);
    }
  }
  for (const source of library.values())
    if (source.demo) {
      const dirs = [source, ...Array.from(descend(source)).filter((n) => n.items)];
      for (const d of dirs.reverse()) {
        d.size = d.files = d.dirs = d.time = 0;
        d.items.sort((a, b) => b.size - a.size);
        structures.delete(d);
        for (const c of d.items) {
          spaceCache.delete(c);
          d.size += c.size;
          d.files += c.files ?? 1;
          d.dirs += c.items ? 1 + c.dirs : 0;
          d.time = max(d.time, c.time || 0);
        }
      }
    }
  fieldRoot = null;
}

  const first=example(), second=demoArchive();
  if (typeof hostRequest==='function') {
    // Use the real UI over a known dataset for renderer comparisons.
    first.source=second.source='На компьютере';
  } else {
    first.name='Диск C:'; second.name='Диск D:';
    first.native=second.native=true;
    // Simulate file operations in memory without touching disk.
    requestFiles=async(op,nodes,dest,name)=>editDemo(op,nodes,dest,name);
    refreshTree=(_,next)=>{switchTo(here);next?.()};
  }
  show(first);
  registerRoot(second);
}
