//! Repeated icons on the desktop. `dup_keys` gives each desktop file a key that two copies share: a shortcut is keyed by
//! what it opens (target and arguments), a web link by its address, any other file by its size and content. Keys are
//! cached by path, size and change time, so a rescan only reads files that are new or changed (shortcuts are a few
//! KB; a big file is read only at its start and end). Folders and the desktop's own items (This PC, Recycle Bin) get no
//! key. `recycle_copies` moves copies to the Recycle Bin, only on the user's click, and only files on the desktop that
//! still have another file with the same key left after it.

use std::collections::HashMap;
use std::hash::{Hash, Hasher};
use std::io::{Read, Seek, SeekFrom};
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use std::time::SystemTime;

/// Files up to this size are read whole; bigger ones by their first and last MiB (plus the size).
const WHOLE: u64 = 64 << 20;
const PART: u64 = 1 << 20;

static CACHE: Mutex<Option<HashMap<String, (u64, SystemTime, Option<String>)>>> = Mutex::new(None);

fn hash_bytes(h: &mut std::collections::hash_map::DefaultHasher, f: &mut std::fs::File, len: u64) -> std::io::Result<()> {
    let mut buf = vec![0u8; 256 * 1024];
    let mut read = |f: &mut std::fs::File, mut left: u64, h: &mut std::collections::hash_map::DefaultHasher| -> std::io::Result<()> {
        while left > 0 {
            let cap = buf.len() as u64;
            let n = f.read(&mut buf[..left.min(cap) as usize])?;
            if n == 0 {
                break;
            }
            buf[..n].hash(h);
            left -= n as u64;
        }
        Ok(())
    };
    if len <= WHOLE {
        read(f, len, h)
    } else {
        read(f, PART, h)?;
        f.seek(SeekFrom::End(-(PART as i64)))?;
        read(f, PART, h)
    }
}

fn content_key(path: &Path, len: u64) -> Option<String> {
    let mut f = std::fs::File::open(path).ok()?;
    let mut h = std::collections::hash_map::DefaultHasher::new();
    hash_bytes(&mut h, &mut f, len).ok()?;
    Some(format!("file:{len}:{:016x}", h.finish()))
}

fn url_key(path: &Path) -> Option<String> {
    let text = std::fs::read_to_string(path).ok()?;
    let url = text.lines().find_map(|l| l.trim().strip_prefix("URL=").map(|u| u.trim().to_lowercase()))?;
    (!url.is_empty()).then(|| format!("url:{url}"))
}

#[cfg(windows)]
fn lnk_key(path: &Path) -> Option<String> {
    use windows::core::{Interface, HSTRING};
    use windows::Win32::System::Com::{CoCreateInstance, IPersistFile, CLSCTX_INPROC_SERVER, STGM_READ};
    use windows::Win32::UI::Shell::{IShellLinkW, ShellLink, SLGP_RAWPATH};
    unsafe {
        let link: IShellLinkW = CoCreateInstance(&ShellLink, None, CLSCTX_INPROC_SERVER).ok()?;
        link.cast::<IPersistFile>().ok()?.Load(&HSTRING::from(path.as_os_str()), STGM_READ).ok()?;
        let mut target = [0u16; 1024];
        let mut args = [0u16; 2048];
        link.GetPath(&mut target, std::ptr::null_mut(), SLGP_RAWPATH.0 as u32).ok()?;
        let _ = link.GetArguments(&mut args);
        let s = |b: &[u16]| String::from_utf16_lossy(&b[..b.iter().position(|&c| c == 0).unwrap_or(b.len())]);
        let (t, a) = (s(&target), s(&args));
        // A shortcut with no file path (Store apps, some installers): keyed by its bytes instead, which copies share.
        (!t.is_empty()).then(|| format!("lnk:{}|{}", t.to_lowercase(), a.trim()))
    }
}
#[cfg(not(windows))]
fn lnk_key(_: &Path) -> Option<String> {
    None
}

fn key_of(path: &Path, len: u64) -> Option<String> {
    match path.extension().and_then(|e| e.to_str()).map(|e| e.to_ascii_lowercase()).as_deref() {
        Some("lnk") => lnk_key(path).or_else(|| content_key(path, len)),
        Some("url") => url_key(path).or_else(|| content_key(path, len)),
        _ => content_key(path, len),
    }
}

fn keys_now(paths: &[String]) -> HashMap<String, String> {
    #[cfg(windows)]
    let com = unsafe { windows::Win32::System::Com::CoInitializeEx(None, windows::Win32::System::Com::COINIT_APARTMENTTHREADED).is_ok() };
    let mut out = HashMap::new();
    let mut cache = CACHE.lock().unwrap_or_else(|e| e.into_inner());
    let cache = cache.get_or_insert_with(HashMap::new);
    for p in paths {
        let Ok(meta) = std::fs::metadata(p) else { continue };
        if !meta.is_file() {
            continue;
        }
        let (len, when) = (meta.len(), meta.modified().unwrap_or(SystemTime::UNIX_EPOCH));
        let key = match cache.get(p) {
            Some((l, w, k)) if *l == len && *w == when => k.clone(),
            _ => {
                let k = key_of(Path::new(p), len);
                cache.insert(p.clone(), (len, when, k.clone()));
                k
            }
        };
        if let Some(k) = key {
            out.insert(p.clone(), k);
        }
    }
    #[cfg(windows)]
    if com {
        unsafe { windows::Win32::System::Com::CoUninitialize() }
    }
    out
}

/// Key of each desktop file (path -> key). Files with no key (folders, missing, unreadable) are left out.
#[tauri::command]
pub async fn dup_keys(paths: Vec<String>) -> HashMap<String, String> {
    tauri::async_runtime::spawn_blocking(move || keys_now(&paths)).await.unwrap_or_default()
}

#[cfg(windows)]
fn desktops() -> Vec<PathBuf> {
    use windows::Win32::System::Com::CoTaskMemFree;
    use windows::Win32::UI::Shell::{FOLDERID_Desktop, FOLDERID_PublicDesktop, SHGetKnownFolderPath, KF_FLAG_DEFAULT};
    [FOLDERID_Desktop, FOLDERID_PublicDesktop]
        .iter()
        .filter_map(|id| unsafe {
            let p = SHGetKnownFolderPath(id, KF_FLAG_DEFAULT, None).ok()?;
            let s = p.to_string().ok();
            CoTaskMemFree(Some(p.0 as *const _));
            s.map(PathBuf::from)
        })
        .collect()
}

/// Copies that may go: on a desktop folder (not in a sub-folder), a file, and with another file of the same key that
/// stays. Anything else in the list is dropped.
fn allowed(asked: &[String]) -> Vec<String> {
    #[cfg(windows)]
    let roots = desktops();
    #[cfg(not(windows))]
    let roots: Vec<PathBuf> = vec![];
    let same = |a: &Path, b: &Path| a.to_string_lossy().eq_ignore_ascii_case(&b.to_string_lossy());
    let on_desktop = |p: &Path| p.parent().is_some_and(|d| roots.iter().any(|r| same(d, r)));
    let all: Vec<String> = roots
        .iter()
        .flat_map(|r| std::fs::read_dir(r).into_iter().flatten().flatten())
        .map(|e| e.path())
        .filter(|p| p.is_file())
        .map(|p| p.to_string_lossy().into_owned())
        .collect();
    let keys = keys_now(&all);
    let lower = |s: &str| s.to_lowercase();
    let asked_set: std::collections::HashSet<String> = asked.iter().map(|s| lower(s)).collect();
    asked
        .iter()
        .filter(|p| {
            let path = Path::new(p);
            let Some(k) = keys.iter().find(|(q, _)| lower(q) == lower(p)).map(|(_, k)| k) else { return false };
            on_desktop(path) && keys.iter().any(|(q, k2)| k2 == k && !asked_set.contains(&lower(q)))
        })
        .cloned()
        .collect()
}

#[cfg(windows)]
fn recycle(paths: &[String]) -> Result<usize, String> {
    use windows::core::HSTRING;
    use windows::Win32::System::Com::{CoCreateInstance, CoInitializeEx, CoUninitialize, CLSCTX_ALL, COINIT_APARTMENTTHREADED};
    use windows::Win32::UI::Shell::{
        FileOperation, IFileOperation, IShellItem, SHCreateItemFromParsingName, FOFX_RECYCLEONDELETE, FOF_ALLOWUNDO, FOF_NOCONFIRMATION, FOF_NOERRORUI,
        FOF_SILENT, FOF_WANTNUKEWARNING,
    };
    unsafe {
        let com = CoInitializeEx(None, COINIT_APARTMENTTHREADED).is_ok();
        let run = || -> Result<usize, String> {
            let op: IFileOperation = CoCreateInstance(&FileOperation, None, CLSCTX_ALL).map_err(|e| e.to_string())?;
            // Recycle Bin only: a file too big for it asks first (FOF_WANTNUKEWARNING) instead of being deleted for good.
            let flags = FOF_ALLOWUNDO.0 as u32
                | FOF_NOCONFIRMATION.0 as u32
                | FOF_SILENT.0 as u32
                | FOF_NOERRORUI.0 as u32
                | FOF_WANTNUKEWARNING.0 as u32
                | FOFX_RECYCLEONDELETE.0;
            op.SetOperationFlags(windows::Win32::UI::Shell::FILEOPERATION_FLAGS(flags)).map_err(|e| e.to_string())?;
            let mut n = 0;
            for p in paths {
                if let Ok(item) = SHCreateItemFromParsingName::<_, _, IShellItem>(&HSTRING::from(p.as_str()), None) {
                    if op.DeleteItem(&item, None).is_ok() {
                        n += 1;
                    }
                }
            }
            if n > 0 {
                op.PerformOperations().map_err(|e| e.to_string())?;
            }
            Ok(n)
        };
        let r = run();
        if com {
            CoUninitialize();
        }
        r
    }
}

/// Moves copies to the Recycle Bin (the user can put them back from there). Returns how many went.
#[tauri::command]
pub async fn recycle_copies(paths: Vec<String>) -> Result<usize, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let ok = allowed(&paths);
        if ok.is_empty() {
            return Ok(0);
        }
        #[cfg(windows)]
        {
            recycle(&ok)
        }
        #[cfg(not(windows))]
        {
            Ok(0)
        }
    })
    .await
    .map_err(|e| e.to_string())?
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn same_content_same_key() {
        let dir = std::env::temp_dir().join(format!("ds-dupes-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let (a, b, c) = (dir.join("a.txt"), dir.join("a - Copy.txt"), dir.join("c.txt"));
        std::fs::write(&a, b"hello").unwrap();
        std::fs::write(&b, b"hello").unwrap();
        std::fs::write(&c, b"other").unwrap();
        let s = |p: &PathBuf| p.to_string_lossy().into_owned();
        let k = keys_now(&[s(&a), s(&b), s(&c), s(&dir)]);
        assert_eq!(k[&s(&a)], k[&s(&b)]);
        assert_ne!(k[&s(&a)], k[&s(&c)]);
        assert!(!k.contains_key(&s(&dir)), "folders get no key");
        std::fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn web_links_keyed_by_address() {
        let dir = std::env::temp_dir().join(format!("ds-dupes-url-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let (a, b) = (dir.join("a.url"), dir.join("b.url"));
        std::fs::write(&a, "[InternetShortcut]\r\nURL=https://Example.com/\r\n").unwrap();
        std::fs::write(&b, "[InternetShortcut]\r\nIconIndex=0\r\nURL=https://example.com/\r\n").unwrap();
        let s = |p: &PathBuf| p.to_string_lossy().into_owned();
        let k = keys_now(&[s(&a), s(&b)]);
        assert_eq!(k[&s(&a)], "url:https://example.com/");
        assert_eq!(k[&s(&a)], k[&s(&b)]);
        std::fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn nothing_outside_the_desktop_is_recycled() {
        let dir = std::env::temp_dir().join(format!("ds-dupes-rc-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let (a, b) = (dir.join("x.txt"), dir.join("x - Copy.txt"));
        std::fs::write(&a, b"same").unwrap();
        std::fs::write(&b, b"same").unwrap();
        assert!(allowed(&[b.to_string_lossy().into_owned()]).is_empty());
        std::fs::remove_dir_all(&dir).unwrap();
    }
}
