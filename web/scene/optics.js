// Radial Schwarzschild geodesics adapted from PROJECT HORIZON.
const PI = Math.PI,
  BC = Math.sqrt(27),
  lerp = mix;
const BW = 2048,
  BH = 576;
// Solve y=b/r from infinity in the light ray's orbital plane.
// y'' + y = 3 y²/b. Störmer-Verlet with four substeps per output cell.
// Squared sampling distance on either side resolves the logarithmic divergence.
function geodesics() {
  const radial = new Float32Array(BW * BH),
    bend = new Float32Array(BW);
  const h = (3 * PI) / (BH - 1) / 4;
  for (let i = 0; i < BW; i++) {
    const q = ((i + 0.5) * 2) / BW - 1,
      ib = (q < 0 ? 1 / (1 - q * q) : 1 - q * q) / BC;
    let prev = 0,
      y = h - (h * h * h) / 6 + 0.25 * ib * h ** 4,
      j = 1,
      end = 0;
    for (; j < 10 * BH; j++) {
      if (y <= 0 || y * ib > 0.5) {
        if (y <= 0) end = (j - 1 + prev / (prev - y)) * h;
        break;
      }
      if ((j & 3) === 0 && j < 4 * BH) radial[(j >> 2) * BW + i] = y;
      const next = y + (y - prev) + h * h * y * (3 * ib * y - 1);
      prev = y;
      y = next;
    }
    if (!end) for (let m = Math.ceil(j / 4); m < BH; m++) radial[m * BW + i] = 0.55 / ib;
    bend[i] = end - PI;
  }

  return { radial, bend };
}
function seeded(seed) {
  return () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
}
// A seamless 2-D bank of turbulent fields. Re-used at different scales and sheared in the shader.
function turbulence() {
  const n = 512,
    rand = seeded(4073),
    field = new Uint8Array(4 * n * n);
  function layer(k) {
    const map = new Float32Array(k * k);
    for (let i = 0; i < map.length; i++) map[i] = rand() * 2 - 1;
    return map;
  }
  const oct = Array.from({ length: 9 }, (_, i) => layer(2 << i));
  const sf = (x) => x * x * (3 - 2 * x);
  function noise(x, y, o) {
    const k = 2 << o,
      m = k - 1,
      a = oct[o],
      u = x * k,
      v = y * k,
      i = Math.floor(u),
      j = Math.floor(v),
      t = sf(u - i),
      s = sf(v - j);
    const l = i & m,
      r = (i + 1) & m,
      b = (j & m) * k,
      c = ((j + 1) & m) * k;
    return lerp(lerp(a[b + l], a[b + r], t), lerp(a[c + l], a[c + r], t), s);
  }
  for (let j = 0; j < n; j++)
    for (let i = 0; i < n; i++) {
      const x = i / n,
        y = j / n,
        o = 4 * (i + n * j);
      let rough = 0,
        cloud = 0,
        whorl = 0,
        w = 1;
      for (let k = 0; k < 9; k++) {
        const a = noise(x, y, k);
        cloud += a * w;
        w *= 0.64;
        if (k >= 3) rough += a * (1 - k * 0.082);
        if (k >= 1 && k <= 6) whorl += abs(a) * (1 - k * 0.14);
      }
      field[o] = clamp(0.5 + cloud * 0.275) * 255;
      field[o + 1] = clamp(0.5 + rough * 0.29) * 255;
      field[o + 2] = clamp(whorl * 0.39) * 255;
      field[o + 3] = rand() * 255;
    }
  return field;
}

// A periodic volume of interstellar gas. Independent low-frequency fields
// displace the finer density and dust fields sampled along each light ray.
function interstellar(size) {
  const rand = seeded(5563),
    out = new Uint8Array(4 * size ** 3);
  const channel = new Float32Array(size ** 3);
  for (let c = 0; c < 4; c++) {
    channel.fill(0);
    for (let k = 4; k <= size; k *= 2) {
      const noise = Float32Array.from({ length: k * k * k }, () => rand() - 0.5);
      const ix = new Int32Array(size),
        nx = new Int32Array(size),
        w = new Float32Array(size);
      for (let j = 0; j < size; j++) {
        const s = (j * k) / size;
        ix[j] = Math.floor(s);
        nx[j] = (ix[j] + 1) % k;
        w[j] = smooth(s - ix[j]);
      }
      const amplitude = (c < 2 ? 0.86 : 0.69) * pow(4 / k, c < 2 ? 0.99 : 0.65);
      for (let z = 0, i = 0; z < size; z++)
        for (let y = 0; y < size; y++) {
          const a = k * (ix[y] + k * ix[z]),
            b = k * (nx[y] + k * ix[z]),
            d = k * k * (nx[z] - ix[z]);
          for (let x = 0; x < size; x++, i++) {
            const l = ix[x],
              r = nx[x];
            const near = mix(
              mix(noise[a + l], noise[a + r], w[x]),
              mix(noise[b + l], noise[b + r], w[x]),
              w[y]
            );
            const far = mix(
              mix(noise[a + d + l], noise[a + d + r], w[x]),
              mix(noise[b + d + l], noise[b + d + r], w[x]),
              w[y]
            );
            channel[i] += amplitude * mix(near, far, w[z]);
          }
        }
    }
    for (let i = 0; i < channel.length; i++) out[4 * i + c] = 255 * clamp(0.5 + channel[i]);
  }
  return out;
}
// Far, unresolved stars. The mip chain integrates their light during zoom.
function stellarGrains(size) {
  const rand = seeded(4827),
    data = new Uint8Array(4 * size * size);
  for (let j = 0; j < size * size * 0.034; j++) {
    const i = 4 * Math.floor(rand() * size * size);
    const v = pow(rand(), 4) * 0.88 + 0.12;
    const hue = rand(),
      c = hue < 0.33 ? [0.55, 0.74, 1] : hue < 0.59 ? [1, 0.93, 0.87] : [1, 0.61, 0.29];
    for (let k = 0; k < 3; k++) data[i + k] = 255 * v * c[k];
  }
  return data;
}
