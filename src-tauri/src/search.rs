//! Quick search (Ctrl+Alt+F): a small box in the middle of the screen that finds anything on the desktop and
//! opens it. The window is made the first time it is asked for (not ahead of time) and hidden, not closed, after.
use tauri::{AppHandle, Emitter, Manager, WebviewUrl, WebviewWindowBuilder};

pub const KEYS: &str = "ctrl+alt+f";
const SIZE: (f64, f64) = (640.0, 460.0);

/// Shows the box, or hides it if it is already up. Off the main thread: making a webview from the thread that runs
/// the event loop (a shortcut handler, a plain command) can hang on Windows.
pub fn toggle(app: &AppHandle) {
    let app = app.clone();
    crate::diag::spawn("search-toggle", move || toggle_now(&app));
}

fn toggle_now(app: &AppHandle) {
    if let Some(w) = app.get_webview_window("search") {
        if w.is_visible().unwrap_or(false) {
            let _ = w.hide();
            return;
        }
        place(app, &w);
        let _ = w.show();
        let _ = w.set_focus();
        let _ = app.emit_to("search", "search-open", ());
        return;
    }
    let Ok(w) = WebviewWindowBuilder::new(app, "search", WebviewUrl::App("index.html?view=search".into()))
        .title("Desktop Studio · Search")
        .decorations(false)
        .resizable(false)
        .skip_taskbar(true)
        .shadow(false)
        .transparent(true)
        .always_on_top(true)
        .inner_size(SIZE.0, SIZE.1)
        .visible(false)
        .focused(true)
        .build()
    else {
        return;
    };
    place(app, &w);
    // Shown by the page once it has drawn (search_ready), so it never flashes empty.
}

/// Centred on the screen the mouse is on, a little above the middle.
fn place(app: &AppHandle, w: &tauri::WebviewWindow) {
    let m = app
        .cursor_position()
        .ok()
        .and_then(|p| app.monitor_from_point(p.x, p.y).ok().flatten())
        .or_else(|| app.primary_monitor().ok().flatten());
    if let Some(m) = m {
        let k = m.scale_factor();
        let pw = (SIZE.0 * k) as i32;
        let x = m.position().x + (m.size().width as i32 - pw) / 2;
        let y = m.position().y + (m.size().height as i32) / 5;
        let _ = w.set_position(tauri::PhysicalPosition::new(x, y));
    }
}

/// The page has drawn: show it and take the keyboard.
#[tauri::command]
pub fn search_ready(app: AppHandle) {
    if let Some(w) = app.get_webview_window("search") {
        let _ = w.show();
        let _ = w.set_focus();
    }
}

#[tauri::command]
pub fn search_hide(app: AppHandle) {
    if let Some(w) = app.get_webview_window("search") {
        let _ = w.hide();
    }
}

/// From the app's own button.
#[tauri::command]
pub fn search_toggle(app: AppHandle) {
    toggle(&app);
}

/// Ctrl+Alt+F can be switched off (another program may want those keys). Fails quietly if another program
/// already holds them; the error says so.
#[tauri::command]
pub fn search_shortcut(app: AppHandle, enabled: bool) -> Result<(), String> {
    use tauri_plugin_global_shortcut::GlobalShortcutExt;
    let keys = app.global_shortcut();
    if enabled == keys.is_registered(KEYS) {
        return Ok(());
    }
    if !enabled {
        if let Some(w) = app.get_webview_window("search") {
            let _ = w.hide();
        }
    }
    if enabled { keys.register(KEYS) } else { keys.unregister(KEYS) }.map_err(|e| e.to_string())
}
