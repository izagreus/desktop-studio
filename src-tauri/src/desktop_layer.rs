//! EXPERIMENTAL desktop widget layer (user opted in on 2026-12-01).
//!
//! A borderless webview window is re-parented into the desktop's wallpaper host so it sits BEHIND the
//! icons and draws the group panels live. Finding that host relies on undocumented Explorer behaviour
//! (Progman message 0x052C creates a WorkerW behind SHELLDLL_DefView; on Windows 11 24H2+ the WorkerW is a
//! child of Progman). Every step is checked; on any failure the caller closes the window and the UI falls
//! back to the documented wallpaper method. Nothing here touches files or settings.
//!
//! The edit overlay is an ordinary transparent top-level window (documented) shown only while the user edits
//! groups on the desktop. It is NOT always-on-top: any window the user opens covers it, and the overlay closes
//! itself when it loses focus.

use serde_json::Value;
use std::sync::Mutex;
use tauri::{AppHandle, Emitter, Manager, WebviewUrl, WebviewWindowBuilder};

#[derive(Default)]
pub struct LayerState {
    /// Last scene payload from the main window (panels, style, wallpaper info). Layer/edit windows read it on load.
    pub scene: Mutex<Option<Value>>,
    /// Where the user wants the layer and whether it is transparent (Wallpaper Engine mode). None = widgets off.
    /// The watcher restores it after Explorer restarts.
    pub desired: Mutex<Option<(Bounds, bool)>>,
    /// Progman window the layer was embedded under; a new Progman means Explorer restarted.
    pub progman: Mutex<isize>,
    /// Label of the current layer window. Each (re)creation gets a fresh label: when Explorer restarts, Windows
    /// destroys our window with its parent but Tauri may keep the old label registered.
    pub label: Mutex<String>,
    pub counter: std::sync::atomic::AtomicU32,
    /// Display scale of the screen when the layer was made. The layer is a child window, so Windows never tells it
    /// the scale changed: the watcher makes it again when it differs.
    pub scale: Mutex<f64>,
}

fn is_layer_label(l: &str) -> bool {
    l == "layer" || l.starts_with("layer-")
}

/// Best-effort removal of every layer window Tauri still knows about (including ones already destroyed by Windows).
fn drop_layers(app: &AppHandle) {
    for (label, w) in app.webview_windows() {
        if is_layer_label(&label) {
            let _ = w.destroy();
        }
    }
}

#[derive(serde::Deserialize, Clone, Copy, Debug, PartialEq)]
pub struct Bounds {
    pub x: i32,
    pub y: i32,
    pub w: i32,
    pub h: i32,
}

#[cfg(windows)]
mod host {
    use super::Bounds;
    use std::ffi::c_void;
    use windows::core::{w, BOOL};
    use windows::Win32::Foundation::{HWND, LPARAM, RECT, WPARAM};
    use windows::Win32::UI::WindowsAndMessaging::{
        EnumWindows, FindWindowExW, FindWindowW, GetParent, GetWindowLongPtrW, GetWindowRect, IsWindow, SendMessageTimeoutW, SetParent, SetWindowLongPtrW,
        SetWindowPos, GWL_EXSTYLE, GWL_STYLE, HWND_TOP, SMTO_NORMAL, SWP_FRAMECHANGED, SWP_NOACTIVATE, SWP_SHOWWINDOW, WS_CAPTION, WS_CHILD, WS_EX_APPWINDOW,
        WS_EX_NOACTIVATE, WS_EX_TOOLWINDOW, WS_POPUP, WS_THICKFRAME, WS_VISIBLE,
    };

    unsafe extern "system" fn find_worker(top: HWND, out: LPARAM) -> BOOL {
        // Pre-24H2: the WorkerW we want is the top-level window right after the one hosting SHELLDLL_DefView.
        if let Ok(dv) = FindWindowExW(Some(top), None, w!("SHELLDLL_DefView"), None) {
            if !dv.is_invalid() {
                if let Ok(worker) = FindWindowExW(None, Some(top), w!("WorkerW"), None) {
                    if !worker.is_invalid() {
                        *(out.0 as *mut HWND) = worker;
                        return false.into();
                    }
                }
            }
        }
        true.into()
    }

    /// The window that paints the wallpaper, behind the desktop icons.
    pub unsafe fn wallpaper_host() -> Result<HWND, String> {
        let progman = FindWindowW(w!("Progman"), None).map_err(|e| format!("Progman: {e}"))?;
        let mut _res = 0usize;
        // Undocumented: asks Explorer to create the WorkerW layer behind the icons.
        SendMessageTimeoutW(progman, 0x052C, WPARAM(0xD), LPARAM(0x1), SMTO_NORMAL, 1000, Some(&mut _res));
        // Windows 11 24H2+: WorkerW is a child of Progman, below SHELLDLL_DefView.
        if let Ok(w) = FindWindowExW(Some(progman), None, w!("WorkerW"), None) {
            if !w.is_invalid() {
                return Ok(w);
            }
        }
        let mut found = HWND::default();
        let _ = EnumWindows(Some(find_worker), LPARAM(&mut found as *mut HWND as isize));
        if found.is_invalid() {
            return Err("embed-failed: no wallpaper layer (WorkerW) found on this Windows build".into());
        }
        Ok(found)
    }

    /// Make `child` a borderless child of the wallpaper host, covering `b` (virtual-screen physical px).
    pub unsafe fn embed(child_raw: *mut c_void, b: Bounds) -> Result<isize, String> {
        let child = HWND(child_raw);
        let host = wallpaper_host()?;
        let style = GetWindowLongPtrW(child, GWL_STYLE) as u32;
        let new_style = (style & !(WS_POPUP.0 | WS_CAPTION.0 | WS_THICKFRAME.0)) | WS_CHILD.0 | WS_VISIBLE.0;
        SetWindowLongPtrW(child, GWL_STYLE, new_style as isize);
        let ex = GetWindowLongPtrW(child, GWL_EXSTYLE) as u32;
        SetWindowLongPtrW(child, GWL_EXSTYLE, ((ex & !WS_EX_APPWINDOW.0) | WS_EX_TOOLWINDOW.0 | WS_EX_NOACTIVATE.0) as isize);
        SetParent(child, Some(host)).map_err(|e| format!("embed-failed: SetParent: {e}"))?;
        let mut hr = RECT::default();
        GetWindowRect(host, &mut hr).map_err(|e| format!("embed-failed: host rect: {e}"))?;
        SetWindowPos(child, Some(HWND_TOP), b.x - hr.left, b.y - hr.top, b.w, b.h, SWP_NOACTIVATE | SWP_SHOWWINDOW | SWP_FRAMECHANGED)
            .map_err(|e| format!("embed-failed: SetWindowPos: {e}"))?;
        Ok(current_progman())
    }

    /// Current Progman handle (0 while Explorer is not running).
    pub unsafe fn current_progman() -> isize {
        FindWindowW(w!("Progman"), None).map(|h| h.0 as isize).unwrap_or(0)
    }

    unsafe extern "system" fn find_defview(top: HWND, out: LPARAM) -> BOOL {
        if let Ok(dv) = FindWindowExW(Some(top), None, w!("SHELLDLL_DefView"), None) {
            if !dv.is_invalid() {
                *(out.0 as *mut HWND) = dv;
                return false.into();
            }
        }
        true.into()
    }

    /// The top-level window that holds the desktop icons (Progman, or a WorkerW on older builds).
    /// Remembered between calls: the widget and notch watchers ask several times a second, and going over every window
    /// each time was the biggest part of the app's own CPU use. Checked on every call (the window still exists and still
    /// holds the icon view), so after an Explorer restart the new one is found again.
    static ICON_TOP: std::sync::atomic::AtomicIsize = std::sync::atomic::AtomicIsize::new(0);

    pub unsafe fn icon_window() -> Option<HWND> {
        use std::sync::atomic::Ordering;
        let kept = HWND(ICON_TOP.load(Ordering::Relaxed) as *mut c_void);
        if !kept.is_invalid() && IsWindow(Some(kept)).as_bool() && FindWindowExW(Some(kept), None, w!("SHELLDLL_DefView"), None).is_ok_and(|d| !d.is_invalid())
        {
            return Some(kept);
        }
        let mut found = HWND::default();
        let _ = EnumWindows(Some(find_icon_top), LPARAM(&mut found as *mut HWND as isize));
        ICON_TOP.store(found.0 as isize, Ordering::Relaxed);
        (!found.is_invalid()).then_some(found)
    }

    unsafe extern "system" fn find_icon_top(top: HWND, out: LPARAM) -> BOOL {
        if FindWindowExW(Some(top), None, w!("SHELLDLL_DefView"), None).is_ok_and(|d| !d.is_invalid()) {
            *(out.0 as *mut HWND) = top;
            return false.into();
        }
        true.into()
    }

    /// Explorer's desktop is ready again (its icon view exists).
    pub unsafe fn desktop_ready() -> bool {
        if current_progman() == 0 {
            return false;
        }
        let mut found = HWND::default();
        let _ = EnumWindows(Some(find_defview), LPARAM(&mut found as *mut HWND as isize));
        !found.is_invalid()
    }

    /// Keep our layer above sibling windows in the wallpaper host (e.g. Wallpaper Engine's renderer window,
    /// which lives in the same WorkerW). Only reorders our own window.
    pub unsafe fn keep_on_top(child_raw: isize) {
        use windows::Win32::UI::WindowsAndMessaging::{GetWindow, GW_CHILD, SWP_NOMOVE, SWP_NOSIZE};
        let child = HWND(child_raw as *mut c_void);
        let Ok(parent) = GetParent(child) else { return };
        let first = GetWindow(parent, GW_CHILD).unwrap_or_default();
        if first != child {
            let _ = SetWindowPos(child, Some(HWND_TOP), 0, 0, 0, 0, SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE);
        }
    }

    /// Read-only: describe Progman's children (and their children) in z-order, with owning process names.
    pub unsafe fn describe_tree() -> Vec<String> {
        use windows::Win32::System::Threading::{OpenProcess, QueryFullProcessImageNameW, PROCESS_NAME_WIN32, PROCESS_QUERY_LIMITED_INFORMATION};
        use windows::Win32::UI::WindowsAndMessaging::{GetClassNameW, GetWindow, GetWindowThreadProcessId, IsWindowVisible, GW_CHILD, GW_HWNDNEXT};
        let name = |h: HWND| {
            let mut buf = [0u16; 128];
            let n = GetClassNameW(h, &mut buf);
            String::from_utf16_lossy(&buf[..n as usize])
        };
        let exe = |h: HWND| {
            let mut pid = 0u32;
            GetWindowThreadProcessId(h, Some(&mut pid));
            let Ok(ph) = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, false, pid) else { return format!("pid {pid}") };
            let mut buf = [0u16; 512];
            let mut len = buf.len() as u32;
            let r = QueryFullProcessImageNameW(ph, PROCESS_NAME_WIN32, windows::core::PWSTR(buf.as_mut_ptr()), &mut len);
            let _ = windows::Win32::Foundation::CloseHandle(ph);
            if r.is_ok() {
                String::from_utf16_lossy(&buf[..len as usize]).rsplit('\\').next().unwrap_or("").to_string()
            } else {
                format!("pid {pid}")
            }
        };
        let mut out = Vec::new();
        let Ok(progman) = FindWindowW(w!("Progman"), None) else { return vec!["no Progman".into()] };
        out.push(format!("Progman {:?} ({})", progman.0, exe(progman)));
        let mut c = GetWindow(progman, GW_CHILD).unwrap_or_default();
        let mut i = 0;
        while !c.is_invalid() && i < 40 {
            out.push(format!("  [{i}] {} {:?} visible={} ({})", name(c), c.0, IsWindowVisible(c).as_bool(), exe(c)));
            let mut g = GetWindow(c, GW_CHILD).unwrap_or_default();
            let mut j = 0;
            while !g.is_invalid() && j < 40 {
                out.push(format!("      [{j}] {} {:?} visible={} ({})", name(g), g.0, IsWindowVisible(g).as_bool(), exe(g)));
                g = GetWindow(g, GW_HWNDNEXT).unwrap_or_default();
                j += 1;
            }
            c = GetWindow(c, GW_HWNDNEXT).unwrap_or_default();
            i += 1;
        }
        // Pre-24H2 layout: top-level WorkerW windows
        let mut found = HWND::default();
        let _ = EnumWindows(Some(find_worker), LPARAM(&mut found as *mut HWND as isize));
        if !found.is_invalid() {
            out.push(format!("top-level WorkerW after DefView host: {:?}", found.0));
        }
        out
    }

    /// The layer window still exists and is still parented inside a live wallpaper host.
    pub unsafe fn layer_healthy(child_raw: isize) -> bool {
        let child = HWND(child_raw as *mut c_void);
        if !IsWindow(Some(child)).as_bool() {
            return false;
        }
        match GetParent(child) {
            Ok(parent) => !parent.is_invalid() && IsWindow(Some(parent)).as_bool(),
            Err(_) => false,
        }
    }
}

#[cfg(windows)]
pub unsafe fn icon_window() -> Option<windows::Win32::Foundation::HWND> {
    host::icon_window()
}

/// Nobody can see the desktop on this screen (`at`; the main layer's screen when not given): an app is full screen,
/// or a window is maximised on it, in front or behind others. Moving wallpapers rest then, each screen on its own.
/// `any` (the "Pause while apps are open" setting): any ordinary app window open on that screen counts too, not only a
/// maximised one (tool windows, owned pop-ups, small windows, the taskbar, the desktop and this app's own are left out).
#[tauri::command]
pub fn desktop_covered(state: tauri::State<LayerState>, at: Option<Bounds>, any: Option<bool>) -> bool {
    if crate::island::fullscreen() {
        return true;
    }
    let Some(b) = at.or_else(|| state.desired.lock().ok().and_then(|d| d.map(|(b, _)| b))) else { return false };
    #[cfg(windows)]
    unsafe {
        use windows::core::BOOL;
        use windows::Win32::Foundation::{HWND, LPARAM, POINT};
        use windows::Win32::Graphics::Dwm::{DwmGetWindowAttribute, DWMWA_CLOAKED};
        use windows::Win32::Graphics::Gdi::{MonitorFromPoint, MonitorFromWindow, HMONITOR, MONITOR_DEFAULTTONEAREST, MONITOR_DEFAULTTONULL};
        use windows::Win32::UI::WindowsAndMessaging::{
            EnumWindows, GetClassNameW, GetWindow, GetWindowLongW, GetWindowRect, GetWindowThreadProcessId, IsIconic, IsWindowVisible, IsZoomed, GWL_EXSTYLE,
            GWL_STYLE, GW_OWNER, WS_CAPTION, WS_EX_NOACTIVATE, WS_EX_TOOLWINDOW,
        };
        struct Look {
            screen: HMONITOR,
            found: bool,
            any: bool,
            me: u32,
        }
        /// An ordinary app window the user would see: captioned, not a tool window or an owned pop-up, not tiny, not
        /// the desktop or taskbar, not one of this app's own windows.
        unsafe fn ordinary(h: HWND, me: u32) -> bool {
            let ex = GetWindowLongW(h, GWL_EXSTYLE) as u32;
            let st = GetWindowLongW(h, GWL_STYLE) as u32;
            if ex & (WS_EX_TOOLWINDOW.0 | WS_EX_NOACTIVATE.0) != 0 || st & WS_CAPTION.0 != WS_CAPTION.0 {
                return false;
            }
            if GetWindow(h, GW_OWNER).is_ok_and(|o| !o.0.is_null()) {
                return false;
            }
            let mut pid = 0u32;
            GetWindowThreadProcessId(h, Some(&mut pid));
            if pid == me {
                return false;
            }
            let mut r = windows::Win32::Foundation::RECT::default();
            if GetWindowRect(h, &mut r).is_err() || r.right - r.left < 240 || r.bottom - r.top < 160 {
                return false;
            }
            let mut name = [0u16; 32];
            let n = GetClassNameW(h, &mut name) as usize;
            let class = String::from_utf16_lossy(&name[..n.min(32)]);
            !matches!(class.as_str(), "Progman" | "WorkerW" | "Shell_TrayWnd" | "Shell_SecondaryTrayWnd")
        }
        unsafe extern "system" fn each(h: HWND, l: LPARAM) -> BOOL {
            let look = &mut *(l.0 as *mut Look);
            if IsWindowVisible(h).as_bool() && !IsIconic(h).as_bool() && (IsZoomed(h).as_bool() || (look.any && ordinary(h, look.me))) {
                // Hidden-by-Windows windows (suspended Store apps, other virtual desktops) count as not there.
                let mut cloaked = 0u32;
                let _ = DwmGetWindowAttribute(h, DWMWA_CLOAKED, &mut cloaked as *mut u32 as *mut _, 4);
                if cloaked == 0 && MonitorFromWindow(h, MONITOR_DEFAULTTONULL) == look.screen {
                    look.found = true;
                    return BOOL(0);
                }
            }
            BOOL(1)
        }
        let mut look = Look {
            screen: MonitorFromPoint(POINT { x: b.x + b.w / 2, y: b.y + b.h / 2 }, MONITOR_DEFAULTTONEAREST),
            found: false,
            any: any.unwrap_or(false),
            me: std::process::id(),
        };
        let _ = EnumWindows(Some(each), LPARAM(&mut look as *mut Look as isize));
        look.found
    }
    #[cfg(not(windows))]
    {
        let _ = (b, any);
        false
    }
}

fn build(app: &AppHandle, label: &str, view: &str, b: Bounds, transparent: bool, on_top: bool, visible: bool) -> Result<tauri::WebviewWindow, String> {
    // close() is asynchronous; destroy and wait so the label is free before re-creating it.
    if let Some(w) = app.get_webview_window(label) {
        let _ = w.destroy();
        for _ in 0..50 {
            if app.get_webview_window(label).is_none() {
                break;
            }
            std::thread::sleep(std::time::Duration::from_millis(20));
        }
    }
    let scale = scale_at(app, b);
    WebviewWindowBuilder::new(app, label, WebviewUrl::App(format!("index.html?view={view}").into()))
        .title(if view == "edit" { "Desktop Studio · Edit desktop" } else { "Desktop Studio layer" })
        .decorations(false)
        .resizable(false)
        .skip_taskbar(true)
        .shadow(false)
        .transparent(transparent)
        .always_on_top(on_top)
        .focused(on_top && visible)
        .visible(visible)
        .drag_and_drop(false)
        .position(b.x as f64 / scale, b.y as f64 / scale)
        .inner_size(b.w as f64 / scale, b.h as f64 / scale)
        .build()
        .map_err(|e| e.to_string())
}

/// Display scale (1 = 100 %) of the screen at the top left of `b`, read fresh from Windows each time.
fn scale_at(app: &AppHandle, b: Bounds) -> f64 {
    app.monitor_from_point(b.x as f64 + 1.0, b.y as f64 + 1.0).ok().flatten().map(|m| m.scale_factor()).unwrap_or(1.0)
}

/// Create the layer window and embed it behind the icons. Returns the Progman handle it was embedded under.
async fn show_inner(app: &AppHandle, bounds: Bounds, transparent: bool) -> Result<isize, String> {
    #[cfg(windows)]
    {
        drop_layers(app);
        let state = app.state::<LayerState>();
        let n = state.counter.fetch_add(1, std::sync::atomic::Ordering::SeqCst) + 1;
        let label = format!("layer-{n}");
        // Transparent when Wallpaper Engine draws the wallpaper: only our panels are painted, its animation shows through.
        let win = build(app, &label, "layer", bounds, transparent, false, true)?;
        *state.label.lock().map_err(|e| e.to_string())? = label;
        let raw = win.hwnd().map_err(|e| e.to_string())?.0 as usize;
        let (tx, rx) = std::sync::mpsc::channel();
        app.run_on_main_thread(move || {
            let r = unsafe { host::embed(raw as *mut std::ffi::c_void, bounds) };
            let _ = tx.send(r);
        })
        .map_err(|e| e.to_string())?;
        match rx.recv().map_err(|e| e.to_string())? {
            Ok(progman) => Ok(progman),
            Err(e) => {
                let _ = win.destroy();
                Err(e)
            }
        }
    }
    #[cfg(not(windows))]
    {
        let _ = (app, bounds, transparent);
        Err("embed-failed: Windows only".into())
    }
}

/// Show the widget layer behind the icons on one monitor. Errors starting with "embed-failed" mean the
/// undocumented host could not be used; the window is closed and the UI should fall back to the wallpaper.
#[tauri::command]
pub async fn layer_show(app: AppHandle, state: tauri::State<'_, LayerState>, bounds: Bounds, transparent: Option<bool>) -> Result<(), String> {
    let transparent = transparent.unwrap_or(false);
    let progman = show_inner(&app, bounds, transparent).await?;
    if crate::clean::active(&app) {
        // Made again while the screen is clean: keep it hidden; it comes back with everything else.
        if let Some(w) = state.label.lock().ok().and_then(|l| app.get_webview_window(&l)) {
            crate::clean::hide_window(&w);
        }
    }
    *state.desired.lock().map_err(|e| e.to_string())? = Some((bounds, transparent));
    *state.progman.lock().map_err(|e| e.to_string())? = progman;
    *state.scale.lock().map_err(|e| e.to_string())? = scale_at(&app, bounds);
    Ok(())
}

/// Background watcher: when Explorer restarts (new Progman) or the layer window died with its old host,
/// wait for the new desktop and re-embed the layer. Gives up after 5 failed tries and tells the UI.
pub fn start_watcher(app: AppHandle) {
    crate::diag::spawn("layer-watch", move || {
        let mut failures = 0u32;
        loop {
            std::thread::sleep(std::time::Duration::from_secs(2));
            let state = app.state::<LayerState>();
            let desired = *state.desired.lock().unwrap();
            let Some((bounds, transparent)) = desired else {
                failures = 0;
                continue;
            };
            // Clean screen (Ctrl+Alt+H) hides the desktop's icon window, which can look like an Explorer restart here.
            // Wait until it ends instead of making the layer again on top of a clean screen.
            if crate::clean::active(&app) {
                continue;
            }
            #[cfg(windows)]
            unsafe {
                let stored = *state.progman.lock().unwrap();
                let now = host::current_progman();
                let label = state.label.lock().unwrap().clone();
                let window_ok = app.get_webview_window(&label).and_then(|w| w.hwnd().ok()).map(|h| host::layer_healthy(h.0 as isize)).unwrap_or(false);
                // Another display scale with the same resolution: the page would stay drawn at the old scale.
                let built = *state.scale.lock().unwrap();
                let rescaled = built > 0.0 && (scale_at(&app, bounds) - built).abs() > 0.01;
                if window_ok && now == stored && !rescaled {
                    failures = 0;
                    if let Some(h) = app.get_webview_window(&label).and_then(|w| w.hwnd().ok()) {
                        host::keep_on_top(h.0 as isize);
                    }
                    continue;
                }
                if !host::desktop_ready() {
                    continue; // Explorer is still starting
                }
                // Let the new desktop finish creating its wallpaper host.
                std::thread::sleep(std::time::Duration::from_millis(800));
                match tauri::async_runtime::block_on(show_inner(&app, bounds, transparent)) {
                    Ok(progman) => {
                        *state.progman.lock().unwrap() = progman;
                        *state.scale.lock().unwrap() = scale_at(&app, bounds);
                        failures = 0;
                        side_forget(&app); // the app makes the other screens' layers again on this event
                        tracing::info!("desktop layer made again (Explorer restarted or the screen changed)");
                        let _ = app.emit_to("main", "layer-restored", ());
                    }
                    Err(e) => {
                        failures += 1;
                        tracing::warn!(failures, "could not make the desktop layer again: {}", crate::diag::redact(&e));
                        if failures >= 5 {
                            tracing::error!("gave up on the desktop layer after 5 tries");
                            *state.desired.lock().unwrap() = None;
                            let _ = app.emit_to("main", "layer-failed", e);
                        }
                    }
                }
            }
            #[cfg(not(windows))]
            let _ = (bounds, transparent);
        }
    });
}

/// Read-only diagnostics of the desktop window tree (used to check how Wallpaper Engine is layered).
#[tauri::command]
pub fn desktop_tree() -> Vec<String> {
    #[cfg(windows)]
    unsafe {
        host::describe_tree()
    }
    #[cfg(not(windows))]
    {
        Vec::new()
    }
}

#[tauri::command]
pub fn layer_hide(app: AppHandle, state: tauri::State<LayerState>) {
    if let Ok(mut d) = state.desired.lock() {
        *d = None; // stop the watcher from bringing it back
    }
    drop_layers(&app);
}

#[tauri::command]
pub fn layer_active(app: AppHandle, state: tauri::State<LayerState>) -> bool {
    let label = state.label.lock().map(|l| l.clone()).unwrap_or_default();
    !label.is_empty() && app.get_webview_window(&label).is_some()
}

/// Store the latest scene and push it to the layer and edit windows.
#[tauri::command]
pub fn layer_update(app: AppHandle, state: tauri::State<LayerState>, scene: Value) -> Result<(), String> {
    *state.scene.lock().map_err(|e| e.to_string())? = Some(scene.clone());
    // Broadcast: the layer window's label changes after each Explorer restart.
    let _ = app.emit("layer-scene", scene);
    Ok(())
}

#[tauri::command]
pub fn layer_scene(state: tauri::State<LayerState>) -> Result<Option<Value>, String> {
    Ok(state.scene.lock().map_err(|e| e.to_string())?.clone())
}

/// Edit mode works on the real desktop, so open windows are minimised while editing and restored afterwards
/// (Shell.Application MinimizeAll / UndoMinimizeALL, the same as the taskbar's "Show desktop").
fn show_desktop(minimize: bool) {
    #[cfg(windows)]
    {
        let _ = crate::diag::spawn("show-desktop", move || unsafe {
            use windows::Win32::System::Com::{CoCreateInstance, CoInitializeEx, CoUninitialize, CLSCTX_ALL, COINIT_APARTMENTTHREADED};
            use windows::Win32::UI::Shell::{IShellDispatch, Shell};
            let _ = CoInitializeEx(None, COINIT_APARTMENTTHREADED);
            if let Ok(sh) = CoCreateInstance::<_, IShellDispatch>(&Shell, None, CLSCTX_ALL) {
                let _ = if minimize { sh.MinimizeAll() } else { sh.UndoMinimizeALL() };
            }
            CoUninitialize();
        })
        .join();
    }
    #[cfg(not(windows))]
    let _ = minimize;
}

/// Transparent always-on-top overlay over a monitor for dragging/resizing groups on the real desktop.
/// The window is reused: shown here, hidden on close.
#[tauri::command]
pub async fn edit_open(app: AppHandle, bounds: Bounds) -> Result<(), String> {
    let w = match app.get_webview_window("edit") {
        Some(w) => w,
        None => build(&app, "edit", "edit", bounds, true, false, false)?,
    };
    let _ = w.set_position(tauri::PhysicalPosition::new(bounds.x, bounds.y));
    let _ = w.set_size(tauri::PhysicalSize::new(bounds.w as u32, bounds.h as u32));
    if !w.is_visible().unwrap_or(false) {
        show_desktop(true); // clear the windows away so the overlay lines up with the visible desktop
    }
    let _ = w.set_always_on_top(false); // an overlay built by an older version may still be topmost
    let _ = w.show();
    let _ = w.set_focus();
    // MinimizeAll finishes after it returns and can take the focus with it: ask once more when it has settled.
    crate::diag::spawn("edit-refocus", {
        let w = w.clone();
        move || {
            std::thread::sleep(std::time::Duration::from_millis(350));
            if w.is_visible().unwrap_or(false) {
                let _ = w.set_focus();
            }
        }
    });
    let _ = app.emit_to("main", "edit-state", true);
    Ok(())
}

/// `restore: false` when the overlay closed because the user switched to another window: don't pop every
/// minimised window back over the one they just chose.
#[tauri::command]
pub fn edit_close(app: AppHandle, restore: Option<bool>) {
    for (label, w) in app.webview_windows() {
        if label.starts_with("edit-side-") {
            let _ = w.hide();
        }
    }
    if let Some(w) = app.get_webview_window("edit") {
        if w.is_visible().unwrap_or(false) {
            let _ = w.hide();
            if restore.unwrap_or(true) {
                show_desktop(false); // bring the windows back
            }
        }
    }
    let _ = app.emit_to("main", "edit-state", false);
}

#[derive(serde::Deserialize)]
pub struct SideEdit {
    pub key: String,
    pub bounds: Bounds,
}

/// Edit mode on the other screens too: one overlay over each screen that has widgets, so they can be dragged there and
/// from one screen to another. Called with the screens while edit mode is open; overlays of screens not listed are hidden.
/// async: a plain command runs on the main thread, and building a window there never returns (the app freezes).
#[tauri::command]
pub async fn edit_sides(app: AppHandle, sides: Vec<SideEdit>) -> Result<(), String> {
    let keep: Vec<String> = sides.iter().map(|s| side_edit_label(&s.key)).collect();
    for (label, w) in app.webview_windows() {
        if label.starts_with("edit-side-") && !keep.contains(&label) {
            let _ = w.hide();
        }
    }
    let main_open = app.get_webview_window("edit").is_some_and(|w| w.is_visible().unwrap_or(false));
    if !main_open {
        return Ok(());
    }
    for s in sides {
        let label = side_edit_label(&s.key);
        let w = match app.get_webview_window(&label) {
            Some(w) => w,
            None => build(&app, &label, &format!("edit&side={}", url_key(&s.key)), s.bounds, true, false, false)?,
        };
        let _ = w.set_position(tauri::PhysicalPosition::new(s.bounds.x, s.bounds.y));
        let _ = w.set_size(tauri::PhysicalSize::new(s.bounds.w as u32, s.bounds.h as u32));
        if !w.is_visible().unwrap_or(false) {
            let _ = w.show();
        }
    }
    Ok(())
}

/// Where the mouse is, in physical screen px (the edit overlay asks on release: its own last mouse event may be old).
#[tauri::command]
pub fn cursor_point() -> Option<serde_json::Value> {
    #[cfg(windows)]
    unsafe {
        let mut p = windows::Win32::Foundation::POINT::default();
        windows::Win32::UI::WindowsAndMessaging::GetCursorPos(&mut p).ok()?;
        Some(serde_json::json!({ "x": p.x, "y": p.y }))
    }
    #[cfg(not(windows))]
    None
}

/// Some edit overlay has the focus: clicking from one screen's overlay to another's does not end edit mode.
#[tauri::command]
pub fn edit_focused(app: AppHandle) -> bool {
    app.webview_windows().iter().any(|(label, w)| (label == "edit" || label.starts_with("edit-side-")) && w.is_focused().unwrap_or(false))
}

/// A screen key as it may go in a URL or a window label (the side layers use the same).
fn url_key(key: &str) -> String {
    key.chars().map(|c| if c.is_ascii_alphanumeric() { c } else { '_' }).collect()
}

fn side_edit_label(key: &str) -> String {
    format!("edit-side-{}", url_key(key))
}

// ---------------- other screens ----------------
// Widgets put on another screen get a layer window of their own there, made the same way as the main one. Each is
// known by a key (the screen's name) and gets its own scene; the windows are labelled "side-<n>".

#[derive(Default)]
pub struct SideState {
    /// key -> (window label, bounds, transparent)
    pub shown: Mutex<std::collections::HashMap<String, (String, Bounds, bool, f64)>>,
    pub scenes: Mutex<std::collections::HashMap<String, Value>>,
    pub counter: std::sync::atomic::AtomicU32,
    /// One side_show at a time: two at once (the app starting) would each make a layer for the same screen.
    pub building: Mutex<()>,
}

/// Show (or move) the layer of another screen. Errors starting with "embed-failed" mean that screen gets no widgets.
#[tauri::command]
pub async fn side_show(app: AppHandle, key: String, bounds: Bounds, transparent: Option<bool>) -> Result<(), String> {
    let transparent = transparent.unwrap_or(false);
    let side = app.state::<SideState>();
    let _one = side.building.lock().unwrap_or_else(|p| p.into_inner());
    let old = side.shown.lock().map_err(|e| e.to_string())?.get(&key).cloned();
    if let Some((label, b, tr, k)) = &old {
        // Same place, same look and same display scale: nothing to do.
        if *b == bounds && *tr == transparent && (*k - scale_at(&app, bounds)).abs() <= 0.01 && app.get_webview_window(label).is_some() {
            return Ok(());
        }
        if let Some(w) = app.get_webview_window(label) {
            let _ = w.destroy();
        }
    }
    #[cfg(windows)]
    {
        let n = side.counter.fetch_add(1, std::sync::atomic::Ordering::SeqCst) + 1;
        let label = format!("side-{n}");
        let url_key = url_key(&key);
        let win = build(&app, &label, &format!("layer&side={url_key}"), bounds, transparent, false, true)?;
        let raw = win.hwnd().map_err(|e| e.to_string())?.0 as usize;
        let (tx, rx) = std::sync::mpsc::channel();
        app.run_on_main_thread(move || {
            let r = unsafe { host::embed(raw as *mut std::ffi::c_void, bounds) };
            let _ = tx.send(r);
        })
        .map_err(|e| e.to_string())?;
        if let Err(e) = rx.recv().map_err(|e| e.to_string())? {
            let _ = win.destroy();
            return Err(e);
        }
        if crate::clean::active(&app) {
            crate::clean::hide_window(&win);
        }
        side.shown.lock().map_err(|e| e.to_string())?.insert(key, (label, bounds, transparent, scale_at(&app, bounds)));
        Ok(())
    }
    #[cfg(not(windows))]
    {
        let _ = (bounds, transparent, key);
        Err("embed-failed: Windows only".into())
    }
}

/// Close the layers of every screen not in `keep` (screen unplugged, or no widgets on it any more).
#[tauri::command]
pub fn side_keep(app: AppHandle, keep: Vec<String>) {
    let side = app.state::<SideState>();
    let Ok(mut shown) = side.shown.lock() else { return };
    shown.retain(|key, (label, _, _, _)| {
        let stay = keep.contains(key);
        if !stay {
            if let Some(w) = app.get_webview_window(label) {
                let _ = w.destroy();
            }
        }
        stay
    });
    if let Ok(mut s) = side.scenes.lock() {
        s.retain(|k, _| keep.contains(k));
    };
}

/// Explorer restarted: the side layers died with the old desktop. Forget them so the app makes them again.
pub fn side_forget(app: &AppHandle) {
    let side = app.state::<SideState>();
    if let Ok(mut shown) = side.shown.lock() {
        for (label, _, _, _) in shown.values() {
            if let Some(w) = app.get_webview_window(label) {
                let _ = w.destroy();
            }
        }
        shown.clear();
    };
}

#[tauri::command]
pub fn side_update(app: AppHandle, key: String, scene: Value) -> Result<(), String> {
    let side = app.state::<SideState>();
    side.scenes.lock().map_err(|e| e.to_string())?.insert(key.clone(), scene.clone());
    let _ = app.emit("side-scene", serde_json::json!({ "key": key, "scene": scene }));
    Ok(())
}

#[tauri::command]
pub fn side_scene(app: AppHandle, key: String) -> Option<Value> {
    app.state::<SideState>().scenes.lock().ok()?.get(&key).cloned()
}
