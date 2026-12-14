//! The small box that opens over a note widget when it is double-clicked on the desktop: change its title and text,
//! or delete it. The main window keeps the notes; this window only shows one and sends the changes back.
//! Also opened by the quick-note shortcut (Ctrl+Alt+N) for a new note, from anywhere, without the main window.
//! Built in the background at start (so the shortcut opens it at once), hidden (not closed) after use.
use tauri::{AppHandle, Emitter, Manager, WebviewUrl, WebviewWindow, WebviewWindowBuilder};

/// Ctrl+Alt+N: a new note from anywhere.
pub const KEYS: &str = "ctrl+alt+n";

fn ensure(app: &AppHandle) -> Option<WebviewWindow> {
    if let Some(win) = app.get_webview_window("note") {
        return Some(win);
    }
    WebviewWindowBuilder::new(app, "note", WebviewUrl::App("index.html?view=note".into()))
        .title("Desktop Studio · Note")
        .decorations(false)
        .resizable(false)
        .skip_taskbar(true)
        .shadow(false)
        .transparent(true)
        .always_on_top(true)
        .visible(false)
        .focused(true)
        .build()
        .ok()
}

/// Builds the hidden note window ahead of time, so the first note opens without waiting for a webview.
pub fn prewarm(app: &AppHandle) {
    let _ = ensure(app);
}

/// Opens the box over the note (physical screen px). Off the main thread: making a webview from the thread that runs
/// the event loop can hang on Windows.
#[tauri::command]
pub fn note_open(app: AppHandle, x: i32, y: i32, w: i32, h: i32) {
    crate::diag::spawn("note-open", move || open_now(&app, x, y, w, h));
}

fn open_now(app: &AppHandle, x: i32, y: i32, w: i32, h: i32) {
    let Some(win) = ensure(app) else { return };
    // A note can be small: the box is at least big enough to type in, and stays on that screen.
    let k = app
        .monitor_from_point(x as f64, y as f64)
        .ok()
        .flatten()
        .map(|m| (m.scale_factor(), *m.position(), *m.size()));
    let (scale, mut px, mut py) = (k.map(|v| v.0).unwrap_or(1.0), x, y);
    let pw = w.max((380.0 * scale) as i32);
    let ph = h.max((280.0 * scale) as i32);
    if let Some((_, pos, size)) = k {
        px = px.min(pos.x + size.width as i32 - pw).max(pos.x);
        py = py.min(pos.y + size.height as i32 - ph).max(pos.y);
    }
    let _ = win.set_size(tauri::PhysicalSize::new(pw as u32, ph as u32));
    let _ = win.set_position(tauri::PhysicalPosition::new(px, py));
    let _ = win.show();
    let _ = win.set_focus();
}

/// The shortcut: the box opens right away in the middle of the screen under the mouse, and the main window (which
/// keeps the notes) makes the new note and sends it over. Pressed again while open: just brings it to the front.
pub fn quick(app: &AppHandle) {
    let app = app.clone();
    crate::diag::spawn("note-quick", move || {
        if let Some(win) = app.get_webview_window("note") {
            if win.is_visible().unwrap_or(false) {
                let _ = win.set_focus();
                return;
            }
        }
        let mon = app
            .cursor_position()
            .ok()
            .and_then(|p| app.monitor_from_point(p.x, p.y).ok().flatten())
            .or_else(|| app.primary_monitor().ok().flatten());
        let (x, y, w, h) = match mon {
            Some(m) => {
                let s = m.scale_factor();
                let (w, h) = ((380.0 * s) as i32, (320.0 * s) as i32);
                (m.position().x + (m.size().width as i32 - w) / 2, m.position().y + (m.size().height as i32 - h) / 2, w, h)
            }
            None => (600, 300, 380, 320),
        };
        open_now(&app, x, y, w, h);
        let _ = app.emit_to("main", "note-quick", ());
    });
}

/// The quick-note shortcut can be switched off, like the others. It fails when another program already holds the keys.
#[tauri::command]
pub fn note_shortcut(app: AppHandle, enabled: bool) -> Result<(), String> {
    use tauri_plugin_global_shortcut::GlobalShortcutExt;
    let keys = app.global_shortcut();
    if enabled == keys.is_registered(KEYS) {
        return Ok(());
    }
    if enabled { keys.register(KEYS) } else { keys.unregister(KEYS) }.map_err(|e| e.to_string())
}

#[tauri::command]
pub fn note_hide(app: AppHandle) {
    if let Some(w) = app.get_webview_window("note") {
        let _ = w.hide();
    }
}
