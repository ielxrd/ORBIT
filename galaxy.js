const TAU = Math.PI * 2,
  { sin, cos, sqrt, exp, abs, min, max, pow, hypot } = Math,
  clamp = (x, l = 0, h = 1) => max(l, min(h, x)),
  mix = (a, b, t) => a + (b - a) * t,
  smooth = (t) => t * t * (3 - 2 * t);
const surface = $('space');
const zero = [0, 0, 0],
  add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]],
  sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]],
  mul = (a, t) => [a[0] * t, a[1] * t, a[2] * t],
  dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2],
  cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]],
  length3 = (a) => sqrt(dot(a, a)),
  unit = (a) => mul(a, 1 / max(1e-30, length3(a))),
  blend = (a, b, t) => add(a, mul(sub(b, a), t));
let W,
  H,
  dpr,
  cx,
  cy,
  R,
  stars = [],
  clusters = [],
  angle = 0,
  tilt = 0,
  zoom = 1,
  goal = 1,
  clock = 0,
  previous = 0,
  transition = null,
  ready = false,
  panX = 0,
  panY = 0,
  targetX = 0,
  targetY = 0,
  X,
  Y,
  S,
  render;
const unitDistance = 3.45;
let pivot = zero,
  baseDistance = unitDistance,
  fastDraw = false,
  cam,
  pose,
  focusBody = null,
  spaceCache = new WeakMap(),
  frameCache,
  orbitYaw = 0,
  orbitPitch = 0;

function resize() {
  frame.key = null;
  W = innerWidth;
  H = innerHeight;
  dpr = min(devicePixelRatio || 1, 2, sqrt(3.2e6 / W / H));
  surface.width = Math.round(W * dpr);
  surface.height = Math.round(H * dpr);
  const inset = uiHidden ? 0 : parseFloat(getComputedStyle($('side')).width) + W * 0.032;
  cx = (W + inset) * 0.5;
  cy = H * 0.507;
  R = min((W - inset) * 0.328, H * 0.346);
  if (mode === 1 && here) drawData();
}
const ivory = [1, 0.939, 0.829],
  ice = [0.806, 0.884, 1],
  pale = [0.956, 0.97, 1];
const spectra = [
  [
    [1, 0.905, 0.724],
    [0.707, 0.825, 1],
    [1, 0.68, 0.422],
    [0.96, 0.97, 1],
    [0.84, 0.92, 1],
  ],
  [
    [0.25, 0.57, 0.94],
    [0.23, 0.67, 0.72],
    [0.48, 0.67, 0.89],
  ],
  [
    [0.96, 0.687, 0.406],
    [0.68, 0.754, 0.85],
    [0.99, 0.85, 0.67],
    [0.558, 0.71, 0.714],
  ],
  [
    [0.77, 0.698, 0.61],
    [0.64, 0.645, 0.7],
    [0.568, 0.518, 0.48],
  ],
  [
    [0.89, 0.43, 0.207],
    [0.79, 0.334, 0.115],
    [0.87, 0.569, 0.336],
  ],
  [
    [0.48, 0.82, 0.96],
    [0.56, 0.714, 0.96],
    [0.408, 0.795, 0.795],
  ],
  [
    [0.83, 0.354, 0.17],
    [0.96, 0.541, 0.245],
    [0.91, 0.261, 0.151],
  ],
  [
    [0.42, 0.59, 0.79],
    [0.35, 0.664, 0.74],
    [0.515, 0.44, 0.69],
  ],
];
function scatter(rand) {
  const a = rand() * TAU,
    h = rand() * 2 - 1,
    w = sqrt(1 - h * h);
  return [w * cos(a), h, w * sin(a)];
}
function pathSeed(key, s) {
  for (let j = 0; j < s.length; j++) key = Math.imul(key ^ s.charCodeAt(j), 16777619);
  key = Math.imul(key ^ (key >>> 16), 0x7feb352d);
  return (key ^ (key >>> 15)) >>> 0;
}
const structures = new WeakMap();
function structure(n) {
  let g = structures.get(n);
  if (g) return g;
  const rand = rng(spec(n).seed);
  const axis = scatter(rand),
    crossAxis = unit(cross(axis, scatter(rand))),
    up = cross(axis, crossAxis);
  const shape = rand(),
    curl = 0.19 + rand() * 0.78;
  const branches = Array.from({ length: 2 + Math.floor(rand() * 4) }, (_, j) => {
    const side = j < 2 ? mul(axis, j ? -1 : 1) : scatter(rand);
    return { side, arc: mul(scatter(rand), curl), reach: 0.65 + 0.78 * rand(), width: 0.12 + 0.31 * rand() };
  });
  g = { axis, crossAxis, up, shape, branches, chosen: [] };
  structures.set(n, g);
  return g;
}
// Select well-spaced major bodies, then grow irregular filaments with
// independent orientation, cross-section and curvature in each directory.
function branchPosition(parent, i) {
  const g = structure(parent),
    major = !parent.parent;
  for (let j = g.chosen.length; j <= min(i, 95); j++) {
    const rand = rng(pathSeed(spec(parent).seed, '@' + j));
    let at,
      best = -1e9;
    const top = j < 8;
    for (let trial = 0; trial < (top ? 20 : 3); trial++) {
      const b = g.branches[(j + Math.floor(rand() * g.branches.length)) % g.branches.length];
      const t = 0.28 + 0.98 * rand(),
        velocity = mul(b.side, t * b.reach);
      let point = add(add(velocity, mul(b.arc, t * t - 0.27)), mul(scatter(rand), b.width * (0.48 + rand())));
      if (g.shape > 0.72 || (major && top)) point = mul(scatter(rand), 0.58 + rand() * 0.78);
      else if (g.shape > 0.39) {
        const u = (rand() - 0.5) * 3.2;
        point = add(
          add(mul(g.axis, u * 0.78), mul(g.crossAxis, 0.69 * sin(u * 1.77))),
          mul(scatter(rand), rand() * 0.6)
        );
      }
      const size = length3(point);
      point = mul(
        point,
        clamp(size, major ? 0.74 : top ? 0.49 : 0.27, major ? 1.49 : 1.36) / max(0.001, size)
      );
      const [x, y, z] = point;
      const projected = unitDistance / (unitDistance - z);
      let score = 0,
        dist = 2.2;
      for (const other of g.chosen) {
        const [a, b, c] = sub(point, other),
          d = sqrt(a * a + b * b + c * c);
        dist = min(dist, d + 0.12 * min(hypot(a, b), hypot(a, c), hypot(b, c)));
        if (top && d < 0.44) score -= 0.9;
      }
      if (top) {
        score -= 3 * max(0, abs(y) * projected - 0.87, abs(x) * projected - 1.29);
        score -= 1.7 * max(0, 0.46 - hypot(x, y) * projected);
        score -= 0.8 * max(0, 0.36 - hypot(z, y));
      }
      score += min(dist, major ? 1.17 : 0.81) + rand() * 0.14;
      if (score > best) {
        best = score;
        at = point;
      }
    }
    g.chosen.push(at);
  }
  return g.chosen[i] || mul(scatter(rng(pathSeed(spec(parent).seed, '+' + i))), 1.2);
}
// A rigid local tilt for each group. Reuse 16 rotations, never integrate
// positions, and freeze the local frames while flying between deep folders.
let driftTime=0;
const tilts=Array.from({length:16},(_,i)=>({phase:i*TAU/8,amount:i<8?.009:.029}));
function advanceDrift(dt){
  driftTime=(driftTime+dt)%24;
  const t=TAU*driftTime/24;
  for(const a of tilts){
    const roll=a.amount*(sin(t+a.phase)-sin(a.phase));
    const yaw=.73*a.amount*(cos(t+a.phase)-cos(a.phase));
    a.c=cos(roll);a.s=sin(roll);a.u=cos(yaw);a.v=sin(yaw);
  }
}
advanceDrift(0);
// Shared rotation around the disk centre. Fixed seeds and a closed path
// guarantee bounded motion even after hours of continuous playback.
const groupTilts=new WeakMap();
function groupTilt(disk){
  let a=groupTilts.get(disk);
  if(!a){
    const seed=pathSeed(157,disk.name);
    a={phase:TAU*(seed%97)/97,speed:1+((seed>>>9)%2),tick:-1};
    groupTilts.set(disk,a);
  }
  if(a.tick!==driftTime){
    const t=TAU*driftTime/24;
    const r=.012*sin(t*a.speed)*cos(a.phase)+.009*sin(t)*sin(a.phase);
    const y=.011*sin(t)*cos(a.phase)-.008*sin(t*a.speed)*sin(a.phase);
    a.c=cos(r);a.s=sin(r);a.u=cos(y);a.v=sin(y);a.tick=driftTime;
  }
  return a;
}
function rotateSystem(a,p,out){
  const x=a.u*p[0]+a.v*p[2], y=p[1], z=a.u*p[2]-a.v*p[0];
  out[0]=x*a.c-y*a.s;out[1]=x*a.s+y*a.c;out[2]=z;
  return out;
}
function drift(m){
  if(m.tick===driftTime)return m;
  const a=m.tilt, x=m.rest[0], y=m.rest[1], z=m.rest[2];
  const h=a.u*x+a.v*z;
  m.at[0]=a.c*h-a.s*y;
  m.at[1]=a.s*h+a.c*y;
  m.at[2]=a.u*z-a.v*x;
  if(m.disk)rotateSystem(groupTilt(m.disk),m.at,m.at);
  m.tick=driftTime;
  return m;
}
function spec(n) {
  if (!n.parent) return { at: zero, ratio: 1, seed: pathSeed(512, n.name), rank: -1 };
  let m = spaceCache.get(n);
  if (m) return drift(m);
  const parent = n.parent,
    i = parent.items.indexOf(n),
    parentSeed = spec(parent).seed, seed = pathSeed(parentSeed, n.name),
    rand = rng(seed);
  const at = branchPosition(parent, i);
  const ratio = (n.items ? 0.239 + 0.107 * rand() : 0.091 + 0.039 * rand()) * (i >= 9 ? 0.64 : 1);
  const kind = [0, 3, 7, 0, 1, 4, 0, 2, 5, 3, 6, 0, 1, 0, 7, 4][Math.floor(rand() * 16)];
  const radius =
    (kind === 0 ? 0.077 : kind === 2 ? 0.145 : kind === 7 ? 0.153 : 0.12) *
    (0.76 + 0.56 * rand()) *
    (n.items ? 1 : 0.69);
  const spectrum = spectra[kind],
    tone = spectrum[Math.floor(rand() * spectrum.length)];
  const tilt=tilts[parent.parent?8+(parentSeed&7):seed&7];
  m = { at:at.slice(), rest:at, disk:parent.parent?null:parent, tilt, seed, ratio, kind, radius, rank: i, tone };
  spaceCache.set(n, m);
  return drift(m);
}
// Floating origin keeps sub-file scales precise, even far from the galactic centre.
function frameAt(anchor) {
  const frames = new Map();
  let n = anchor,
    frame = { at: zero, scale: 1 };
  frames.set(n, frame);
  while (n.parent) {
    const s = spec(n),
      scale = frame.scale / s.ratio;
    frame = { at: sub(frame.at, mul(s.at, scale)), scale };
    n = n.parent;
    frames.set(n, frame);
  }
  return frames;
}
function locate(n, frames = frameCache) {
  const hit = frames.get(n);
  if (hit) return hit;
  const p = locate(n.parent, frames),
    s = spec(n);
  const result = { at: add(p.at, mul(s.at, p.scale)), scale: p.scale * s.ratio };
  frames.set(n, result);
  return result;
}
function viewAxes(yaw, pitch) {
  const right = [cos(yaw), 0, -sin(yaw)],
    back = [sin(yaw) * cos(pitch), sin(pitch), cos(yaw) * cos(pitch)];
  return { right, down: cross(back, right), back };
}
function standard(n) {
  const d = spec(n),
    centered = n === root;
  if (centered) return { node: n, at: zero, d: unitDistance, yaw: 0, pitch: 0 };
  // Keep the parent off the optical axis when flying to foreground systems.
  const [x, y, z] = d.at,
    xy = hypot(x, y);
  const a = clamp(Math.atan2(xy, z) - 1.12, -0.78, 0.65);
  const pitch = Math.asin((sin(a) * y) / max(xy, 0.0001));
  const yaw = Math.atan2((sin(a) * x) / max(xy, 0.0001), cos(a));
  return { node: n, at: zero, d: n.items ? unitDistance : unitDistance * 0.23, yaw, pitch };
}
function setPose(to) {
  pivot = zero;
  baseDistance = unitDistance;
  pose = to;
  angle = orbitYaw = to.yaw;
  tilt = orbitPitch = to.pitch;
  zoom = goal = unitDistance / to.d;
  panX = panY = targetX = targetY = 0;
  frame.key = null;
}
// End an automatic flight exactly at its current position before passing control to the mouse.
function takeControl() {
  if (!transition) return;
  transition = null;
  pivot = pose.at;
  baseDistance = pose.d;
  orbitYaw = angle = pose.yaw;
  orbitPitch = tilt = pose.pitch;
  zoom = goal = 1;
  panX = panY = targetX = targetY = 0;
  frame.key = null;
}
function fly(n) {
  const from = pose,
    to = standard(n);

  const ref = chain(from.node).length > chain(n).length ? from.node : n;
  const frames = frameAt(ref),
    f = locate(from.node, frames),
    g = locate(n, frames);
  const a = { at: add(f.at, mul(from.at, f.scale)), d: f.scale * from.d };
  const b = { at: g.at, d: g.scale * to.d };
  const delta = sub(b.at, a.at),
    len = length3(delta),
    span = Math.log(b.d / a.d);
  const yaw = Math.atan2(sin(to.yaw - from.yaw), cos(to.yaw - from.yaw));
  // Geodesic of the upper half-plane (position, distance). For far siblings
  // the camera pulls back, passes between the two systems and approaches again.
  const run = 1.35 * len;
  const arc = run > 0.0001 * max(a.d, b.d);
  const origin = arc ? (run * run + (b.d - a.d) * (b.d + a.d)) / (2 * run) : 0;
  const t0 = Math.asinh(-origin / a.d),
    t1 = Math.asinh((run - origin) / b.d);
  const seconds = clamp(0.85 + 0.6 * (arc ? t1 - t0 : abs(span)), 0.94, 6.8);
  transition = {
    node: n,
    elapsed: 0,
    seconds,
    from,
    to,
    ref,
    a,
    b,
    delta,
    span,
    yaw,
    run,
    arc,
    t0,
    t1,
    rad: hypot(origin, a.d),
  };
  active = null;
  $('hint').hidden = true;
}
function advance(dt) {
  if (transition) {
    const t = transition;
    t.elapsed += min(dt, 0.065);
    const u = clamp(t.elapsed / t.seconds);
    const k = u * u * u * (10 + u * (-15 + 6 * u)),
      { a, b, delta, span, from, to } = t;
    const { arc, t0, t1, rad, run } = t;
    const phase = mix(t0, t1, k),
      invCosh = 1 / Math.cosh(phase);
    const d = arc ? rad * invCosh : a.d * exp(span * k);
    // Evaluate offsets relative to the closer endpoint for deep trees.
    const w = arc ? (a.d * Math.sinh(k * (t1 - t0)) * invCosh) / run : k;
    const back = arc ? (b.d * Math.sinh((1 - k) * (t1 - t0)) * invCosh) / run : 1 - k;
    const at = w < 0.5 ? add(a.at, mul(delta, w)) : sub(b.at, mul(delta, back));
    pose = { node: t.ref, at, d, yaw: from.yaw + t.yaw * k, pitch: mix(from.pitch, to.pitch, k) };
    if (u >= 1) {
      transition = null;
      setPose(to);
      enter(to.node, true);
    }
    return;
  }
  const a = 1 - exp(-dt * 13);
  const follow = (v, g, eps) => (abs(v - g) < eps ? g : mix(v, g, a));
  zoom = follow(zoom, goal, 0.0001);
  panX = follow(panX, targetX, 0.02);
  panY = follow(panY, targetY, 0.02);
  orbitYaw = follow(orbitYaw, angle, 0.00004);
  orbitPitch = follow(orbitPitch, tilt, 0.00004);
  const basis = viewAxes(orbitYaw, orbitPitch);
  pose = {
    node: pose.node,
    at: add(
      pivot,
      mul(add(mul(basis.right, panX), mul(basis.down, panY)), -baseDistance / (unitDistance * R * zoom))
    ),
    d: baseDistance / zoom,
    yaw: orbitYaw,
    pitch: orbitPitch,
  };
}
function view() {
  frameCache = frameAt(pose.node);
  const hole = locate(root),
    basis = viewAxes(pose.yaw, pose.pitch);
  let eye = add(pose.at, mul(basis.back, pose.d));
  let offset = mul(sub(eye, hole.at), 1 / hole.scale);
  if (length3(offset) < 0.29) {
    offset = mul(length3(offset) > 0.0001 ? unit(offset) : basis.back, 0.29);
    eye = add(hole.at, mul(offset, hole.scale));
  }
  return { ...basis, origin: eye, eye: offset, focal: R * unitDistance };
}
function project(v) {
  const delta = sub(v, cam.origin),
    depth = -dot(delta, cam.back);
  if (depth <= 0.00001) return null;
  const k = cam.focal / depth;
  return { px: cx + k * dot(delta, cam.right), py: cy + k * dot(delta, cam.down), depth, k };
}
let nPoints = 0,
  nLines = 0,
  solids = [],
  black;
const pointData = new Float32Array(54000 * 9),
  lineData = new Float32Array(90000 * 9);
function point(p, size, hue, lum, flare = 0) {
  if (
    !p ||
    lum <= 0.001 ||
    nPoints >= pointData.length ||
    p.px < -size ||
    p.py < -size ||
    p.px > W + size ||
    p.py > H + size
  )
    return;
  let i = nPoints;
  pointData[i++] = p.px;
  pointData[i++] = p.py;
  pointData[i++] = size;
  pointData[i++] = flare;
  pointData[i++] = hue[0];
  pointData[i++] = hue[1];
  pointData[i++] = hue[2];
  pointData[i++] = lum;
  pointData[i++] = p.depth;
  nPoints = i;
}
function edge3d(a, b, hue, opacity, end = opacity) {
  if (!a || !b || nLines >= lineData.length || abs(a.px - b.px) > W * 1.6 || abs(a.py - b.py) > H * 1.6)
    return;
  let i = nLines;
  for (let p of [a, b]) {
    lineData[i++] = p.px;
    lineData[i++] = p.py;
    i += 2;
    lineData[i++] = hue[0];
    lineData[i++] = hue[1];
    lineData[i++] = hue[2];
    lineData[i++] = p === a ? opacity : end;
    lineData[i++] = p.depth;
  }
  nLines = i;
}
function occulted(p) {
  if(settings.spiral)return false;
  if (atlas.frames.length)
    return atlas.projected.some(
      (h) => h && p.depth > h.depth && (p.px - h.px) ** 2 + (p.py - h.py) ** 2 < h.r * h.r
    );
  if (!black || p.depth < black.depth) return false;
  return (p.px - black.px) ** 2 + (p.py - black.py) ** 2 < black.r ** 2;
}
// Sparse 3D stars are projected forward, unlike sky pixels traced
// backwards. Add only the primary image shift, falling to zero at the
// lens plane. Never change data positions, labels or picking coordinates.
function bendStar(p, lenses) {
  let sx=0, sy=0;
  for (const h of lenses) {
    if (!h || p.depth<=h.depth || !(h.r>0)) continue;
    const dx=p.px-h.px, dy=p.py-h.py;
    const u2=(dx*dx+dy*dy)/(h.r*h.r);
    if(u2>=36)continue;
    const fade=u2<6.25 ? 1 : smooth((36-u2)/29.75);
    const shift=2.6*(1-h.depth/p.depth)*fade/(u2+3.4);
    sx+=dx*shift;
    sy+=dy*shift;
  }
  p.px+=sx;
  p.py+=sy;
}
const random = rng(248);
const dust = Array.from({ length: 3650 }, (_, i) => {
  const shell = i < 1350,
    r = shell ? 0.26 + 0.43 * random() ** 1.74 : 0.45 + 1.49 * random();
  const x = scatter(random),
    y = unit(cross(x, scatter(random)));
  return { x, y, r, s: random(), l: random(), speed: (shell ? 0.055 : 0.009) / r ** 1.5 };
});
const background = Array.from({ length: 11700 }, () => ({
  v: mul(scatter(random), 4 + random() * 54),
  s: random(),
  l: random(),
}));
// A sparse trail of stars between the main overdensities. The knots and
// their offshoots occupy the same parent frame as the data they surround.
let strands, fieldRoot, fieldTips=[];
function makeStrands() {
  const rand = rng(607),
    out = [];
  const roots = root.items.slice(0, 11).map((n) => spec(n).rest);
  for (const [i, start] of roots.entries()) {
    const normal = unit(cross(start, scatter(rand)));
    const neighbour = roots
      .filter((n) => n !== start)
      .sort((a, b) => length3(sub(start, a)) - length3(sub(start, b)))[0];
    const end = i % 2 && neighbour ? neighbour : mul(scatter(rand), 0.3);
    const control = add(mul(start, 0.36), mul(normal, 0.27 + 0.47 * rand()));
    const width = 0.043 + 0.084 * rand();
    const amount = 550 + Math.floor(rand() * 730);
    for (let j = 0; j < amount; j++) {
      const k = rand() ** 1.55,
        spread = (rand() + rand()) * width * (0.63 + 0.55 * abs(sin(k * 9.1 + i)));
      const v = add(blend(blend(start, control, k), blend(control, end, k), k), mul(scatter(rand), spread));
      if (length3(v) < 0.33) continue;
      out.push({ v, l: rand(), s: rand(), tone: rand() < 0.51 ? ivory : ice });
    }
  }
  return out;
}
function galaxyField() {
  const r = locate(root),
    addLocal = (v) => add(r.at, mul(v, r.scale));
  // A mounted root is populated in place after the scan or cache read.
  // Check only the 11 anchors, rebuilding once if those identities change.
  if (fieldRoot !== root || fieldTips.length!==min(11,root.items.length) ||
      fieldTips.some((tip,i)=>tip!==root.items[i])) {
    fieldTips=root.items.slice(0,11);
    strands = makeStrands();
    fieldRoot = root;
  }
  const lenses=atlas.frames.length ? atlas.projected : [black];
  for (const star of background) {
    if (fastDraw && star.l < 0.35) continue;
    const p = project(addLocal(star.v));
    if (!p) continue;
    if (!settings.spiral) bendStar(p,lenses);
    if (occulted(p)) continue;
    point(p, 1.25 + star.s ** 6 * 4, star.l > 0.62 ? ivory : ice, 0.22 + 0.44 * star.l);
    if (star.s > 0.982) point(p, 22 + 26 * star.l, star.l > 0.6 ? ivory : ice, 0.41, 0.8);
  }
  const group=groupTilt(root), tmp=[0,0,0];
  for (const v of strands) {
    if (fastDraw && v.l < 0.28) continue;
    const p = project(addLocal(rotateSystem(group,v.v,tmp)));
    if (!p || occulted(p)) continue;
    const m = clamp((p.k * r.scale) / R, 0.55, 2.4);
    if (black && hypot(p.px - X, p.py - Y) < black.r * 0.96) continue;
    point(p, (1.13 + v.s ** 6 * 2.7) * m, v.tone, 0.105 + v.l * 0.44);
    if (v.s > 0.987) point(p, 14 * m, v.tone, 0.61, 0.72);
  }
  for (const v of dust) {
    if (fastDraw && v.l < 0.35) continue;
    const a = clock * v.speed;
    const p = project(addLocal(add(mul(v.x, v.r * cos(a)), mul(v.y, v.r * sin(a)))));
    if (!p || occulted(p)) continue;
    const mag = clamp((p.k * r.scale) / R, 0.6, 3),
      flare = v.s > 0.987;
    point(
      p,
      (flare ? 14 : 0.9 + 2.42 * v.s ** 4) * mag,
      v.r < 0.52 ? ivory : pale,
      (0.15 + 0.52 * v.l) * clamp(4 / mag),
      flare ? 0.5 : 0
    );
  }
  for (let i = 0; i < 11; i++) {
    const radius = 1.09 + ((i * 1.67) % 1) * 0.52;
    const x = unit([sin(i * 4.8), cos(i * 4.8), cos(i * 2.8)]),
      y = unit(cross(x, [0.3, 0.5, 1]));
    let last;
    for (let j = 0; j <= 56; j++) {
      const k = j / 56,
        a = clock * (0.039 + 0.014 * cos(i)) + 2.396 * i - (1 - k) * (0.47 + 0.29 * sin(i * 38));
      const p = project(addLocal(add(mul(x, radius * 1.16 * cos(a)), mul(y, radius * sin(a)))));
      if (!p || occulted(p)) {
        last = null;
        continue;
      }
      edge3d(last, p, pale, 0.54 * k * k);
      if (j === 56) {
        point(p, 22, pale, 1.1, 0.5);
        point(p, 6, pale, 0.83);
      }
      last = p;
    }
  }
}
function drawNode(n, frame, p, weight) {
  const s = spec(n),
    r = p.k * frame.scale * s.radius;
  const obscured=occulted(p);
  p.worldRadius=frame.scale*s.radius;
  p.r = r;
  p.node = n;
  p.kind = s.kind;
  p.seed = (s.seed % 1537) * 0.047;
  p.tone = s.tone;
  const glowing = s.kind === 0,
    act = active === n;
  const resolved = smooth(clamp((r - (render.cpu ? 3.2 : 1.55)) / 2.4));
  if (r * 5 + p.px < 0 || r * 5 + p.py < 0 || p.px > W + 5 * r || p.py > H + 5 * r) return;
  if (!obscured && weight > 0.28 && r > 0.48) stars.push(p);
  let h = weight * (0.88 + 0.12 * sin(clock * 0.93 + p.seed));
  if (resolved > 0) {
    const f = locate(n.parent);
    p.C = mul(sub(frame.at, cam.origin), 1 / (s.radius * frame.scale));
    p.light = unit(add(unit(sub(f.at, frame.at)), [-0.28, -0.5, 0.33]));
    p.alpha = weight * resolved;
    solids.push(p);
  }
  if (r < 6) point(p, max(1.5, 1.1 + 3.1 * r), p.tone, h * 1.17 * (1 - resolved));
  if (glowing || r < 4.4) {
    point(p, clamp(8 + 9 * r, 7, 140), p.tone, h * (glowing ? 0.99 : 0.71) * clamp(r * 1.9), 0.61);
    if (r > 1) point(p, clamp(23 * r, 19, 214), p.tone, h * 0.22, 0.08);
  }
  if (act) point(p, 2 * r + 56, ivory, 0.41);
}
function visit(n, frame, depth = 0) {
  const mid = project(frame.at),
    extent = frame.scale;
  const spread = (mid?.k || cam.focal / max(0.001, length3(sub(frame.at, cam.origin)))) * extent;
  const mandatory = frameCache.has(n);
  if (!mandatory && nPoints > 43000 * 9) return;
  if (
    !mandatory &&
    (!mid ||
      spread < 2 ||
      mid.px < -spread * 2 ||
      mid.py < -spread * 2 ||
      mid.px > W + spread * 2 ||
      mid.py > H + spread * 2)
  )
    return;
  if (n !== root && mid) drawNode(n, frame, mid, smooth(clamp((spread - 2) / 6)));
  if (!n.items || !n.items.length || spread < 4 || depth > 120) return;
  const fade = smooth(clamp((spread - 4) / 13));
  const count = min(n.items.length, spread > 60 ? 96 : spread > 19 ? 62 : spread > 10 ? 28 : 12);
  const visible = [];
  for (let i = 0; i < count; i++) {
    let child = n.items[i],
      specs = spec(child);
    let frameChild = frameCache.get(child) || {
      at: add(frame.at, mul(specs.at, extent)),
      scale: extent * specs.ratio,
    };
    let p = project(frameChild.at);
    if (p && !occulted(p)) {
      const current = child === active;
      let a = fade * (current ? 0.5 : 0.216) * smooth(clamp((spread - 20) / 12));
      p.xyz = specs.at;
      let candidate = mid,
        best = Infinity;
      for (let j = 0; spread > 20 && j < visible.length; j++) {
        const q = visible[j],
          cost = (q.xyz[0] - p.xyz[0]) ** 2 + (q.xyz[1] - p.xyz[1]) ** 2 + (q.xyz[2] - p.xyz[2]) ** 2;
        if (cost < best) {
          candidate = q;
          best = cost;
        }
      }
      if (n !== root && candidate && spread > 20 && candidate !== mid) edge3d(candidate, p, pale, a * 0.79);
      if (n !== root && mid && !occulted(mid) && (i < 3 || (i < 18 && best > 0.21)) && spread > 20)
        edge3d(mid, p, pale, n === root ? 0.0 : a * 0.38, a * 0.9);
      if (visible.length > 1 && i % 3 === 0 && n !== root && spread > 20)
        edge3d(visible[i >> 1], p, ice, a * 0.31);
      visible.push(p);
    }
    if (child.items) visit(child, frameChild, depth + 1);
    else if (p) drawNode(child, frameChild, p, fade);
  }
  if (ancestry.has(n)) {
    const extra = ancestry.get(n);
    if (spec(extra).rank >= count) visit(extra, frameCache.get(extra), depth + 1);
  }
}
let ancestry;
function collect() {
  if (atlas.frames.length) return collectAtlas();
  if(settings.spiral){
    atlas.frames=[{...locate(root),node:root}];
    return collectAtlas();
  }
  stars = [];
  solids = [];
  nPoints = nLines = 0;
  const hole = locate(root);
  black = project(hole.at);
  if (black) black.r = black.k * 0.184 * hole.scale;
  X = black?.px ?? -1e5;
  Y = black?.py ?? -1e5;
  S = black ? black.k * hole.scale : 0;
  galaxyField();
  ancestry = new Map();
  for (let n = pose.node; n.parent; n = n.parent) ancestry.set(n.parent, n);
  visit(root, hole);
}
// A scan replaces tree nodes, even for an unchanged path. Keep the buttons,
// their last position and measured bounds across these updates.
let labelScope='';
function populate() {
  const box=$('marks'), scope=JSON.stringify([catalogKey(root),relative(here)]);
  if(labelScope!==scope || atlas.labels?.length){
    box.replaceChildren();clusters=[];atlas.labels=[];labelScope=scope;
  }
  const old=new Map(clusters.map(c=>[c.node.name,c]));
  let dirty=false;
  clusters=here.items.slice(0,60).map((node,i)=>{
    let c=old.get(node.name);
    if(!c){
      const el=document.createElement('button');
      el.className='star';el.hidden=true;el.innerHTML='<span></span><small></small>';
      c={el};
      el.onclick=()=>openNode(c.node);
      el.onpointerenter=()=>hover(c.node);
      el.onpointerleave=()=>hover(null);
    }else if(active===c.node)active=node;
    old.delete(node.name);
    c.node=node;
    const el=c.el, title=clip(node.name,W<1020?15:23), size=bytes(node.size);
    if(el.firstChild.textContent!==title||el.lastChild.textContent!==size){
      el.firstChild.textContent=title;el.lastChild.textContent=size;
      c.measure=true;dirty=true;
    }
    if(box.children[i]!==el)box.insertBefore(el,box.children[i]||null);
    return c;
  });
  for(const c of old.values()){if(active===c.node)active=null;c.el.remove()}
  if(dirty)document.fonts.ready.then(()=>measure(true));
  frame.key=null;
}
function measure(changedOnly=false) {
  frame.key=null;
  if(mode||atlas.active)return;
  // Measure hidden entries in a single layout pass, restoring visibility
  // synchronously, including while a frame is in flight on the GL worker.
  const entries=changedOnly===true?clusters.filter(c=>c.measure):clusters;
  const off=entries.filter(c=>c.el.hidden);
  for(const c of off)c.el.hidden=false;
  for(const c of entries){
    c.w=c.el.offsetWidth;c.h=c.el.offsetHeight;c.measure=false;
  }
  for(const c of off)c.el.hidden=true;
}
function mark() {
  if (atlas.active) return;
  const placed = [];
  for (let [i, c] of clusters.entries()) {
    const f = locate(c.node),
      p = project(f.at),
      w = c.w || 93,
      h = c.h || 42;
    let visible =
      p &&
      !occulted(p) &&
      !uiHidden &&
      labels &&
      i < 21 &&
      !focusBody &&
      p.px > 0 &&
      p.py > 0 &&
      p.px < W &&
      p.py < H;
    if (!visible) {
      c.el.hidden = true;
      continue;
    }
    const offset = f.scale * spec(c.node).radius * p.k * (spec(c.node).kind === 2 ? 2.16 : 1) + 8;
    const left = cx * 2 - W + 6,
      side = p.px < cx ? -1 : 1;
    let success = false;
    // Retain the chosen side until it no longer fits. Require extra
    // clearance for a new position to avoid toggling at collision edges.
    const options=c.side==null?[side,-side,0]:[c.side,...[side,-side,0].filter(v=>v!==c.side)];
    for (let sign of options) {
      const margin=c.side===sign && !c.el.hidden ? 0 : 4;
      const x = p.px + sign * offset + (sign < 0 ? -w : sign ? 0 : -w * 0.5),
        y = p.py + (sign ? -h * 0.5 : offset);
      if (x < left || x + w > W - 7 || y < 78 || y + h > H - 76) continue;
      if (placed.some(([a, b, l, m]) => x < a + l + margin && x + w + margin > a && y < b + m + margin && y + h + margin > b)) continue;
      if (black && hypot(x + w / 2 - X, y + h / 2 - Y) < black.r * 1.45 + w * 0.33) continue;
      c.side=sign;
      placed.push([x, y, w, h]);
      if(c.el.hidden)c.el.animate([{opacity:0},{}],{duration:170,easing:"ease-out"});
      c.el.style.transform = 'translate3d(' + x + 'px,' + y + 'px,0)';
      c.el.style.opacity =
        (active && active !== c.node ? 0.5 : 1) *
        (transition ? clamp(1 - (transition.elapsed / transition.seconds) * 2.7) : 1);
      c.el.style.pointerEvents = transition ? 'none' : 'auto';
      success = true;
      break;
    }
    c.el.hidden = !success;
    c.el.style.visibility = '';
  }
}
let frameHandle=null, hostMinimized=false;
function graphicsHidden(){return hostMinimized || document.hidden}
function scheduleFrame(){
  if(frameHandle===null && !graphicsHidden())frameHandle=requestAnimationFrame(frame);
}
function visibilityChanged(){
  previous=0;
  if(frameHandle!==null)cancelAnimationFrame(frameHandle);
  frameHandle=null;
  frame.key=null;
  render?.visibility?.(graphicsHidden());
  if(!graphicsHidden() && ready)scheduleFrame();
}
document.addEventListener('visibilitychange',visibilityChanged);
function frame(ms) {
  frameHandle=null;
  if(graphicsHidden())return;
  // While GL owns the pending packet, keep hit targets on the last submitted pose.
  if(render?.busy?.()){scheduleFrame();return}
  const hz = document.hasFocus() ? settings.fps : min(settings.fps, 24);
  if (previous && !transition && !atlas.direction && ms-previous < 1000/hz-1) {
    scheduleFrame();
    return;
  }
  const dt = previous ? min(0.12, (ms - previous) / 1000) : 0;
  previous = ms;
  if (!mode && !document.hidden && ready) {
    if (playing && !dlg.open) {
      clock += dt;
      if(!transition)advanceDrift(dt);
    }
    const key = [
      W,
      H,
      angle,
      tilt,
      goal,
      zoom,
      panX,
      panY,
      targetX,
      targetY,
      orbitPitch,
      orbitYaw,
      clock,
      labels,
      uiHidden,
      mode,
    ].join(',');
    const moving =
      !!atlas.direction ||
      !!transition ||
      abs(zoom - goal) > 0.0005 ||
      abs(panX - targetX) + abs(panY - targetY) > 0.1 ||
      abs(angle - orbitYaw) + abs(tilt - orbitPitch) > 0.0004;
    if (
      moving ||
      frame.moving !== moving ||
      frame.key !== key ||
      frame.active !== active ||
      frame.tree !== here
    ) {
      frame.key = key;
      frame.active = active;
      frame.tree = here;
      frame.moving = moving;
      fastDraw = moving && render.cpu;
      advance(dt);
      animateAtlas(dt);
      cam = view();
      placeSystems();
      collect();
      render(cam, moving, dt);
      mark();
    }
  }
  scheduleFrame();
}
