// ORBIT 2.0.6. The render thread owns its GL context for its whole lifetime.
// Scene format: 26 floats, then instances (7), spheres (18), lines & stars (9).
use crate::sky;
use glow::{self as gl, Context, HasContext};
use std::collections::HashMap;
type V = [f32; 3];
fn dot(a: V, b: V) -> f32 {
    a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
}
fn scale(a: V, s: f32) -> V {
    a.map(|v| v * s)
}
fn unit(a: V) -> V {
    scale(a, 1. / dot(a, a).sqrt().max(1e-30))
}
fn cross([x, y, z]: V, [a, b, c]: V) -> V {
    [y * c - z * b, z * a - x * c, x * b - y * a]
}
fn vec3(v: &[f32]) -> V {
    [v[0], v[1], v[2]]
}
const QUAD: &str = include_str!(concat!(env!("OUT_DIR"), "/quad"));
const POINT: &str = include_str!(concat!(env!("OUT_DIR"), "/dataVertex"));
const LENS: &str = include_str!("../../lens.frag");
const BC: f32 = 5.1961524;
pub const CAP: usize = 3276800;
pub const INPUT: usize = 1500000;
struct Program {
    handle: gl::Program,
    locations: HashMap<String, gl::UniformLocation>,
}
impl Program {
    unsafe fn new(g: &Context, v: &str, f: &str) -> Result<Self, String> {
        let handle = g.create_program()?;
        for (kind, src) in [(gl::VERTEX_SHADER, v), (gl::FRAGMENT_SHADER, f)] {
            let shader = g.create_shader(kind)?;
            let source = src
                .lines()
                .filter(|l| !l.starts_with("precision "))
                .collect::<Vec<_>>()
                .join("\n")
                .replace("#version 300 es", "#version 330 core");
            g.shader_source(shader, &source);
            g.compile_shader(shader);
            if !g.get_shader_compile_status(shader) {
                return Err(g.get_shader_info_log(shader));
            }
            g.attach_shader(handle, shader);
            g.delete_shader(shader);
        }
        g.link_program(handle);
        if !g.get_program_link_status(handle) {
            return Err(g.get_program_info_log(handle));
        }
        g.use_program(Some(handle));
        let mut locations = HashMap::new();
        for i in 0..g.get_active_uniforms(handle) {
            if let Some(u) = g.get_active_uniform(handle, i) {
                if let Some(loc) = g.get_uniform_location(handle, &u.name) {
                    if let Some(i) = [
                        "fields",
                        "orbitLUT",
                        "bendLUT",
                        "scene",
                        "cloud",
                        "milkyWay",
                        "gasCache",
                        "streamMap",
                    ]
                    .iter()
                    .position(|k| *k == u.name)
                    {
                        g.uniform_1_i32(Some(&loc), i as i32);
                    } else {
                        locations.insert(u.name.trim_end_matches("[0]").to_owned(), loc);
                    }
                }
            }
        }
        Ok(Self { handle, locations })
    }
    unsafe fn bind(&self, g: &Context) {
        g.use_program(Some(self.handle))
    }
    unsafe fn set(&self, g: &Context, name: &str, v: &[f32]) {
        let Some(loc) = self.locations.get(name) else {
            return;
        };
        match v.len() {
            1 => g.uniform_1_f32(Some(loc), v[0]),
            2 => g.uniform_2_f32_slice(Some(loc), v),
            3 => g.uniform_3_f32_slice(Some(loc), v),
            _ => g.uniform_4_f32_slice(Some(loc), v),
        }
    }
}
unsafe fn texture(
    g: &Context,
    i: u32,
    dim: (i32, i32),
    data: Option<&[u8]>,
) -> Result<gl::Texture, String> {
    let tex = g.create_texture()?;
    let format = if i == 4 {
        gl::TEXTURE_3D
    } else {
        gl::TEXTURE_2D
    };
    g.active_texture(gl::TEXTURE0 + i);
    g.bind_texture(format, Some(tex));
    let wrap = if matches!(i, 0 | 4 | 5) {
        gl::REPEAT
    } else {
        gl::CLAMP_TO_EDGE
    };
    for flag in [gl::TEXTURE_WRAP_S, gl::TEXTURE_WRAP_T] {
        g.tex_parameter_i32(format, flag, wrap as i32)
    }
    let mip = matches!(i, 0 | 3 | 5 | 7);
    g.tex_parameter_i32(
        format,
        gl::TEXTURE_MIN_FILTER,
        if mip {
            gl::LINEAR_MIPMAP_LINEAR
        } else {
            gl::LINEAR
        } as i32,
    );
    if i == 4 {
        g.tex_image_3d(
            format,
            0,
            gl::RGBA8 as i32,
            64,
            64,
            64,
            0,
            gl::RGBA,
            gl::UNSIGNED_BYTE,
            gl::PixelUnpackData::Slice(data),
        );
    } else {
        let (internal, components, kind) = if i == 1 || i == 2 {
            (gl::R32F, gl::RED, gl::FLOAT)
        } else {
            (gl::RGBA8, gl::RGBA, gl::UNSIGNED_BYTE)
        };
        g.tex_image_2d(
            format,
            0,
            internal as i32,
            dim.0,
            dim.1,
            0,
            components,
            kind,
            gl::PixelUnpackData::Slice(data),
        );
    }
    if mip {
        g.generate_mipmap(format)
    }
    Ok(tex)
}
struct Layer {
    unit: u32,
    fb: gl::Framebuffer,
    dim: (i32, i32),
    depth: Option<gl::Renderbuffer>,
}
impl Layer {
    unsafe fn new(g: &Context, i: u32) -> Result<Self, String> {
        let fb = g.create_framebuffer()?;
        let tex = texture(g, i, (1, 1), None)?;
        g.bind_framebuffer(gl::FRAMEBUFFER, Some(fb));
        g.framebuffer_texture_2d(
            gl::FRAMEBUFFER,
            gl::COLOR_ATTACHMENT0,
            gl::TEXTURE_2D,
            Some(tex),
            0,
        );
        let depth = if i == 8 {
            Some(g.create_renderbuffer()?)
        } else {
            None
        };
        Ok(Self {
            unit: i,
            dim: (0, 0),
            fb,
            depth,
        })
    }
    unsafe fn target(&mut self, g: &Context, w: i32, h: i32) -> Result<(), String> {
        g.bind_framebuffer(gl::FRAMEBUFFER, Some(self.fb));
        g.viewport(0, 0, w, h);
        if self.dim != (w, h) {
            g.active_texture(gl::TEXTURE0 + self.unit);
            g.tex_image_2d(
                gl::TEXTURE_2D,
                0,
                gl::RGBA8 as i32,
                w,
                h,
                0,
                gl::RGBA,
                gl::UNSIGNED_BYTE,
                gl::PixelUnpackData::Slice(None),
            );
            if let Some(d) = self.depth {
                g.bind_renderbuffer(gl::RENDERBUFFER, Some(d));
                g.renderbuffer_storage(gl::RENDERBUFFER, gl::DEPTH_COMPONENT24, w, h);
                g.framebuffer_renderbuffer(
                    gl::FRAMEBUFFER,
                    gl::DEPTH_ATTACHMENT,
                    gl::RENDERBUFFER,
                    Some(d),
                );
            }
            if g.check_framebuffer_status(gl::FRAMEBUFFER) != gl::FRAMEBUFFER_COMPLETE {
                return Err("Incomplete frame target".into());
            }
            self.dim = (w, h);
        }
        Ok(())
    }
    unsafe fn mip(&self, g: &Context) {
        g.active_texture(gl::TEXTURE0 + self.unit);
        g.generate_mipmap(gl::TEXTURE_2D)
    }
}
pub struct Engine {
    g: Context,
    cloud: Program,
    lens: Program,
    film: Program,
    body: Program,
    points: Program,
    lines: Program,
    flow: Program,
    vao: gl::VertexArray,
    empty: gl::VertexArray,
    frame: Layer,
    background: Layer,
    light: Layer,
    filaments: Layer,
    sky_key: Vec<f32>,
    tick: i32,
    stream_eye: V,
}
impl Engine {
    /// Safety: a dedicated GL 3.3+ context must be current until the engine is dropped.
    pub unsafe fn new(g: Context) -> Result<Self, String> {
        let v = g.version();
        if (v.major, v.minor) < (3, 3) {
            return Err("OpenGL 3.3 required".into());
        }
        let cloud = Program::new(
            &g,
            QUAD,
            &LENS.replacen("#version 300 es", "#version 300 es\n#define CLOUD_PASS", 1),
        )?;
        let lens = Program::new(&g, QUAD, LENS)?;
        let film = Program::new(&g, QUAD, include_str!(concat!(env!("OUT_DIR"), "/combine")))?;
        let body = Program::new(&g, QUAD, include_str!("../../body.frag"))?;
        let points = Program::new(
            &g,
            POINT,
            include_str!(concat!(env!("OUT_DIR"), "/sparkle")),
        )?;
        let lines = Program::new(&g, POINT, include_str!(concat!(env!("OUT_DIR"), "/edges")))?;
        let flow = Program::new(
            &g,
            include_str!("../../attractor.vert"),
            include_str!("../../attractor.frag"),
        )?;
        let (orbit, bend) = sky::rays();
        texture(&g, 0, (512, 512), Some(&sky::turbulence()))?;
        texture(&g, 1, (2048, 576), Some(bytemuck::cast_slice(&orbit)))?;
        texture(&g, 2, (2048, 1), Some(bytemuck::cast_slice(&bend)))?;
        texture(&g, 4, (64, 64), Some(&sky::volume()))?;
        texture(&g, 5, (2048, 2048), Some(&sky::grains()))?;
        let frame = Layer::new(&g, 8)?;
        let background = Layer::new(&g, 6)?;
        let light = Layer::new(&g, 3)?;
        let filaments = Layer::new(&g, 7)?;
        let empty = g.create_vertex_array()?;
        let vao = g.create_vertex_array()?;
        g.bind_vertex_array(Some(vao));
        g.bind_buffer(gl::ARRAY_BUFFER, Some(g.create_buffer()?));
        for (i, len, offset) in [(0, 4, 0), (1, 4, 16), (2, 1, 32)] {
            g.enable_vertex_attrib_array(i);
            g.vertex_attrib_pointer_f32(i, len, gl::FLOAT, false, 36, offset);
        }
        g.disable(gl::DITHER);
        g.enable(gl::PROGRAM_POINT_SIZE);
        let e = g.get_error();
        if e != gl::NO_ERROR {
            return Err(format!("GL init {e:04x}"));
        }
        Ok(Self {
            g,
            cloud,
            lens,
            film,
            body,
            points,
            lines,
            flow,
            vao,
            empty,
            frame,
            background,
            light,
            filaments,
            sky_key: vec![],
            tick: -1,
            stream_eye: [0.; 3],
        })
    }
    pub fn render(&mut self, a: &[f32], output: &mut Vec<u8>) -> Result<(i32, i32), String> {
        if a.len() < 26 || a.len() > INPUT || !a[..26].iter().all(|v| v.is_finite()) {
            return Err("Frame header".into());
        }
        let (width, height) = (a[0] as i32, a[1] as i32);
        if !(1..=16384).contains(&width)
            || !(1..=16384).contains(&height)
            || width * height > CAP as i32
            || a[2] < 1.
            || a[3] < 1.
            || a[6] <= 0.
        {
            return Err("Frame dimensions".into());
        }
        let (nf, nb, nl, np) = (
            a[22] as usize,
            a[23] as usize,
            a[24] as usize,
            a[25] as usize,
        );
        if !(1..=26).contains(&nf)
            || nb > 8192
            || nl > 810000
            || np > 486000
            || nl % 18 != 0
            || np % 9 != 0
            || a.len() != 26 + 7 * nf + 18 * nb + nl + np
        {
            return Err("Invalid batch size".into());
        }
        let (sources, tail) = a[26..].split_at(nf * 7);
        let (bodies, tail) = tail.split_at(nb * 18);
        let (lines, points) = tail.split_at(nl);
        let viewport = &a[2..4];
        let (cx, cy, focal, clock) = (a[4], a[5], a[6], a[7]);
        let q = a[8].clamp(0.5, 1.);
        let (w, h) = (
            (width as f32 * q).round() as i32,
            (height as f32 * q).round() as i32,
        );
        // Frame flags: spiral disks, hidden attractor, enhanced star field.
        if !(0.0..=7.0).contains(&a[9]) || a[9].fract() != 0.0 {
            return Err("Invalid graphics flags".into());
        }
        let flags = a[9] as u8;
        let spiral = (flags & 1) as f32;
        let attractor = flags & 2 == 0;
        let bright_sky = ((flags >> 2) & 1) as f32;
        let eye = vec3(&a[10..]);
        let right = vec3(&a[13..]);
        let down = vec3(&a[16..]);
        let back = vec3(&a[19..]);
        let norm = unit([-0.148, 1., -0.058]);
        let side = unit([1., 0.148, 0.]);
        let up = cross(side, norm);
        let local = |v: V| [dot(v, side), dot(v, norm), dot(v, up)];
        let mut n = local(unit(eye));
        if n[1].abs() < 0.0002 {
            n[1] = 0.0002;
        }
        let mut radius = (dot(eye, eye).sqrt() * BC / 0.184).max(6.6);
        let mut systems = Vec::with_capacity(nf * 4);
        let mut shadows = Vec::with_capacity(nf * 4);
        let mut list = sources.chunks_exact(7).collect::<Vec<_>>();
        list.sort_by(|x, y| dot(vec3(x), vec3(x)).total_cmp(&dot(vec3(y), vec3(y))));
        let mut palettes = [0.0; 28];
        for (i, src) in list.into_iter().enumerate() {
            if !matches!(src[6], 0.0 | 1.0 | 2.0 | 3.0) {
                return Err("Invalid palette".into());
            }
            palettes[i] = src[6];
            let v = vec3(src);
            let r = 0.184 * src[3].max(1e-30);
            let o = scale(local(v), -BC / r);
            let depth = dot(o, o).sqrt().max(6.6);
            shadows.extend([
                dot(v, right),
                dot(v, down),
                -dot(v, back),
                r * (1. - 2. / depth).sqrt(),
            ]);
            systems.extend(o);
            systems.push(src[4]);
            if src[5] > 0. {
                n = unit(o);
                radius = depth
            }
        }
        let g = &self.g;
        let sx = width as f32 / viewport[0];
        let sy = height as f32 / viewport[1];
        let center = [cx * sx, cy * sy];
        let size = [width as f32, height as f32];
        let axis = unit([-0.363, -0.209, -1.]);
        let east = unit(cross(axis, [0., 1., 0.]));
        let north = cross(axis, east);
        let delta = [eye[0], eye[1], eye[2] - 3.45];
        let v = scale(delta, 1. / (47. + 15. * dot(delta, delta).sqrt()));
        let deep_eye = [dot(v, east), dot(v, north), dot(v, axis)];
        let tick = (clock * 15.).floor() as i32;
        let sky_key = [
            w as f32,
            h as f32,
            cx,
            cy,
            focal,
            viewport[0],
            viewport[1],
            spiral,
            bright_sky,
            nf as f32,
            n[0],
            n[1],
            n[2],
            radius,
            right[0],
            right[1],
            right[2],
            down[0],
            down[1],
            down[2],
            back[0],
            back[1],
            back[2],
        ];
        unsafe {
            g.bind_vertex_array(Some(self.empty));
            let draw = || g.draw_arrays(gl::TRIANGLES, 0, 3);
            let lens_params = |p: &Program| {
                p.bind(g);
                p.set(g, "size", &[w as f32, h as f32]);
                p.set(
                    g,
                    "center",
                    &[cx * w as f32 / viewport[0], cy * h as f32 / viewport[1]],
                );
                p.set(g, "focal", &[focal * h as f32 / viewport[1]]);
                p.set(g, "n", &n);
                p.set(g, "radius", &[radius]);
                p.set(g, "R", &local(right));
                p.set(g, "D", &local(down));
                p.set(g, "B", &local(back));
                p.set(g, "multiple", &[(nf - 1) as f32]);
                p.set(g, "spirals", &[spiral]);
                p.set(g, "brightSky", &[bright_sky]);
                p.set(g, "showAttractor", &[if attractor { 1. } else { 0. }]);
                p.set(g, "time", &[clock * 5.5]);
                p.set(g, "systems", &systems);
                p.set(g, "palettes", &palettes);
                p.set(g, "deepEye", &deep_eye);
                p.set(g, "deepAxis", &local(axis));
                p.set(g, "deepX", &local(east));
                p.set(g, "deepY", &local(north));
            };
            // Include every source: a neighbouring drive can move while the
            // selected drive and the camera remain fixed.
            if !self.sky_key.starts_with(&sky_key) || self.sky_key[sky_key.len()..] != systems {
                self.background.target(g, w, h)?;
                lens_params(&self.cloud);
                draw();
                self.sky_key.clear();
                self.sky_key.extend_from_slice(&sky_key);
                self.sky_key.extend_from_slice(&systems);
            }
            if attractor
                && (self.tick < 0
                    || ((self.tick != tick || self.stream_eye != deep_eye)
                        && dot(axis, back) < 0.3))
            {
                self.filaments.target(g, 832, 464)?;
                g.clear_color(0., 0., 0., 0.);
                g.clear(gl::COLOR_BUFFER_BIT);
                g.enable(gl::BLEND);
                g.blend_func(gl::ONE, gl::ONE);
                self.flow.bind(g);
                self.flow.set(g, "deepEye", &deep_eye);
                self.flow.set(g, "raster", &[832., 464.]);
                self.flow.set(g, "time", &[tick as f32 / 15.]);
                g.draw_arrays(gl::POINTS, 0, 384 * 384);
                g.disable(gl::BLEND);
                // One diagnostic read per context, before lens light can mask an
                // empty particle pass. The central stream always crosses this box.
                if self.tick < 0 {
                    let mut probe = vec![0u8; 192 * 96 * 4];
                    g.read_pixels(
                        320,
                        270,
                        192,
                        96,
                        gl::RGBA,
                        gl::UNSIGNED_BYTE,
                        gl::PixelPackData::Slice(Some(&mut probe)),
                    );
                    if probe
                        .chunks_exact(4)
                        .filter(|pixel| pixel[0] > 35)
                        .take(64)
                        .count()
                        < 64
                    {
                        return Err("OpenGL: пустой слой частиц".into());
                    }
                }
                self.filaments.mip(g);
                self.tick = tick;
                self.stream_eye = deep_eye;
            }
            self.light.target(g, w, h)?;
            lens_params(&self.lens);
            draw();
            self.light.mip(g);
            self.frame.target(g, width, height)?;
            g.enable(gl::DEPTH_TEST);
            g.depth_func(gl::ALWAYS);
            let p = &self.film;
            p.bind(g);
            p.set(g, "size", &size);
            p.set(g, "principal", &center);
            p.set(g, "focus", &[focal * sy]);
            p.set(g, "shadows", &shadows);
            p.set(g, "lensCount", &[if spiral > 0. { 0. } else { nf as f32 }]);
            draw();
            g.depth_func(gl::LEQUAL);
            g.depth_mask(false);
            g.enable(gl::BLEND);
            g.blend_func(gl::ONE, gl::ONE_MINUS_SRC_ALPHA);
            g.bind_vertex_array(Some(self.vao));
            for (pipe, data, kind) in [
                (&self.lines, lines, gl::LINES),
                (&self.points, points, gl::POINTS),
            ] {
                if data.is_empty() {
                    continue;
                }
                pipe.bind(g);
                pipe.set(g, "viewport", viewport);
                pipe.set(g, "scale", &[sy]);
                pipe.set(g, "raster", &size);
                g.buffer_data_u8_slice(
                    gl::ARRAY_BUFFER,
                    bytemuck::cast_slice(data),
                    gl::STREAM_DRAW,
                );
                g.draw_arrays(kind, 0, (data.len() / 9) as i32);
            }
            g.bind_vertex_array(Some(self.empty));
            g.enable(gl::SCISSOR_TEST);
            let p = &self.body;
            p.bind(g);
            p.set(g, "size", &size);
            p.set(g, "center", &center);
            p.set(g, "focal", &[focal * sy]);
            p.set(g, "R", &right);
            p.set(g, "D", &down);
            p.set(g, "B", &back);
            p.set(g, "time", &[clock]);
            let mut spheres = bodies.chunks_exact(18).collect::<Vec<_>>();
            spheres.sort_by(|a, b| b[3].total_cmp(&a[3]));
            for v in spheres {
                let (x, y, r, kind) = (v[0], v[1], v[2], v[8]);
                let ext = if r > 0.18 * focal {
                    viewport[0].max(viewport[1]) * 2.
                } else {
                    r * (if kind == 0. {
                        5.12
                    } else if kind == 2. {
                        2.23
                    } else {
                        1.13
                    }) * (1. + (x - cx).hypot(y - cy) / focal)
                };
                let clamp = |x: f32, m: i32| (x as i32).clamp(0, m);
                let l = clamp(((x - ext) * sx).floor(), width);
                let b = clamp(((viewport[1] - y - ext) * sy).floor(), height);
                let rr = clamp(((x + ext) * sx).ceil(), width);
                let t = clamp(((viewport[1] - y + ext) * sy).ceil(), height);
                if rr <= l || t <= b {
                    continue;
                }
                g.scissor(l, b, rr - l, t - b);
                p.set(g, "bodyRadius", &v[4..5]);
                p.set(g, "C", &v[5..8]);
                p.set(g, "kind", &[kind]);
                p.set(g, "tone", &v[9..12]);
                p.set(g, "seed", &v[12..13]);
                p.set(g, "alpha", &v[13..14]);
                p.set(g, "light", &v[14..17]);
                draw();
            }
            g.disable(gl::SCISSOR_TEST);
            g.disable(gl::BLEND);
            g.depth_mask(true);
            g.disable(gl::DEPTH_TEST);
            output.resize((width * height * 4) as usize, 0);
            g.read_pixels(
                0,
                0,
                width,
                height,
                gl::RGBA,
                gl::UNSIGNED_BYTE,
                gl::PixelPackData::Slice(Some(output)),
            );
            let error = g.get_error();
            if error != gl::NO_ERROR {
                return Err(format!("Render GL {error:04x}"));
            }
        }
        Ok((width, height))
    }
}
