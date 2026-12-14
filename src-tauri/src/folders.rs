//! The folder widget's listing: everything in one folder (hidden and system files left out), sorted the way the user
//! picked, like Explorer's "Sort by". Read only: nothing here changes, moves or opens a file.
//!
//! The widget asks again every few seconds. Each answer carries a stamp of what it saw; when the widget's last stamp
//! still matches, the names are not sent again, so a folder with thousands of files costs one directory read and no
//! copying while nothing changes.
use std::cmp::Ordering;
use std::hash::{Hash, Hasher};
use std::path::{Path, PathBuf};
use tauri::{AppHandle, Manager};

#[derive(serde::Deserialize, Clone, Copy, PartialEq, Eq, Hash, Debug)]
#[serde(rename_all = "lowercase")]
pub enum SortBy {
    Name,
    Modified,
    Created,
    Size,
    Type,
}

#[derive(serde::Deserialize, Clone, Copy, Debug)]
#[serde(rename_all = "camelCase")]
pub struct FolderSort {
    pub by: SortBy,
    /// Z to A, newest, largest first.
    #[serde(default)]
    pub desc: bool,
    #[serde(default)]
    pub folders_first: bool,
}

/// A widget that never picked an order shows the newest things first, as it always did.
impl Default for FolderSort {
    fn default() -> Self {
        FolderSort { by: SortBy::Modified, desc: true, folders_first: false }
    }
}

#[derive(serde::Serialize, Debug)]
pub struct FolderItem {
    pub name: String,
    pub dir: bool,
}

#[derive(serde::Serialize, Debug)]
pub struct FolderList {
    pub name: String,
    pub path: String,
    pub total: usize,
    /// Changes whenever a name, size or date in the folder (or the order asked for) changes.
    pub stamp: String,
    /// None when the caller's stamp still matches: it keeps what it has.
    pub entries: Option<Vec<FolderItem>>,
}

/// A folder with more than this is shown up to here (the count still says how many there are).
const MOST: usize = 100_000;

#[tauri::command]
pub async fn folder_list(app: AppHandle, path: String, sort: Option<FolderSort>, known: Option<String>) -> Result<FolderList, String> {
    let dir = if path.trim().is_empty() { app.path().download_dir().map_err(|e| e.to_string())? } else { PathBuf::from(path.trim()) };
    tauri::async_runtime::spawn_blocking(move || list_dir(&dir, sort.unwrap_or_default(), known.as_deref()))
        .await
        .map_err(|e| e.to_string())?
}

struct Seen {
    name: String,
    /// The name as Windows compares it (UTF-16, ends with 0).
    wide: Vec<u16>,
    ext: String,
    dir: bool,
    size: u64,
    modified: u64,
    created: u64,
}

pub fn list_dir(dir: &Path, sort: FolderSort, known: Option<&str>) -> Result<FolderList, String> {
    let read = std::fs::read_dir(dir).map_err(|e| format!("{}: {e}", dir.display()))?;
    let mut all: Vec<Seen> = read.filter_map(|e| e.ok()).filter_map(|e| seen(&e)).collect();
    all.sort_by(|a, b| order(a, b, sort));
    let total = all.len();
    all.truncate(MOST);

    let mut h = std::collections::hash_map::DefaultHasher::new();
    (sort.by, sort.desc, sort.folders_first).hash(&mut h);
    for s in &all {
        (&s.name, s.dir, s.size, s.modified, s.created).hash(&mut h);
    }
    let stamp = format!("{:016x}", h.finish());
    let entries = if known == Some(stamp.as_str()) { None } else { Some(all.into_iter().map(|s| FolderItem { name: s.name, dir: s.dir }).collect()) };
    let name = dir.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_else(|| dir.display().to_string());
    Ok(FolderList { name, path: dir.display().to_string(), total, stamp, entries })
}

/// One directory entry, or None for what Explorer hides (hidden and system files, dot files, desktop.ini, Thumbs.db).
/// On Windows the size, dates and flags come with the directory read itself: no extra call per file.
fn seen(e: &std::fs::DirEntry) -> Option<Seen> {
    let name = e.file_name().to_string_lossy().into_owned();
    if name.starts_with('.') || name.eq_ignore_ascii_case("desktop.ini") || name.eq_ignore_ascii_case("thumbs.db") {
        return None;
    }
    let meta = e.metadata().ok();
    #[cfg(windows)]
    let dir = {
        use std::os::windows::fs::MetadataExt;
        const DIRECTORY: u32 = 0x10;
        const HIDDEN: u32 = 0x2;
        const SYSTEM: u32 = 0x4;
        let attrs = meta.as_ref().map(|m| m.file_attributes()).unwrap_or(0);
        if attrs & (HIDDEN | SYSTEM) != 0 {
            return None;
        }
        // From the flags, so a folder link (junction) counts as a folder, as in Explorer.
        attrs & DIRECTORY != 0
    };
    #[cfg(not(windows))]
    let dir = meta.as_ref().is_some_and(|m| m.is_dir());
    let time = |t: std::io::Result<std::time::SystemTime>| {
        t.ok().and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok()).map(|d| d.as_nanos() as u64).unwrap_or(0)
    };
    let (size, modified, created) = match &meta {
        Some(m) => (if dir { 0 } else { m.len() }, time(m.modified()), time(m.created())),
        None => (0, 0, 0),
    };
    let ext = if dir { String::new() } else { name.rsplit_once('.').filter(|(stem, _)| !stem.is_empty()).map(|(_, x)| x.to_lowercase()).unwrap_or_default() };
    let wide = name.encode_utf16().chain(std::iter::once(0)).collect();
    Some(Seen { name, wide, ext, dir, size, modified, created })
}

fn order(a: &Seen, b: &Seen, s: FolderSort) -> Ordering {
    if s.folders_first && a.dir != b.dir {
        return if a.dir { Ordering::Less } else { Ordering::Greater };
    }
    let first = match s.by {
        SortBy::Name => names(a, b),
        SortBy::Modified => a.modified.cmp(&b.modified),
        SortBy::Created => a.created.cmp(&b.created),
        SortBy::Size => a.size.cmp(&b.size),
        SortBy::Type => a.ext.cmp(&b.ext),
    };
    let first = if s.desc { first.reverse() } else { first };
    // Equal by the chosen column: by name, A to Z (as Explorer does).
    first.then_with(|| names(a, b))
}

/// Names compared as Explorer does: "Folder 2" before "Folder 10", case ignored, the user's language rules.
#[cfg(windows)]
fn names(a: &Seen, b: &Seen) -> Ordering {
    use windows::core::PCWSTR;
    use windows::Win32::UI::Shell::StrCmpLogicalW;
    let r = unsafe { StrCmpLogicalW(PCWSTR(a.wide.as_ptr()), PCWSTR(b.wide.as_ptr())) };
    r.cmp(&0).then_with(|| a.name.cmp(&b.name))
}
#[cfg(not(windows))]
fn names(a: &Seen, b: &Seen) -> Ordering {
    natural(&a.name, &b.name).then_with(|| a.name.cmp(&b.name))
}

/// Digits compared as numbers, the rest without case. Used where Windows' own comparison is not there.
#[cfg_attr(windows, allow(dead_code))]
fn natural(a: &str, b: &str) -> Ordering {
    let (mut x, mut y) = (a.chars().peekable(), b.chars().peekable());
    loop {
        match (x.peek().copied(), y.peek().copied()) {
            (None, None) => return Ordering::Equal,
            (None, _) => return Ordering::Less,
            (_, None) => return Ordering::Greater,
            (Some(p), Some(q)) if p.is_ascii_digit() && q.is_ascii_digit() => {
                let run = |it: &mut std::iter::Peekable<std::str::Chars>| {
                    let mut s = String::new();
                    while let Some(c) = it.peek().copied().filter(|c| c.is_ascii_digit()) {
                        s.push(c);
                        it.next();
                    }
                    s
                };
                let (m, n) = (run(&mut x), run(&mut y));
                let (m, n) = (m.trim_start_matches('0'), n.trim_start_matches('0'));
                let c = m.len().cmp(&n.len()).then_with(|| m.cmp(n));
                if c != Ordering::Equal {
                    return c;
                }
            }
            (Some(p), Some(q)) => {
                let c = p.to_lowercase().cmp(q.to_lowercase());
                if c != Ordering::Equal {
                    return c;
                }
                x.next();
                y.next();
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn tmp(tag: &str) -> PathBuf {
        let d = std::env::temp_dir().join(format!("ds-folder-{tag}-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&d);
        std::fs::create_dir_all(&d).unwrap();
        d
    }
    fn names_of(l: &FolderList) -> Vec<&str> {
        l.entries.as_ref().unwrap().iter().map(|e| e.name.as_str()).collect()
    }
    fn by(by: SortBy, desc: bool, folders_first: bool) -> FolderSort {
        FolderSort { by, desc, folders_first }
    }

    #[test]
    fn lists_everything_newest_first_without_hidden_files() {
        let d = tmp("newest");
        std::fs::create_dir_all(d.join("sub")).unwrap();
        std::fs::write(d.join("old.txt"), "x").unwrap();
        std::thread::sleep(std::time::Duration::from_millis(50));
        std::fs::write(d.join("new.txt"), "x").unwrap();
        std::fs::write(d.join(".secret"), "x").unwrap();
        std::fs::write(d.join("desktop.ini"), "x").unwrap();
        let l = list_dir(&d, FolderSort::default(), None).unwrap();
        assert_eq!(l.total, 3);
        assert_eq!(names_of(&l)[..2], ["new.txt", "old.txt"]);
        assert!(l.entries.as_ref().unwrap().iter().any(|e| e.name == "sub" && e.dir));
        std::fs::remove_dir_all(&d).unwrap();
    }

    #[test]
    fn names_sort_naturally_both_ways_with_folders_first() {
        let d = tmp("names");
        for n in ["Folder 10", "Folder 2", "folder 1"] {
            std::fs::create_dir_all(d.join(n)).unwrap();
        }
        for n in ["b.txt", "A 10.txt", "A 9.txt"] {
            std::fs::write(d.join(n), "x").unwrap();
        }
        let l = list_dir(&d, by(SortBy::Name, false, false), None).unwrap();
        assert_eq!(names_of(&l), ["A 9.txt", "A 10.txt", "b.txt", "folder 1", "Folder 2", "Folder 10"]);
        let l = list_dir(&d, by(SortBy::Name, true, false), None).unwrap();
        assert_eq!(names_of(&l), ["Folder 10", "Folder 2", "folder 1", "b.txt", "A 10.txt", "A 9.txt"]);
        // Folders stay on top whichever way the names run.
        let l = list_dir(&d, by(SortBy::Name, true, true), None).unwrap();
        assert_eq!(names_of(&l), ["Folder 10", "Folder 2", "folder 1", "b.txt", "A 10.txt", "A 9.txt"]);
        let l = list_dir(&d, by(SortBy::Name, false, true), None).unwrap();
        assert_eq!(names_of(&l), ["folder 1", "Folder 2", "Folder 10", "A 9.txt", "A 10.txt", "b.txt"]);
        std::fs::remove_dir_all(&d).unwrap();
    }

    #[test]
    fn size_type_and_created() {
        let d = tmp("size");
        let pause = || std::thread::sleep(std::time::Duration::from_millis(20));
        std::fs::write(d.join("small.txt"), "x").unwrap();
        pause();
        std::fs::write(d.join("big.png"), vec![0u8; 5000]).unwrap();
        pause();
        std::fs::write(d.join("mid.doc"), vec![0u8; 500]).unwrap();
        pause();
        std::fs::create_dir_all(d.join("Dir")).unwrap();
        let l = list_dir(&d, by(SortBy::Size, true, false), None).unwrap();
        assert_eq!(names_of(&l), ["big.png", "mid.doc", "small.txt", "Dir"]);
        let l = list_dir(&d, by(SortBy::Size, false, true), None).unwrap();
        assert_eq!(names_of(&l), ["Dir", "small.txt", "mid.doc", "big.png"]);
        let l = list_dir(&d, by(SortBy::Type, false, false), None).unwrap();
        assert_eq!(names_of(&l), ["Dir", "mid.doc", "big.png", "small.txt"]);
        let l = list_dir(&d, by(SortBy::Type, true, false), None).unwrap();
        assert_eq!(names_of(&l), ["small.txt", "big.png", "mid.doc", "Dir"]);
        // Made one after the other: oldest first is the order they were written in.
        let l = list_dir(&d, by(SortBy::Created, false, false), None).unwrap();
        assert_eq!(names_of(&l), ["small.txt", "big.png", "mid.doc", "Dir"]);
        std::fs::remove_dir_all(&d).unwrap();
    }

    #[test]
    fn same_folder_sends_no_names_again_until_something_changes() {
        let d = tmp("stamp");
        std::fs::write(d.join("a.txt"), "x").unwrap();
        let first = list_dir(&d, FolderSort::default(), None).unwrap();
        let again = list_dir(&d, FolderSort::default(), Some(&first.stamp)).unwrap();
        assert!(again.entries.is_none());
        assert_eq!(again.stamp, first.stamp);
        // Another order is another answer.
        let other = list_dir(&d, by(SortBy::Name, false, false), Some(&first.stamp)).unwrap();
        assert!(other.entries.is_some());
        // Added, renamed, changed: each sends the list again.
        std::fs::write(d.join("b.txt"), "x").unwrap();
        let added = list_dir(&d, FolderSort::default(), Some(&first.stamp)).unwrap();
        assert_eq!(added.entries.as_ref().unwrap().len(), 2);
        std::fs::rename(d.join("b.txt"), d.join("c.txt")).unwrap();
        let renamed = list_dir(&d, FolderSort::default(), Some(&added.stamp)).unwrap();
        assert!(names_of(&renamed).contains(&"c.txt"));
        std::fs::write(d.join("c.txt"), "longer now").unwrap();
        let changed = list_dir(&d, FolderSort::default(), Some(&renamed.stamp)).unwrap();
        assert!(changed.entries.is_some());
        std::fs::remove_dir_all(&d).unwrap();
    }

    #[test]
    fn empty_and_missing_folders() {
        let d = tmp("empty");
        let l = list_dir(&d, FolderSort::default(), None).unwrap();
        assert_eq!(l.total, 0);
        assert!(l.entries.unwrap().is_empty());
        std::fs::remove_dir_all(&d).unwrap();
        assert!(list_dir(&d, FolderSort::default(), None).is_err());
    }

    #[test]
    fn thousands_of_files_stay_quick() {
        let d = tmp("many");
        for i in 0..5000 {
            std::fs::write(d.join(format!("file {i}.txt")), "").unwrap();
        }
        let t = std::time::Instant::now();
        let l = list_dir(&d, by(SortBy::Name, false, true), None).unwrap();
        let took = t.elapsed();
        assert_eq!(l.total, 5000);
        assert_eq!(names_of(&l)[..3], ["file 0.txt", "file 1.txt", "file 2.txt"]);
        assert_eq!(names_of(&l)[4999], "file 4999.txt");
        let t = std::time::Instant::now();
        let same = list_dir(&d, by(SortBy::Name, false, true), Some(&l.stamp)).unwrap();
        let again = t.elapsed();
        assert!(same.entries.is_none());
        eprintln!("5000 files: first read {took:?}, unchanged read {again:?}");
        assert!(took.as_millis() < 1500, "{took:?}");
        std::fs::remove_dir_all(&d).unwrap();
    }

    #[test]
    fn natural_fallback() {
        assert_eq!(natural("Folder 2", "Folder 10"), Ordering::Less);
        assert_eq!(natural("a", "B"), Ordering::Less);
        assert_eq!(natural("x02", "x2"), Ordering::Equal);
        assert_eq!(natural("file", "file 1"), Ordering::Less);
    }
}
