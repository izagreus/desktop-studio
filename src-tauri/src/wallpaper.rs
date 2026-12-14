//! Glass group panels on the real desktop = a generated wallpaper image (documented IDesktopWallpaper API).
//!
//! * The user's original wallpaper files are only read, never modified. Generated PNGs are written to
//!   <app data>\wallpapers. Before the first change, the original per-monitor wallpaper paths and the
//!   position mode are saved to wallpaper_backup.json; `restore` puts them back.
//! * Images are drawn by the UI (canvas) at each monitor's exact physical resolution, so they map 1:1.

use crate::explorer::WireRect;
use serde::{Deserialize, Serialize};
use std::fs;
use std::path::{Path, PathBuf};

#[derive(Serialize, Deserialize, Debug, Clone)]
#[serde(rename_all = "camelCase")]
pub struct WallMonitor {
    pub device_path: String,
    pub rect: WireRect,
    pub wallpaper: String,
}

#[derive(Serialize, Debug)]
#[serde(rename_all = "camelCase")]
pub struct WallInfo {
    pub monitors: Vec<WallMonitor>,
    /// DESKTOP_WALLPAPER_POSITION: 0 center, 1 tile, 2 stretch, 3 fit, 4 fill, 5 span.
    pub position: i32,
    pub slideshow: bool,
    /// COLORREF 0x00BBGGRR used when there is no wallpaper image.
    pub background: u32,
    pub wallpaper_engine: bool,
    /// Original wallpapers from the backup (empty when no glass wallpaper is active).
    pub originals: Vec<WallMonitor>,
    /// True while a Desktop Studio glass wallpaper is active (a backup of the original exists).
    pub glass_active: bool,
}

#[derive(Serialize, Deserialize, Debug)]
#[serde(rename_all = "camelCase")]
struct Backup {
    position: i32,
    monitors: Vec<WallMonitor>,
}

fn backup_path(root: &Path) -> PathBuf {
    root.join("wallpaper_backup.json")
}

#[cfg(windows)]
pub use imp::{info, read_image, restore, set_glass};

#[cfg(not(windows))]
mod unsupported {
    use super::*;
    const E: &str = "not-available: wallpaper control exists only on Windows";
    pub fn info(_: &Path) -> Result<WallInfo, String> {
        Err(E.into())
    }
    pub fn read_image(_: &Path, _: &str) -> Result<Vec<u8>, String> {
        Err(E.into())
    }
    pub fn set_glass(_: &Path, _: &str, _: &[u8]) -> Result<String, String> {
        Err(E.into())
    }
    pub fn restore(_: &Path) -> Result<(), String> {
        Err(E.into())
    }
}
#[cfg(not(windows))]
pub use unsupported::*;

#[cfg(windows)]
mod imp {
    use super::*;
    use windows::core::{HSTRING, PCWSTR, PWSTR};
    use windows::Win32::Foundation::CloseHandle;
    use windows::Win32::System::Com::{CoCreateInstance, CoInitializeEx, CoTaskMemFree, CoUninitialize, CLSCTX_ALL, COINIT_APARTMENTTHREADED};
    use windows::Win32::System::Diagnostics::ToolHelp::{CreateToolhelp32Snapshot, Process32FirstW, Process32NextW, PROCESSENTRY32W, TH32CS_SNAPPROCESS};
    use windows::Win32::UI::HiDpi::{SetThreadDpiAwarenessContext, DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2};
    use windows::Win32::UI::Shell::{DesktopWallpaper, IDesktopWallpaper, DESKTOP_WALLPAPER_POSITION, DWPOS_FILL, DWPOS_SPAN};

    fn on_sta<T: Send + 'static>(f: impl FnOnce() -> Result<T, String> + Send + 'static) -> Result<T, String> {
        crate::diag::spawn("wallpaper-sta", move || {
            unsafe { CoInitializeEx(None, COINIT_APARTMENTTHREADED) }.ok().map_err(|e| format!("CoInitializeEx: {e}"))?;
            unsafe {
                let _ = SetThreadDpiAwarenessContext(DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2);
            }
            let r = f();
            unsafe { CoUninitialize() };
            r
        })
        .join()
        .map_err(|_| "wallpaper thread panicked".to_string())?
    }

    unsafe fn take(p: PWSTR) -> String {
        let s = p.to_string().unwrap_or_default();
        CoTaskMemFree(Some(p.0 as *const _));
        s
    }

    unsafe fn api() -> Result<IDesktopWallpaper, String> {
        CoCreateInstance(&DesktopWallpaper, None, CLSCTX_ALL).map_err(|e| format!("IDesktopWallpaper: {e}"))
    }

    unsafe fn monitors(w: &IDesktopWallpaper) -> Result<Vec<WallMonitor>, String> {
        let n = w.GetMonitorDevicePathCount().map_err(|e| format!("GetMonitorDevicePathCount: {e}"))?;
        let mut out = Vec::new();
        for i in 0..n {
            let id = take(w.GetMonitorDevicePathAt(i).map_err(|e| format!("GetMonitorDevicePathAt: {e}"))?);
            let hid = HSTRING::from(id.as_str());
            // Detached monitors are listed but have no rect.
            let Ok(r) = w.GetMonitorRECT(PCWSTR(hid.as_ptr())) else { continue };
            let wallpaper = w.GetWallpaper(PCWSTR(hid.as_ptr())).map(|p| take(p)).unwrap_or_default();
            out.push(WallMonitor { device_path: id, rect: WireRect { x: r.left, y: r.top, w: r.right - r.left, h: r.bottom - r.top }, wallpaper });
        }
        Ok(out)
    }

    fn wallpaper_engine_running() -> bool {
        unsafe {
            let Ok(snap) = CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0) else { return false };
            let mut e = PROCESSENTRY32W { dwSize: std::mem::size_of::<PROCESSENTRY32W>() as u32, ..Default::default() };
            let mut found = false;
            let mut ok = Process32FirstW(snap, &mut e).is_ok();
            while ok {
                let len = e.szExeFile.iter().position(|&c| c == 0).unwrap_or(e.szExeFile.len());
                let name = String::from_utf16_lossy(&e.szExeFile[..len]).to_lowercase();
                if name == "wallpaper32.exe" || name == "wallpaper64.exe" {
                    found = true;
                    break;
                }
                ok = Process32NextW(snap, &mut e).is_ok();
            }
            let _ = CloseHandle(snap);
            found
        }
    }

    pub fn info(root: &Path) -> Result<WallInfo, String> {
        let glass_active = backup_path(root).exists();
        let mut info = on_sta(|| unsafe {
            let w = api()?;
            Ok(WallInfo {
                monitors: monitors(&w)?,
                position: w.GetPosition().map(|p| p.0).unwrap_or(4),
                slideshow: w.GetStatus().map(|s| s.0 & 2 != 0).unwrap_or(false), // DSS_SLIDESHOW (a slideshow is configured)
                background: w.GetBackgroundColor().map(|c| c.0).unwrap_or(0),
                wallpaper_engine: false,
                glass_active: false,
                originals: Vec::new(),
            })
        })?;
        info.wallpaper_engine = wallpaper_engine_running();
        info.glass_active = glass_active;
        if let Ok(t) = fs::read_to_string(backup_path(root)) {
            if let Ok(b) = serde_json::from_str::<Backup>(&t) {
                info.originals = b.monitors;
            }
        }
        Ok(info)
    }

    /// Reads a wallpaper image so the UI can blur it. Only the current or backed-up wallpaper files are allowed.
    pub fn read_image(root: &Path, path: &str) -> Result<Vec<u8>, String> {
        let mut allowed: Vec<String> = info(root)?.monitors.into_iter().map(|m| m.wallpaper).collect();
        if let Ok(t) = fs::read_to_string(backup_path(root)) {
            if let Ok(b) = serde_json::from_str::<Backup>(&t) {
                allowed.extend(b.monitors.into_iter().map(|m| m.wallpaper));
            }
        }
        if path.is_empty() || !allowed.iter().any(|a| a.eq_ignore_ascii_case(path)) {
            return Err("not-allowed: only the current wallpaper image can be read".into());
        }
        fs::read(path).map_err(|e| format!("read wallpaper: {e}"))
    }

    pub fn set_glass(root: &Path, device_path: &str, png: &[u8]) -> Result<String, String> {
        if png.len() < 8 || &png[1..4] != b"PNG" {
            return Err("invalid image: expected PNG bytes".into());
        }
        let dir = root.join("wallpapers");
        fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
        let current = info(root)?;
        let index = current.monitors.iter().position(|m| m.device_path == device_path).ok_or("unknown monitor")?;
        // First change: remember the originals so restore can put them back.
        let bp = backup_path(root);
        if !bp.exists() {
            let b = Backup { position: current.position, monitors: current.monitors.clone() };
            fs::write(&bp, serde_json::to_string_pretty(&b).map_err(|e| e.to_string())?).map_err(|e| e.to_string())?;
        }
        // New file name each time: Windows caches wallpapers by path.
        let stamp = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_millis()).unwrap_or(0);
        let file = dir.join(format!("glass-m{index}-{stamp}.png"));
        fs::write(&file, png).map_err(|e| format!("write {}: {e}", file.display()))?;
        // Keep only our two newest images for this monitor (our own generated files only).
        let prefix = format!("glass-m{index}-");
        let mut mine: Vec<_> = fs::read_dir(&dir)
            .map_err(|e| e.to_string())?
            .flatten()
            .filter(|e| e.file_name().to_string_lossy().starts_with(&prefix))
            .map(|e| e.path())
            .collect();
        mine.sort();
        for old in mine.iter().take(mine.len().saturating_sub(2)) {
            let _ = fs::remove_file(old);
        }
        let device = device_path.to_string();
        let path = file.to_string_lossy().to_string();
        let span = current.position == DWPOS_SPAN.0;
        let p2 = path.clone();
        on_sta(move || unsafe {
            let w = api()?;
            if span {
                // Per-monitor images need a non-spanning mode; the original mode is in the backup.
                w.SetPosition(DWPOS_FILL).map_err(|e| format!("SetPosition: {e}"))?;
            }
            let d = HSTRING::from(device.as_str());
            let f = HSTRING::from(p2.as_str());
            w.SetWallpaper(PCWSTR(d.as_ptr()), PCWSTR(f.as_ptr())).map_err(|e| format!("SetWallpaper: {e}"))
        })?;
        Ok(path)
    }

    pub fn restore(root: &Path) -> Result<(), String> {
        let bp = backup_path(root);
        let text = fs::read_to_string(&bp).map_err(|_| "no wallpaper backup: the original wallpaper is already in place".to_string())?;
        let b: Backup = serde_json::from_str(&text).map_err(|e| e.to_string())?;
        on_sta(move || unsafe {
            let w = api()?;
            w.SetPosition(DESKTOP_WALLPAPER_POSITION(b.position)).map_err(|e| format!("SetPosition: {e}"))?;
            for m in &b.monitors {
                let d = HSTRING::from(m.device_path.as_str());
                let f = HSTRING::from(m.wallpaper.as_str());
                w.SetWallpaper(PCWSTR(d.as_ptr()), PCWSTR(f.as_ptr())).map_err(|e| format!("SetWallpaper: {e}"))?;
            }
            Ok(())
        })?;
        fs::remove_file(&bp).map_err(|e| e.to_string())
    }
}
