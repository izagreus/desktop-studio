//! Widgets you use with the mouse (the sound mixer's sliders, the PC parts list to copy from) on the desktop itself.
//! The desktop layer draws the widgets behind the icons, where no click reaches them. So for these a small see-through
//! window sits exactly on the widget: above the icons, behind every app, like the notch. It takes normal clicks and
//! drags and draws the widget's content; the layer still draws its glass underneath.
//! Each desktop layer page says where its widgets are (pin_spots); a watcher keeps one window per widget in place,
//! hides them while the screen is clean (Ctrl+Alt+H) and closes them when the widget or its layer is gone. They belong
//! to the desktop window, so "Show desktop" (Win+D) does not minimise them with the apps.
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::collections::HashMap;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Mutex;
use tauri::{AppHandle, Emitter, Manager, WebviewUrl, WebviewWindowBuilder};

#[derive(Deserialize, Serialize, Clone, Debug, PartialEq)]
pub struct Spot {
    /// The widget's id.
    pub id: String,
    /// Physical screen px.
    pub x: i32,
    pub y: i32,
    pub w: i32,
    pub h: i32,
    /// The widget itself (kind, size, colours, options), for the window to draw it.
    pub widget: Value,
    /// A folder folded to its bar: where its list drops when opened (physical px). The window grows to this while open.
    #[serde(default)]
    pub drop: Option<Drop>,
}

#[derive(Deserialize, Serialize, Clone, Debug, PartialEq)]
pub struct Drop {
    /// Top and height of the opened window; `up` when it opens above the bar (no room below).
    pub y: i32,
    pub h: i32,
    pub up: bool,
}

/// The label of the one folded folder that is open now: opening another closes it.
static OPEN: Mutex<Option<String>> = Mutex::new(None);
static CLICK_WATCH: AtomicBool = AtomicBool::new(false);

/// Where a widget's window goes now: on its widget, or over its dropped list while it is the open one.
fn rect_of(s: &Spot, open: Option<&str>) -> (i32, i32, i32, i32) {
    match &s.drop {
        Some(d) if open == Some(label_of(&s.id).as_str()) => (s.x, d.y, s.w, d.h),
        _ => (s.x, s.y, s.w, s.h),
    }
}

fn open_now() -> Option<String> {
    OPEN.lock().ok().and_then(|o| o.clone())
}

fn spot_of(label: &str) -> Option<Spot> {
    let all = SPOTS.lock().ok()?;
    all.as_ref()?.values().flatten().find(|s| label_of(&s.id) == label).cloned()
}

/// A folded folder opens (its window grows over what is below or above it) or closes. Opening one closes the other.
#[tauri::command]
pub fn pin_open(app: AppHandle, window: tauri::Window, open: bool) {
    let me = window.label().to_string();
    let before = {
        let Ok(mut o) = OPEN.lock() else { return };
        let before = o.clone();
        if open {
            *o = Some(me.clone());
        } else if before.as_deref() == Some(me.as_str()) {
            *o = None;
        }
        before
    };
    if let Some(b) = before.filter(|b| open && *b != me) {
        close(&app, &b);
    }
    put(&app, &me);
    if open && !CLICK_WATCH.swap(true, Ordering::SeqCst) {
        let app = app.clone();
        crate::diag::spawn("pin-clicks", move || click_watch(app));
    }
}

/// Closes an open folder: tells its page, and its window goes back onto the bar.
fn close(app: &AppHandle, label: &str) {
    if let Ok(mut o) = OPEN.lock() {
        if o.as_deref() == Some(label) {
            *o = None;
        }
    }
    let _ = app.emit_to(label, "pin-close", label);
    put(app, label);
}

/// Moves a widget's window to where it belongs now, at once (the watcher would take up to 300 ms).
fn put(app: &AppHandle, label: &str) {
    let (Some(w), Some(s)) = (app.get_webview_window(label), spot_of(label)) else { return };
    let (x, y, wd, h) = rect_of(&s, open_now().as_deref());
    place(&w, x, y, wd, h);
}

/// A press of a mouse button outside the open folder closes it (its window never becomes the active one, so it is not
/// told when the user clicks elsewhere). Only a press that starts outside: dragging a file out of the list must not.
fn click_watch(app: AppHandle) {
    #[cfg(windows)]
    {
        use windows::Win32::Foundation::{HWND, POINT, RECT};
        use windows::Win32::UI::Input::KeyboardAndMouse::{GetAsyncKeyState, VK_LBUTTON, VK_MBUTTON, VK_RBUTTON};
        use windows::Win32::UI::WindowsAndMessaging::{GetCursorPos, GetWindowRect};
        let down = || unsafe { [VK_LBUTTON, VK_RBUTTON, VK_MBUTTON].iter().any(|k| GetAsyncKeyState(k.0 as i32) as u16 & 0x8000 != 0) };
        let mut was = down();
        loop {
            let Some(label) = open_now() else { break };
            let now = down();
            if now && !was {
                let inside = (|| {
                    let h = app.get_webview_window(&label)?.hwnd().ok()?;
                    let (mut p, mut r) = (POINT::default(), RECT::default());
                    unsafe {
                        GetCursorPos(&mut p).ok()?;
                        GetWindowRect(HWND(h.0), &mut r).ok()?;
                    }
                    Some(p.x >= r.left && p.x < r.right && p.y >= r.top && p.y < r.bottom)
                })();
                if inside == Some(false) {
                    close(&app, &label);
                }
            }
            was = now;
            std::thread::sleep(std::time::Duration::from_millis(30));
        }
    }
    CLICK_WATCH.store(false, Ordering::SeqCst);
    let _ = app;
}

/// Position and size in one move. Windows moves a window the desktop owns only together with the desktop, so the owner
/// is let go for that moment and set again (as the notch does).
fn place(w: &tauri::WebviewWindow, x: i32, y: i32, wd: i32, h: i32) {
    let (wd, h) = (wd.max(1), h.max(1));
    if w.outer_position().ok() == Some(tauri::PhysicalPosition::new(x, y)) && w.inner_size().ok() == Some(tauri::PhysicalSize::new(wd as u32, h as u32)) {
        return;
    }
    #[cfg(windows)]
    if let Ok(hw) = w.hwnd() {
        use windows::Win32::Foundation::HWND;
        use windows::Win32::UI::WindowsAndMessaging::{
            GetWindow, SetWindowLongPtrW, SetWindowPos, GWLP_HWNDPARENT, GW_OWNER, SWP_NOACTIVATE, SWP_NOOWNERZORDER, SWP_NOZORDER,
        };
        unsafe {
            let me = HWND(hw.0);
            let owner = GetWindow(me, GW_OWNER).ok();
            if owner.is_some() {
                SetWindowLongPtrW(me, GWLP_HWNDPARENT, 0);
            }
            let _ = SetWindowPos(me, None, x, y, wd, h, SWP_NOACTIVATE | SWP_NOZORDER | SWP_NOOWNERZORDER);
            if let Some(o) = owner {
                SetWindowLongPtrW(me, GWLP_HWNDPARENT, o.0 as isize);
            }
        }
        return;
    }
    let _ = w.set_position(tauri::PhysicalPosition::new(x, y));
    let _ = w.set_size(tauri::PhysicalSize::new(wd as u32, h as u32));
}

/// Layer window label -> its pinned widgets.
static SPOTS: Mutex<Option<HashMap<String, Vec<Spot>>>> = Mutex::new(None);
static WATCHING: AtomicBool = AtomicBool::new(false);

/// "pin-" and the id with only letters, digits, "-" and "_" (window labels allow little else).
pub fn label_of(id: &str) -> String {
    format!("pin-{}", id.chars().map(|c| if c.is_ascii_alphanumeric() || c == '-' || c == '_' { c } else { '_' }).collect::<String>())
}

/// Called by each desktop layer page whenever its widgets change (an empty list removes its windows).
#[tauri::command]
pub fn pin_spots(app: AppHandle, window: tauri::Window, spots: Vec<Spot>) {
    let changed = {
        let Ok(mut all) = SPOTS.lock() else { return };
        let map = all.get_or_insert_with(HashMap::new);
        let old = map.insert(window.label().to_string(), spots.clone());
        old.as_ref() != Some(&spots)
    };
    if changed {
        for s in &spots {
            let _ = app.emit_to(label_of(&s.id), "pin-spot", s);
        }
    }
    if !spots.is_empty() && !WATCHING.swap(true, Ordering::SeqCst) {
        crate::diag::spawn("pins-watch", move || watch(app));
    }
}

/// The window asks for its widget when its page is ready.
#[tauri::command]
pub fn pin_spot(window: tauri::Window) -> Option<Spot> {
    let all = SPOTS.lock().ok()?;
    all.as_ref()?.values().flatten().find(|s| label_of(&s.id) == window.label()).cloned()
}

fn watch(app: AppHandle) {
    loop {
        // Only spots whose layer window is still there and showing.
        let spots: Vec<Spot> = {
            let Ok(mut all) = SPOTS.lock() else { return };
            let map = all.get_or_insert_with(HashMap::new);
            map.retain(|layer, _| app.get_webview_window(layer).is_some_and(|w| w.is_visible().unwrap_or(false)));
            map.values().flatten().cloned().collect()
        };
        let clean = crate::clean::active(&app);
        // Windows whose widget is gone.
        for (label, w) in app.webview_windows() {
            if label.starts_with("pin-") && !spots.iter().any(|s| label_of(&s.id) == label) {
                let _ = w.destroy();
            }
        }
        if spots.is_empty() {
            WATCHING.store(false, Ordering::SeqCst);
            return;
        }
        let open = {
            let mut o = OPEN.lock().ok();
            if let Some(o) = o.as_mut() {
                if o.as_ref().is_some_and(|l| clean || !spots.iter().any(|s| label_of(&s.id) == *l && s.drop.is_some())) {
                    **o = None;
                }
            }
            o.and_then(|o| o.clone())
        };
        for s in &spots {
            let label = label_of(&s.id);
            let w = app.get_webview_window(&label).or_else(|| {
                WebviewWindowBuilder::new(&app, &label, WebviewUrl::App("index.html?view=pin".into()))
                    .title("Desktop Studio widget")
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
                    .build()
                    .ok()
            });
            let Some(w) = w else { continue };
            if clean {
                if w.is_visible().unwrap_or(false) {
                    let _ = w.hide();
                }
                continue;
            }
            if w.is_minimized().unwrap_or(false) {
                show_quietly(&w);
            }
            let (x, y, wd, h) = rect_of(s, open.as_deref());
            place(&w, x, y, wd, h);
            // Owned and never-active before it is first shown, so showing it can't make it the desktop's last active window.
            keep_on_desktop(&w);
            if !w.is_visible().unwrap_or(false) {
                show_quietly(&w);
            }
            crate::island::sit_on_desktop(&w);
        }
        std::thread::sleep(std::time::Duration::from_millis(300));
    }
}

/// Shows (or brings back from minimised) a desktop window without making it the active window. The toolkit's show()
/// and unminimize() activate it, and Windows then remembers it as the desktop's last active window: Win+D activates the
/// desktop, Windows passed that on to the notch, and with another window active the next Win+D minimised again instead
/// of bringing the apps back.
pub(crate) fn show_quietly(w: &tauri::WebviewWindow) {
    #[cfg(windows)]
    if let Ok(h) = w.hwnd() {
        use windows::Win32::UI::WindowsAndMessaging::{ShowWindow, SW_SHOWNOACTIVATE};
        let _ = unsafe { ShowWindow(windows::Win32::Foundation::HWND(h.0), SW_SHOWNOACTIVATE) };
        return;
    }
    let _ = w.show();
}

/// Owned by the desktop window, as desktop widgets are: "Show desktop" (Win+D) then leaves it alone instead of
/// minimising it with the apps. Set again if Explorer restarts (the desktop window is new then).
pub(crate) fn keep_on_desktop(w: &tauri::WebviewWindow) {
    #[cfg(windows)]
    unsafe {
        use windows::Win32::Foundation::HWND;
        use windows::Win32::UI::WindowsAndMessaging::{
            GetWindow, GetWindowLongPtrW, SetWindowLongPtrW, GWLP_HWNDPARENT, GWL_EXSTYLE, GW_OWNER, WS_EX_NOACTIVATE,
        };
        let Ok(h) = w.hwnd() else { return };
        let me = HWND(h.0);
        // Never the active window, also not when Windows picks one itself: after Win+D it made the notch active, and an
        // active window other than the desktop ends "Show desktop", so the next Win+D minimised again instead of bringing
        // the apps back. Clicks still reach it. Checked every round: the window toolkit may set the extended style again.
        let ex = GetWindowLongPtrW(me, GWL_EXSTYLE) as u32;
        if ex & WS_EX_NOACTIVATE.0 == 0 {
            SetWindowLongPtrW(me, GWL_EXSTYLE, (ex | WS_EX_NOACTIVATE.0) as isize);
        }
        let Some(desktop) = crate::desktop_layer::icon_window() else { return };
        if GetWindow(me, GW_OWNER).ok() != Some(desktop) {
            SetWindowLongPtrW(me, GWLP_HWNDPARENT, desktop.0 as isize);
        }
    }
    #[cfg(not(windows))]
    let _ = w;
}

#[cfg(test)]
mod tests {
    #[test]
    fn the_open_folder_takes_its_dropped_rect() {
        let s = super::Spot {
            id: "a".into(),
            x: 10,
            y: 500,
            w: 300,
            h: 100,
            widget: serde_json::Value::Null,
            drop: Some(super::Drop { y: 200, h: 400, up: true }),
        };
        assert_eq!(super::rect_of(&s, None), (10, 500, 300, 100));
        assert_eq!(super::rect_of(&s, Some("pin-b")), (10, 500, 300, 100));
        assert_eq!(super::rect_of(&s, Some("pin-a")), (10, 200, 300, 400));
        let plain = super::Spot { drop: None, ..s };
        assert_eq!(super::rect_of(&plain, Some("pin-a")), (10, 500, 300, 100));
    }

    #[test]
    fn labels_are_safe() {
        assert_eq!(super::label_of("widget-12ab"), "pin-widget-12ab");
        assert_eq!(super::label_of("w:1 2"), "pin-w_1_2");
    }
}
