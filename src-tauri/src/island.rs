//! Optional notch / floating island: a small window at the top centre of the main screen with the time,
//! the weather and the playing song. Off unless the user turns it on. The window never moves or resizes (that made the
//! shape jump); a window region cuts it to what it shows, so clicks beside it reach the desktop. It never takes the keyboard focus, and rests while an app is full screen.
//! It belongs to the desktop: it is kept directly above the desktop window in the z-order, so every app covers it.

use serde_json::Value;
use std::sync::Mutex;
use tauri::{AppHandle, Emitter, Manager, PhysicalPosition, PhysicalSize, WebviewUrl, WebviewWindowBuilder};

const SMALL: (f64, f64) = (318.0, 50.0);
/// The whole window, logical px: room for the biggest shape (island open with weather, a song with its cover, the
/// volume and the tools row is ~270). Too small cut off the bottom corners; the window is cut to the shape anyway.
const FULL: (f64, f64) = (480.0, 300.0);

#[derive(Default)]
struct Inner {
    /// What the main window wants shown: { mode: "notch" | "island", weather, … }. None = off.
    info: Option<Value>,
    size: (f64, f64),
    /// The region the window has now, physical px.
    cut: (i32, i32),
    /// The size (page px) the region was last cut for.
    cut_for: (f64, f64),
    watching: bool,
}
#[derive(Default)]
pub struct IslandState(Mutex<Inner>);

/// A game, video or presentation fills the screen (documented shell query). The query alone is not enough: an invisible
/// overlay over the whole screen (graphics drivers, laptop tools, recorders) also makes Windows answer "busy", all day long.
/// So except for exclusive full screen, the window in use must fill its screen too.
/// Top-left corner (physical px) of the screen the notch sits on, as the app chose it; None = Windows' main screen.
/// Full screen, "app in front" and the place of the window are all judged on that screen.
static AT: std::sync::Mutex<Option<(i32, i32)>> = std::sync::Mutex::new(None);

fn island_at() -> Option<(i32, i32)> {
    AT.lock().ok().and_then(|a| *a)
}

/// This screen (its rectangle and flags from Windows) is the one the notch is on.
#[cfg(windows)]
fn is_island_screen(m: &windows::Win32::Graphics::Gdi::MONITORINFO) -> bool {
    match island_at() {
        Some((x, y)) => m.rcMonitor.left == x && m.rcMonitor.top == y,
        None => m.dwFlags & windows::Win32::UI::WindowsAndMessaging::MONITORINFOF_PRIMARY != 0,
    }
}

pub fn fullscreen() -> bool {
    full_screen(false)
}

/// The same, but only when that app is on the main screen: the notch sits there, so a game or video on another
/// screen leaves it in place.
pub fn fullscreen_on_main() -> bool {
    full_screen(true)
}

#[allow(clippy::needless_return, reason = "the cfg(windows) branch returns early and the non-Windows stub follows it")]
fn full_screen(main_only: bool) -> bool {
    #[cfg(windows)]
    unsafe {
        use windows::Win32::UI::Shell::{SHQueryUserNotificationState, QUNS_BUSY, QUNS_PRESENTATION_MODE, QUNS_RUNNING_D3D_FULL_SCREEN};
        return match SHQueryUserNotificationState() {
            Ok(s) if s == QUNS_RUNNING_D3D_FULL_SCREEN => !main_only || foreground_on_main() != Some(false),
            Ok(s) if s == QUNS_BUSY || s == QUNS_PRESENTATION_MODE => foreground_fills_screen(main_only),
            _ => false,
        };
    }
    #[cfg(not(windows))]
    {
        let _ = main_only;
        false
    }
}

/// Whether the window in use is on the main screen; None when there is no such window or its screen is unknown.
#[cfg(windows)]
unsafe fn foreground_on_main() -> Option<bool> {
    use windows::Win32::Graphics::Gdi::{GetMonitorInfoW, MonitorFromWindow, MONITORINFO, MONITOR_DEFAULTTONEAREST};
    use windows::Win32::UI::WindowsAndMessaging::GetForegroundWindow;
    let fg = GetForegroundWindow();
    if fg.is_invalid() {
        return None;
    }
    let mut m = MONITORINFO { cbSize: std::mem::size_of::<MONITORINFO>() as u32, ..Default::default() };
    GetMonitorInfoW(MonitorFromWindow(fg, MONITOR_DEFAULTTONEAREST), &mut m).as_bool().then_some(is_island_screen(&m))
}

/// The window in use covers its whole screen and is not the desktop itself (with `main_only`, that screen is the main one).
#[cfg(windows)]
unsafe fn foreground_fills_screen(main_only: bool) -> bool {
    use windows::Win32::Foundation::RECT;
    use windows::Win32::Graphics::Gdi::{GetMonitorInfoW, MonitorFromWindow, MONITORINFO, MONITOR_DEFAULTTONEAREST};
    use windows::Win32::UI::WindowsAndMessaging::{GetClassNameW, GetForegroundWindow, GetWindowRect};
    let fg = GetForegroundWindow();
    if fg.is_invalid() {
        return false;
    }
    let mut name = [0u16; 32];
    let n = GetClassNameW(fg, &mut name) as usize;
    if matches!(String::from_utf16_lossy(&name[..n]).as_str(), "Progman" | "WorkerW") {
        return false;
    }
    let mut r = RECT::default();
    let mut m = MONITORINFO { cbSize: std::mem::size_of::<MONITORINFO>() as u32, ..Default::default() };
    GetWindowRect(fg, &mut r).is_ok()
        && GetMonitorInfoW(MonitorFromWindow(fg, MONITOR_DEFAULTTONEAREST), &mut m).as_bool()
        && r.left <= m.rcMonitor.left
        && r.top <= m.rcMonitor.top
        && r.right >= m.rcMonitor.right
        && r.bottom >= m.rcMonitor.bottom
        && (!main_only || is_island_screen(&m))
}

#[tauri::command]
pub fn fullscreen_app() -> bool {
    fullscreen()
}

/// A game in exclusive full screen on any screen.
#[allow(clippy::needless_return, reason = "the cfg(windows) branch returns early and the non-Windows stub follows it")]
pub fn exclusive_fullscreen() -> bool {
    #[cfg(windows)]
    unsafe {
        use windows::Win32::UI::Shell::{SHQueryUserNotificationState, QUNS_RUNNING_D3D_FULL_SCREEN};
        return matches!(SHQueryUserNotificationState(), Ok(s) if s == QUNS_RUNNING_D3D_FULL_SCREEN);
    }
    #[cfg(not(windows))]
    false
}

/// Exclusive full screen (most such games) on the main screen: nothing can be drawn over it, so the notch always rests.
#[allow(clippy::needless_return, reason = "the cfg(windows) branch returns early and the non-Windows stub follows it")]
fn exclusive_on_main() -> bool {
    #[cfg(windows)]
    unsafe {
        use windows::Win32::UI::Shell::{SHQueryUserNotificationState, QUNS_RUNNING_D3D_FULL_SCREEN};
        return matches!(SHQueryUserNotificationState(), Ok(s) if s == QUNS_RUNNING_D3D_FULL_SCREEN) && foreground_on_main() != Some(false);
    }
    #[cfg(not(windows))]
    false
}

/// The window in use and its program's file name in lower case ("chrome.exe"). None for the desktop, our own windows
/// and windows whose program can't be read.
#[allow(clippy::needless_return, reason = "the cfg(windows) branch returns early and the non-Windows stub follows it")]
fn foreground_app() -> Option<(isize, String)> {
    #[cfg(windows)]
    unsafe {
        use windows::Win32::Foundation::CloseHandle;
        use windows::Win32::System::Threading::{OpenProcess, QueryFullProcessImageNameW, PROCESS_NAME_WIN32, PROCESS_QUERY_LIMITED_INFORMATION};
        use windows::Win32::UI::WindowsAndMessaging::{GetClassNameW, GetForegroundWindow, GetWindowThreadProcessId};
        let fg = GetForegroundWindow();
        if fg.is_invalid() {
            return None;
        }
        let mut name = [0u16; 32];
        let n = GetClassNameW(fg, &mut name) as usize;
        if matches!(String::from_utf16_lossy(&name[..n]).as_str(), "Progman" | "WorkerW" | "Shell_TrayWnd") {
            return None;
        }
        let mut pid = 0u32;
        GetWindowThreadProcessId(fg, Some(&mut pid));
        if pid == 0 || pid == std::process::id() {
            return None;
        }
        let ph = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, false, pid).ok()?;
        let mut buf = [0u16; 512];
        let mut len = buf.len() as u32;
        let r = QueryFullProcessImageNameW(ph, PROCESS_NAME_WIN32, windows::core::PWSTR(buf.as_mut_ptr()), &mut len);
        let _ = CloseHandle(ph);
        r.ok()?;
        let path = String::from_utf16_lossy(&buf[..len as usize]);
        return Some((fg.0 as isize, path.rsplit('\\').next()?.to_lowercase()));
    }
    #[cfg(not(windows))]
    None
}

/// "Above apps" is on: the notch stays over every window, except over the apps in `skip`.
fn above_of(info: &Value) -> (bool, Vec<String>) {
    let skip = info.get("skip").and_then(Value::as_array).map(|a| a.iter().filter_map(|v| v.as_str().map(str::to_lowercase)).collect()).unwrap_or_default();
    (info.get("above").and_then(Value::as_bool).unwrap_or(false), skip)
}

/// Ctrl+Alt+I: the notch stops showing over the app in use, or shows over it again. The main window keeps the list.
pub fn toggle_skip(app: &AppHandle) {
    let Some((_, exe)) = foreground_app() else { return };
    let list = {
        let state = app.state::<IslandState>();
        let Ok(mut s) = state.0.lock() else { return };
        let Some(info) = s.info.as_mut().and_then(Value::as_object_mut) else { return };
        let mut list = info.get("skip").map(|v| above_of(&serde_json::json!({ "skip": v })).1).unwrap_or_default();
        if let Some(i) = list.iter().position(|x| *x == exe) {
            list.remove(i);
        } else {
            list.push(exe);
        }
        info.insert("skip".into(), serde_json::json!(list));
        list
    };
    let _ = app.emit_to("main", "island-skip", list);
}

/// Always on top (above apps) or back down to sit on the desktop. Through the window toolkit, which keeps its own
/// always-on-top flag and puts it back when it changes the window: setting the style directly lasts only until then.
/// The toolkit's flag is not enough: the window is owned by the desktop window, and when the desktop is clicked Windows
/// moves it down with its owner and drops the real always-on-top style while the flag still says "on". The notch then
/// sat behind apps until the setting was turned off and on. So the real style is read and put back when it is lost.
/// `told` is what this watcher last set the toolkit's flag to (only it sets it), so the flag is not asked for every round:
/// that waits on the main thread. `me` is the window's handle when known.
fn set_topmost(w: &tauri::WebviewWindow, on: bool, me: Option<isize>, told: &mut Option<bool>) {
    WANT_TOP.store(on, std::sync::atomic::Ordering::Relaxed);
    if *told != Some(on) {
        let _ = w.set_always_on_top(on);
        *told = Some(on);
        return;
    }
    #[cfg(windows)]
    if let Some(h) = me.or_else(|| w.hwnd().ok().map(|h| h.0 as isize)) {
        use windows::Win32::Foundation::HWND;
        use windows::Win32::UI::WindowsAndMessaging::{
            GetWindowLongPtrW, SetWindowPos, GWL_EXSTYLE, HWND_NOTOPMOST, HWND_TOPMOST, SWP_NOACTIVATE, SWP_NOMOVE, SWP_NOSIZE, WS_EX_TOPMOST,
        };
        let h = HWND(h as *mut _);
        let real = unsafe { GetWindowLongPtrW(h, GWL_EXSTYLE) } as u32 & WS_EX_TOPMOST.0 != 0;
        if real != on {
            // The toolkit's flag already matches `on`, so it keeps this and does not undo it.
            let _ = unsafe { SetWindowPos(h, Some(if on { HWND_TOPMOST } else { HWND_NOTOPMOST }), 0, 0, 0, 0, SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE) };
        }
    }
}

/// "Above apps" is on right now: the window refuses being moved out of the always-on-top band (see bare::hook).
static WANT_TOP: std::sync::atomic::AtomicBool = std::sync::atomic::AtomicBool::new(false);

/// Only the top centre `size` (logical px) of the window exists for the mouse and the eye.
/// Cuts the window to the size the page last asked for. The size is read and the region set under one lock:
/// the page (island_size) and the watcher both call this, and an old size applied after a new one used to stick.
fn cut(w: &tauri::WebviewWindow, state: &IslandState, force: bool) {
    let Ok(k) = w.scale_factor() else { return };
    let Ok(full) = w.inner_size() else { return };
    let want = {
        let Ok(mut s) = state.0.lock() else { return };
        let size = s.size;
        s.cut_for = size;
        let want = (((size.0 * k).round() as i32).min(full.width as i32), ((size.1 * k).round() as i32).min(full.height as i32));
        if s.cut == want && !force {
            return;
        }
        s.cut = want;
        want
    };
    #[cfg(windows)]
    if let Ok(h) = w.hwnd() {
        use windows::Win32::Foundation::HWND;
        use windows::Win32::Graphics::Gdi::{CreateRectRgn, SetWindowRgn};
        let x = (full.width as i32 - want.0) / 2;
        // Windows owns the region after this call.
        unsafe { SetWindowRgn(HWND(h.0), Some(CreateRectRgn(x, 0, x + want.0, want.1)), true) };
    }
}

/// Every cut runs on the main thread (where island_size runs too), one after another: an old size can no longer
/// land after a new one, and no lock is held while Windows redraws the window.
fn cut_soon(app: &AppHandle, w: &tauri::WebviewWindow, force: bool) {
    let (a, w) = (app.clone(), w.clone());
    let _ = app.run_on_main_thread(move || cut(&w, &a.state::<IslandState>(), force));
}

/// Top centre of the main screen. Cheap to repeat, so a changed resolution or scale is picked up by the watcher.
/// The gap above the floating island is drawn by the page, so switching between notch and island never moves the window.
/// Returns true when the window had to change.
fn place(app: &AppHandle, w: &tauri::WebviewWindow) -> bool {
    place_at(app, w, None)
}

/// The island window's handle, remembered: asking the window toolkit for it, or for the window's place, size, scale,
/// visibility or minimised state, waits on the main thread, and the watcher asks several of these four times a second.
/// A handle that no longer names a window (the window was made again) is asked for once more.
fn handle(kept: &mut isize, w: &tauri::WebviewWindow) -> Option<isize> {
    #[cfg(windows)]
    {
        use windows::Win32::Foundation::HWND;
        use windows::Win32::UI::WindowsAndMessaging::IsWindow;
        if *kept != 0 && unsafe { IsWindow(Some(HWND(*kept as *mut _))) }.as_bool() {
            return Some(*kept);
        }
        *kept = w.hwnd().ok()?.0 as isize;
        Some(*kept)
    }
    #[cfg(not(windows))]
    {
        let _ = (kept, w);
        None
    }
}

/// Position, size and scale of the window: from Windows when the handle is known, else from the toolkit.
fn frame_of(w: &tauri::WebviewWindow, me: Option<isize>) -> Option<(PhysicalPosition<i32>, PhysicalSize<u32>, f64)> {
    #[cfg(windows)]
    if let Some(h) = me {
        use windows::Win32::Foundation::{HWND, RECT};
        use windows::Win32::UI::HiDpi::GetDpiForWindow;
        use windows::Win32::UI::WindowsAndMessaging::GetWindowRect;
        let h = HWND(h as *mut _);
        let mut r = RECT::default();
        let dpi = unsafe { GetDpiForWindow(h) };
        if dpi > 0 && unsafe { GetWindowRect(h, &mut r) }.is_ok() {
            return Some((PhysicalPosition::new(r.left, r.top), PhysicalSize::new((r.right - r.left) as u32, (r.bottom - r.top) as u32), dpi as f64 / 96.0));
        }
    }
    #[cfg(not(windows))]
    let _ = me;
    Some((w.outer_position().ok()?, w.inner_size().ok()?, w.scale_factor().ok()?))
}

/// The window is visible / minimised, asked of Windows when the handle is known.
fn shown(w: &tauri::WebviewWindow, me: Option<isize>) -> bool {
    #[cfg(windows)]
    if let Some(h) = me {
        return unsafe { windows::Win32::UI::WindowsAndMessaging::IsWindowVisible(windows::Win32::Foundation::HWND(h as *mut _)) }.as_bool();
    }
    #[cfg(not(windows))]
    let _ = me;
    w.is_visible().unwrap_or(false)
}

fn minimised(w: &tauri::WebviewWindow, me: Option<isize>) -> bool {
    #[cfg(windows)]
    if let Some(h) = me {
        return unsafe { windows::Win32::UI::WindowsAndMessaging::IsIconic(windows::Win32::Foundation::HWND(h as *mut _)) }.as_bool();
    }
    #[cfg(not(windows))]
    let _ = me;
    w.is_minimized().unwrap_or(false)
}

fn place_at(app: &AppHandle, w: &tauri::WebviewWindow, me: Option<isize>) -> bool {
    let size = FULL;
    // The chosen screen while it is connected; otherwise Windows' main screen (or any screen while that is unknown).
    let chosen = island_at().and_then(|(x, y)| app.available_monitors().ok()?.into_iter().find(|m| m.position().x == x && m.position().y == y));
    let Some(m) = chosen.or_else(|| app.primary_monitor().ok().flatten()).or_else(|| app.available_monitors().ok()?.into_iter().next()) else { return false };
    let k = m.scale_factor();
    let (pw, ph) = ((size.0 * k).round() as u32, (size.1 * k).round() as u32);
    let x = m.position().x + (m.size().width as i32 - pw as i32) / 2;
    let y = m.position().y;
    if frame_of(w, me).is_some_and(|(at, now, _)| at == PhysicalPosition::new(x, y) && now == PhysicalSize::new(pw, ph)) {
        return false;
    }
    #[cfg(windows)]
    if let Some(h) = me.or_else(|| w.hwnd().ok().map(|h| h.0 as isize)) {
        use windows::Win32::UI::WindowsAndMessaging::{SetWindowPos, SWP_NOACTIVATE, SWP_NOZORDER};
        let h = windows::Win32::Foundation::HWND(h as *mut _);
        // One call: size and position change together, without a jump in between.
        let _ = unsafe { SetWindowPos(h, None, x, y, pw as i32, ph as i32, SWP_NOACTIVATE | SWP_NOZORDER) };
    }
    #[cfg(not(windows))]
    {
        let _ = w.set_size(PhysicalSize::new(pw, ph));
        let _ = w.set_position(PhysicalPosition::new(x, y));
    }
    true
}

/// No title bar, ever. The window toolkit keeps the title bar style on its borderless windows, and Windows may paint that
/// title bar itself on a window with a region: white strips beside the notch on some PCs. So the style is removed, kept away
/// when the toolkit sets it again, and the painting messages are answered without painting.
#[cfg(windows)]
mod bare {
    use windows::Win32::Foundation::{HWND, LPARAM, LRESULT, WPARAM};
    use windows::Win32::UI::Shell::{DefSubclassProc, SetWindowSubclass};
    use windows::Win32::UI::WindowsAndMessaging::{
        GetWindowLongPtrW, SetWindowLongPtrW, SetWindowPos, GWL_STYLE, HWND_TOPMOST, SET_WINDOW_POS_FLAGS, STYLESTRUCT, SWP_FRAMECHANGED, SWP_NOACTIVATE,
        SWP_NOMOVE, SWP_NOSIZE, SWP_NOZORDER, WINDOWPOS, WM_NCACTIVATE, WM_NCPAINT, WM_STYLECHANGING, WM_WINDOWPOSCHANGING, WS_CAPTION, WS_MAXIMIZEBOX,
        WS_MINIMIZEBOX, WS_POPUP, WS_SYSMENU, WS_THICKFRAME,
    };
    /// Undocumented: themed caption and frame painting.
    const WM_NCUAHDRAWCAPTION: u32 = 0xAE;
    const WM_NCUAHDRAWFRAME: u32 = 0xAF;

    pub fn style(old: u32) -> u32 {
        (old & !(WS_CAPTION | WS_THICKFRAME | WS_SYSMENU | WS_MINIMIZEBOX | WS_MAXIMIZEBOX).0) | WS_POPUP.0
    }

    unsafe extern "system" fn hook(h: HWND, msg: u32, w: WPARAM, l: LPARAM, _id: usize, _data: usize) -> LRESULT {
        match msg {
            WM_NCPAINT | WM_NCUAHDRAWCAPTION | WM_NCUAHDRAWFRAME => return LRESULT(0),
            // -1: change the state without painting (documented).
            WM_NCACTIVATE => return DefSubclassProc(h, msg, w, LPARAM(-1)),
            // Above apps: a move out of the always-on-top band (Windows taking it down with its owner, the desktop,
            // when the desktop is clicked) stays in the band instead. The watcher still checks every 250 ms.
            WM_WINDOWPOSCHANGING if l.0 != 0 && super::WANT_TOP.load(std::sync::atomic::Ordering::Relaxed) => {
                let p = &mut *(l.0 as *mut WINDOWPOS);
                if p.flags & SWP_NOZORDER == SET_WINDOW_POS_FLAGS(0) && p.hwndInsertAfter != HWND_TOPMOST {
                    p.hwndInsertAfter = HWND_TOPMOST;
                }
            }
            WM_STYLECHANGING if w.0 as i32 == GWL_STYLE.0 && l.0 != 0 => {
                let s = &mut *(l.0 as *mut STYLESTRUCT);
                s.styleNew = style(s.styleNew);
                return LRESULT(0);
            }
            _ => {}
        }
        DefSubclassProc(h, msg, w, l)
    }

    /// Only on the thread that owns the window.
    pub unsafe fn apply(h: HWND) {
        let _ = SetWindowSubclass(h, Some(hook), 1, 0);
        SetWindowLongPtrW(h, GWL_STYLE, style(GetWindowLongPtrW(h, GWL_STYLE) as u32) as isize);
        let _ = SetWindowPos(h, None, 0, 0, 0, 0, SWP_FRAMECHANGED | SWP_NOMOVE | SWP_NOSIZE | SWP_NOZORDER | SWP_NOACTIVATE);
    }
}

/// Directly above the desktop, below every app. "Show desktop" (Win+D) raises the desktop window, so this is repeated.
pub(crate) fn sit_on_desktop(w: &tauri::WebviewWindow) {
    #[cfg(windows)]
    if let Ok(h) = w.hwnd() {
        sit_on_desktop_raw(h.0 as isize);
    }
    #[cfg(not(windows))]
    let _ = w;
}

/// sit_on_desktop for a window handle already known: asking the window toolkit for the handle waits on the main thread,
/// and the widget watcher does this several times a second for every widget.
#[cfg(windows)]
pub(crate) fn sit_on_desktop_raw(raw: isize) {
    unsafe {
        use windows::Win32::Foundation::HWND;
        use windows::Win32::UI::WindowsAndMessaging::{
            GetWindow, GetWindowLongPtrW, SetWindowLongPtrW, SetWindowPos, GWLP_HWNDPARENT, GWL_EXSTYLE, GW_HWNDNEXT, GW_HWNDPREV, GW_OWNER, SWP_NOACTIVATE,
            SWP_NOMOVE, SWP_NOSIZE, WS_EX_TOPMOST,
        };
        /// A window of an app on screen, as the task switcher counts them: shown, not minimised, not hidden by Windows
        /// (cloaked), not a tool window, owned by nobody, and with a size.
        unsafe fn is_app_window(h: HWND) -> bool {
            use windows::Win32::Foundation::RECT;
            use windows::Win32::Graphics::Dwm::{DwmGetWindowAttribute, DWMWA_CLOAKED};
            use windows::Win32::UI::WindowsAndMessaging::{GetWindowRect, IsIconic, IsWindowVisible, WS_EX_TOOLWINDOW};
            if !IsWindowVisible(h).as_bool() || IsIconic(h).as_bool() || GetWindow(h, GW_OWNER).is_ok_and(|o| !o.is_invalid()) {
                return false;
            }
            if GetWindowLongPtrW(h, GWL_EXSTYLE) as u32 & WS_EX_TOOLWINDOW.0 != 0 {
                return false;
            }
            let mut cloaked = 0u32;
            let _ = DwmGetWindowAttribute(h, DWMWA_CLOAKED, &mut cloaked as *mut u32 as *mut _, 4);
            let mut r = RECT::default();
            cloaked == 0 && GetWindowRect(h, &mut r).is_ok() && r.right > r.left && r.bottom > r.top
        }
        let me = HWND(raw as *mut _);
        let Some(desktop) = crate::desktop_layer::icon_window() else { return };
        // Already in the run of desktop-owned windows (widgets, notch) right above the desktop: in place. Looking only
        // at the one window above the desktop made two widgets swap places every round for good, and that endless
        // reordering made Windows forget which apps a second Win+D should bring back.
        let mut prev = GetWindow(desktop, GW_HWNDPREV).unwrap_or_default();
        while !prev.is_invalid() && GetWindow(prev, GW_OWNER).ok() == Some(desktop) {
            if prev == me {
                return;
            }
            prev = GetWindow(prev, GW_HWNDPREV).unwrap_or_default();
        }
        // Only when an app window someone can see is under it. While "Show desktop" (Win+D) is on, every app is
        // minimised, so nothing moves then: reordering windows at that moment made Windows forget which apps the next
        // Win+D should bring back.
        let mut below = GetWindow(me, GW_HWNDNEXT).unwrap_or_default();
        let mut covers_app = false;
        while !below.is_invalid() && below != desktop {
            if is_app_window(below) {
                covers_app = true;
                break;
            }
            below = GetWindow(below, GW_HWNDNEXT).unwrap_or_default();
        }
        if !covers_app {
            return;
        }
        // Behind the window that is just above the desktop. When nothing normal is above it (the desktop was raised by
        // "Show desktop", or only always-on-top windows are), leave the window where it is: being owned by the desktop
        // already keeps it above the desktop. Moving it to the top of the normal windows here (as before) left the
        // widgets in front of every app once the apps came back, and moving windows while the desktop is shown makes
        // Windows forget which apps a second Win+D should bring back.
        if prev.is_invalid() || GetWindowLongPtrW(prev, GWL_EXSTYLE) as u32 & WS_EX_TOPMOST.0 != 0 {
            return;
        }
        // Windows moves a window the desktop owns only together with the desktop, which stays at the bottom: asked
        // alone, the move did nothing and the widgets stayed in front of the apps (seen after a scale change). Without
        // an owner for that moment it moves; the owner comes back at once, and with it the rise with the desktop on Win+D.
        SetWindowLongPtrW(me, GWLP_HWNDPARENT, 0);
        let _ = SetWindowPos(me, Some(prev), 0, 0, 0, 0, SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE);
        SetWindowLongPtrW(me, GWLP_HWNDPARENT, desktop.0 as isize);
    }
}

/// info = null turns it off and removes the window.
#[tauri::command]
pub async fn island_set(app: AppHandle, state: tauri::State<'_, IslandState>, info: Option<Value>) -> Result<(), String> {
    let start = {
        let mut s = state.0.lock().map_err(|e| e.to_string())?;
        s.info = info.clone();
        let at = info.as_ref().and_then(|i| Some((i.get("screen")?.get("x")?.as_i64()? as i32, i.get("screen")?.get("y")?.as_i64()? as i32)));
        if let Ok(mut a) = AT.lock() {
            *a = at;
        }
        if s.size.0 == 0.0 {
            s.size = SMALL;
        }
        let start = info.is_some() && !s.watching;
        s.watching |= start;
        start
    };
    // Ctrl+Alt+I exists only while the notch is above apps.
    #[cfg(desktop)]
    {
        use tauri_plugin_global_shortcut::GlobalShortcutExt;
        let want = info.as_ref().is_some_and(|i| above_of(i).0);
        let keys = app.global_shortcut();
        // Never stops the notch: two updates at once can both see it free and the second gets "already registered"
        // (it is ours then), and another app may own the keys. Either way the notch still shows.
        if want != keys.is_registered("ctrl+alt+i") {
            let r = if want { keys.register("ctrl+alt+i") } else { keys.unregister("ctrl+alt+i") };
            if let Err(e) = r {
                eprintln!("Ctrl+Alt+I: {e}");
            }
        }
    }
    let _ = app.emit_to("island", "island-info", info);
    if start {
        crate::diag::spawn("island-watch", move || watch(app));
    }
    Ok(())
}

/// The notch is open (taller than closed) and the mouse is outside it. The page closes it on "mouse left", but a
/// window that never takes focus can miss that event (a fast move, or Win+D giving the desktop the focus) and then it
/// stayed open and stuck; the watcher asks it to close instead.
fn cursor_left(app: &AppHandle, w: &tauri::WebviewWindow, me: Option<isize>) -> bool {
    #[cfg(windows)]
    {
        let Some((pos, full, k)) = frame_of(w, me) else { return false };
        let cut = app.state::<IslandState>().0.lock().map(|s| s.cut).unwrap_or_default();
        if (cut.1 as f64) <= (SMALL.1 + 30.0) * k {
            return false;
        }
        let mut p = windows::Win32::Foundation::POINT::default();
        if unsafe { windows::Win32::UI::WindowsAndMessaging::GetCursorPos(&mut p) }.is_err() {
            return false;
        }
        let x0 = pos.x + (full.width as i32 - cut.0) / 2;
        !(p.x >= x0 && p.x < x0 + cut.0 && p.y >= pos.y && p.y < pos.y + cut.1)
    }
    #[cfg(not(windows))]
    {
        let _ = (app, w, me);
        false
    }
}

/// Owns the window: creates it, keeps it in its place, closes it when turned off, then ends. It is never hidden: a full-screen
/// app covers it anyway, and a wrong "full screen" answer must not make it disappear. The page only rests then.
fn watch(app: AppHandle) {
    let mut resting = false;
    let mut fronted = false; // an app window is in front, under the notch (it turns solid, and may tuck away)
    let mut told = false;
    let mut seen: Option<(isize, String)> = None; // the last window in use and its program, read again only when it changes
    let (mut kept, mut topped, mut round): (isize, Option<bool>, u32) = (0, None, 0);
    loop {
        round = round.wrapping_add(1);
        let (above, skip) = {
            let state = app.state::<IslandState>();
            // A panic elsewhere while holding the lock must not stop the notch for good.
            let mut s = state.0.lock().unwrap_or_else(|p| p.into_inner());
            if s.info.is_none() {
                s.watching = false;
                s.size = SMALL;
                if let Some(w) = app.get_webview_window("island") {
                    let _ = w.destroy();
                }
                return;
            }
            let (above, skip) = s.info.as_ref().map(above_of).unwrap_or_default();
            (above, skip)
        };
        let w = app.get_webview_window("island").or_else(|| {
            WebviewWindowBuilder::new(&app, "island", WebviewUrl::App("index.html?view=island".into()))
                .title("Desktop Studio island")
                .decorations(false)
                .resizable(false)
                .skip_taskbar(true)
                .shadow(false)
                .transparent(true)
                .always_on_top(false)
                .minimizable(false)
                .focusable(false)
                .focused(false)
                .visible(false)
                .drag_and_drop(false)
                .inner_size(FULL.0, FULL.1)
                .build()
                .inspect_err(|e| {
                    // Tried again every round; said once.
                    if !std::mem::replace(&mut told, true) {
                        let _ = app.emit_to("main", "island-error", e.to_string());
                    }
                })
                .ok()
                .inspect(|w| {
                    #[cfg(windows)]
                    if let Ok(h) = w.hwnd() {
                        let raw = h.0 as usize;
                        let (tx, rx) = std::sync::mpsc::channel();
                        // Waited for (the window is still hidden), so it never shows a title bar.
                        let _ = app.run_on_main_thread(move || {
                            unsafe { bare::apply(windows::Win32::Foundation::HWND(raw as *mut _)) };
                            let _ = tx.send(());
                        });
                        let _ = rx.recv_timeout(std::time::Duration::from_secs(2));
                    }
                    place(&app, w);
                    cut_soon(&app, w, true);
                })
        });
        if let Some(w) = w {
            // Clean screen (Ctrl+Alt+H): stay hidden until it ends; clean::restore shows the window again.
            if crate::clean::active(&app) {
                if w.is_visible().unwrap_or(false) {
                    let _ = w.hide();
                }
                std::thread::sleep(std::time::Duration::from_millis(250));
                continue;
            }
            // Owned by the desktop window, like the widget pins: "Show desktop" (Win+D) then leaves it alone instead of
            // minimising it with the apps. Set again after an Explorer restart (the desktop window is new then).
            let me = handle(&mut kept, &w);
            #[cfg(windows)]
            match me {
                Some(h) => unsafe { crate::pins::keep_on_desktop_raw(windows::Win32::Foundation::HWND(h as *mut _)) },
                None => crate::pins::keep_on_desktop(&w),
            }
            #[cfg(not(windows))]
            crate::pins::keep_on_desktop(&w);
            // Never minimised on purpose (no minimise button). If something still did it, bring it back and hide/show
            // it once: WebView2 pauses a minimised page, and a plain restore could leave the notch frozen.
            if minimised(&w, me) {
                crate::pins::show_quietly(&w);
                let _ = w.hide();
                crate::pins::show_quietly(&w);
            }
            // Above apps: over everything except exclusive full screen and the apps the user hid it from (Ctrl+Alt+I).
            let over = above && !exclusive_on_main() && {
                #[cfg(windows)]
                let fg = unsafe { windows::Win32::UI::WindowsAndMessaging::GetForegroundWindow().0 as isize };
                #[cfg(not(windows))]
                let fg = 0;
                if seen.as_ref().map(|s| s.0) != Some(fg) {
                    seen = foreground_app().or(Some((fg, String::new())));
                }
                !seen.as_ref().is_some_and(|(_, exe)| !exe.is_empty() && skip.contains(exe))
            };
            let rest = !over && fullscreen_on_main();
            if !shown(&w, me) {
                crate::pins::show_quietly(&w);
            }
            if rest != resting {
                resting = rest;
                let _ = app.emit_to("island", "island-hidden", rest);
            }
            // Only an app on the notch's own screen counts (one on another screen is not under it).
            #[cfg(windows)]
            let here = unsafe { foreground_on_main() } != Some(false);
            #[cfg(not(windows))]
            let here = true;
            let front = over && here && seen.as_ref().is_some_and(|(_, exe)| !exe.is_empty());
            if front != fronted {
                fronted = front;
                let _ = app.emit_to("island", "island-over", front);
            }
            if !rest && cursor_left(&app, &w, me) {
                let _ = app.emit_to("island", "island-leave", ());
            }
            if !rest {
                // The place is worked out from the screens about once a second: they rarely change, and asking for them
                // waits on the main thread.
                let moved = round % 4 == 1 && place_at(&app, &w, me);
                let stale = app.state::<IslandState>().0.lock().is_ok_and(|s| s.cut_for != s.size);
                if moved || stale {
                    cut_soon(&app, &w, moved);
                }
                set_topmost(&w, over, me, &mut topped);
                if !over {
                    #[cfg(windows)]
                    match me {
                        Some(h) => sit_on_desktop_raw(h),
                        None => sit_on_desktop(&w),
                    }
                    #[cfg(not(windows))]
                    sit_on_desktop(&w);
                }
            }
        }
        std::thread::sleep(std::time::Duration::from_millis(250));
    }
}

#[tauri::command]
pub fn island_info(state: tauri::State<IslandState>) -> Option<Value> {
    state.0.lock().ok()?.info.clone()
}

/// The island grows while the mouse is on it. Logical px.
#[tauri::command]
pub fn island_size(app: AppHandle, state: tauri::State<IslandState>, w: f64, h: f64) {
    let size = (w.clamp(60.0, 600.0), h.clamp(20.0, 300.0));
    {
        let Ok(mut s) = state.0.lock() else { return };
        s.size = size;
    }
    if let Some(win) = app.get_webview_window("island") {
        cut(&win, &state, false);
    }
}

#[derive(serde::Serialize)]
pub struct Media {
    title: String,
    artist: String,
    playing: bool,
    /// Where the song is now and how long it is, in seconds; 0 when the app does not say (no seek bar then).
    position: f64,
    duration: f64,
    /// The app lets the position be changed.
    seekable: bool,
}

/// Where a song is now (seconds), from what the app last reported: its position then plus the time since, while playing.
/// Ticks are 100 ns, as Windows counts them. Kept inside the song.
pub fn position_now(start: i64, end: i64, pos: i64, updated: i64, now: i64, playing: bool) -> (f64, f64) {
    let duration = (end - start).max(0) as f64 / 1e7;
    if duration <= 0.0 {
        return (0.0, 0.0);
    }
    let since = if playing && updated > 0 { (now - updated).max(0) } else { 0 };
    let at = ((pos - start + since) as f64 / 1e7).clamp(0.0, duration);
    (at, duration)
}

/// Now in Windows' time (100 ns ticks since 1601).
fn now_ticks() -> i64 {
    let unix = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_nanos() / 100).unwrap_or(0) as i64;
    unix + 116_444_736_000_000_000
}

#[cfg(windows)]
mod media {
    use super::Media;
    use windows::Media::Control::{
        GlobalSystemMediaTransportControlsSession as Session, GlobalSystemMediaTransportControlsSessionManager as Manager,
        GlobalSystemMediaTransportControlsSessionPlaybackStatus as Status,
    };

    fn session() -> windows::core::Result<Session> {
        Manager::RequestAsync()?.get()?.GetCurrentSession()
    }

    pub fn now() -> windows::core::Result<Media> {
        let s = session()?;
        let p = s.TryGetMediaPropertiesAsync()?.get()?;
        let info = s.GetPlaybackInfo()?;
        let playing = info.PlaybackStatus()? == Status::Playing;
        let seekable = info.Controls().and_then(|c| c.IsPlaybackPositionEnabled()).unwrap_or(false);
        let (position, duration) = s
            .GetTimelineProperties()
            .and_then(|t| {
                Ok(super::position_now(
                    t.StartTime()?.Duration,
                    t.EndTime()?.Duration,
                    t.Position()?.Duration,
                    t.LastUpdatedTime()?.UniversalTime,
                    super::now_ticks(),
                    playing,
                ))
            })
            .unwrap_or((0.0, 0.0));
        Ok(Media { title: p.Title()?.to_string(), artist: p.Artist()?.to_string(), playing, position, duration, seekable })
    }

    /// Asks the app to go to this point of the song (seconds from its start).
    pub fn seek(secs: f64) -> windows::core::Result<bool> {
        let s = session()?;
        let start = s.GetTimelineProperties().and_then(|t| t.StartTime()).map(|t| t.Duration).unwrap_or(0);
        s.TryChangePlaybackPositionAsync(start + (secs.max(0.0) * 1e7) as i64)?.get()
    }

    /// The cover picture of the current song: (title, artist, bytes).
    pub fn art() -> windows::core::Result<Option<(String, String, Vec<u8>)>> {
        use windows::Storage::Streams::DataReader;
        let p = session()?.TryGetMediaPropertiesAsync()?.get()?;
        let Ok(thumb) = p.Thumbnail() else { return Ok(None) };
        let stream = thumb.OpenReadAsync()?.get()?;
        let size = stream.Size()?;
        if size == 0 || size > super::ART_MAX {
            return Ok(None);
        }
        let reader = DataReader::CreateDataReader(&stream)?;
        let got = reader.LoadAsync(size as u32)?.get()?;
        let mut bytes = vec![0u8; got as usize];
        reader.ReadBytes(&mut bytes)?;
        Ok(Some((p.Title()?.to_string(), p.Artist()?.to_string(), bytes)))
    }

    pub fn press(key: &str) -> windows::core::Result<bool> {
        let s = session()?;
        match key {
            "next" => s.TrySkipNextAsync()?.get(),
            "prev" => s.TrySkipPreviousAsync()?.get(),
            _ => s.TryTogglePlayPauseAsync()?.get(),
        }
    }
}

/// The song Windows shows in its own media controls; None when nothing is playing. Never leaves this PC.
#[tauri::command]
pub async fn media_now() -> Option<Media> {
    #[cfg(windows)]
    return tauri::async_runtime::spawn_blocking(|| media::now().ok().filter(|m| !m.title.is_empty())).await.ok().flatten();
    #[cfg(not(windows))]
    None
}

#[derive(serde::Serialize)]
pub struct Art {
    title: String,
    artist: String,
    url: String,
}

const ART_MAX: u64 = 8 * 1024 * 1024;

/// What kind of picture the bytes are; the type an app reports is often missing or wrong.
fn picture_type(b: &[u8]) -> Option<&'static str> {
    match b {
        [0x89, b'P', b'N', b'G', ..] => Some("image/png"),
        [0xFF, 0xD8, 0xFF, ..] => Some("image/jpeg"),
        [b'G', b'I', b'F', b'8', ..] => Some("image/gif"),
        [b'B', b'M', ..] => Some("image/bmp"),
        [b'R', b'I', b'F', b'F', _, _, _, _, b'W', b'E', b'B', b'P', ..] => Some("image/webp"),
        _ => None,
    }
}

/// The cover Windows has for the playing song, as a data URL. Kept in memory only.
#[tauri::command]
pub async fn media_art() -> Option<Art> {
    #[cfg(windows)]
    return tauri::async_runtime::spawn_blocking(|| {
        use base64::Engine;
        let (title, artist, bytes) = media::art().ok().flatten()?;
        let url = format!("data:{};base64,{}", picture_type(&bytes)?, base64::engine::general_purpose::STANDARD.encode(&bytes));
        Some(Art { title, artist, url })
    })
    .await
    .ok()
    .flatten();
    #[cfg(not(windows))]
    None
}

#[cfg(all(test, windows))]
mod tests {
    /// Read-only: saves the current song's cover to the folder in ART_OUT. Run by hand with --ignored.
    #[test]
    #[ignore]
    fn dump_art() {
        let m = super::media::now().expect("a media session");
        let (_, _, b) = super::media::art().expect("art").expect("a cover");
        println!("playing {} type {:?} bytes {}", m.playing, super::picture_type(&b), b.len());
        std::fs::write(std::path::Path::new(&std::env::var("ART_OUT").unwrap()).join("art.bin"), b).unwrap();
    }

    #[test]
    fn no_title_bar_style() {
        // What the toolkit gives a visible borderless window.
        assert_eq!(super::bare::style(0x14C9_0000), 0x9400_0000);
    }

    /// Read-only: prints the song Windows reports, where it is and if it can be moved. Run by hand with --ignored.
    #[test]
    #[ignore]
    fn read_media() {
        let m = super::media::now().expect("a media session");
        println!("playing={} position={:.1} duration={:.1} seekable={} title_len={}", m.playing, m.position, m.duration, m.seekable, m.title.len());
    }

    #[test]
    fn song_position_moves_on_while_playing() {
        let s = 10_000_000; // a song from 1 s to 181 s (3 minutes)
        let e = 181 * 10_000_000;
        // Reported at 61 s, 5 s ago: playing it is at 65 s; paused it stays at 60 s.
        assert_eq!(super::position_now(s, e, 61 * 10_000_000, 1_000, 1_000 + 5 * 10_000_000, true), (65.0, 180.0));
        assert_eq!(super::position_now(s, e, 61 * 10_000_000, 1_000, 1_000 + 5 * 10_000_000, false), (60.0, 180.0));
        // Never past the end, and nothing when the app gives no length.
        assert_eq!(super::position_now(s, e, 180 * 10_000_000, 1_000, 1_000 + 60 * 10_000_000, true), (180.0, 180.0));
        assert_eq!(super::position_now(0, 0, 0, 0, 0, true), (0.0, 0.0));
    }

    #[test]
    fn knows_pictures() {
        assert_eq!(super::picture_type(&[0xFF, 0xD8, 0xFF, 0]), Some("image/jpeg"));
        assert_eq!(super::picture_type(b"RIFF1234WEBPVP8 "), Some("image/webp"));
        assert_eq!(super::picture_type(b"<svg onload=x>"), None);
        assert_eq!(super::picture_type(&[]), None);
    }
}

/// Moves the playing song to this point (seconds). Only when the user drags or clicks the seek bar.
#[tauri::command]
pub async fn media_seek(secs: f64) -> bool {
    #[cfg(windows)]
    return tauri::async_runtime::spawn_blocking(move || media::seek(secs).unwrap_or(false)).await.unwrap_or(false);
    #[cfg(not(windows))]
    {
        let _ = secs;
        false
    }
}

#[tauri::command]
pub async fn media_press(key: String) -> bool {
    #[cfg(windows)]
    return tauri::async_runtime::spawn_blocking(move || media::press(&key).unwrap_or(false)).await.unwrap_or(false);
    #[cfg(not(windows))]
    {
        let _ = key;
        false
    }
}
