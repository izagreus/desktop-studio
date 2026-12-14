//! In-app updates from the project's GitHub releases. A package is only accepted if it carries the signature of the
//! key in tauri.conf.json (checked by the updater plugin while downloading). Installing only happens on a user click.

use serde::Serialize;
use std::sync::Mutex;
use tauri_plugin_updater::{Update, UpdaterExt};

/// The downloaded and verified update, waiting for the user to press "Update now".
#[derive(Default)]
pub struct Ready(Mutex<Option<(Update, Vec<u8>)>>);

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateStatus {
    current: String,
    /// Set when a newer version is downloaded and ready to install.
    ready: Option<String>,
}

/// The Microsoft Store updates its own packages.
#[tauri::command]
pub fn update_supported() -> bool {
    !crate::store_package::active()
}

#[tauri::command]
pub async fn update_download(app: tauri::AppHandle, state: tauri::State<'_, Ready>) -> Result<UpdateStatus, String> {
    if !update_supported() {
        return Err("the Microsoft Store updates this version".into());
    }
    let current = app.package_info().version.to_string();
    let Some(update) = app.updater().map_err(|e| e.to_string())?.check().await.map_err(|e| e.to_string())? else {
        return Ok(UpdateStatus { current, ready: None });
    };
    let version = update.version.clone();
    let have = state.0.lock().map_err(|e| e.to_string())?.as_ref().is_some_and(|(u, _)| u.version == version);
    if !have {
        tracing::info!(from = %current, to = %version, "downloading an update");
        let bytes = update.download(|_, _| {}, || {}).await.map_err(|e| {
            tracing::warn!("update download failed: {e}");
            e.to_string()
        })?;
        *state.0.lock().map_err(|e| e.to_string())? = Some((update, bytes));
    }
    Ok(UpdateStatus { current, ready: Some(version) })
}

/// Starts the installer and closes the app; the installer opens the new version.
#[tauri::command]
pub fn update_install(state: tauri::State<'_, Ready>) -> Result<(), String> {
    let guard = state.0.lock().map_err(|e| e.to_string())?;
    let (update, bytes) = guard.as_ref().ok_or("no update is ready")?;
    tracing::info!(to = %update.version, "installing an update");
    crate::diag::flush();
    update.install(bytes).map_err(|e| e.to_string())
}
