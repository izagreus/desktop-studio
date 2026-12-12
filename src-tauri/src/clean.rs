//! Clean screen (Ctrl+Alt+H): hides the desktop icons, every taskbar, and Desktop Studio's own panels, widgets
//! and island, until the keys are pressed again. Only windows are hidden: no Windows setting changes. Everything
//! comes back when the app quits, and a taskbar left hidden by a crash is shown again when the app starts.
use std::sync::Mutex;
use tauri::{AppHandle, Emitter, Manager};

#[derive(Default)]
pub struct CleanState(Mutex<Option<Hidden>>);

/// What we hid, so exactly that comes back.
pub struct Hidden {
    shell: Vec<isize>,
}

/// True while the screen is clean. The island watcher and a newly made widget layer check it, so they stay hidden.
pub fn active(app: &AppHandle) -> bool {
    app.try_state::<CleanState>().is_some_and(|s| s.0.lock().map(|h| h.is_some()).unwrap_or(false))
}

/// Our windows that sit on the desktop (not the main app window or the editor).
pub fn is_desktop_window(label: &str) -> bool {
    label == "island" || label == "layer" || label.starts_with("layer-") || label.starts_with("side-") || label.starts_with("pin-")
}

pub fn toggle(app: &AppHandle) {
    let state = app.state::<CleanState>();
    let mut cur = state.0.lock().unwrap();
    match cur.take() {
        Some(h) => show(app, h),
        None => *cur = Some(hide(app)),
    }
    let _ = app.emit_to("main", "clean-screen", cur.is_some());
}

/// Puts everything back (on quit).
pub fn restore(app: &AppHandle) {
    if let Some(h) = app.try_state::<CleanState>().and_then(|s| s.0.lock().ok()?.take()) {
        show(app, h);
    }
}

fn hide(app: &AppHandle) -> Hidden {
    for (label, w) in app.webview_windows() {
        if is_desktop_window(&label) {
            hide_window(&w);
        }
    }
    #[cfg(windows)]
    let shell = unsafe { win::hide_shell() };
    #[cfg(not(windows))]
    let shell = Vec::new();
    Hidden { shell }
}

fn show(app: &AppHandle, h: Hidden) {
    #[cfg(windows)]
    unsafe {
        win::show(&h.shell)
    };
    // Every desktop window there is now: the widget layer may have been made again meanwhile (new label).
    // Unminimised too: "Show desktop" (Win+D) can minimise them and nothing else would bring them back.
    for (label, w) in app.webview_windows() {
        if is_desktop_window(&label) {
            crate::pins::show_quietly(&w); // also brings it back from minimised, without making it the active window
            #[cfg(windows)]
            if let Ok(h) = w.hwnd() {
                unsafe { win::show(&[h.0 as isize]) };
            }
        }
    }
}

/// The widget layer is a child of the desktop's wallpaper window, and the toolkit's hide() leaves such a window on
/// screen, so it is hidden directly as well.
pub fn hide_window(w: &tauri::WebviewWindow) {
    let _ = w.hide();
    #[cfg(windows)]
    if let Ok(h) = w.hwnd() {
        unsafe { win::hide(h.0 as isize) };
    }
}

/// A taskbar can only be hidden by us; if one is hidden when the app starts, a crash left it so.
pub fn heal_taskbar() {
    #[cfg(windows)]
    unsafe {
        win::heal()
    };
}

#[cfg(windows)]
mod win {
    use windows::core::w;
    use windows::Win32::Foundation::{HWND, LPARAM};
    use windows::Win32::UI::WindowsAndMessaging::{
        EnumWindows, FindWindowExW, GetClassNameW, IsWindow, IsWindowVisible, ShowWindow, SW_HIDE, SW_SHOWNA,
    };
    use windows::core::BOOL;

    fn class(h: HWND) -> String {
        let mut buf = [0u16; 64];
        let n = unsafe { GetClassNameW(h, &mut buf) };
        String::from_utf16_lossy(&buf[..n.max(0) as usize])
    }

    /// Every taskbar (main and other monitors) and the window holding the desktop icons.
    unsafe extern "system" fn collect(top: HWND, out: LPARAM) -> BOOL {
        let list = &mut *(out.0 as *mut Vec<HWND>);
        let c = class(top);
        if c == "Shell_TrayWnd" || c == "Shell_SecondaryTrayWnd" {
            list.push(top);
        } else if let Ok(dv) = FindWindowExW(Some(top), None, w!("SHELLDLL_DefView"), None) {
            if !dv.is_invalid() {
                list.push(dv); // only the icons; the wallpaper and our layer behind them stay
            }
        }
        true.into()
    }

    unsafe fn shell_windows() -> Vec<HWND> {
        let mut list: Vec<HWND> = Vec::new();
        let _ = EnumWindows(Some(collect), LPARAM(&mut list as *mut Vec<HWND> as isize));
        list
    }

    pub unsafe fn hide_shell() -> Vec<isize> {
        let mut hidden = Vec::new();
        for h in shell_windows() {
            if IsWindowVisible(h).as_bool() {
                let _ = ShowWindow(h, SW_HIDE);
                hidden.push(h.0 as isize);
            }
        }
        hidden
    }

    pub unsafe fn hide(raw: isize) {
        let _ = ShowWindow(HWND(raw as *mut core::ffi::c_void), SW_HIDE);
    }

    pub unsafe fn show(list: &[isize]) {
        for &raw in list {
            let h = HWND(raw as *mut core::ffi::c_void);
            if IsWindow(Some(h)).as_bool() {
                let _ = ShowWindow(h, SW_SHOWNA);
            }
        }
    }

    pub unsafe fn heal() {
        for h in shell_windows() {
            let c = class(h);
            if (c == "Shell_TrayWnd" || c == "Shell_SecondaryTrayWnd") && !IsWindowVisible(h).as_bool() {
                let _ = ShowWindow(h, SW_SHOWNA);
            }
        }
    }
}
