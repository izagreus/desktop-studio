mod explorer;
mod wallpaper;
mod desktop_layer;
pub mod store;

use serde_json::Value;
use std::sync::Mutex;
use tauri::{Emitter, Manager};

struct AppState {
    store: Mutex<store::Store>,
}

/// Read-only scan of the real Explorer desktop.
#[tauri::command]
async fn scan_desktop() -> Result<explorer::ScanPayload, String> {
    tauri::async_runtime::spawn_blocking(explorer::scan).await.map_err(|e| e.to_string())?
}

/// Live icon positioning (Stage 3). Only called by the UI after the user confirms a specific plan;
/// the TS engine snapshots before and verifies/rolls back after. Returns the number of icons positioned.
#[tauri::command]
async fn set_desktop_positions(moves: Vec<explorer::MoveIn>) -> Result<usize, String> {
    tauri::async_runtime::spawn_blocking(move || explorer::set_positions(moves)).await.map_err(|e| e.to_string())?
}

#[tauri::command]
fn list_snapshots(state: tauri::State<AppState>) -> Result<Vec<Value>, String> {
    state.store.lock().map_err(|e| e.to_string())?.list_snapshots()
}

#[tauri::command]
fn save_snapshot(state: tauri::State<AppState>, snapshot: Value) -> Result<(), String> {
    state.store.lock().map_err(|e| e.to_string())?.save_snapshot(snapshot)
}

#[tauri::command]
fn delete_snapshot(state: tauri::State<AppState>, id: String) -> Result<(), String> {
    state.store.lock().map_err(|e| e.to_string())?.delete_snapshot(&id)
}

#[tauri::command]
fn load_workspace(state: tauri::State<AppState>) -> Result<Option<Value>, String> {
    state.store.lock().map_err(|e| e.to_string())?.load_workspace()
}

#[tauri::command]
fn save_workspace(state: tauri::State<AppState>, workspace: Value) -> Result<(), String> {
    state.store.lock().map_err(|e| e.to_string())?.save_workspace(workspace)
}

fn data_dir(app: &tauri::AppHandle) -> Result<std::path::PathBuf, String> {
    app.path().app_data_dir().map_err(|e| e.to_string())
}

#[tauri::command]
async fn wallpaper_info(app: tauri::AppHandle) -> Result<wallpaper::WallInfo, String> {
    let dir = data_dir(&app)?;
    tauri::async_runtime::spawn_blocking(move || wallpaper::info(&dir)).await.map_err(|e| e.to_string())?
}

/// Raw bytes of the current wallpaper image (read only), so the UI can blur it for the glass panels.
#[tauri::command]
async fn wallpaper_image(app: tauri::AppHandle, path: String) -> Result<tauri::ipc::Response, String> {
    let dir = data_dir(&app)?;
    let bytes = tauri::async_runtime::spawn_blocking(move || wallpaper::read_image(&dir, &path)).await.map_err(|e| e.to_string())??;
    Ok(tauri::ipc::Response::new(bytes))
}

/// Body = PNG bytes rendered by the UI; header `x-device` = IDesktopWallpaper monitor device path.
#[tauri::command]
async fn set_glass_wallpaper(app: tauri::AppHandle, request: tauri::ipc::Request<'_>) -> Result<String, String> {
    let tauri::ipc::InvokeBody::Raw(png) = request.body() else { return Err("expected raw PNG body".into()) };
    let device = request.headers().get("x-device").and_then(|v| v.to_str().ok()).ok_or("missing x-device header")?.to_string();
    let png = png.clone();
    let dir = data_dir(&app)?;
    tauri::async_runtime::spawn_blocking(move || wallpaper::set_glass(&dir, &device, &png)).await.map_err(|e| e.to_string())?
}

#[tauri::command]
async fn restore_wallpaper(app: tauri::AppHandle) -> Result<(), String> {
    let dir = data_dir(&app)?;
    tauri::async_runtime::spawn_blocking(move || wallpaper::restore(&dir)).await.map_err(|e| e.to_string())?
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .setup(|app| {
            let dir = app.path().app_data_dir()?;
            app.manage(AppState { store: Mutex::new(store::Store::new(dir)) });
            app.manage(desktop_layer::LayerState::default());
            desktop_layer::start_watcher(app.handle().clone());
            // Ctrl+Alt+E from anywhere (e.g. the desktop) toggles "Edit desktop" mode in the main window.
            #[cfg(desktop)]
            {
                use tauri_plugin_global_shortcut::{Builder as Shortcuts, ShortcutState};
                app.handle().plugin(
                    Shortcuts::new()
                        .with_shortcuts(["ctrl+alt+e"])?
                        .with_handler(|app, _shortcut, event| {
                            if event.state == ShortcutState::Pressed {
                                let _ = app.emit_to("main", "edit-toggle", ());
                            }
                        })
                        .build(),
                )?;
            }
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            scan_desktop,
            set_desktop_positions,
            list_snapshots,
            save_snapshot,
            delete_snapshot,
            load_workspace,
            save_workspace,
            wallpaper_info,
            wallpaper_image,
            set_glass_wallpaper,
            restore_wallpaper,
            desktop_layer::layer_show,
            desktop_layer::layer_hide,
            desktop_layer::layer_active,
            desktop_layer::layer_update,
            desktop_layer::layer_scene,
            desktop_layer::edit_open,
            desktop_layer::edit_close
        ])
        .run(tauri::generate_context!())
        .expect("error while running Desktop Studio");
}
