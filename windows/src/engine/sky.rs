// Lookup fields are generated once per context, in the same sampling order as
// the 2.0 sky. Use double precision for the unstable photon-sphere orbits.
use std::f64::consts::PI;
fn rng(mut x: u32) -> impl FnMut() -> f64 {
    move || {
        x = x.wrapping_mul(1664525).wrapping_add(1013904223);
        x as f64 / 4294967296.
    }
}
fn mix(a: f64, b: f64, s: f64) -> f64 {
    a + (b - a) * s
}
fn smooth(x: f64) -> f64 {
    x * x * (3. - 2. * x)
}
fn byte(x: f64) -> u8 {
    (255. * x) as u8
}
pub fn rays() -> (Vec<f32>, Vec<f32>) {
    const W: usize = 2048;
    const H: usize = 576;
    let mut radial = vec![0.; W * H];
    let mut bend = vec![0.; W];
    let h = 3. * PI / ((H - 1) * 4) as f64;
    for i in 0..W {
        let q = (i as f64 + 0.5) * 2. / W as f64 - 1.;
        let ib = if q < 0. {
            1. / (1. - q * q)
        } else {
            1. - q * q
        } / 27f64.sqrt();
        let mut y = h - h * h * h / 6. + 0.25 * ib * h.powi(4);
        let mut prev = 0.;
        let mut j = 1;
        let mut end = 0.;
        while j < 10 * H {
            if y <= 0. || y * ib > 0.5 {
                if y <= 0. {
                    end = ((j - 1) as f64 + prev / (prev - y)) * h
                }
                break;
            }
            if j % 4 == 0 && j < 4 * H {
                radial[j / 4 * W + i] = y as f32
            }
            let next = y + (y - prev) + h * h * y * (3. * ib * y - 1.);
            prev = y;
            y = next;
            j += 1;
        }
        if end == 0. {
            for m in j.div_ceil(4)..H {
                radial[m * W + i] = (0.55 / ib) as f32
            }
        }
        bend[i] = (end - PI) as f32;
    }
    (radial, bend)
}
pub fn grains() -> Vec<u8> {
    let mut rand = rng(4827);
    const N: usize = 2048 * 2048;
    let mut map = vec![0; 4 * N];
    for _ in 0..(N as f64 * 0.034).ceil() as usize {
        let i = 4 * (rand() * N as f64) as usize;
        let v = rand().powi(4) * 0.88 + 0.12;
        let c = match rand() {
            h if h < 0.33 => [0.55, 0.74, 1.],
            h if h < 0.59 => [1., 0.93, 0.87],
            _ => [1., 0.61, 0.29],
        };
        for k in 0..3 {
            map[i + k] = byte(c[k] * v)
        }
    }
    map
}
pub fn turbulence() -> Vec<u8> {
    let mut rand = rng(4073);
    let mut field = vec![0; 4 * 512 * 512];
    let oct: Vec<Vec<_>> = (0..9)
        .map(|k| {
            (0..(4 << (2 * k)))
                .map(|_| (rand() * 2. - 1.) as f32)
                .collect()
        })
        .collect();
    for j in 0..512 {
        for i in 0..512 {
            let mut rough = 0.;
            let mut cloud = 0.;
            let mut whorl = 0.;
            let mut w = 1.;
            for (k, a) in oct.iter().enumerate() {
                let n = 2 << k;
                let u = (i * n) as f64 / 512.;
                let v = (j * n) as f64 / 512.;
                let t = smooth(u.fract());
                let s = smooth(v.fract());
                let l = u as usize;
                let r = (l + 1) % n;
                let b = v as usize * n;
                let c = (b + n) % (n * n);
                let z = mix(
                    mix(a[b + l] as f64, a[b + r] as f64, t),
                    mix(a[c + l] as f64, a[c + r] as f64, t),
                    s,
                );
                cloud += z * w;
                w *= 0.64;
                if k >= 3 {
                    rough += z * (1. - k as f64 * 0.082)
                }
                if (1..=6).contains(&k) {
                    whorl += z.abs() * (1. - k as f64 * 0.14)
                }
            }
            let p = 4 * (j * 512 + i);
            field[p..p + 4].copy_from_slice(&[
                byte(0.5 + cloud * 0.275),
                byte(0.5 + rough * 0.29),
                byte(whorl * 0.39),
                byte(rand()),
            ]);
        }
    }
    field
}
pub fn volume() -> Vec<u8> {
    let mut rand = rng(5563);
    const N: usize = 64;
    let mut out = vec![0; 4 * N * N * N];
    for c in 0..4 {
        let mut channel = vec![0f32; N * N * N];
        for k in [4usize, 8, 16, 32, 64] {
            let noise: Vec<f32> = (0..k * k * k).map(|_| (rand() - 0.5) as f32).collect();
            let amp = if c < 2 {
                0.86 * (4. / k as f64).powf(0.99)
            } else {
                0.69 * (4. / k as f64).powf(0.65)
            };
            let ix: Vec<_> = (0..N)
                .map(|j| {
                    let s = (j * k) as f64 / N as f64;
                    (
                        s as usize,
                        (s as usize + 1) % k,
                        smooth(s.fract()) as f32 as f64,
                    )
                })
                .collect();
            let mut i = 0;
            for &(z, z1, t) in &ix {
                for &(y, y1, s) in &ix {
                    for &(x, x1, u) in &ix {
                        let row = |b, d| {
                            let a: usize = k * (b + k * d);
                            mix(noise[a + x] as f64, noise[a + x1] as f64, u)
                        };
                        let plane = |d| mix(row(y, d), row(y1, d), s);
                        channel[i] = (channel[i] as f64 + amp * mix(plane(z), plane(z1), t)) as f32;
                        i += 1;
                    }
                }
            }
        }
        for (i, v) in channel.into_iter().enumerate() {
            out[i * 4 + c] = byte(0.5 + v as f64)
        }
    }
    out
}
