//! Wallpaper Engine's current wallpaper, so glass can blur a picture of it (Wallpaper Engine draws its wallpaper
//! where no other window can see it). Read only: its settings file and the wallpaper's own folder are only read.
use serde::Serialize;
use serde_json::Value;
use std::path::{Path, PathBuf};
use tauri::{AppHandle, Manager};

#[derive(Serialize, Clone, Debug, PartialEq)]
pub struct Backdrop {
    /// A picture (the wallpaper's preview) or, for a video wallpaper, the video itself (a frame is taken from it).
    pub path: String,
    pub video: bool,
}

/// From Wallpaper Engine's config.json: the wallpaper file chosen for that screen ("Monitor0" is the first).
pub fn chosen(config: &Value, monitor: usize) -> Option<String> {
    let key = format!("Monitor{monitor}");
    config.as_object()?.values().find_map(|user| {
        let sel = user.get("general")?.get("wallpaperconfig")?.get("selectedwallpapers")?;
        sel.get(&key).or_else(|| sel.as_object()?.values().next())?.get("file")?.as_str().map(str::to_string)
    })
}

/// What to draw for a wallpaper file: a video plays its own frames; anything else (scene, web page) uses the preview
/// picture in its folder.
pub fn picture_for(file: &Path) -> Option<Backdrop> {
    let ext = file.extension()?.to_string_lossy().to_lowercase();
    if ["mp4", "webm", "mkv", "avi", "mov"].contains(&ext.as_str()) && file.exists() {
        return Some(Backdrop { path: file.to_string_lossy().into(), video: true });
    }
    let dir = file.parent()?;
    let preview = std::fs::read_to_string(dir.join("project.json"))
        .ok()
        .and_then(|t| serde_json::from_str::<Value>(&t).ok())
        .and_then(|p| p.get("preview").and_then(Value::as_str).map(|s| dir.join(s)));
    preview
        .into_iter()
        .chain(["preview.jpg", "preview.png", "preview.gif", "preview.webp"].iter().map(|n| dir.join(n)))
        .find(|p| p.is_file())
        .map(|p| Backdrop { path: p.to_string_lossy().into(), video: false })
}

#[cfg(windows)]
fn install_dir() -> Option<PathBuf> {
    use windows::core::PWSTR;
    use windows::Win32::Foundation::CloseHandle;
    use windows::Win32::System::Diagnostics::ToolHelp::{CreateToolhelp32Snapshot, Process32FirstW, Process32NextW, PROCESSENTRY32W, TH32CS_SNAPPROCESS};
    use windows::Win32::System::Threading::{OpenProcess, QueryFullProcessImageNameW, PROCESS_NAME_WIN32, PROCESS_QUERY_LIMITED_INFORMATION};
    unsafe {
        let snap = CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0).ok()?;
        let mut e = PROCESSENTRY32W { dwSize: std::mem::size_of::<PROCESSENTRY32W>() as u32, ..Default::default() };
        let mut ok = Process32FirstW(snap, &mut e).is_ok();
        let mut out = None;
        while ok {
            let n = e.szExeFile.iter().position(|&c| c == 0).unwrap_or(e.szExeFile.len());
            let name = String::from_utf16_lossy(&e.szExeFile[..n]).to_lowercase();
            if name == "wallpaper64.exe" || name == "wallpaper32.exe" {
                if let Ok(h) = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, false, e.th32ProcessID) {
                    let mut buf = [0u16; 1024];
                    let mut len = buf.len() as u32;
                    if QueryFullProcessImageNameW(h, PROCESS_NAME_WIN32, PWSTR(buf.as_mut_ptr()), &mut len).is_ok() {
                        out = PathBuf::from(String::from_utf16_lossy(&buf[..len as usize])).parent().map(Path::to_path_buf);
                    }
                    let _ = CloseHandle(h);
                }
                break;
            }
            ok = Process32NextW(snap, &mut e).is_ok();
        }
        let _ = CloseHandle(snap);
        out
    }
}
#[cfg(not(windows))]
fn install_dir() -> Option<PathBuf> {
    None
}

/// The picture under the glass for screen `monitor` (0 = the first), or none when Wallpaper Engine is not running
/// or its wallpaper can't be found. The file is allowed for the page to load, nothing else.
#[tauri::command]
pub fn we_backdrop(app: AppHandle, monitor: usize) -> Option<Backdrop> {
    let dir = install_dir()?;
    let config: Value = serde_json::from_str(&std::fs::read_to_string(dir.join("config.json")).ok()?).ok()?;
    let b = picture_for(Path::new(&chosen(&config, monitor)?))?;
    let _ = app.asset_protocol_scope().allow_file(&b.path);
    Some(b)
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn finds_the_chosen_wallpaper() {
        let c = json!({"Hassa": {"general": {"wallpaperconfig": {"selectedwallpapers": {"Monitor0": {"file": "D:/w/1/scene.pkg"}, "Monitor1": {"file": "D:/w/2/a.mp4"}}}}}, "other": 3});
        assert_eq!(chosen(&c, 0).as_deref(), Some("D:/w/1/scene.pkg"));
        assert_eq!(chosen(&c, 1).as_deref(), Some("D:/w/2/a.mp4"));
        assert_eq!(chosen(&c, 5).as_deref(), Some("D:/w/1/scene.pkg")); // a screen it has no entry for: the first
        assert_eq!(chosen(&json!({}), 0), None);
    }

    #[test]
    fn scene_uses_its_preview() {
        let d = std::env::temp_dir().join(format!("ds-we-{}", std::process::id()));
        let _ = std::fs::create_dir_all(&d);
        std::fs::write(d.join("project.json"), r#"{"preview":"preview.gif","type":"scene"}"#).unwrap();
        std::fs::write(d.join("preview.gif"), b"GIF89a").unwrap();
        let b = picture_for(&d.join("scene.pkg")).unwrap();
        assert!(b.path.ends_with("preview.gif") && !b.video);
        let _ = std::fs::remove_dir_all(&d);
    }
}

/// A video wallpaper from the user's Wallpaper Engine library, to play in Desktop Studio itself. Its files are only
/// read: the app plays the video from where it is.
#[derive(Serialize, Clone, Debug, PartialEq)]
pub struct WeVideo {
    pub path: String,
    pub title: String,
    pub preview: Option<String>,
}

const PLAYABLE: &[&str] = &["mp4", "webm", "m4v"];

/// The Steam library folders listed in libraryfolders.vdf ("path" lines).
pub fn library_paths(vdf: &str) -> Vec<PathBuf> {
    vdf.lines()
        .filter_map(|l| {
            let mut parts = l.split('"').filter(|s| !s.trim().is_empty());
            (parts.next()? == "path").then(|| parts.next().map(|p| PathBuf::from(p.replace("\\\\", "\\"))))?
        })
        .collect()
}

/// Video wallpapers in one folder of wallpapers (each in its own folder with a project.json).
pub fn videos_in(root: &Path) -> Vec<WeVideo> {
    let Ok(rd) = std::fs::read_dir(root) else { return vec![] };
    let mut out: Vec<WeVideo> = rd
        .flatten()
        .filter_map(|e| {
            let dir = e.path();
            let p: Value = serde_json::from_str(&std::fs::read_to_string(dir.join("project.json")).ok()?).ok()?;
            if !p.get("type")?.as_str()?.eq_ignore_ascii_case("video") {
                return None;
            }
            let file = dir.join(p.get("file")?.as_str()?);
            let ext = file.extension()?.to_string_lossy().to_lowercase();
            if !PLAYABLE.contains(&ext.as_str()) || !file.is_file() {
                return None;
            }
            let preview = p.get("preview").and_then(Value::as_str).map(|s| dir.join(s)).filter(|f| f.is_file());
            let title = p
                .get("title")
                .and_then(Value::as_str)
                .map(str::trim)
                .filter(|s| !s.is_empty())
                .map(str::to_string)
                .unwrap_or_else(|| file.file_stem().map(|s| s.to_string_lossy().into()).unwrap_or_default());
            Some(WeVideo { path: file.to_string_lossy().into(), title, preview: preview.map(|f| f.to_string_lossy().into()) })
        })
        .collect();
    out.sort_by(|a, b| a.title.to_lowercase().cmp(&b.title.to_lowercase()));
    out
}

#[cfg(windows)]
fn steam_dir() -> Option<PathBuf> {
    use windows::core::w;
    use windows::Win32::System::Registry::{RegGetValueW, HKEY_CURRENT_USER, RRF_RT_REG_SZ};
    let mut buf = [0u16; 1024];
    let mut len = (buf.len() * 2) as u32;
    unsafe {
        RegGetValueW(HKEY_CURRENT_USER, w!(r"Software\Valve\Steam"), w!("SteamPath"), RRF_RT_REG_SZ, None, Some(buf.as_mut_ptr().cast()), Some(&mut len))
    }
    .ok()
    .ok()?;
    let n = buf.iter().position(|&c| c == 0).unwrap_or(0);
    Some(PathBuf::from(String::from_utf16_lossy(&buf[..n])))
}
#[cfg(not(windows))]
fn steam_dir() -> Option<PathBuf> {
    None
}

/// Every folder Wallpaper Engine keeps wallpapers in: the Workshop ones in each Steam library, and the user's own.
fn wallpaper_folders() -> Vec<PathBuf> {
    let mut libs: Vec<PathBuf> = Vec::new();
    if let Some(dir) = install_dir() {
        // <library>\steamapps\common\wallpaper_engine
        if let Some(lib) = dir.parent().and_then(Path::parent).and_then(Path::parent) {
            libs.push(lib.to_path_buf());
        }
    }
    if let Some(steam) = steam_dir() {
        libs.push(steam.clone());
        if let Ok(t) = std::fs::read_to_string(steam.join("steamapps").join("libraryfolders.vdf")) {
            libs.extend(library_paths(&t));
        }
    }
    let mut out: Vec<PathBuf> = Vec::new();
    for lib in libs {
        for f in [lib.join("steamapps/workshop/content/431960"), lib.join("steamapps/common/wallpaper_engine/projects/myprojects")] {
            let same = |p: &Path| p.to_string_lossy().to_lowercase().replace(std::path::MAIN_SEPARATOR, "/");
            let key = same(&f);
            if f.is_dir() && !out.iter().any(|o| same(o) == key) {
                out.push(f);
            }
        }
    }
    out
}

/// The user's Wallpaper Engine video wallpapers; the pages may load them (and their previews), nothing else.
pub fn videos(app: &AppHandle) -> Vec<WeVideo> {
    let list: Vec<WeVideo> = wallpaper_folders().iter().flat_map(|f| videos_in(f)).collect();
    let scope = app.asset_protocol_scope();
    for v in &list {
        let _ = scope.allow_file(&v.path);
        if let Some(p) = &v.preview {
            let _ = scope.allow_file(p);
        }
    }
    list
}

#[tauri::command]
pub async fn we_videos(app: AppHandle) -> Vec<WeVideo> {
    tauri::async_runtime::spawn_blocking(move || videos(&app)).await.unwrap_or_default()
}

#[cfg(test)]
mod library_tests {
    use super::*;

    #[test]
    fn reads_steam_library_list() {
        let vdf = r#""libraryfolders"
{
	"0"
	{
		"path"		"C:\\Program Files (x86)\\Steam"
		"label"		""
	}
	"1"
	{
		"path"		"D:\\SteamLibrary"
	}
}"#;
        assert_eq!(library_paths(vdf), [PathBuf::from(r"C:\Program Files (x86)\Steam"), PathBuf::from(r"D:\SteamLibrary")]);
    }

    #[test]
    fn finds_only_playable_videos() {
        let root = std::env::temp_dir().join(format!("ds-we-lib-{}", std::process::id()));
        let mk = |id: &str, project: &str, file: Option<&str>| {
            let d = root.join(id);
            std::fs::create_dir_all(&d).unwrap();
            std::fs::write(d.join("project.json"), project).unwrap();
            if let Some(f) = file {
                std::fs::write(d.join(f), b"x").unwrap();
            }
        };
        mk("1", r#"{"type":"Video","file":"rain.mp4","title":"Rain","preview":"preview.jpg"}"#, Some("rain.mp4"));
        mk("2", r#"{"type":"scene","file":"scene.json","title":"Hole"}"#, Some("scene.json"));
        mk("3", r#"{"type":"video","file":"x.mkv","title":"Mkv"}"#, Some("x.mkv"));
        mk("4", r#"{"type":"video","file":"gone.mp4","title":"Gone"}"#, None);
        let l = videos_in(&root);
        let _ = std::fs::remove_dir_all(&root);
        assert_eq!(l.len(), 1);
        assert_eq!(l[0].title, "Rain");
        assert!(l[0].preview.is_none()); // the preview file isn't there
    }
}
