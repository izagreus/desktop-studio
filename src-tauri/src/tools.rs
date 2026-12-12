//! Small things the app asks Windows to do: open a file or folder, open the feedback page, save a look file.
//! Opening only starts what the user picked; nothing here changes or moves a file.
use std::path::{Path, PathBuf};
use tauri::{AppHandle, Manager};

#[cfg(windows)]
fn shell_open(target: &str) -> Result<(), String> {
    use windows::core::{w, HSTRING};
    use windows::Win32::UI::{Shell::ShellExecuteW, WindowsAndMessaging::SW_SHOWNORMAL};
    let r = unsafe { ShellExecuteW(None, w!("open"), &HSTRING::from(target), None, None, SW_SHOWNORMAL) };
    if r.0 as isize <= 32 {
        return Err(format!("Windows could not open it ({})", r.0 as isize));
    }
    Ok(())
}
#[cfg(not(windows))]
fn shell_open(_: &str) -> Result<(), String> {
    Err("Windows only".into())
}

/// Opens a shell item by its address (e.g. `shell:AppsFolder\<app id>`), like a double-click on it.
#[cfg(windows)]
fn open_shell_item(target: &str) -> Result<(), String> {
    use windows::core::HSTRING;
    use windows::Win32::System::Com::{CoInitializeEx, CoTaskMemFree, CoUninitialize, COINIT_APARTMENTTHREADED};
    use windows::Win32::UI::Shell::{SHParseDisplayName, ShellExecuteExW, SEE_MASK_INVOKEIDLIST, SHELLEXECUTEINFOW};
    use windows::Win32::UI::WindowsAndMessaging::SW_SHOWNORMAL;
    unsafe {
        let com = CoInitializeEx(None, COINIT_APARTMENTTHREADED).is_ok();
        let mut pidl = std::ptr::null_mut();
        let out = SHParseDisplayName(&HSTRING::from(target), None, &mut pidl, 0, None).map_err(|e| e.message().to_string()).and_then(|_| {
            let mut info = SHELLEXECUTEINFOW {
                cbSize: std::mem::size_of::<SHELLEXECUTEINFOW>() as u32,
                fMask: SEE_MASK_INVOKEIDLIST,
                lpIDList: pidl as *mut _,
                nShow: SW_SHOWNORMAL.0,
                ..Default::default()
            };
            ShellExecuteExW(&mut info).map_err(|e| format!("Windows could not open it ({})", e.message()))
        });
        if !pidl.is_null() {
            CoTaskMemFree(Some(pidl as *const _));
        }
        if com {
            CoUninitialize();
        }
        out
    }
}
#[cfg(not(windows))]
fn open_shell_item(_: &str) -> Result<(), String> {
    Err("Windows only".into())
}

/// Opens a file, folder or shortcut the way a double-click in Explorer would. Also takes shell paths such as
/// `::{20D04FE0-...}` (This PC) that desktop items have.
#[tauri::command]
pub async fn open_item(path: String) -> Result<(), String> {
    let p = path.trim().to_string();
    if p.is_empty() {
        return Err("Nothing to open".into());
    }
    if !p.starts_with("::") && !p.starts_with("shell:") && !Path::new(&p).exists() {
        return Err("It is not there any more".into());
    }
    // This PC, Recycle Bin and the like: Explorer opens their shell: address.
    if p.starts_with("::") {
        return std::process::Command::new("explorer.exe").arg(format!("shell:{p}")).spawn().map(|_| ()).map_err(|e| e.to_string());
    }
    // Start menu apps (shell:AppsFolder\...): started from the shell item itself, as the Start menu does.
    if p.starts_with("shell:") {
        return tauri::async_runtime::spawn_blocking(move || open_shell_item(&p)).await.map_err(|e| e.to_string())?;
    }
    tauri::async_runtime::spawn_blocking(move || shell_open(&p)).await.map_err(|e| e.to_string())?
}

/// The feedback page (a new GitHub issue with the app and Windows version filled in; nothing personal).
#[tauri::command]
pub fn open_feedback(app: AppHandle, kind: String) -> Result<(), String> {
    let version = app.package_info().version.to_string();
    let label = if kind == "bug" { "bug" } else { "idea" };
    let os = windows_version();
    let body = format!("**What happened / what would you like?**%0A%0A%0A---%0ADesktop Studio {version} · {os}");
    let url = format!("https://github.com/izagreus/desktop-studio/issues/new?labels={label}&body={}", body.replace(' ', "%20").replace('·', "%C2%B7"));
    shell_open(&url)
}

fn windows_version() -> String {
    #[cfg(windows)]
    {
        use windows::Win32::System::Registry::{RegGetValueW, HKEY_LOCAL_MACHINE, RRF_RT_REG_SZ};
        use windows::core::w;
        let mut buf = [0u16; 64];
        let mut len = (buf.len() * 2) as u32;
        let ok = unsafe {
            RegGetValueW(HKEY_LOCAL_MACHINE, w!(r"SOFTWARE\Microsoft\Windows NT\CurrentVersion"), w!("CurrentBuildNumber"), RRF_RT_REG_SZ, None, Some(buf.as_mut_ptr() as *mut _), Some(&mut len))
        };
        if ok.is_ok() {
            let n = buf.iter().position(|&c| c == 0).unwrap_or(0);
            return format!("Windows build {}", String::from_utf16_lossy(&buf[..n]));
        }
    }
    "Windows".into()
}

/// Saves a look file into Documents\Desktop Studio (a new file each time, never over another) and shows it in
/// Explorer. Returns its path.
#[tauri::command]
pub fn save_look(app: AppHandle, text: String) -> Result<String, String> {
    if text.len() > 2_000_000 || serde_json::from_str::<serde_json::Value>(&text).is_err() {
        return Err("Not a look".into());
    }
    let dir = app.path().document_dir().map_err(|e| e.to_string())?.join("Desktop Studio");
    std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    let path = free_name(&dir, &format!("Look {}", stamp()));
    std::fs::write(&path, text).map_err(|e| e.to_string())?;
    #[cfg(windows)]
    let _ = std::process::Command::new("explorer.exe").arg(format!("/select,{}", path.display())).spawn();
    Ok(path.display().to_string())
}

/// A problem report from Settings: what the app saw, plus the app and Windows version and the desktop's window
/// tree. Saved next to the look files and shown in Explorer, so the user decides whether to send it.
#[tauri::command]
pub fn save_report(app: AppHandle, text: String) -> Result<String, String> {
    if text.len() > 8_000_000 {
        return Err("Report too big".into());
    }
    let mut v: serde_json::Value = serde_json::from_str(&text).map_err(|e| e.to_string())?;
    if let Some(o) = v.as_object_mut() {
        o.insert("app".into(), app.package_info().version.to_string().into());
        o.insert("windows".into(), windows_version().into());
        o.insert("desktopTree".into(), crate::desktop_layer::desktop_tree().into());
    }
    let dir = app.path().document_dir().map_err(|e| e.to_string())?.join("Desktop Studio");
    std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    let path = free_name(&dir, &format!("Problem report {}", stamp()));
    std::fs::write(&path, serde_json::to_string_pretty(&v).map_err(|e| e.to_string())?).map_err(|e| e.to_string())?;
    #[cfg(windows)]
    let _ = std::process::Command::new("explorer.exe").arg(format!("/select,{}", path.display())).spawn();
    Ok(path.display().to_string())
}

/// `base.json`, or `base (2).json` and so on if that name is taken.
fn free_name(dir: &Path, base: &str) -> PathBuf {
    let first = dir.join(format!("{base}.json"));
    if !first.exists() {
        return first;
    }
    (2..).map(|n| dir.join(format!("{base} ({n}).json"))).find(|p| !p.exists()).unwrap()
}

fn stamp() -> String {
    let s = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_secs()).unwrap_or(0);
    let (days, rem) = (s / 86400, s % 86400);
    // Civil date from days since 1970 (UTC), so the name needs no time-zone library.
    let z = days as i64 + 719468;
    let era = z.div_euclid(146097);
    let doe = z - era * 146097;
    let yoe = (doe - doe / 1460 + doe / 36524 - doe / 146096) / 365;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let d = doy - (153 * mp + 2) / 5 + 1;
    let m = if mp < 10 { mp + 3 } else { mp - 9 };
    let y = yoe + era * 400 + i64::from(m <= 2);
    format!("{y:04}-{m:02}-{d:02} {:02}.{:02}", rem / 3600, rem % 3600 / 60)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn never_writes_over_an_old_look() {
        let d = std::env::temp_dir().join(format!("ds-look-{}", std::process::id()));
        std::fs::create_dir_all(&d).unwrap();
        assert_eq!(free_name(&d, "Look"), d.join("Look.json"));
        std::fs::write(d.join("Look.json"), "{}").unwrap();
        std::fs::write(d.join("Look (2).json"), "{}").unwrap();
        assert_eq!(free_name(&d, "Look"), d.join("Look (3).json"));
        std::fs::remove_dir_all(&d).unwrap();
    }

    #[test]
    fn stamp_is_a_date() {
        let s = stamp();
        assert_eq!(s.len(), 16, "{s}");
        assert!(s.starts_with("20"));
    }
}

#[derive(serde::Serialize)]
pub struct FolderEntry {
    pub name: String,
    pub path: String,
    pub dir: bool,
    /// Seconds since 1970, for "newest first".
    pub modified: u64,
}

#[derive(serde::Serialize)]
pub struct FolderList {
    pub name: String,
    pub path: String,
    pub entries: Vec<FolderEntry>,
    pub total: usize,
}

/// What is in a folder, newest first (read only; hidden and system files left out). An empty path means Downloads.
#[tauri::command]
pub async fn folder_list(app: AppHandle, path: String, limit: usize) -> Result<FolderList, String> {
    let dir = if path.trim().is_empty() { app.path().download_dir().map_err(|e| e.to_string())? } else { PathBuf::from(path.trim()) };
    tauri::async_runtime::spawn_blocking(move || list_dir(&dir, limit.clamp(1, 60))).await.map_err(|e| e.to_string())?
}

fn list_dir(dir: &Path, limit: usize) -> Result<FolderList, String> {
    let read = std::fs::read_dir(dir).map_err(|e| format!("{}: {e}", dir.display()))?;
    let mut all: Vec<FolderEntry> = read
        .filter_map(|e| e.ok())
        .filter(|e| !hidden(e))
        .map(|e| {
            let meta = e.metadata().ok();
            FolderEntry {
                name: e.file_name().to_string_lossy().into_owned(),
                path: e.path().display().to_string(),
                dir: meta.as_ref().is_some_and(|m| m.is_dir()),
                modified: meta.and_then(|m| m.modified().ok()).and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok()).map(|d| d.as_secs()).unwrap_or(0),
            }
        })
        .collect();
    let total = all.len();
    all.sort_by(|a, b| b.modified.cmp(&a.modified).then_with(|| a.name.cmp(&b.name)));
    all.truncate(limit);
    let name = dir.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_else(|| dir.display().to_string());
    Ok(FolderList { name, path: dir.display().to_string(), entries: all, total })
}

fn hidden(e: &std::fs::DirEntry) -> bool {
    let n = e.file_name();
    let n = n.to_string_lossy();
    if n.starts_with('.') || n.eq_ignore_ascii_case("desktop.ini") || n.eq_ignore_ascii_case("thumbs.db") {
        return true;
    }
    #[cfg(windows)]
    {
        use std::os::windows::fs::MetadataExt;
        const HIDDEN: u32 = 0x2;
        const SYSTEM: u32 = 0x4;
        if let Ok(m) = e.metadata() {
            return m.file_attributes() & (HIDDEN | SYSTEM) != 0;
        }
    }
    false
}

/// Windows' own folder window. None when cancelled.
#[tauri::command]
pub async fn pick_folder(app: AppHandle) -> Result<Option<String>, String> {
    let owner = app.get_webview_window("main").and_then(|w| w.hwnd().ok()).map(|h| h.0 as isize).unwrap_or(0);
    // On a thread of its own: the shared worker threads may already be set up for COM in the other mode (sound code),
    // and Windows then refused the dialog ("Cannot change thread mode", 0x80010106), so "Choose folder…" did nothing.
    tauri::async_runtime::spawn_blocking(move || std::thread::spawn(move || pick_folder_now(owner)).join().map_err(|_| "the folder window failed".to_string())?)
        .await
        .map_err(|e| e.to_string())?
}

#[cfg(windows)]
fn pick_folder_now(owner: isize) -> Result<Option<String>, String> {
    use windows::Win32::Foundation::HWND;
    use windows::Win32::System::Com::{CoCreateInstance, CoInitializeEx, CoTaskMemFree, CoUninitialize, CLSCTX_ALL, COINIT_APARTMENTTHREADED};
    use windows::Win32::UI::Shell::{FileOpenDialog, IFileOpenDialog, FOS_FORCEFILESYSTEM, FOS_PICKFOLDERS, SIGDN_FILESYSPATH};
    unsafe {
        CoInitializeEx(None, COINIT_APARTMENTTHREADED).ok().map_err(|e| e.to_string())?;
        let run = || -> windows::core::Result<Option<String>> {
            let d: IFileOpenDialog = CoCreateInstance(&FileOpenDialog, None, CLSCTX_ALL)?;
            d.SetOptions(d.GetOptions()? | FOS_FORCEFILESYSTEM | FOS_PICKFOLDERS)?;
            if d.Show(Some(HWND(owner as *mut _))).is_err() {
                return Ok(None);
            }
            let p = d.GetResult()?.GetDisplayName(SIGDN_FILESYSPATH)?;
            let s = p.to_string().unwrap_or_default();
            CoTaskMemFree(Some(p.0 as *const _));
            Ok(Some(s))
        };
        let r = run().map_err(|e| e.to_string());
        CoUninitialize();
        r
    }
}
#[cfg(not(windows))]
fn pick_folder_now(_: isize) -> Result<Option<String>, String> {
    Err("Windows only".into())
}

/// Drags a file out of a folder widget, like dragging it from Explorer: drop it on a folder, an app or a chat.
/// Called while the mouse button is still down; Windows then runs the drag (and draws its picture) until it is let go.
/// Runs on the main thread, which is set up for drag and drop; Windows keeps the app's windows working meanwhile.
#[tauri::command]
pub async fn drag_file(app: AppHandle, window: tauri::Window, path: String) -> Result<(), String> {
    let p = path.trim().to_string();
    if !Path::new(&p).exists() {
        return Err("It is not there any more".into());
    }
    let hwnd = window.hwnd().map_err(|e| e.to_string())?.0 as isize;
    let (tx, rx) = std::sync::mpsc::channel();
    app.run_on_main_thread(move || {
        let _ = tx.send(drag_now(hwnd, &p));
    })
    .map_err(|e| e.to_string())?;
    tauri::async_runtime::spawn_blocking(move || rx.recv().map_err(|e| e.to_string())?).await.map_err(|e| e.to_string())?
}

#[cfg(windows)]
fn drag_now(hwnd: isize, path: &str) -> Result<(), String> {
    use windows::core::HSTRING;
    use windows::Win32::Foundation::HWND;
    use windows::Win32::System::Com::IDataObject;
    use windows::Win32::System::Ole::{DROPEFFECT_COPY, DROPEFFECT_LINK};
    use windows::Win32::UI::Shell::{BHID_DataObject, IShellItem, SHCreateItemFromParsingName, SHDoDragDrop};
    unsafe {
        let item: IShellItem = SHCreateItemFromParsingName(&HSTRING::from(path), None).map_err(|e| e.to_string())?;
        let data: IDataObject = item.BindToHandler(None, &BHID_DataObject).map_err(|e| e.to_string())?;
        // Copy (or a shortcut with Alt), never move: the file stays where it is.

        SHDoDragDrop(Some(HWND(hwnd as *mut _)), &data, None, DROPEFFECT_COPY | DROPEFFECT_LINK).map_err(|e| e.to_string())?;
        Ok(())
    }
}
#[cfg(not(windows))]
fn drag_now(_: isize, _: &str) -> Result<(), String> {
    Err("Windows only".into())
}

#[cfg(test)]
mod folder_tests {
    use super::list_dir;

    #[test]
    fn lists_newest_first_without_hidden_files() {
        let d = std::env::temp_dir().join(format!("ds-folder-{}", std::process::id()));
        std::fs::create_dir_all(d.join("sub")).unwrap();
        std::fs::write(d.join("old.txt"), "x").unwrap();
        std::thread::sleep(std::time::Duration::from_millis(1100));
        std::fs::write(d.join("new.txt"), "x").unwrap();
        std::fs::write(d.join(".secret"), "x").unwrap();
        std::fs::write(d.join("desktop.ini"), "x").unwrap();
        let l = list_dir(&d, 2).unwrap();
        assert_eq!(l.total, 3);
        assert_eq!(l.entries.len(), 2);
        assert_eq!(l.entries[0].name, "new.txt");
        assert!(!l.entries.iter().any(|e| e.name.starts_with('.') || e.name == "desktop.ini"));
        std::fs::remove_dir_all(&d).unwrap();
    }
}
