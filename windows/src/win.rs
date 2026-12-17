//! Single-window desktop host. Only this STA thread touches WebView2 or a
//! Windows picker. File events use JSON. Geometry and pixels use a bounded shared buffer.
use serde_json::{json, Value};
use std::{
    cell::RefCell,
    path::PathBuf,
    sync::{
        atomic::{AtomicBool, Ordering},
        mpsc, Arc,
    },
    thread,
};
use webview2_com::{Microsoft::Web::WebView2::Win32::*, *};
use windows::{
    core::{w, HSTRING, PCWSTR, PWSTR},
    Win32::{
        Foundation::*,
        Graphics::{Dwm::*, Gdi::*},
        Storage::FileSystem::{GetDiskFreeSpaceExW, GetDriveTypeW, GetLogicalDrives},
        System::{Com::*, LibraryLoader::GetModuleHandleW},
        UI::{
            HiDpi::*,
            Shell::{
                FileOpenDialog, IFileOpenDialog, SHCreateMemStream, FOS_FORCEFILESYSTEM,
                FOS_PATHMUSTEXIST, FOS_PICKFOLDERS, SIGDN_FILESYSPATH,
            },
            WindowsAndMessaging::*,
        },
    },
};
#[path = "actions.rs"]
mod actions;
#[path = "gpu.rs"]
mod gpu;
type Result<T> = std::result::Result<T, Box<dyn std::error::Error>>;
const APP: &str = include_str!(concat!(env!("OUT_DIR"), "/app.html"));
// A reserved host. The request is fulfilled locally by the WebView2 handler below.
const HOME: &str = "https://orbit.invalid/index.html";
const BOOT_TIMER: usize = 0x4f52;
static ENGLISH: AtomicBool = AtomicBool::new(false);
fn language_en() -> bool {
    ENGLISH.load(Ordering::Relaxed)
}
fn language_path() -> PathBuf {
    storage_dir().join("language.txt")
}
fn set_language(v: &Value) {
    if let Some(code @ ("en" | "ru")) = v["language"].as_str() {
        let en = code == "en";
        if ENGLISH.swap(en, Ordering::Relaxed) != en {
            let _ = std::fs::write(language_path(), code);
        }
    }
}
// Only the primary top-level window owns this state. The offscreen WGL
// worker also checks it before starting a batch queued just before WM_SIZE.
static MINIMIZED: AtomicBool = AtomicBool::new(false);
const EVENT: u32 = WM_APP + 43;
thread_local! {static CONTROLLER:RefCell<Option<ICoreWebView2Controller>>=const{RefCell::new(None)};}

unsafe extern "system" fn wnd_proc(hwnd: HWND, msg: u32, wp: WPARAM, lp: LPARAM) -> LRESULT {
    match msg {
        WM_SIZE | WM_MOVE => {
            let hidden = msg == WM_SIZE && wp.0 == SIZE_MINIMIZED as usize;
            let changed = msg == WM_SIZE && MINIMIZED.swap(hidden, Ordering::AcqRel) != hidden;
            let current = CONTROLLER.with(|c| c.borrow().clone());
            if let Some(ctrl) = current {
                if msg == WM_SIZE {
                    let mut r = RECT::default();
                    if !hidden && GetClientRect(hwnd, &mut r).is_ok() {
                        let _ = ctrl.SetBounds(r);
                    }
                    if changed {
                        if let Ok(web) = ctrl.CoreWebView2() {
                            let packet = json!({"type":"windowState","minimized":hidden});
                            let _ = web.PostWebMessageAsJson(&HSTRING::from(packet.to_string()));
                        }
                        let _ = ctrl.SetIsVisible(!hidden);
                    }
                } else {
                    let _ = ctrl.NotifyParentWindowPositionChanged();
                }
            }
        }
        WM_DPICHANGED => {
            let r = *(lp.0 as *const RECT);
            let _ = SetWindowPos(
                hwnd,
                None,
                r.left,
                r.top,
                r.right - r.left,
                r.bottom - r.top,
                SWP_NOZORDER | SWP_NOACTIVATE,
            );
            return LRESULT(0);
        }
        WM_GETMINMAXINFO => {
            let min = &mut (*(lp.0 as *mut MINMAXINFO)).ptMinTrackSize;
            min.x = 900;
            min.y = 590;
            return LRESULT(0);
        }
        WM_DESTROY => {
            PostQuitMessage(0);
            return LRESULT(0);
        }
        _ => (),
    }
    DefWindowProcW(hwnd, msg, wp, lp)
}
unsafe fn create_window() -> Result<HWND> {
    let instance = HINSTANCE(GetModuleHandleW(None)?.0);
    let name = w!("Orbit.FileMap.Desktop");
    let class = WNDCLASSW {
        lpszClassName: name,
        hInstance: instance,
        hbrBackground: HBRUSH(GetStockObject(BLACK_BRUSH).0),
        hCursor: LoadCursorW(None, IDC_ARROW)?,
        hIcon: LoadIconW(Some(instance), PCWSTR(1usize as *const u16)).unwrap_or_default(),
        lpfnWndProc: Some(wnd_proc),
        ..Default::default()
    };
    if RegisterClassW(&class) == 0 {
        return Err(windows::core::Error::from_win32().into());
    }
    let hwnd = CreateWindowExW(
        Default::default(),
        name,
        if language_en() {
            w!("ORBIT 2.0.6  ·  Loading…")
        } else {
            w!("ORBIT 2.0.6  ·  Загрузка…")
        },
        WS_OVERLAPPEDWINDOW | WS_CLIPCHILDREN,
        CW_USEDEFAULT,
        CW_USEDEFAULT,
        1340,
        840,
        None,
        None,
        Some(instance),
        None,
    )?;
    let _ = DwmSetWindowAttribute(
        hwnd,
        DWMWA_USE_IMMERSIVE_DARK_MODE,
        &1i32 as *const _ as _,
        4,
    );
    Ok(hwnd)
}
unsafe fn webview(
    hwnd: HWND,
    safe: bool,
) -> Result<(ICoreWebView2Controller, ICoreWebView2Environment)> {
    let path = PathBuf::from(std::env::var_os("LOCALAPPDATA").ok_or("LOCALAPPDATA unavailable")?)
        .join("ORBIT")
        .join(if safe { "WebView2-Safe" } else { "WebView2" });
    std::fs::create_dir_all(&path)?;
    let user_data = HSTRING::from(path.as_os_str());
    let (tx, rx) = mpsc::channel();
    let options = CoreWebView2EnvironmentOptions::default();
    if safe {
        options.set_additional_browser_arguments("--disable-gpu".to_owned());
    }
    let options: ICoreWebView2EnvironmentOptions = options.into();
    CreateCoreWebView2EnvironmentCompletedHandler::wait_for_async_operation(
        Box::new(move |handler| {
            CreateCoreWebView2EnvironmentWithOptions(PCWSTR::null(), &user_data, &options, &handler)
                .map_err(webview2_com::Error::WindowsError)
        }),
        Box::new(move |hr, env| {
            hr?;
            let _ = tx.send(env);
            Ok(())
        }),
    )?;
    let env = rx.recv()?.ok_or("WebView2 unavailable")?;
    let (tx, rx) = mpsc::channel();
    let resource_env = env.clone();
    CreateCoreWebView2ControllerCompletedHandler::wait_for_async_operation(
        Box::new(move |handler| {
            env.CreateCoreWebView2Controller(hwnd, &handler)
                .map_err(webview2_com::Error::WindowsError)
        }),
        Box::new(move |hr, c| {
            hr?;
            let _ = tx.send(c);
            Ok(())
        }),
    )?;
    let ctrl = rx.recv()?.ok_or("Could not start WebView2")?;
    let mut r = RECT::default();
    GetClientRect(hwnd, &mut r)?;
    let hidden = IsIconic(hwnd).as_bool();
    MINIMIZED.store(hidden, Ordering::Release);
    if hidden {
        r.right = 900;
        r.bottom = 590;
    }
    ctrl.SetBounds(r)?;
    ctrl.SetIsVisible(!hidden)?;
    Ok((ctrl, resource_env))
}
use orbit_desktop::live::{stream, Policy};
use std::collections::{BTreeMap, HashMap, HashSet};
use std::sync::Mutex;
use std::time::{Duration, Instant};
type Volumes = Arc<Mutex<Vec<Value>>>;
fn storage_dir() -> PathBuf {
    PathBuf::from(std::env::var_os("LOCALAPPDATA").unwrap_or_default()).join("ORBIT")
}
fn cache_dir() -> PathBuf {
    storage_dir().join("Maps-v2")
}
fn purge() -> std::io::Result<()> {
    if !cache_dir().exists() {
        return Ok(());
    }
    for entry in std::fs::read_dir(cache_dir())? {
        let path = entry?.path();
        if path.extension().is_some_and(|x| x == "idx")
            && path
                .file_stem()
                .is_some_and(|x| x.to_string_lossy().chars().all(|c| c.is_ascii_hexdigit()))
        {
            std::fs::remove_file(path)?;
        }
    }
    Ok(())
}
#[link(name = "kernel32")]
extern "system" {
    fn SetThreadErrorMode(flags: u32, previous: *mut u32) -> i32;
    fn CreateFileW(
        name: *const u16,
        access: u32,
        share: u32,
        attributes: usize,
        creation: u32,
        flags: u32,
        template: usize,
    ) -> isize;
    fn DeviceIoControl(
        f: isize,
        code: u32,
        data: *const u8,
        s: u32,
        out: *mut u8,
        n: u32,
        count: &mut u32,
        ov: usize,
    ) -> i32;
}
unsafe fn classify(drive: &str) -> (bool, bool) {
    let device = HSTRING::from(format!(r"\\.\{drive}"));
    let handle = CreateFileW(device.as_ptr(), 0, 7, 0, 3, 0, 0);
    if handle == -1 {
        return (false, false);
    }
    let property = |code: u8, index: usize| {
        let mut q = [0u8; 12];
        q[0] = code;
        let mut out = [0u8; 1024];
        let mut bytes = 0;
        if DeviceIoControl(
            handle,
            0x2d1400,
            q.as_ptr(),
            12,
            out.as_mut_ptr(),
            1024,
            &mut bytes,
            0,
        ) != 0
            && bytes as usize > index
        {
            out[index]
        } else {
            0
        }
    };
    let external = matches!(property(0, 28), 7 | 12 | 13);
    let rotational = property(7, 8) == 1;
    let _ = CloseHandle(HANDLE(handle as _));
    (external, rotational)
}
fn probe(i: u8) -> Option<Value> {
    unsafe {
        SetThreadErrorMode(1, std::ptr::null_mut());
        let drive = format!("{}:", (b'A' + i) as char);
        let path = HSTRING::from(format!("{drive}\\"));
        let kind = GetDriveTypeW(&path);
        if !matches!(kind, 2 | 3 | 6) {
            return None;
        }
        let (mut capacity, mut free, mut serial) = (0, 0, 0);
        windows::Win32::Storage::FileSystem::GetVolumeInformationW(
            &path,
            None,
            Some(&mut serial),
            None,
            None,
            None,
        )
        .ok()?;
        GetDiskFreeSpaceExW(&path, None, Some(&mut capacity), Some(&mut free)).ok()?;
        let (external, slow) = classify(&drive);
        (capacity>0).then(||json!({"drive":drive,"capacity":capacity,"free":free,"serial":serial,"removable":kind==2||external,"slow":slow}))
    }
}
fn observe(bus: Dispatch, drives: Volumes, quit: Arc<AtomicBool>) {
    thread::spawn(move || {
        let (send, recv) = mpsc::channel::<(u8, Option<Value>)>();
        let mut busy = HashSet::new();
        let mut known = BTreeMap::<u8, Value>::new();
        let mut last = HashMap::<u8, Instant>::new();
        let mut initial = true;
        while !quit.load(Ordering::Relaxed) {
            let mask = unsafe { GetLogicalDrives() };
            while let Ok((i, v)) = recv.try_recv() {
                busy.remove(&i);
                if let Some(record) = v {
                    known.insert(i, record);
                } else {
                    known.remove(&i);
                }
            }
            if mask != 0 {
                known.retain(|i, _| mask & (1u32 << *i) != 0);
                last.retain(|i, _| mask & (1u32 << *i) != 0);
                for i in 0u8..26 {
                    if mask & (1u32 << i) == 0
                        || busy.contains(&i)
                        || last.get(&i).is_some_and(|t| t.elapsed().as_secs() < 8)
                    {
                        continue;
                    }
                    busy.insert(i);
                    last.insert(i, Instant::now());
                    let send = send.clone();
                    thread::spawn(move || {
                        let _ = send.send((i, probe(i)));
                    });
                }
            }
            let next = known.values().cloned().collect::<Vec<_>>();
            let changed = {
                let mut lock = drives.lock().unwrap();
                let diff = *lock != next;
                *lock = next.clone();
                diff
            };
            if changed || (initial && busy.is_empty()) {
                initial = false;
                if !bus.post(Packet::Response(
                    json!({"type":"drives","id":0,"items":next}).to_string(),
                )) {
                    break;
                }
            }
            thread::sleep(Duration::from_millis(if busy.is_empty() {
                1000
            } else {
                320
            }))
        }
    });
}

unsafe fn choose_folder(hwnd: HWND) -> windows::core::Result<Option<PathBuf>> {
    let picker: IFileOpenDialog = CoCreateInstance(&FileOpenDialog, None, CLSCTX_INPROC_SERVER)?;
    picker.SetOptions(
        picker.GetOptions()? | FOS_PICKFOLDERS | FOS_FORCEFILESYSTEM | FOS_PATHMUSTEXIST,
    )?;
    picker.SetTitle(if language_en() {
        w!("ORBIT · Select a folder")
    } else {
        w!("ORBIT · Выберите папку")
    })?;
    picker.SetOkButtonLabel(if language_en() {
        w!("Scan")
    } else {
        w!("Сканировать")
    })?;
    if let Err(e) = picker.Show(Some(hwnd)) {
        if e.code() == windows::core::HRESULT::from_win32(ERROR_CANCELLED.0) {
            return Ok(None);
        }
        return Err(e);
    }
    let path = picker.GetResult()?.GetDisplayName(SIGDN_FILESYSPATH)?;
    Ok(Some(PathBuf::from(CoTaskMemPWSTR::from(path).to_string())))
}
struct WindowState {
    style: isize,
    placement: WINDOWPLACEMENT,
}
unsafe fn fullscreen(
    hwnd: HWND,
    saved: &mut Option<WindowState>,
    enabled: bool,
) -> windows::core::Result<()> {
    let flags = SWP_NOZORDER | SWP_NOOWNERZORDER | SWP_FRAMECHANGED;
    if enabled && saved.is_none() {
        let mut placement = WINDOWPLACEMENT {
            length: std::mem::size_of::<WINDOWPLACEMENT>() as u32,
            ..Default::default()
        };
        GetWindowPlacement(hwnd, &mut placement)?;
        let mut info = MONITORINFO {
            cbSize: std::mem::size_of::<MONITORINFO>() as u32,
            ..Default::default()
        };
        GetMonitorInfoW(MonitorFromWindow(hwnd, MONITOR_DEFAULTTONEAREST), &mut info).ok()?;
        let r = info.rcMonitor;
        let style = GetWindowLongPtrW(hwnd, GWL_STYLE);
        *saved = Some(WindowState { style, placement });
        SetWindowLongPtrW(hwnd, GWL_STYLE, style & !(WS_OVERLAPPEDWINDOW.0 as isize));
        SetWindowPos(
            hwnd,
            None,
            r.left,
            r.top,
            r.right - r.left,
            r.bottom - r.top,
            flags,
        )?;
    } else if !enabled {
        if let Some(state) = saved.take() {
            SetWindowLongPtrW(hwnd, GWL_STYLE, state.style);
            SetWindowPlacement(hwnd, &state.placement)?;
            SetWindowPos(hwnd, None, 0, 0, 0, 0, flags | SWP_NOMOVE | SWP_NOSIZE)?;
        }
    }
    Ok(())
}
enum Packet {
    Rendered(gpu::Batch, i32, i32),
    NavigationError(i32),
    Failed(String),
    Fullscreen(bool),
    Command(Value),
    Response(String),
    GraphicsError(String),
    Data(u64, String),
}
#[derive(Clone)]
struct Dispatch {
    target: usize,
    tx: mpsc::Sender<Packet>,
}
impl Dispatch {
    fn post(&self, p: Packet) -> bool {
        self.tx.send(p).is_ok()
            && unsafe { PostMessageW(Some(HWND(self.target as _)), EVENT, WPARAM(0), LPARAM(0)) }
                .is_ok()
    }
}
struct Job {
    paused: Arc<AtomicBool>,
    stop: Arc<AtomicBool>,
    ack: mpsc::SyncSender<()>,
}
impl Drop for Job {
    fn drop(&mut self) {
        self.stop.store(true, Ordering::Relaxed);
    }
}
fn start(
    bus: Dispatch,
    id: u64,
    path: PathBuf,
    capacity: Option<u64>,
    options: &Value,
    record: Option<&Value>,
) -> std::io::Result<Job> {
    let (ack, rx) = mpsc::sync_channel(1);
    let paused = Arc::new(AtomicBool::new(false));
    let cache = record.filter(|_| options["cache"] == true).and_then(|v| {
        let letter = v["drive"].as_str()?.as_bytes().first()?;
        let serial = v["serial"].as_u64()?;
        let total = capacity?;
        std::fs::create_dir_all(cache_dir()).ok()?;
        Some(cache_dir().join(format!("{letter:02x}{serial:08x}{total:016x}.idx")))
    });
    let policy = Policy {
        slow: options["slow"] == true
            || record.is_some_and(|v| v["slow"] == true || v["removable"] == true),
        watch: options["watch"] == true,
        bypass_cache: options["readCache"] == false,
        paused: paused.clone(),
        cache,
        excluded: storage_dir().canonicalize().ok(),
    };
    let stop = Arc::new(AtomicBool::new(false));
    let cancelled = stop.clone();
    thread::Builder::new()
        .name("orbit-index".into())
        .spawn(move || {
            // One batch at a time gives the renderer backpressure on large disks.
            let emit = |data| bus.post(Packet::Data(id, data)) && rx.recv().is_ok();
            if let Err(e) = stream(&path, id, capacity, &cancelled, &policy, emit) {
                bus.post(Packet::Data(
                    id,
                    json!({"type":"error","id":id,"text":e.to_string()}).to_string(),
                ));
            }
        })?;
    Ok(Job { paused, stop, ack })
}
unsafe fn bind(
    web: &ICoreWebView2,
    env: ICoreWebView2Environment,
    bus: Dispatch,
    safe: bool,
) -> Result<()> {
    let settings = web.Settings()?;
    settings.SetAreDefaultContextMenusEnabled(false)?;
    settings.SetAreDevToolsEnabled(false)?;
    settings.SetIsZoomControlEnabled(false)?;
    let mut token = 0;
    // NavigateToString can report a data: navigation while the resulting
    // document's Source is about:blank. Use one explicit URL for both checks.
    let entry = HSTRING::from(HOME);
    web.AddWebResourceRequestedFilter(&entry, COREWEBVIEW2_WEB_RESOURCE_CONTEXT_DOCUMENT)?;
    let html = if safe {
        APP.replacen(
            "<head>",
            "<head><meta name=\"orbit-safe\" content=\"1\">",
            1,
        )
    } else if std::env::args_os().any(|arg| arg == "--webgl") {
        APP.to_owned()
    } else {
        APP.replacen(
            "<head>",
            r#"<head><meta name="orbit-native" content="1">"#,
            1,
        )
    };
    web.add_WebResourceRequested(
        &WebResourceRequestedEventHandler::create(Box::new(move |_, args| {
            if let Some(args) = args {
                let mut uri = PWSTR::null();
                args.Request()?.Uri(&mut uri)?;
                if CoTaskMemPWSTR::from(uri).to_string() == HOME {
                    let stream = SHCreateMemStream(Some(html.as_bytes()))
                        .ok_or_else(|| windows::core::Error::from(E_OUTOFMEMORY))?;
                    let headers = w!("Content-Type: text/html; charset=utf-8\r\nCache-Control: no-store\r\nX-Content-Type-Options: nosniff\r\n");
                    let response = env.CreateWebResourceResponse(&stream, 200, w!("OK"), headers)?;
                    args.SetResponse(&response)?;
                }
            }
            Ok(())
        })),
        &mut token,
    )?;
    let errors = bus.clone();
    web.add_NavigationCompleted(
        &NavigationCompletedEventHandler::create(Box::new(move |_, args| {
            if let Some(args) = args {
                let mut ok = windows::core::BOOL::default();
                args.IsSuccess(&mut ok)?;
                if !ok.as_bool() {
                    let mut status = COREWEBVIEW2_WEB_ERROR_STATUS::default();
                    args.WebErrorStatus(&mut status)?;
                    errors.post(Packet::NavigationError(status.0));
                }
            }
            Ok(())
        })),
        &mut token,
    )?;
    let crash = bus.clone();
    web.add_ProcessFailed(
        &ProcessFailedEventHandler::create(Box::new(move |_, args| {
            if let Some(args) = args {
                let mut kind = COREWEBVIEW2_PROCESS_FAILED_KIND::default();
                args.ProcessFailedKind(&mut kind)?;
                if matches!(
                    kind,
                    COREWEBVIEW2_PROCESS_FAILED_KIND_BROWSER_PROCESS_EXITED
                        | COREWEBVIEW2_PROCESS_FAILED_KIND_RENDER_PROCESS_EXITED
                ) {
                    crash.post(Packet::Failed(if language_en() {
                        format!("WebView2 process exited (code {}).", kind.0)
                    } else {
                        format!("Процесс WebView2 завершился (код {}).", kind.0)
                    }));
                }
            }
            Ok(())
        })),
        &mut token,
    )?;
    web.add_NavigationStarting(
        &NavigationStartingEventHandler::create(Box::new(|_, args| {
            if let Some(args) = args {
                let mut uri = PWSTR::null();
                args.Uri(&mut uri)?;
                let url = CoTaskMemPWSTR::from(uri).to_string();
                if url != HOME {
                    args.SetCancel(true)?;
                }
            }
            Ok(())
        })),
        &mut token,
    )?;
    web.add_NewWindowRequested(
        &NewWindowRequestedEventHandler::create(Box::new(|_, args| {
            if let Some(args) = args {
                args.SetHandled(true)?;
            }
            Ok(())
        })),
        &mut token,
    )?;
    let events = bus.clone();
    web.add_ContainsFullScreenElementChanged(
        &ContainsFullScreenElementChangedEventHandler::create(Box::new(move |source, _| {
            if let Some(view) = source {
                let mut active = windows::core::BOOL::default();
                view.ContainsFullScreenElement(&mut active)?;
                events.post(Packet::Fullscreen(active.as_bool()));
            }
            Ok(())
        })),
        &mut token,
    )?;
    web.add_WebMessageReceived(
        &WebMessageReceivedEventHandler::create(Box::new(move |_, args| {
            if let Some(args) = args {
                let mut source = PWSTR::null();
                args.Source(&mut source)?;
                if CoTaskMemPWSTR::from(source).to_string() != HOME {
                    return Ok(());
                }
                let mut raw = PWSTR::null();
                args.WebMessageAsJson(&mut raw)?;
                let raw = CoTaskMemPWSTR::from(raw).to_string();
                if raw.len() <= 1048576 {
                    if let Ok(value) = serde_json::from_str::<Value>(&raw) {
                        bus.post(Packet::Command(value));
                    }
                }
            }
            Ok(())
        })),
        &mut token,
    )?;
    Ok(())
}
unsafe fn run(safe: bool) -> Result<()> {
    let _ = SetProcessDpiAwarenessContext(DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2);
    let hwnd = create_window()?;
    let _ = ShowWindow(hwnd, SW_SHOWMAXIMIZED);
    let (ctrl, env) = webview(hwnd, safe)?;
    CONTROLLER.with(|c| *c.borrow_mut() = Some(ctrl.clone()));
    let web = ctrl.CoreWebView2()?;
    let (tx, rx) = mpsc::channel();
    let bus = Dispatch {
        target: hwnd.0 as usize,
        tx,
    };
    let mut gpu: Option<gpu::Bridge> = None;
    bind(&web, env.clone(), bus.clone(), safe)?;
    web.Navigate(&HSTRING::from(HOME))?;
    let mut waiting = true;
    if SetTimer(Some(hwnd), BOOT_TIMER, 15000, None) == 0 {
        return Err(windows::core::Error::from_win32().into());
    }
    let mut saved = None;
    let mut roots = actions::Roots::new();
    let mut jobs = HashMap::<u64, Job>::new();
    let drives = Volumes::default();
    let quit = Arc::new(AtomicBool::new(false));
    struct End(Arc<AtomicBool>);
    impl Drop for End {
        fn drop(&mut self) {
            self.0.store(true, Ordering::Relaxed)
        }
    }
    let _end = End(quit.clone());
    observe(bus.clone(), drives.clone(), quit);
    let mut msg = MSG::default();
    while GetMessageW(&mut msg, None, 0, 0).0 > 0 {
        if msg.hwnd == hwnd && msg.message == WM_TIMER && msg.wParam.0 == BOOT_TIMER {
            if waiting && !IsIconic(hwnd).as_bool() {
                return Err((if language_en() {
                    "The interface did not confirm the first frame within 15 seconds."
                } else {
                    "За 15 секунд интерфейс не подтвердил отрисовку первого кадра."
                })
                .into());
            }
            continue;
        }
        if msg.message != EVENT || msg.hwnd != hwnd {
            let _ = TranslateMessage(&msg);
            DispatchMessageW(&msg);
            continue;
        }
        while let Ok(event) = rx.try_recv() {
            let reply = match event {
                // Download links can result in cancelled navigations after startup.
                Packet::NavigationError(code) => {
                    if waiting {
                        return Err(if language_en() {
                            format!("Could not load the interface (WebView2 code {code}).")
                        } else {
                            format!("Не удалось загрузить интерфейс (WebView2, код {code}).")
                        }
                        .into());
                    }
                    continue;
                }
                Packet::Failed(reason) => return Err(reason.into()),
                Packet::Fullscreen(enabled) => {
                    let _ = fullscreen(hwnd, &mut saved, enabled);
                    continue;
                }
                Packet::Rendered(batch, width, height) => {
                    let Some(native) = gpu.as_mut() else { continue };
                    if width == 0 || MINIMIZED.load(Ordering::Acquire) {
                        native.recycle(batch);
                        json!({"type":"gpuSkipped"}).to_string()
                    } else {
                        match native.present(batch) {
                            Ok(()) => {
                                json!({"type":"gpuDone","width":width,"height":height}).to_string()
                            }
                            Err(e) => json!({"type":"gpuError","text":e.to_string()}).to_string(),
                        }
                    }
                }
                Packet::GraphicsError(text) => json!({"type":"gpuError","text":text}).to_string(),
                Packet::Response(_) if waiting => continue,
                Packet::Response(reply) => reply,
                Packet::Data(id, data) => {
                    if !jobs.contains_key(&id) {
                        continue;
                    }
                    data
                }
                Packet::Command(v) => {
                    let id = v["id"].as_u64().unwrap_or_default();
                    match v["action"].as_str().unwrap_or_default() {
                        "gpuStart" if !safe && gpu.is_none() => {
                            match gpu::Bridge::start(&web, &env, bus.clone()) {
                                Ok(bridge) => {
                                    gpu = Some(bridge);
                                    continue;
                                }
                                Err(e) => {
                                    json!({"type":"gpuError","text":e.to_string()}).to_string()
                                }
                            }
                        }
                        "gpuFrame" if !safe => {
                            let count = v["count"].as_u64().unwrap_or_default() as usize;
                            let Some(native) = gpu.as_mut() else { continue };
                            if MINIMIZED.load(Ordering::Acquire) {
                                json!({"type":"gpuSkipped"}).to_string()
                            } else {
                                match native.submit(count) {
                                    Ok(()) => continue,
                                    Err(e) => {
                                        json!({"type":"gpuError","text":e.to_string()}).to_string()
                                    }
                                }
                            }
                        }
                        "gpuStop" => {
                            gpu = None;
                            continue;
                        }
                        "language" | "ready" => {
                            set_language(&v);
                            if v["action"] == "ready" {
                                web.PostWebMessageAsJson(&HSTRING::from(json!({"type":"windowState","minimized":MINIMIZED.load(Ordering::Acquire)}).to_string()))?;
                                waiting = false;
                                let _ = KillTimer(Some(hwnd), BOOT_TIMER);
                            }
                            let name = if safe {
                                if language_en() {
                                    w!("ORBIT 2.0.6  ·  Hardware acceleration off")
                                } else {
                                    w!("ORBIT 2.0.6  ·  Без аппаратного ускорения")
                                }
                            } else {
                                if language_en() {
                                    w!("ORBIT 2.0.6  ·  Disk map")
                                } else {
                                    w!("ORBIT 2.0.6  ·  Карта диска")
                                }
                            };
                            let _ = SetWindowTextW(hwnd, name);
                            continue;
                        }
                        "startup-error" if waiting => {
                            let line = v["line"].as_u64().unwrap_or_default();
                            return Err(if language_en() {
                                format!("Interface startup error on line {line}.")
                            } else {
                                format!("Ошибка запуска интерфейса в строке {line}.")
                            }
                            .into());
                        }
                        "fs" => {
                            let target = hwnd.0 as usize;
                            let snapshot = roots.clone();
                            let channel = bus.clone();
                            thread::spawn(move || {
                                let init = CoInitializeEx(None, COINIT_APARTMENTTHREADED).ok();
                                let result = if init.is_ok() {
                                    let result = actions::execute(HWND(target as _), &snapshot, &v);
                                    CoUninitialize();
                                    result
                                } else {
                                    Err("Не удалось запустить операцию Windows".into())
                                };
                                channel.post(Packet::Response(
                                    match result {
                                        Ok(value) => json!({"type":"fs","id":id,"value":value}),
                                        Err(e) => {
                                            json!({"type":"fs","id":id,"error":e.to_string()})
                                        }
                                    }
                                    .to_string(),
                                ));
                            });
                            continue;
                        }
                        "drives" => {
                            json!({"type":"drives","id":id,"items":drives.lock().unwrap().clone()})
                                .to_string()
                        }
                        "pause" => {
                            if let Some(j) = jobs.get(&id) {
                                j.paused.store(v["paused"] == true, Ordering::Relaxed)
                            }
                            continue;
                        }
                        "purge" => {
                            let channel = bus.clone();
                            thread::spawn(move || {
                                let message = if purge().is_ok() {
                                    "Кэш карт очищен"
                                } else {
                                    "Не все карты удалось очистить"
                                };
                                channel.post(Packet::Response(
                                    json!({"type":"notice","text":message}).to_string(),
                                ));
                            });
                            continue;
                        }
                        "ack" => {
                            if let Some(j) = jobs.get(&id) {
                                let _ = j.ack.try_send(());
                            }
                            continue;
                        }
                        "cancel" => {
                            jobs.remove(&id);
                            if v["forget"] == true {
                                roots.remove(&id);
                            }
                            continue;
                        }
                        "folder" | "volume" | "refresh" => {
                            let known = drives.lock().unwrap().clone();
                            // A request can only name a mounted local drive. All other
                            // paths come from the system picker, never from JavaScript.
                            let selected: Result<_> = if v["action"] == "refresh" {
                                roots
                                    .get(&v["scan"].as_u64().unwrap_or_default())
                                    .cloned()
                                    .map(Some)
                                    .ok_or_else(|| "Повторно выберите диск.".into())
                            } else if v["action"] == "volume" {
                                known
                                    .clone()
                                    .into_iter()
                                    .find(|d| d["drive"] == v["drive"])
                                    .map(|d| {
                                        Some((
                                            PathBuf::from(format!(
                                                "{}\\",
                                                d["drive"].as_str().unwrap()
                                            )),
                                            d["capacity"].as_u64(),
                                        ))
                                    })
                                    .ok_or_else(|| "Диск больше недоступен.".into())
                            } else {
                                choose_folder(hwnd)
                                    .map(|p| p.map(|d| (d, None)))
                                    .map_err(Into::into)
                            };
                            match selected {
                                Ok(Some((path, cap))) => {
                                    let record = known.iter().find(|r| {
                                        format!("{}\\", r["drive"].as_str().unwrap_or_default())
                                            == path.to_string_lossy()
                                    });
                                    match start(bus.clone(), id, path.clone(), cap, &v, record) {
                                        Ok(j) => {
                                            roots.insert(id, (path, cap));
                                            jobs.insert(id, j);
                                            continue;
                                        }
                                        Err(e) => {
                                            json!({"type":"error","id":id,"text":e.to_string()})
                                                .to_string()
                                        }
                                    }
                                }
                                Ok(None) => json!({"type":"cancelled","id":id}).to_string(),
                                Err(e) => {
                                    json!({"type":"error","id":id,"text":e.to_string()}).to_string()
                                }
                            }
                        }
                        _ => continue,
                    }
                }
            };
            web.PostWebMessageAsJson(&HSTRING::from(reply))?;
        }
    }
    drop(jobs);
    CONTROLLER.with(|c| c.borrow_mut().take());
    ctrl.Close()?;
    Ok(())
}
pub fn launch() {
    unsafe {
        if CoInitializeEx(None, COINIT_APARTMENTTHREADED).is_err() {
            return;
        }
        ENGLISH.store(
            std::fs::read_to_string(language_path()).is_ok_and(|s| s == "en"),
            Ordering::Relaxed,
        );
        let safe = std::env::args_os().any(|arg| arg == "--safe");
        if let Err(e) = run(safe) {
            if let Some(ctrl) = CONTROLLER.with(|c| c.borrow_mut().take()) {
                let _ = ctrl.Close();
            }
            let msg = if safe {
                if language_en() {
                    format!("{e}\n\nCheck Microsoft Edge WebView2 Runtime. The package also includes Orbit.html for offline use.")
                } else {
                    format!("{e}\n\nПроверьте Microsoft Edge WebView2 Runtime. В архиве также есть автономный файл Orbit.html.")
                }
            } else {
                if language_en() {
                    format!("{e}\n\nStart ORBIT without hardware acceleration? Scanning, Explorer and Treemap will be available. The unsaved map will close.")
                } else {
                    format!("{e}\n\nЗапустить ORBIT без аппаратного ускорения? Будут доступны сканирование, список и мозаика. Несохранённая карта будет закрыта.")
                }
            };
            let flags = if safe { MB_OK } else { MB_YESNO };
            if MessageBoxW(
                None,
                &HSTRING::from(msg),
                if language_en() {
                    w!("ORBIT 2.0.6  ·  WebView2 error")
                } else {
                    w!("ORBIT 2.0.6  ·  Ошибка WebView2")
                },
                flags | MB_ICONERROR | MB_SETFOREGROUND,
            ) == IDYES
            {
                if let Err(err) = std::env::current_exe()
                    .and_then(|exe| std::process::Command::new(exe).arg("--safe").spawn())
                {
                    let _ = MessageBoxW(
                        None,
                        &HSTRING::from(err.to_string()),
                        w!("ORBIT"),
                        MB_OK | MB_ICONERROR,
                    );
                }
            }
        }
        CoUninitialize();
    }
}
