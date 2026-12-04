//! Double-clicks on an empty spot of the desktop. The app uses them to hide and show the icons, and to open a file
//! from a folder widget. A low-level mouse hook only notes where clicks happen; it never blocks or changes one.
//! The hook is off while a full-screen app or game runs, and whenever no feature needs it.
//! Hiding the icons hides one Explorer window (the same one Ctrl+Alt+H hides); no Windows setting changes, and it
//! comes back when the app quits or starts again.
use serde::Serialize;
use std::sync::atomic::{AtomicBool, AtomicIsize, Ordering};
use std::sync::Mutex;
use tauri::{AppHandle, Emitter};

static WANTED: AtomicBool = AtomicBool::new(false);
static STARTED: AtomicBool = AtomicBool::new(false);
/// The icon window we hid (0 = none).
static HIDDEN: AtomicIsize = AtomicIsize::new(0);
static CLICKS: Mutex<Option<std::sync::mpsc::Sender<(i32, i32, u32)>>> = Mutex::new(None);

#[derive(Serialize, Clone)]
pub struct Point {
    pub x: i32,
    pub y: i32,
}

/// Turns the listening on or off.
#[tauri::command]
pub fn desktop_clicks(app: AppHandle, on: bool) {
    WANTED.store(on, Ordering::SeqCst);
    if on && !STARTED.swap(true, Ordering::SeqCst) {
        start(app);
    }
}

/// Hides the desktop icons, or shows them again. Returns true when they are now hidden.
#[tauri::command]
pub fn desktop_icons_toggle() -> bool {
    #[cfg(windows)]
    unsafe {
        use windows::Win32::Foundation::HWND;
        use windows::Win32::UI::WindowsAndMessaging::{IsWindow, IsWindowVisible, ShowWindow, SW_HIDE, SW_SHOWNA};
        let was = HIDDEN.swap(0, Ordering::SeqCst);
        if was != 0 {
            let h = HWND(was as *mut _);
            if IsWindow(Some(h)).as_bool() {
                let _ = ShowWindow(h, SW_SHOWNA);
            }
            return false;
        }
        let Some(view) = def_view() else { return false };
        if !IsWindowVisible(view).as_bool() {
            return false; // hidden by someone else (clean screen): leave it to them
        }
        let _ = ShowWindow(view, SW_HIDE);
        HIDDEN.store(view.0 as isize, Ordering::SeqCst);
        return true;
    }
    #[cfg(not(windows))]
    false
}

/// Whether we are hiding the icons now.
#[tauri::command]
pub fn desktop_icons_hidden() -> bool {
    HIDDEN.load(Ordering::SeqCst) != 0
}

/// Brings the icons back (when the app quits).
pub fn restore() {
    #[cfg(windows)]
    unsafe {
        use windows::Win32::Foundation::HWND;
        use windows::Win32::UI::WindowsAndMessaging::{IsWindow, ShowWindow, SW_SHOWNA};
        let was = HIDDEN.swap(0, Ordering::SeqCst);
        if was != 0 && IsWindow(Some(HWND(was as *mut _))).as_bool() {
            let _ = ShowWindow(HWND(was as *mut _), SW_SHOWNA);
        }
    }
}

/// When the app starts: icons left hidden by a crash of an earlier run come back.
pub fn heal() {
    #[cfg(windows)]
    unsafe {
        use windows::Win32::UI::WindowsAndMessaging::{IsWindowVisible, ShowWindow, SW_SHOWNA};
        if let Some(v) = def_view() {
            if !IsWindowVisible(v).as_bool() {
                let _ = ShowWindow(v, SW_SHOWNA);
            }
        }
    }
}

#[cfg(windows)]
unsafe fn def_view() -> Option<windows::Win32::Foundation::HWND> {
    use windows::core::w;
    use windows::Win32::UI::WindowsAndMessaging::FindWindowExW;
    let top = crate::desktop_layer::icon_window()?;
    FindWindowExW(Some(top), None, w!("SHELLDLL_DefView"), None).ok().filter(|h| !h.is_invalid())
}

/// The point is on the desktop itself (icons, the empty area, or our layer behind them), not on a window.
#[cfg(windows)]
unsafe fn on_desktop(x: i32, y: i32) -> bool {
    use windows::Win32::Foundation::POINT;
    use windows::Win32::UI::WindowsAndMessaging::{GetAncestor, GetClassNameW, WindowFromPoint, GA_ROOT};
    let h = WindowFromPoint(POINT { x, y });
    if h.is_invalid() {
        return false;
    }
    let root = GetAncestor(h, GA_ROOT);
    let mut buf = [0u16; 32];
    let n = GetClassNameW(root, &mut buf);
    let class = String::from_utf16_lossy(&buf[..n.max(0) as usize]);
    class == "Progman" || class == "WorkerW" || crate::desktop_layer::icon_window() == Some(root)
}

/// Two clicks count as a double-click when they are this close in time and place.
pub fn is_double(first: (i32, i32, u32), second: (i32, i32, u32), max_ms: u32, slop: i32) -> bool {
    second.2.wrapping_sub(first.2) <= max_ms && (second.0 - first.0).abs() <= slop && (second.1 - first.1).abs() <= slop
}

fn start(app: AppHandle) {
    let (tx, rx) = std::sync::mpsc::channel::<(i32, i32, u32)>();
    *CLICKS.lock().unwrap() = Some(tx);
    // Worker: decides what a click was. Slow checks (asking Explorer) happen here, never in the hook.
    std::thread::spawn(move || {
        #[cfg(windows)]
        let max = unsafe { windows::Win32::UI::Input::KeyboardAndMouse::GetDoubleClickTime() };
        #[cfg(not(windows))]
        let max = 500u32;
        let mut last: Option<(i32, i32, u32)> = None;
        while let Ok(click) = rx.recv() {
            #[cfg(windows)]
            let desktop = unsafe { on_desktop(click.0, click.1) };
            #[cfg(not(windows))]
            let desktop = false;
            if !desktop {
                last = None;
                continue;
            }
            if let Some(first) = last.filter(|f| is_double(*f, click, max, 6)) {
                last = None;
                // An icon double-click opens it and leaves it selected; on an empty spot nothing is selected.
                std::thread::sleep(std::time::Duration::from_millis(60));
                let hidden = HIDDEN.load(Ordering::SeqCst) != 0;
                if hidden || crate::explorer::selected_count() == Some(0) {
                    let _ = first;
                    let _ = app.emit_to("main", "desktop-dblclick", Point { x: click.0, y: click.1 });
                }
            } else {
                last = Some(click);
            }
        }
    });
    // Hook thread: the hook lives on the thread that set it, which must keep pumping messages.
    #[cfg(windows)]
    std::thread::spawn(|| unsafe { hook_loop() });
}

#[cfg(windows)]
unsafe extern "system" fn mouse(code: i32, w: windows::Win32::Foundation::WPARAM, l: windows::Win32::Foundation::LPARAM) -> windows::Win32::Foundation::LRESULT {
    use windows::Win32::UI::WindowsAndMessaging::{CallNextHookEx, HC_ACTION, MSLLHOOKSTRUCT, WM_LBUTTONUP};
    if code == HC_ACTION as i32 && w.0 as u32 == WM_LBUTTONUP {
        let m = &*(l.0 as *const MSLLHOOKSTRUCT);
        if let Ok(g) = CLICKS.try_lock() {
            if let Some(tx) = g.as_ref() {
                let _ = tx.send((m.pt.x, m.pt.y, m.time));
            }
        }
    }
    CallNextHookEx(None, code, w, l)
}

#[cfg(windows)]
unsafe fn hook_loop() {
    use windows::Win32::UI::WindowsAndMessaging::{
        DispatchMessageW, MsgWaitForMultipleObjects, PeekMessageW, SetWindowsHookExW, TranslateMessage, UnhookWindowsHookEx, HHOOK, MSG, PM_REMOVE,
        QS_ALLINPUT, WH_MOUSE_LL,
    };
    let mut hook: Option<HHOOK> = None;
    let mut next_check = std::time::Instant::now();
    loop {
        if std::time::Instant::now() >= next_check {
            next_check = std::time::Instant::now() + std::time::Duration::from_millis(1500);
            // Off while a full-screen app or game runs: nothing on the desktop to click then.
            let want = WANTED.load(Ordering::SeqCst) && !crate::island::fullscreen();
            match (want, hook) {
                (true, None) => hook = SetWindowsHookExW(WH_MOUSE_LL, Some(mouse), None, 0).ok(),
                (false, Some(h)) => {
                    let _ = UnhookWindowsHookEx(h);
                    hook = None;
                }
                _ => {}
            }
        }
        let _ = MsgWaitForMultipleObjects(None, false, 500, QS_ALLINPUT);
        let mut msg = MSG::default();
        while PeekMessageW(&mut msg, None, 0, 0, PM_REMOVE).as_bool() {
            let _ = TranslateMessage(&msg);
            DispatchMessageW(&msg);
        }
    }
}

#[cfg(test)]
mod tests {
    use super::is_double;

    #[test]
    fn double_clicks_are_close_in_time_and_place() {
        assert!(is_double((100, 100, 1000), (103, 98, 1400), 500, 6));
        assert!(!is_double((100, 100, 1000), (103, 98, 1600), 500, 6));
        assert!(!is_double((100, 100, 1000), (120, 100, 1100), 500, 6));
        assert!(is_double((0, 0, u32::MAX - 100), (0, 0, 200), 500, 6)); // the tick count wrapped
    }
}
