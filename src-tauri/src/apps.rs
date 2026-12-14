//! The apps in the Start menu (classic and Store apps), for quick search. Read only: it lists what Windows'
//! "All apps" folder holds and never changes anything. Opening one goes through `shell:AppsFolder\...`.
use serde::Serialize;
use std::sync::Mutex;
use std::time::{Duration, Instant};

#[derive(Serialize, Clone, Debug, PartialEq)]
pub struct App {
    pub name: String,
    /// What to hand Windows to start it (also its icon): `shell:AppsFolder\<id>`.
    pub path: String,
}

static CACHE: Mutex<Option<(Instant, Vec<App>)>> = Mutex::new(None);
const FRESH: Duration = Duration::from_secs(120);

/// Uninstallers, read-me files and help links are not what people search for.
pub fn wanted(name: &str) -> bool {
    let n = name.to_lowercase();
    !name.trim().is_empty() && !["uninstall", "readme", "read me", "release notes"].iter().any(|w| n.contains(w))
}

/// Same name twice (the same app under two folders): keep the first. Sorted by name.
pub fn tidy(mut list: Vec<App>) -> Vec<App> {
    let mut seen = std::collections::HashSet::new();
    list.retain(|a| wanted(&a.name) && seen.insert(a.name.to_lowercase()));
    list.sort_by(|a, b| a.name.to_lowercase().cmp(&b.name.to_lowercase()));
    list
}

#[tauri::command]
pub async fn start_apps() -> Result<Vec<App>, String> {
    if let Some((at, l)) = CACHE.lock().unwrap().as_ref() {
        if at.elapsed() < FRESH {
            return Ok(l.clone());
        }
    }
    let list = tauri::async_runtime::spawn_blocking(read).await.map_err(|e| e.to_string())??;
    let list = tidy(list);
    *CACHE.lock().unwrap() = Some((Instant::now(), list.clone()));
    Ok(list)
}

#[cfg(windows)]
fn read() -> Result<Vec<App>, String> {
    use windows::core::PWSTR;
    use windows::Win32::System::Com::{CoInitializeEx, CoTaskMemFree, CoUninitialize, COINIT_APARTMENTTHREADED};
    use windows::Win32::UI::Shell::{
        BHID_EnumItems, FOLDERID_AppsFolder, IEnumShellItems, IShellItem, SHGetKnownFolderItem, KF_FLAG_DEFAULT, SIGDN_NORMALDISPLAY,
        SIGDN_PARENTRELATIVEPARSING,
    };
    unsafe fn take(p: PWSTR) -> String {
        let s = p.to_string().unwrap_or_default();
        CoTaskMemFree(Some(p.0 as *const _));
        s
    }
    unsafe {
        let com = CoInitializeEx(None, COINIT_APARTMENTTHREADED).is_ok();
        let out = (|| -> Result<Vec<App>, String> {
            let folder: IShellItem = SHGetKnownFolderItem(&FOLDERID_AppsFolder, KF_FLAG_DEFAULT, None).map_err(|e| e.to_string())?;
            let items: IEnumShellItems = folder.BindToHandler(None, &BHID_EnumItems).map_err(|e| e.to_string())?;
            let mut list = Vec::new();
            loop {
                let mut got = [None];
                let mut n = 0u32;
                if items.Next(&mut got, Some(&mut n)).is_err() || n == 0 {
                    break;
                }
                let Some(it) = got[0].take() else { break };
                let name = it.GetDisplayName(SIGDN_NORMALDISPLAY).map(|p| take(p)).unwrap_or_default();
                let id = it.GetDisplayName(SIGDN_PARENTRELATIVEPARSING).map(|p| take(p)).unwrap_or_default();
                if !id.is_empty() && list.len() < 2000 {
                    list.push(App { name, path: format!("shell:AppsFolder\\{id}") });
                }
            }
            Ok(list)
        })();
        if com {
            CoUninitialize();
        }
        out
    }
}

#[cfg(not(windows))]
fn read() -> Result<Vec<App>, String> {
    Ok(Vec::new())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn leaves_out_uninstallers_and_doubles() {
        let a = |n: &str| App { name: n.into(), path: format!("shell:AppsFolder\\{n}") };
        let out = tidy(vec![a("Zoom"), a("Uninstall Zoom"), a("zoom"), a("Calculator"), a(" "), a("README")]);
        assert_eq!(out.iter().map(|x| x.name.as_str()).collect::<Vec<_>>(), ["Calculator", "Zoom"]);
    }

    #[test]
    #[cfg(windows)]
    #[ignore] // reads this PC's Start menu
    fn reads_the_start_menu() {
        let l = tidy(read().unwrap());
        assert!(l.len() > 5, "{}", l.len());
        assert!(l.iter().all(|a| a.path.starts_with("shell:AppsFolder\\")));
    }
}
