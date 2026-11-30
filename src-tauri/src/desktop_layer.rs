//! EXPERIMENTAL desktop widget layer (user opted in on 2026-12-01).
//!
//! A borderless webview window is re-parented into the desktop's wallpaper host so it sits BEHIND the
//! icons and draws the group panels live. Finding that host relies on undocumented Explorer behaviour
//! (Progman message 0x052C creates a WorkerW behind SHELLDLL_DefView; on Windows 11 24H2+ the WorkerW is a
//! child of Progman). Every step is checked; on any failure the caller closes the window and the UI falls
//! back to the documented wallpaper method. Nothing here touches files or settings.
//!
//! The edit overlay is an ordinary always-on-top transparent window (documented) shown only while the user
//! edits groups on the desktop.

use serde_json::Value;
use std::sync::Mutex;
use tauri::{AppHandle, Emitter, Manager, WebviewUrl, WebviewWindowBuilder};

#[derive(Default)]
pub struct LayerState {
    /// Last scene payload from the main window (panels, style, wallpaper info). Layer/edit windows read it on load.
    pub scene: Mutex<Option<Value>>,
}

#[derive(serde::Deserialize, Clone, Copy, Debug)]
pub struct Bounds {
    pub x: i32,
    pub y: i32,
    pub w: i32,
    pub h: i32,
}

#[cfg(windows)]
mod host {
    use super::Bounds;
    use std::ffi::c_void;
    use windows::core::{w, BOOL};
    use windows::Win32::Foundation::{HWND, LPARAM, RECT, WPARAM};
    use windows::Win32::UI::WindowsAndMessaging::{
        EnumWindows, FindWindowExW, FindWindowW, GetWindowLongPtrW, GetWindowRect, SendMessageTimeoutW, SetParent,
        SetWindowLongPtrW, SetWindowPos, GWL_EXSTYLE, GWL_STYLE, SMTO_NORMAL, SWP_FRAMECHANGED, SWP_NOACTIVATE,
        SWP_SHOWWINDOW, WS_CAPTION, WS_CHILD, WS_EX_APPWINDOW, WS_EX_NOACTIVATE, WS_EX_TOOLWINDOW, WS_POPUP,
        WS_THICKFRAME, WS_VISIBLE, HWND_TOP,
    };

    unsafe extern "system" fn find_worker(top: HWND, out: LPARAM) -> BOOL {
        // Pre-24H2: the WorkerW we want is the top-level window right after the one hosting SHELLDLL_DefView.
        if let Ok(dv) = FindWindowExW(Some(top), None, w!("SHELLDLL_DefView"), None) {
            if !dv.is_invalid() {
                if let Ok(worker) = FindWindowExW(None, Some(top), w!("WorkerW"), None) {
                    if !worker.is_invalid() {
                        *(out.0 as *mut HWND) = worker;
                        return false.into();
                    }
                }
            }
        }
        true.into()
    }

    /// The window that paints the wallpaper, behind the desktop icons.
    pub unsafe fn wallpaper_host() -> Result<HWND, String> {
        let progman = FindWindowW(w!("Progman"), None).map_err(|e| format!("Progman: {e}"))?;
        let mut _res = 0usize;
        // Undocumented: asks Explorer to create the WorkerW layer behind the icons.
        SendMessageTimeoutW(progman, 0x052C, WPARAM(0xD), LPARAM(0x1), SMTO_NORMAL, 1000, Some(&mut _res));
        // Windows 11 24H2+: WorkerW is a child of Progman, below SHELLDLL_DefView.
        if let Ok(w) = FindWindowExW(Some(progman), None, w!("WorkerW"), None) {
            if !w.is_invalid() {
                return Ok(w);
            }
        }
        let mut found = HWND::default();
        let _ = EnumWindows(Some(find_worker), LPARAM(&mut found as *mut HWND as isize));
        if found.is_invalid() {
            return Err("embed-failed: no wallpaper layer (WorkerW) found on this Windows build".into());
        }
        Ok(found)
    }

    /// Make `child` a borderless child of the wallpaper host, covering `b` (virtual-screen physical px).
    pub unsafe fn embed(child_raw: *mut c_void, b: Bounds) -> Result<(), String> {
        let child = HWND(child_raw);
        let host = wallpaper_host()?;
        let style = GetWindowLongPtrW(child, GWL_STYLE) as u32;
        let new_style = (style & !(WS_POPUP.0 | WS_CAPTION.0 | WS_THICKFRAME.0)) | WS_CHILD.0 | WS_VISIBLE.0;
        SetWindowLongPtrW(child, GWL_STYLE, new_style as isize);
        let ex = GetWindowLongPtrW(child, GWL_EXSTYLE) as u32;
        SetWindowLongPtrW(child, GWL_EXSTYLE, ((ex & !WS_EX_APPWINDOW.0) | WS_EX_TOOLWINDOW.0 | WS_EX_NOACTIVATE.0) as isize);
        SetParent(child, Some(host)).map_err(|e| format!("embed-failed: SetParent: {e}"))?;
        let mut hr = RECT::default();
        GetWindowRect(host, &mut hr).map_err(|e| format!("embed-failed: host rect: {e}"))?;
        SetWindowPos(child, Some(HWND_TOP), b.x - hr.left, b.y - hr.top, b.w, b.h, SWP_NOACTIVATE | SWP_SHOWWINDOW | SWP_FRAMECHANGED)
            .map_err(|e| format!("embed-failed: SetWindowPos: {e}"))
    }
}

fn build(app: &AppHandle, label: &str, view: &str, b: Bounds, transparent: bool, on_top: bool) -> Result<tauri::WebviewWindow, String> {
    // close() is asynchronous; destroy and wait so the label is free before re-creating it.
    if let Some(w) = app.get_webview_window(label) {
        let _ = w.destroy();
        for _ in 0..50 {
            if app.get_webview_window(label).is_none() {
                break;
            }
            std::thread::sleep(std::time::Duration::from_millis(20));
        }
    }
    let scale = app
        .monitor_from_point(b.x as f64 + 1.0, b.y as f64 + 1.0)
        .ok()
        .flatten()
        .map(|m| m.scale_factor())
        .unwrap_or(1.0);
    WebviewWindowBuilder::new(app, label, WebviewUrl::App(format!("index.html?view={view}").into()))
        .title(if view == "edit" { "Desktop Studio · Edit desktop" } else { "Desktop Studio layer" })
        .decorations(false)
        .resizable(false)
        .skip_taskbar(true)
        .shadow(false)
        .transparent(transparent)
        .always_on_top(on_top)
        .focused(on_top)
        .drag_and_drop(false)
        .position(b.x as f64 / scale, b.y as f64 / scale)
        .inner_size(b.w as f64 / scale, b.h as f64 / scale)
        .build()
        .map_err(|e| e.to_string())
}

/// Show the widget layer behind the icons on one monitor. Errors starting with "embed-failed" mean the
/// undocumented host could not be used; the window is closed and the UI should fall back to the wallpaper.
#[tauri::command]
pub async fn layer_show(app: AppHandle, bounds: Bounds) -> Result<(), String> {
    #[cfg(windows)]
    {
        let win = build(&app, "layer", "layer", bounds, false, false)?;
        let raw = win.hwnd().map_err(|e| e.to_string())?.0 as usize;
        let (tx, rx) = std::sync::mpsc::channel();
        app.run_on_main_thread(move || {
            let r = unsafe { host::embed(raw as *mut std::ffi::c_void, bounds) };
            let _ = tx.send(r);
        })
        .map_err(|e| e.to_string())?;
        let result = rx.recv().map_err(|e| e.to_string())?;
        if let Err(e) = result {
            let _ = win.close();
            return Err(e);
        }
        Ok(())
    }
    #[cfg(not(windows))]
    {
        let _ = (app, bounds);
        Err("embed-failed: Windows only".into())
    }
}

#[tauri::command]
pub fn layer_hide(app: AppHandle) {
    if let Some(w) = app.get_webview_window("layer") {
        let _ = w.close();
    }
}

#[tauri::command]
pub fn layer_active(app: AppHandle) -> bool {
    app.get_webview_window("layer").is_some()
}

/// Store the latest scene and push it to the layer and edit windows.
#[tauri::command]
pub fn layer_update(app: AppHandle, state: tauri::State<LayerState>, scene: Value) -> Result<(), String> {
    *state.scene.lock().map_err(|e| e.to_string())? = Some(scene.clone());
    let _ = app.emit_to("layer", "layer-scene", scene.clone());
    let _ = app.emit_to("edit", "layer-scene", scene);
    Ok(())
}

#[tauri::command]
pub fn layer_scene(state: tauri::State<LayerState>) -> Result<Option<Value>, String> {
    Ok(state.scene.lock().map_err(|e| e.to_string())?.clone())
}

/// Transparent always-on-top overlay over a monitor for dragging/resizing groups on the real desktop.
#[tauri::command]
pub async fn edit_open(app: AppHandle, bounds: Bounds) -> Result<(), String> {
    let w = build(&app, "edit", "edit", bounds, true, true)?;
    let _ = w.set_focus();
    let _ = app.emit_to("main", "edit-state", true);
    Ok(())
}

#[tauri::command]
pub fn edit_close(app: AppHandle) {
    if let Some(w) = app.get_webview_window("edit") {
        let _ = w.close();
    }
    let _ = app.emit_to("main", "edit-state", false);
}
