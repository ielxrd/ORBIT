// Headless GL runner for CI. Each input is the exact little-endian scene
// packet from the desktop host. Output is OpenGL bottom-up RGBA8.
#[cfg(target_os = "linux")]
fn main() -> Result<(), String> {
    use glow::HasContext;
    use orbit_desktop::engine::Engine;
    use std::ffi::{c_char, c_void, CString};
    type Ptr = *const c_void;
    const NIL: Ptr = std::ptr::null();
    #[link(name = "libEGL.so.1", kind = "dylib", modifiers = "+verbatim")]
    extern "C" {
        fn eglGetDisplay(d: Ptr) -> Ptr;
        fn eglInitialize(d: Ptr, x: Ptr, y: Ptr) -> u32;
        fn eglBindAPI(api: u32) -> u32;
        fn eglCreateContext(d: Ptr, c: Ptr, share: Ptr, args: *const i32) -> Ptr;
        fn eglMakeCurrent(d: Ptr, x: Ptr, y: Ptr, c: Ptr) -> u32;
        fn eglGetProcAddress(name: *const c_char) -> Ptr;
    }
    unsafe {
        std::env::set_var("EGL_PLATFORM", "surfaceless");
        let d = eglGetDisplay(NIL);
        assert_eq!(eglInitialize(d, NIL, NIL), 1);
        assert_eq!(eglBindAPI(0x30a2), 1);
        let c = eglCreateContext(d, NIL, NIL, [0x3098, 3, 0x30fb, 3, 0x3038].as_ptr());
        assert!(!c.is_null() && eglMakeCurrent(d, NIL, NIL, c) == 1);
        let gl = glow::Context::from_loader_function(|n| {
            eglGetProcAddress(CString::new(n).unwrap().as_ptr())
        });
        eprintln!("{}", gl.get_parameter_string(glow::VERSION));
        let mut engine = Engine::new(gl)?;
        let mut output = vec![];
        assert!(engine.render(&[0.; 26], &mut output).is_err());
        for filename in std::env::args().skip(1) {
            let data = std::fs::read(&filename).map_err(|e| e.to_string())?;
            let cmd = data
                .chunks_exact(4)
                .map(|p| f32::from_le_bytes(p.try_into().unwrap()))
                .collect::<Vec<f32>>();
            let size = engine.render(&cmd, &mut output)?;
            eprintln!("{filename} {size:?}");
            std::fs::write(format!("{filename}.rgba"), &output).map_err(|e| e.to_string())?;
        }
    }
    Ok(())
}
#[cfg(not(target_os = "linux"))]
fn main() {
    println!("Run this EGL validation tool on Linux.");
}
