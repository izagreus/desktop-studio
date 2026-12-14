//! The user's own wallpaper files. The app only remembers where they are (walls.json); it never copies, changes or
//! deletes them, and the pages can load only files on this list (asset protocol scope, filled here).

use serde::{Deserialize, Serialize};
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use tauri::{AppHandle, Manager};

const PICTURES: &[&str] = &["jpg", "jpeg", "png", "webp", "gif", "bmp", "avif"];
const VIDEOS: &[&str] = &["mp4", "webm", "m4v"];
const MAX_FROM_FOLDER: usize = 300;
static LOCK: Mutex<()> = Mutex::new(());

#[derive(Serialize, Deserialize, Default)]
#[serde(default)]
struct Saved {
    folder: Option<String>,
    files: Vec<String>,
}

#[derive(Serialize)]
pub struct WallFile {
    path: String,
    name: String,
    video: bool,
    bytes: u64,
    folder: bool,
}

#[derive(Serialize)]
pub struct Library {
    folder: Option<String>,
    files: Vec<WallFile>,
}

fn is_video(p: &Path) -> Option<bool> {
    let ext = p.extension()?.to_str()?.to_lowercase();
    if VIDEOS.contains(&ext.as_str()) {
        Some(true)
    } else {
        PICTURES.contains(&ext.as_str()).then_some(false)
    }
}

fn describe(p: &Path, folder: bool) -> Option<WallFile> {
    let video = is_video(p)?;
    let meta = std::fs::metadata(p).ok().filter(|m| m.is_file())?;
    Some(WallFile { path: p.to_str()?.to_string(), name: p.file_name()?.to_str()?.to_string(), video, bytes: meta.len(), folder })
}

/// Files added one by one first, then the folder (not its subfolders), newest first.
fn collect(saved: &Saved) -> Vec<WallFile> {
    let mut out: Vec<WallFile> = saved.files.iter().filter_map(|f| describe(Path::new(f), false)).collect();
    if let Some(rd) = saved.folder.as_ref().and_then(|d| std::fs::read_dir(d).ok()) {
        let mut found: Vec<(std::time::SystemTime, PathBuf)> = rd
            .flatten()
            .filter(|e| is_video(&e.path()).is_some())
            .map(|e| (e.metadata().and_then(|m| m.modified()).unwrap_or(std::time::UNIX_EPOCH), e.path()))
            .collect();
        found.sort_by_key(|f| std::cmp::Reverse(f.0)); // newest first
        for (_, p) in found.into_iter().take(MAX_FROM_FOLDER) {
            if !saved.files.iter().any(|f| Path::new(f) == p) {
                out.extend(describe(&p, true));
            }
        }
    }
    out
}

fn file(app: &AppHandle) -> Result<PathBuf, String> {
    Ok(crate::data_dir(app)?.join("walls.json"))
}

fn load(app: &AppHandle) -> Saved {
    file(app).ok().and_then(|f| std::fs::read_to_string(f).ok()).and_then(|t| serde_json::from_str(&t).ok()).unwrap_or_default()
}

fn library(app: &AppHandle, saved: Saved) -> Library {
    let files = collect(&saved);
    let scope = app.asset_protocol_scope();
    for f in &files {
        let _ = scope.allow_file(&f.path);
    }
    Library { folder: saved.folder, files }
}

fn change(app: &AppHandle, f: impl FnOnce(&mut Saved)) -> Result<Library, String> {
    let _one = LOCK.lock().map_err(|e| e.to_string())?;
    let mut saved = load(app);
    f(&mut saved);
    let text = serde_json::to_string_pretty(&saved).map_err(|e| e.to_string())?;
    let (path, tmp) = (file(app)?, file(app)?.with_extension("tmp"));
    std::fs::write(&tmp, text).and_then(|_| std::fs::rename(&tmp, &path)).map_err(|e| format!("The wallpaper list could not be saved: {e}"))?;
    Ok(library(app, saved))
}

/// At start, before any window asks for a file.
pub fn allow_all(app: &AppHandle) {
    let _ = library(app, load(app));
    // A Wallpaper Engine video chosen as the wallpaper plays from its own folder.
    let _ = crate::we::videos(app);
}

async fn blocking<T: Send + 'static>(f: impl FnOnce() -> Result<T, String> + Send + 'static) -> Result<T, String> {
    tauri::async_runtime::spawn_blocking(f).await.map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn walls_list(app: AppHandle) -> Result<Library, String> {
    blocking(move || Ok(library(&app, load(&app)))).await
}

#[tauri::command]
pub async fn walls_add_files(app: AppHandle) -> Result<Library, String> {
    blocking(move || {
        let picked = dialog(&app, false)?;
        change(&app, |s| {
            for p in picked {
                if is_video(Path::new(&p)).is_some() && !s.files.contains(&p) {
                    s.files.insert(0, p);
                }
            }
        })
    })
    .await
}

#[tauri::command]
pub async fn walls_pick_folder(app: AppHandle) -> Result<Library, String> {
    blocking(move || {
        let picked = dialog(&app, true)?;
        change(&app, |s| {
            if let Some(d) = picked.into_iter().next() {
                s.folder = Some(d);
            }
        })
    })
    .await
}

#[tauri::command]
pub async fn walls_forget_folder(app: AppHandle) -> Result<Library, String> {
    blocking(move || change(&app, |s| s.folder = None)).await
}

#[tauri::command]
pub async fn walls_forget(app: AppHandle, path: String) -> Result<Library, String> {
    blocking(move || change(&app, |s| s.files.retain(|f| *f != path))).await
}

/// Opens one of the fixed download sites in the browser.
#[tauri::command]
pub fn walls_open_site(id: String) -> Result<(), String> {
    let url = match id.as_str() {
        "pexels-videos" => "https://www.pexels.com/search/videos/wallpaper/",
        "pixabay-videos" => "https://pixabay.com/videos/search/live%20wallpaper/",
        "unsplash" => "https://unsplash.com/s/photos/desktop-wallpaper",
        "pexels" => "https://www.pexels.com/search/desktop%20wallpaper/",
        _ => return Err("unknown site".into()),
    };
    #[cfg(windows)]
    unsafe {
        use windows::core::{w, HSTRING};
        use windows::Win32::UI::{Shell::ShellExecuteW, WindowsAndMessaging::SW_SHOWNORMAL};
        let r = ShellExecuteW(None, w!("open"), &HSTRING::from(url), None, None, SW_SHOWNORMAL);
        if r.0 as isize <= 32 {
            return Err("The browser could not be opened.".into());
        }
    }
    let _ = url;
    Ok(())
}

/// Windows' own file or folder window. Empty when cancelled.
#[cfg(windows)]
fn dialog(app: &AppHandle, folder: bool) -> Result<Vec<String>, String> {
    use windows::core::{w, HSTRING};
    use windows::Win32::Foundation::HWND;
    use windows::Win32::System::Com::{CoCreateInstance, CoInitializeEx, CoTaskMemFree, CoUninitialize, CLSCTX_ALL, COINIT_APARTMENTTHREADED};
    use windows::Win32::UI::Shell::Common::COMDLG_FILTERSPEC;
    use windows::Win32::UI::Shell::{FileOpenDialog, IFileOpenDialog, FOS_ALLOWMULTISELECT, FOS_FORCEFILESYSTEM, FOS_PICKFOLDERS, SIGDN_FILESYSPATH};
    let owner = app.get_webview_window("main").and_then(|w| w.hwnd().ok()).map(|h| h.0 as isize).unwrap_or(0);
    crate::diag::spawn("file-picker", move || unsafe {
        CoInitializeEx(None, COINIT_APARTMENTTHREADED).ok().map_err(|e| e.to_string())?;
        let run = || -> windows::core::Result<Vec<String>> {
            let d: IFileOpenDialog = CoCreateInstance(&FileOpenDialog, None, CLSCTX_ALL)?;
            let more = if folder { FOS_PICKFOLDERS } else { FOS_ALLOWMULTISELECT };
            d.SetOptions(d.GetOptions()? | FOS_FORCEFILESYSTEM | more)?;
            let list = HSTRING::from(PICTURES.iter().chain(VIDEOS).map(|e| format!("*.{e}")).collect::<Vec<_>>().join(";"));
            if folder {
                d.SetTitle(w!("Choose your wallpaper folder"))?;
            } else {
                d.SetTitle(w!("Add pictures or videos"))?;
                d.SetFileTypes(&[COMDLG_FILTERSPEC { pszName: w!("Pictures and videos"), pszSpec: windows::core::PCWSTR(list.as_ptr()) }])?;
            }
            if d.Show(Some(HWND(owner as *mut _))).is_err() {
                return Ok(Vec::new()); // cancelled
            }
            let items = d.GetResults()?;
            let mut out = Vec::new();
            for i in 0..items.GetCount()? {
                let p = items.GetItemAt(i)?.GetDisplayName(SIGDN_FILESYSPATH)?;
                out.push(p.to_string().unwrap_or_default());
                CoTaskMemFree(Some(p.0 as *const _));
            }
            Ok(out)
        };
        let r = run().map_err(|e| e.to_string());
        CoUninitialize();
        r
    })
    .join()
    .map_err(|_| "The file window could not be opened.".to_string())?
}
#[cfg(not(windows))]
fn dialog(_: &AppHandle, _: bool) -> Result<Vec<String>, String> {
    Err("Windows only".into())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn lists_only_wallpaper_files_that_exist_and_each_once() {
        let d = std::env::temp_dir().join(format!("ds-walls-{}", std::process::id()));
        std::fs::create_dir_all(d.join("sub")).unwrap();
        for n in ["a.JPG", "b.mp4", "c.txt", "noext", "sub/d.png"] {
            std::fs::write(d.join(n), "x").unwrap();
        }
        let a = d.join("a.JPG").to_str().unwrap().to_string();
        let s = Saved { folder: Some(d.to_str().unwrap().into()), files: vec![a.clone(), d.join("gone.png").to_str().unwrap().into()] };
        let l = collect(&s);
        assert_eq!(l.len(), 2);
        assert!(l[0].path == a && !l[0].folder && !l[0].video);
        assert!(l[1].name == "b.mp4" && l[1].folder && l[1].video);
        std::fs::remove_dir_all(&d).unwrap();
    }
}
