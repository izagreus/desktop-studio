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
        std::thread::spawn(move || watch(app));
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
            let pos = tauri::PhysicalPosition::new(s.x, s.y);
            let size = tauri::PhysicalSize::new(s.w.max(1) as u32, s.h.max(1) as u32);
            if w.outer_position().ok() != Some(pos) {
                let _ = w.set_position(pos);
            }
            if w.inner_size().ok() != Some(size) {
                let _ = w.set_size(size);
            }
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
        use windows::Win32::UI::WindowsAndMessaging::{GetWindow, GetWindowLongPtrW, SetWindowLongPtrW, GWLP_HWNDPARENT, GWL_EXSTYLE, GW_OWNER, WS_EX_NOACTIVATE};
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
    fn labels_are_safe() {
        assert_eq!(super::label_of("widget-12ab"), "pin-widget-12ab");
        assert_eq!(super::label_of("w:1 2"), "pin-w_1_2");
    }
}
