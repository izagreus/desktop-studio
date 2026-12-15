//! Double-clicks on an empty spot of the desktop, used to open a file from a folder widget, and the end of a drag that
//! started on the desktop (an icon dragged onto a group's panel joins that group).
//! A low-level mouse hook only notes where clicks happen; it never blocks or changes one.
//! The hook is off while a full-screen app or game runs, and whenever neither is wanted.
use serde::Serialize;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Mutex;
use tauri::{AppHandle, Emitter};

static WANTED: AtomicBool = AtomicBool::new(false);
/** Report drags that end on the desktop (arranging is on). */
static DROPS: AtomicBool = AtomicBool::new(false);
static STARTED: AtomicBool = AtomicBool::new(false);
/** (x, y, time, button went down) from the hook to the worker. */
type Click = (i32, i32, u32, bool);
static CLICKS: Mutex<Option<std::sync::mpsc::Sender<Click>>> = Mutex::new(None);
/** A drag counts once the button comes up this many pixels away from where it went down. */
const DRAG_SLOP: i32 = 10;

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

/// Turns the report of drags ending on the desktop on or off ("desktop-drop" to the main window).
#[tauri::command]
pub fn desktop_drops(app: AppHandle, on: bool) {
    DROPS.store(on, Ordering::SeqCst);
    if on && !STARTED.swap(true, Ordering::SeqCst) {
        start(app);
    }
}

/// The button came up far enough from where it went down to be a drag, not a click.
pub fn is_drag(down: (i32, i32), up: (i32, i32), slop: i32) -> bool {
    (up.0 - down.0).abs() > slop || (up.1 - down.1).abs() > slop
}

/// When the app starts: icons left hidden by v0.1.20's double-click hiding come back.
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
    let (tx, rx) = std::sync::mpsc::channel::<(i32, i32, u32, bool)>();
    *CLICKS.lock().unwrap() = Some(tx);
    // Worker: decides what a click was. Slow checks (asking Explorer) happen here, never in the hook.
    crate::diag::spawn("desktop-clicks", move || {
        #[cfg(windows)]
        let max = unsafe { windows::Win32::UI::Input::KeyboardAndMouse::GetDoubleClickTime() };
        #[cfg(not(windows))]
        let max = 500u32;
        let mut last: Option<(i32, i32, u32)> = None;
        let mut down_at: Option<(i32, i32)> = None; // where the button went down on the desktop
        while let Ok((x, y, time, is_down)) = rx.recv() {
            let click = (x, y, time);
            #[cfg(windows)]
            let desktop = unsafe { on_desktop(click.0, click.1) };
            #[cfg(not(windows))]
            let desktop = false;
            if is_down {
                down_at = desktop.then_some((x, y));
                continue;
            }
            // A drag that started on the desktop: Explorer drops the icons a moment after the button comes up.
            if let Some(d) = down_at.take().filter(|d| is_drag(*d, (x, y), DRAG_SLOP)) {
                last = None;
                if DROPS.load(Ordering::SeqCst) {
                    std::thread::sleep(std::time::Duration::from_millis(250));
                    let _ = app.emit_to("main", "desktop-drop", Point { x, y });
                }
                let _ = d;
                continue;
            }
            if !desktop || !WANTED.load(Ordering::SeqCst) {
                last = None;
                continue;
            }
            if let Some(first) = last.filter(|f| is_double(*f, click, max, 6)) {
                last = None;
                // An icon double-click opens it and leaves it selected; on an empty spot nothing is selected.
                std::thread::sleep(std::time::Duration::from_millis(60));
                if crate::explorer::selected_count() == Some(0) {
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
    crate::diag::spawn("desktop-mouse-hook", || unsafe { hook_loop() });
}

#[cfg(windows)]
unsafe extern "system" fn mouse(
    code: i32,
    w: windows::Win32::Foundation::WPARAM,
    l: windows::Win32::Foundation::LPARAM,
) -> windows::Win32::Foundation::LRESULT {
    use windows::Win32::UI::WindowsAndMessaging::{CallNextHookEx, HC_ACTION, MSLLHOOKSTRUCT, WM_LBUTTONDOWN, WM_LBUTTONUP};
    let msg = w.0 as u32;
    if code == HC_ACTION as i32 && (msg == WM_LBUTTONUP || msg == WM_LBUTTONDOWN) {
        let m = &*(l.0 as *const MSLLHOOKSTRUCT);
        if let Ok(g) = CLICKS.try_lock() {
            if let Some(tx) = g.as_ref() {
                let _ = tx.send((m.pt.x, m.pt.y, m.time, msg == WM_LBUTTONDOWN));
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
            let want = (WANTED.load(Ordering::SeqCst) || DROPS.load(Ordering::SeqCst)) && !crate::island::fullscreen();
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
    use super::{is_double, is_drag};

    #[test]
    fn a_drag_moves_further_than_a_click() {
        assert!(!is_drag((100, 100), (104, 97), 10));
        assert!(is_drag((100, 100), (100, 160), 10));
        assert!(is_drag((100, 100), (89, 100), 10));
    }

    #[test]
    fn double_clicks_are_close_in_time_and_place() {
        assert!(is_double((100, 100, 1000), (103, 98, 1400), 500, 6));
        assert!(!is_double((100, 100, 1000), (103, 98, 1600), 500, 6));
        assert!(!is_double((100, 100, 1000), (120, 100, 1100), 500, 6));
        assert!(is_double((0, 0, u32::MAX - 100), (0, 0, 200), 500, 6)); // the tick count wrapped
    }
}

/// Windows' "Show desktop icons" (View menu of the desktop) is on: Explorer hides its icon list when it is off.
/// Unknown (no desktop found) counts as on, so the panels never vanish by mistake.
#[tauri::command]
pub fn desktop_icons_shown() -> bool {
    #[cfg(windows)]
    unsafe {
        use windows::core::w;
        use windows::Win32::UI::WindowsAndMessaging::{FindWindowExW, IsWindowVisible};
        if let Some(v) = def_view() {
            if let Ok(list) = FindWindowExW(Some(v), None, w!("SysListView32"), None) {
                if !list.is_invalid() {
                    return IsWindowVisible(list).as_bool();
                }
            }
        }
    }
    true
}
