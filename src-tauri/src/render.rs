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
    // Always with the card now (2026-12-10): turning a moving wallpaper on must not need a restart, and drawn by the
    // processor it lagged the notch too. DESKTOP_STUDIO_GPU=0 still starts without it (a way out on a PC that draws
    // badly with it). `identifier` stays for that data folder if the choice ever comes back.
    let _ = (identifier, data_dir as fn(&str) -> Option<PathBuf>, moving as fn(&Value) -> bool);
    let gpu = std::env::var("DESKTOP_STUDIO_GPU").map(|v| v != "0").unwrap_or(true);
    GPU.store(gpu, Ordering::SeqCst);
    // Anything already set (a debugging port, say) is kept. What we added ourselves is taken out first: a restart
    // (app.restart) passes this process's variables on, so without this the card stayed off after "start again".
    let old = std::env::var(KEY).unwrap_or_default();
    let kept = own_args_removed(&old);
    let args = if gpu { kept } else { format!("{kept} {TAURI_ARGS} --disable-gpu").trim().to_string() };
    if args.is_empty() {
        std::env::remove_var(KEY)
    } else {
        std::env::set_var(KEY, args)
    }
}

/// The arguments without the ones `init` adds.
fn own_args_removed(args: &str) -> String {
    args.split_whitespace().filter(|a| *a != "--disable-gpu" && *a != TAURI_ARGS).collect::<Vec<_>>().join(" ")
}

/// A small PC: 4 or fewer processor threads, or under 6 GB of memory. Such a PC skips work it can do later
/// (the edit overlay is built when it is first opened, not ahead of time).
pub fn weak() -> bool {
    let threads = std::thread::available_parallelism().map(|n| n.get()).unwrap_or(8);
    threads <= 4 || memory_gb().is_some_and(|g| g < 6.0)
}

#[allow(clippy::needless_return, reason = "the cfg(windows) branch returns early and the non-Windows stub follows it")]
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
    use super::{moving, own_args_removed, TAURI_ARGS};

    #[test]
    fn a_restart_can_turn_the_card_back_on() {
        let inherited = format!("--remote-debugging-port=9333 {TAURI_ARGS} --disable-gpu");
        assert_eq!(own_args_removed(&inherited), "--remote-debugging-port=9333");
        assert_eq!(own_args_removed(""), "");
    }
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
