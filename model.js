const $ = (id) => document.getElementById(id),
  q = (selector, root = document) => Array.from(root.querySelectorAll(selector));
const paths = {
  folder: '<path d="M3 19V5q0-1.6 1.6-1.6H10l2.4 3H20q1.6 0 1.6 1.6v11q0 1.5-1.6 1.5H4.6Q3 20.5 3 19Z"/>',
  disk: '<path d="M5 5h14l3 9v4q0 1.6-1.6 1.6H3.6Q2 19.6 2 18v-4zM2 14h20M6 17h.1M9 17h1"/>',
  file: '<path d="M5 3h9l5 5v13H5zM14 3v6h5M8 13h8m-8 4h6"/>',
  search: '<circle cx="10.5" cy="10.5" r="7.5"/><path d="M16 16l5 5"/>',
  down: '<path d="m6 9 6 6 6-6"/>',
  right: '<path d="m9 6 6 6-6 6"/>',
  back: '<path d="M21 12H3m8-8-8 8 8 8"/>',
  stars:
    '<circle cx="12" cy="12" r="3" fill="currentColor"/><ellipse cx="12" cy="12" rx="11.5" ry="5" transform="rotate(-37 12 12)"/><path d="M6 4v3M4.5 5.5h3M17 17v4M15 19h4"/>',
  grid: '<rect x="3" y="3" width="18" height="18" rx="3"/><path d="M12 3v18m0-10h9"/>',
  list: '<path d="M8 5h13M8 12h13M8 19h13M3 5h.2M3 12h.2M3 19h.2"/>',
  minus: '<path d="M5 12h14"/>',
  plus: '<path d="M5 12h14M12 5v14"/>',
  focus:
    '<circle cx="12" cy="12" r="7.5"/><circle cx="12" cy="12" r="2"/><path d="M12 2v3m0 14v3M2 12h3m14 0h3"/>',
  pause: '<path stroke-width="3.5" d="M8 5v14m8-14v14"/>',
  play: '<path d="M6 4v16l13-8z" fill="currentColor"/>',
  eye: '<path d="M2 12s3.7-7 10-7 10 7 10 7-3.7 7-10 7S2 12 2 12Z"/><circle cx="12" cy="12" r="3.15"/>',
  full: '<path d="M4 10V4h6m4 0h6v6m0 4v6h-6m-4 0H4v-6"/>',
  shrink: '<path d="M10 4v6H4m10-6v6h6m0 4h-6v6m-4 0v-6H4"/>',
  label: '<path d="m3 13 10-10h8v8L11 21z"/><circle cx="16.5" cy="7.5" r="1"/>',
  help: '<path d="M7.5 8a4.5 4 0 1 1 7 3.4C13 12.4 12 12 12 15M12 19h.1" stroke-width="2.1"/>',
  chart: '<path d="M4 20v-6m5 6V7m6 13V4m5 16v-9" stroke-width="2.6"/>',
  close: '<path d="m6 6 12 12M6 18 18 6"/>',
  git: '<circle cx="6" cy="5" r="2.4"/><circle cx="18" cy="7" r="2.4"/><circle cx="6" cy="19" r="2.4"/><path d="M6 7.5v9M18 10c0 6-10 2-11 7"/>',
  export: '<path d="M12 3v12m-5-5 5 5 5-5M4 15v5h16v-5"/>',
  upload: '<path d="M12 15V3m-5 5 5-5 5 5M4 15v5h16v-5"/>',
  copy: '<rect x="8" y="8" width="13" height="13" rx="2"/><path d="M16 5V3H3v13h2"/>',
  sort: '<path d="M3 5h11M3 11h8m-8 6h5M18 5v15m-4-4 4 4 4-4"/>',
};
const icon = (k) => '<svg viewBox="0 0 24 24" aria-hidden="true">' + paths[k] + '</svg>';
q('[data-i]').forEach((x) => {
  x.innerHTML = icon(x.dataset.i);
  x.title = x.getAttribute('aria-label') || '';
});
const esc = (x) =>
  String(x).replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]
  );
const clip = (s, n) => (s.length > n ? s.slice(0, n - 1) + '…' : s);
const colors = ['#a8bcd1', '#d8cab3', '#bd9876', '#a299ae', '#839eae', '#b7a499', '#879e98', '#92959a'];
const num = (x) => x.toLocaleString(locale()),
  units = ['Б', 'КБ', 'МБ', 'ГБ', 'ТБ', 'ПБ'];
function bytes(n, html = false) {
  let u = 0;
  while (n >= 1024 && u < 5) {
    u++;
    n /= 1024;
  }
  return (
    n.toLocaleString(locale(), {
      maximumFractionDigits: u ? 1 : 0,
      minimumFractionDigits: u && n < 1000 ? 1 : 0,
    }) + (html ? ' <span>' + tr(units[u]) + '</span>' : ' ' + tr(units[u]))
  );
}
function rng(s) {
  return () => (s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296;
}
function folder(name, parent = null) {
  return { name, parent, children: new Map(), size: 0, files: 0, dirs: 0, time: 0 };
}
function put(root, path, size, time = 0, dir = false, blob = null) {
  let keys = path.split('/').filter((k) => k && k !== '.'),
    node = root;
  for (let i = 0; i < keys.length; i++) {
    const name = keys[i],
      last = i === keys.length - 1;
    if (last && !dir) {
      if (node.children.get(name)?.children) return;
      node.children.set(name, { name, parent: node, size: Math.max(0, +size || 0), time: +time || 0 });
      if (blob) node.children.get(name).blob = blob;
      return;
    }
    if (!node.children.get(name)?.children) node.children.set(name, folder(name, node));
    node = node.children.get(name);
    if (!node.children) return;
  }
}
function finish(root) {
  const queue = [root];
  for (const d of queue) for (const v of d.children.values()) if (v.children) queue.push(v);
  for (let i = queue.length - 1; i >= 0; i--) {
    const n = queue[i];
    n.items = Array.from(n.children.values()).sort((a, b) => b.size - a.size);
    for (const x of n.items) {
      n.size += x.size;
      n.files += x.files ?? 1;
      n.dirs += x.children ? 1 + x.dirs : 0;
      n.time = Math.max(n.time, x.time);
    }
  }
  return root;
}
function* descend(n) {
  const stack = [n];
  while (stack.length) {
    let d = stack.pop();
    for (const x of d.items) {
      yield x;
      if (x.items) stack.push(x);
    }
  }
}
function chain(n) {
  let out = [];
  while (n) {
    out.push(n);
    n = n.parent;
  }
  return out.reverse();
}
const pathOf = (n) =>
  chain(n)
    .map((x) => x.name)
    .join('/');
const ext = (n) => (n.name.includes('.') ? n.name.split('.').pop().toLowerCase() : '—');
let root,
  here,
  mode = 0,
  sortBy = 'size',
  descending = true,
  active = null,
  uiHidden = false,
  playing = !matchMedia('(prefers-reduced-motion: reduce)').matches,
  labels = true;
const tint = (x) => colors[Math.max(0, here.items.indexOf(x)) % colors.length];
let timer;
function toast(msg) {
  clearTimeout(timer);
  $('toast').hidden = false;
  $('toast').textContent = msg;
  timer = setTimeout(() => ($('toast').hidden = true), 3200);
}
