//! How every WebView2 window of the app draws. Without the GPU process the app uses about 250 MB less memory
//! and, for still pictures and the island's small animations, no more CPU (measured on a 4K screen, 2026-12-04).
//! A moving scene or a video wallpaper needs the graphics card, so the mode follows the saved wallpaper when the
//! app starts. WebView2 reads the setting once, when it starts: switching takes a restart of the app.
use serde_json::Value;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};

/// What Tauri passes on its own; kept when we add ours, so nothing else changes.
const TAURI_ARGS: &str = "--disable-features=msWebOOUI,msPdfOOUI,msSmartScreenProtection";
const KEY: &str = "WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS";

static GPU: AtomicBool = AtomicBool::new(true);

/// A moving scene or a video file.
pub fn moving(wallpaper: &Value) -> bool {
    (wallpaper["type"] == "scene" && wallpaper["moving"] == true) || (wallpaper["type"] == "file" && wallpaper["video"] == true)
}

/// The data folder before Tauri runs (same place `data_dir` gives later).
fn data_dir(identifier: &str) -> Option<PathBuf> {
    crate::store_package::data_dir().or_else(|| std::env::var_os("APPDATA").map(|a| Path::new(&a).join(identifier)))
}

/// Decide from the saved wallpaper and set it up. Call before the first window is made.
/// DESKTOP_STUDIO_GPU=1 always uses the graphics card (a way out if a PC draws badly without it).
pub fn init(identifier: &str) {
    let forced = std::env::var("DESKTOP_STUDIO_GPU").map(|v| v == "1").unwrap_or(false);
    let saved = data_dir(identifier)
        .and_then(|d| std::fs::read_to_string(d.join("workspace.json")).ok())
        .and_then(|s| serde_json::from_str::<Value>(&s).ok())
        .map(|v| moving(&v["prefs"]["wallpaper"]))
        .unwrap_or(false);
    let gpu = forced || saved;
    GPU.store(gpu, Ordering::SeqCst);
    if !gpu {
        // Anything already set (a debugging port, say) is kept.
        let old = std::env::var(KEY).unwrap_or_default();
        std::env::set_var(KEY, format!("{old} {TAURI_ARGS} --disable-gpu").trim());
    }
}

/// A small PC: 4 or fewer processor threads, or under 6 GB of memory. Such a PC skips work it can do later
/// (the edit overlay is built when it is first opened, not ahead of time).
pub fn weak() -> bool {
    let threads = std::thread::available_parallelism().map(|n| n.get()).unwrap_or(8);
    threads <= 4 || memory_gb().is_some_and(|g| g < 6.0)
}

fn memory_gb() -> Option<f64> {
    #[cfg(windows)]
    unsafe {
        use windows::Win32::System::SystemInformation::{GlobalMemoryStatusEx, MEMORYSTATUSEX};
        let mut m = MEMORYSTATUSEX { dwLength: std::mem::size_of::<MEMORYSTATUSEX>() as u32, ..Default::default() };
        return GlobalMemoryStatusEx(&mut m).ok().map(|_| m.ullTotalPhys as f64 / (1u64 << 30) as f64);
    }
    #[cfg(not(windows))]
    None
}

/// Whether the windows were started with the graphics card.
#[tauri::command]
pub fn render_gpu() -> bool {
    GPU.load(Ordering::SeqCst)
}

/// Start the app again, so a moving wallpaper picked while it ran without the graphics card gets it.
#[tauri::command]
pub fn render_restart(app: tauri::AppHandle) {
    app.restart();
}

#[cfg(test)]
mod tests {
    use super::moving;
    use serde_json::json;

    #[test]
    fn only_moving_wallpapers_need_the_gpu() {
        assert!(moving(&json!({"type": "scene", "id": "aurora", "moving": true, "height": 1080})));
        assert!(moving(&json!({"type": "file", "path": "a.mp4", "video": true, "fit": "cover"})));
        assert!(!moving(&json!({"type": "scene", "id": "aurora", "moving": false, "height": 1080})));
        assert!(!moving(&json!({"type": "file", "path": "a.png", "video": false, "fit": "cover"})));
        assert!(!moving(&json!(null)));
    }
}
