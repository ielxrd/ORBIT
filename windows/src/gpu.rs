// The STA owns the shared WebView2 allocation. Only private copies of validated
// scene packets and finished frames cross to/from the WGL worker.
use super::*;
use orbit_desktop::engine::{Engine, CAP, INPUT};
use std::ffi::{CStr, CString};
use windows::{
    core::{Interface, PCSTR},
    Win32::{Graphics::OpenGL::*, System::LibraryLoader::GetProcAddress},
};
#[derive(Default)]
pub(super) struct Batch {
    scene: Vec<f32>,
    pixels: Vec<u8>,
}
pub(super) struct Bridge {
    shared: ICoreWebView2SharedBuffer,
    tx: mpsc::SyncSender<Batch>,
    idle: Option<Batch>,
}
impl Bridge {
    pub(super) unsafe fn start(
        web: &ICoreWebView2,
        env: &ICoreWebView2Environment,
        bus: Dispatch,
    ) -> Result<Self> {
        let shared = env
            .cast::<ICoreWebView2Environment12>()?
            .CreateSharedBuffer((CAP * 4) as u64)?;
        let (tx, rx) = mpsc::sync_channel(1);
        thread::Builder::new()
            .name("orbit-gl".into())
            .spawn(move || {
                if let Err(e) = worker(rx, &bus) {
                    bus.post(Packet::GraphicsError(e.to_string()));
                }
            })?;
        web.cast::<ICoreWebView2_17>()?.PostSharedBufferToScript(
            &shared,
            COREWEBVIEW2_SHARED_BUFFER_ACCESS_READ_WRITE,
            w!("{}"),
        )?;
        Ok(Self {
            shared,
            tx,
            idle: Some(Batch::default()),
        })
    }
    pub(super) unsafe fn submit(&mut self, len: usize) -> Result<()> {
        if !(26..=INPUT).contains(&len) {
            return Err("Invalid frame length".into());
        }
        let mut b = self.idle.take().ok_or("Pending frame")?;
        b.scene.resize(len, 0.);
        let mut src = std::ptr::null_mut();
        self.shared.Buffer(&mut src)?;
        if src.is_null() {
            return Err("Frame map missing".into());
        }
        std::ptr::copy_nonoverlapping(src, b.scene.as_mut_ptr().cast(), len * 4);
        self.tx.try_send(b).map_err(|_| "OpenGL unavailable")?;
        Ok(())
    }
    pub(super) fn recycle(&mut self, batch: Batch) {
        self.idle = Some(batch);
    }
    pub(super) unsafe fn present(&mut self, b: Batch) -> Result<()> {
        let mut dst = std::ptr::null_mut();
        self.shared.Buffer(&mut dst)?;
        if dst.is_null() || b.pixels.len() > CAP * 4 {
            return Err("Invalid frame map".into());
        }
        std::ptr::copy_nonoverlapping(b.pixels.as_ptr(), dst, b.pixels.len());
        self.idle = Some(b);
        Ok(())
    }
}
struct Surface(HWND, HDC, HGLRC);
impl Drop for Surface {
    fn drop(&mut self) {
        unsafe {
            let _ = wglMakeCurrent(HDC::default(), HGLRC::default());
            if !self.2 .0.is_null() {
                let _ = wglDeleteContext(self.2);
            }
            ReleaseDC(Some(self.0), self.1);
            let _ = DestroyWindow(self.0);
        }
    }
}
unsafe extern "system" fn offscreen_proc(h: HWND, m: u32, w: WPARAM, l: LPARAM) -> LRESULT {
    DefWindowProcW(h, m, w, l)
}
unsafe fn worker(rx: mpsc::Receiver<Batch>, bus: &Dispatch) -> Result<()> {
    let instance = HINSTANCE(GetModuleHandleW(None)?.0);
    let name = w!("Orbit.OpenGL.Offscreen");
    let class = WNDCLASSW {
        lpszClassName: name,
        hInstance: instance,
        style: CS_OWNDC,
        lpfnWndProc: Some(offscreen_proc),
        ..Default::default()
    };
    RegisterClassW(&class);
    let hwnd = CreateWindowExW(
        Default::default(),
        name,
        name,
        WS_POPUP,
        0,
        0,
        16,
        16,
        None,
        None,
        Some(instance),
        None,
    )?;
    let dc = GetDC(Some(hwnd));
    let mut surface = Surface(hwnd, dc, HGLRC::default());
    let fmt = PIXELFORMATDESCRIPTOR {
        nSize: std::mem::size_of::<PIXELFORMATDESCRIPTOR>() as u16,
        nVersion: 1,
        dwFlags: PFD_DRAW_TO_WINDOW | PFD_SUPPORT_OPENGL | PFD_DOUBLEBUFFER,
        iPixelType: PFD_TYPE_RGBA,
        cColorBits: 32,
        cAlphaBits: 8,
        cDepthBits: 24,
        ..Default::default()
    };
    let format = ChoosePixelFormat(dc, &fmt);
    if format == 0 {
        return Err("Pixel format unavailable".into());
    }
    SetPixelFormat(dc, format, &fmt)?;
    surface.2 = wglCreateContext(dc)?;
    wglMakeCurrent(dc, surface.2)?;
    let version = glGetString(GL_VERSION);
    if version.is_null() {
        return Err("No OpenGL driver".into());
    }
    let version = CStr::from_ptr(version.cast()).to_string_lossy();
    let mut fields = version
        .split(['.', ' '])
        .map(|s| s.parse::<u32>().unwrap_or_default());
    if (
        fields.next().unwrap_or_default(),
        fields.next().unwrap_or_default(),
    ) < (3, 3)
    {
        return Err("OpenGL 3.3 required".into());
    }
    let dll = GetModuleHandleW(w!("opengl32.dll"))?;
    let gl = glow::Context::from_loader_function(|symbol| {
        let c = CString::new(symbol).unwrap();
        let key = PCSTR(c.as_ptr().cast());
        let raw = wglGetProcAddress(key)
            .map(|p| p as usize)
            .unwrap_or_default();
        if raw <= 3 || raw == usize::MAX {
            GetProcAddress(dll, key).map_or(std::ptr::null(), |p| p as *const _)
        } else {
            raw as *const _
        }
    });
    let mut context = Some(gl);
    let mut engine: Option<Engine> = None;
    loop {
        let mut msg = MSG::default();
        while PeekMessageW(&mut msg, None, 0, 0, PM_REMOVE).as_bool() {
            let _ = TranslateMessage(&msg);
            DispatchMessageW(&msg);
        }
        match rx.recv_timeout(Duration::from_millis(250)) {
            Ok(mut b) => {
                if MINIMIZED.load(Ordering::Acquire) {
                    if !bus.post(Packet::Rendered(b, 0, 0)) {
                        break;
                    }
                    continue;
                }
                let renderer = match &mut engine {
                    Some(value) => value,
                    None => {
                        engine.insert(Engine::new(context.take().ok_or("Missing GL context")?)?)
                    }
                };
                if MINIMIZED.load(Ordering::Acquire) {
                    if !bus.post(Packet::Rendered(b, 0, 0)) {
                        break;
                    }
                    continue;
                }
                let (w, h) = renderer.render(&b.scene, &mut b.pixels)?;
                if !bus.post(Packet::Rendered(b, w, h)) {
                    break;
                }
            }
            Err(mpsc::RecvTimeoutError::Disconnected) => break,
            Err(mpsc::RecvTimeoutError::Timeout) => {}
        }
    }
    Ok(())
}
