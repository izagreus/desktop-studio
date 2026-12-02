//! Optional notch / floating island: a small always-on-top window at the top centre of the main screen with the time,
//! the weather and the playing song. Off unless the user turns it on. The window is only as big as what it shows (so
//! clicks beside it reach the apps below), never takes the keyboard focus, and hides while an app is full screen.

use serde_json::Value;
use std::sync::Mutex;
use tauri::{AppHandle, Emitter, Manager, PhysicalPosition, PhysicalSize, WebviewUrl, WebviewWindowBuilder};

const SMALL: (f64, f64) = (220.0, 34.0);

#[derive(Default)]
struct Inner {
    /// What the main window wants shown: { mode: "notch" | "island", weather, … }. None = off.
    info: Option<Value>,
    size: (f64, f64),
    watching: bool,
}
#[derive(Default)]
pub struct IslandState(Mutex<Inner>);

/// A game, video or presentation fills the screen (documented shell query; also true for full-screen windows).
fn fullscreen() -> bool {
    #[cfg(windows)]
    unsafe {
        use windows::Win32::UI::Shell::{SHQueryUserNotificationState, QUNS_BUSY, QUNS_PRESENTATION_MODE, QUNS_RUNNING_D3D_FULL_SCREEN};
        return matches!(SHQueryUserNotificationState(), Ok(s) if s == QUNS_BUSY || s == QUNS_RUNNING_D3D_FULL_SCREEN || s == QUNS_PRESENTATION_MODE);
    }
    #[cfg(not(windows))]
    false
}

#[tauri::command]
pub fn fullscreen_app() -> bool {
    fullscreen()
}

/// Top centre of the main screen. Cheap to repeat, so a changed resolution or scale is picked up by the watcher.
fn place(app: &AppHandle, w: &tauri::WebviewWindow, size: (f64, f64), notch: bool) {
    let Ok(Some(m)) = app.primary_monitor() else { return };
    let k = m.scale_factor();
    let (pw, ph) = ((size.0 * k).round() as u32, (size.1 * k).round() as u32);
    let x = m.position().x + (m.size().width as i32 - pw as i32) / 2;
    let y = m.position().y + if notch { 0 } else { (8.0 * k).round() as i32 };
    if w.outer_position().ok() != Some(PhysicalPosition::new(x, y)) || w.inner_size().ok() != Some(PhysicalSize::new(pw, ph)) {
        let _ = w.set_size(PhysicalSize::new(pw, ph));
        let _ = w.set_position(PhysicalPosition::new(x, y));
    }
}

fn is_notch(info: &Value) -> bool {
    info.get("mode").and_then(Value::as_str) == Some("notch")
}

/// info = null turns it off and removes the window.
#[tauri::command]
pub async fn island_set(app: AppHandle, state: tauri::State<'_, IslandState>, info: Option<Value>) -> Result<(), String> {
    let start = {
        let mut s = state.0.lock().map_err(|e| e.to_string())?;
        s.info = info.clone();
        if s.size.0 == 0.0 {
            s.size = SMALL;
        }
        let start = info.is_some() && !s.watching;
        s.watching |= start;
        start
    };
    let _ = app.emit_to("island", "island-info", info);
    if start {
        std::thread::spawn(move || watch(app));
    }
    Ok(())
}

/// Owns the window: creates it, hides it during full screen, closes it when turned off, then ends.
fn watch(app: AppHandle) {
    loop {
        let (info, size) = {
            let state = app.state::<IslandState>();
            let mut s = state.0.lock().unwrap();
            if s.info.is_none() {
                s.watching = false;
                s.size = SMALL;
                if let Some(w) = app.get_webview_window("island") {
                    let _ = w.destroy();
                }
                return;
            }
            (s.info.clone().unwrap(), s.size)
        };
        let w = app.get_webview_window("island").or_else(|| {
            WebviewWindowBuilder::new(&app, "island", WebviewUrl::App("index.html?view=island".into()))
                .title("Desktop Studio island")
                .decorations(false)
                .resizable(false)
                .skip_taskbar(true)
                .shadow(false)
                .transparent(true)
                .always_on_top(true)
                .focusable(false)
                .focused(false)
                .visible(false)
                .drag_and_drop(false)
                .inner_size(size.0, size.1)
                .build()
                .ok()
        });
        if let Some(w) = w {
            let hide = fullscreen();
            if hide == w.is_visible().unwrap_or(false) {
                let _ = if hide { w.hide() } else { w.show() };
                let _ = app.emit_to("island", "island-hidden", hide);
            }
            if !hide {
                place(&app, &w, size, is_notch(&info));
            }
        }
        std::thread::sleep(std::time::Duration::from_millis(1000));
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
    let notch = {
        let Ok(mut s) = state.0.lock() else { return };
        s.size = size;
        s.info.as_ref().is_some_and(is_notch)
    };
    if let Some(win) = app.get_webview_window("island") {
        place(&app, &win, size, notch);
    }
}

#[derive(serde::Serialize)]
pub struct Media {
    title: String,
    artist: String,
    playing: bool,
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
        Ok(Media {
            title: p.Title()?.to_string(),
            artist: p.Artist()?.to_string(),
            playing: s.GetPlaybackInfo()?.PlaybackStatus()? == Status::Playing,
        })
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
