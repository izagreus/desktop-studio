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
    watching: bool,
}
#[derive(Default)]
pub struct IslandState(Mutex<Inner>);

/// A game, video or presentation fills the screen (documented shell query). The query alone is not enough: an invisible
/// overlay over the whole screen (graphics drivers, laptop tools, recorders) also makes Windows answer "busy", all day long.
/// So except for exclusive full screen, the window in use must fill its screen too.
pub fn fullscreen() -> bool {
    #[cfg(windows)]
    unsafe {
        use windows::Win32::UI::Shell::{SHQueryUserNotificationState, QUNS_BUSY, QUNS_PRESENTATION_MODE, QUNS_RUNNING_D3D_FULL_SCREEN};
        return match SHQueryUserNotificationState() {
            Ok(s) if s == QUNS_RUNNING_D3D_FULL_SCREEN => true,
            Ok(s) if s == QUNS_BUSY || s == QUNS_PRESENTATION_MODE => foreground_fills_screen(),
            _ => false,
        };
    }
    #[cfg(not(windows))]
    false
}

/// The window in use covers its whole screen and is not the desktop itself.
#[cfg(windows)]
unsafe fn foreground_fills_screen() -> bool {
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
        && r.left <= m.rcMonitor.left && r.top <= m.rcMonitor.top && r.right >= m.rcMonitor.right && r.bottom >= m.rcMonitor.bottom
}

#[tauri::command]
pub fn fullscreen_app() -> bool {
    fullscreen()
}

/// Only the top centre `size` (logical px) of the window exists for the mouse and the eye.
fn cut(w: &tauri::WebviewWindow, state: &IslandState, size: (f64, f64), force: bool) {
    let Ok(k) = w.scale_factor() else { return };
    let Ok(full) = w.inner_size() else { return };
    let want = (((size.0 * k).round() as i32).min(full.width as i32), ((size.1 * k).round() as i32).min(full.height as i32));
    {
        let Ok(mut s) = state.0.lock() else { return };
        if s.cut == want && !force {
            return;
        }
        s.cut = want;
    }
    #[cfg(windows)]
    if let Ok(h) = w.hwnd() {
        use windows::Win32::Foundation::HWND;
        use windows::Win32::Graphics::Gdi::{CreateRectRgn, SetWindowRgn};
        let x = (full.width as i32 - want.0) / 2;
        // Windows owns the region after this call.
        unsafe { SetWindowRgn(HWND(h.0), Some(CreateRectRgn(x, 0, x + want.0, want.1)), true) };
    }
}

/// Top centre of the main screen. Cheap to repeat, so a changed resolution or scale is picked up by the watcher.
/// The gap above the floating island is drawn by the page, so switching between notch and island never moves the window.
/// Returns true when the window had to change.
fn place(app: &AppHandle, w: &tauri::WebviewWindow) -> bool {
    let size = FULL;
    let Ok(Some(m)) = app.primary_monitor() else { return false };
    let k = m.scale_factor();
    let (pw, ph) = ((size.0 * k).round() as u32, (size.1 * k).round() as u32);
    let x = m.position().x + (m.size().width as i32 - pw as i32) / 2;
    let y = m.position().y;
    if w.outer_position().ok() == Some(PhysicalPosition::new(x, y)) && w.inner_size().ok() == Some(PhysicalSize::new(pw, ph)) {
        return false;
    }
    #[cfg(windows)]
    if let Ok(h) = w.hwnd() {
        use windows::Win32::Foundation::HWND;
        use windows::Win32::UI::WindowsAndMessaging::{SetWindowPos, SWP_NOACTIVATE, SWP_NOZORDER};
        // One call: size and position change together, without a jump in between.
        let _ = unsafe { SetWindowPos(HWND(h.0), None, x, y, pw as i32, ph as i32, SWP_NOACTIVATE | SWP_NOZORDER) };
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
        GetWindowLongPtrW, SetWindowLongPtrW, SetWindowPos, GWL_STYLE, STYLESTRUCT, SWP_FRAMECHANGED, SWP_NOACTIVATE, SWP_NOMOVE, SWP_NOSIZE,
        SWP_NOZORDER, WM_NCACTIVATE, WM_NCPAINT, WM_STYLECHANGING, WS_CAPTION, WS_MAXIMIZEBOX, WS_MINIMIZEBOX, WS_POPUP, WS_SYSMENU, WS_THICKFRAME,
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
fn sit_on_desktop(w: &tauri::WebviewWindow) {
    #[cfg(windows)]
    unsafe {
        use windows::Win32::Foundation::HWND;
        use windows::Win32::UI::WindowsAndMessaging::{GetWindow, GetWindowLongPtrW, SetWindowPos, GWL_EXSTYLE, GW_HWNDPREV, HWND_TOP, SWP_NOACTIVATE, SWP_NOMOVE, SWP_NOSIZE, WS_EX_TOPMOST};
        let Ok(h) = w.hwnd() else { return };
        let me = HWND(h.0);
        let Some(desktop) = crate::desktop_layer::icon_window() else { return };
        let prev = GetWindow(desktop, GW_HWNDPREV).unwrap_or_default();
        if prev == me {
            return;
        }
        // Behind the window that is just above the desktop; if that one is always-on-top, the top of the normal ones.
        let topmost = prev.is_invalid() || GetWindowLongPtrW(prev, GWL_EXSTYLE) as u32 & WS_EX_TOPMOST.0 != 0;
        let _ = SetWindowPos(me, Some(if topmost { HWND_TOP } else { prev }), 0, 0, 0, 0, SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE);
    }
    #[cfg(not(windows))]
    let _ = w;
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

/// Owns the window: creates it, keeps it in its place, closes it when turned off, then ends. It is never hidden: a full-screen
/// app covers it anyway, and a wrong "full screen" answer must not make it disappear. The page only rests then.
fn watch(app: AppHandle) {
    let mut resting = false;
    let mut told = false;
    loop {
        let size = {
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
            s.size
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
                    cut(w, &app.state::<IslandState>(), size, true);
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
            // Never minimised on purpose (no minimise button); "Show desktop" can do it, so bring it back.
            if w.is_minimized().unwrap_or(false) {
                let _ = w.unminimize();
            }
            let rest = fullscreen();
            if !w.is_visible().unwrap_or(false) {
                let _ = w.show();
            }
            if rest != resting {
                resting = rest;
                let _ = app.emit_to("island", "island-hidden", rest);
            }
            if !rest {
                let moved = place(&app, &w);
                cut(&w, &app.state::<IslandState>(), size, moved);
                sit_on_desktop(&w);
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
        cut(&win, &state, size, false);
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

    #[test]
    fn knows_pictures() {
        assert_eq!(super::picture_type(&[0xFF, 0xD8, 0xFF, 0]), Some("image/jpeg"));
        assert_eq!(super::picture_type(b"RIFF1234WEBPVP8 "), Some("image/webp"));
        assert_eq!(super::picture_type(b"<svg onload=x>"), None);
        assert_eq!(super::picture_type(&[]), None);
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
