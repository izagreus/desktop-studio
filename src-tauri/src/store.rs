//! Local JSON persistence in the app data dir (%APPDATA%\app.desktopstudio.local):
//!   snapshots\<id>.json   one file per snapshot (schema owned by src/core/types.ts `Snapshot`)
//!   workspace.json        groups, colors, order, assignments
//! Only these files are ever written. Desktop files are never touched.

use serde_json::Value;
use std::fs;
use std::path::{Path, PathBuf};

pub fn now_iso() -> String {
    // RFC 3339 UTC without pulling in chrono.
    let secs = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_secs()).unwrap_or(0);
    let (days, rem) = (secs / 86_400, secs % 86_400);
    let (h, m, s) = (rem / 3600, (rem % 3600) / 60, rem % 60);
    // civil-from-days (Howard Hinnant)
    let z = days as i64 + 719_468;
    let era = z.div_euclid(146_097);
    let doe = z - era * 146_097;
    let yoe = (doe - doe / 1460 + doe / 36_524 - doe / 146_096) / 365;
    let y = yoe + era * 400;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let d = doy - (153 * mp + 2) / 5 + 1;
    let mo = if mp < 10 { mp + 3 } else { mp - 9 };
    let y = if mo <= 2 { y + 1 } else { y };
    format!("{y:04}-{mo:02}-{d:02}T{h:02}:{m:02}:{s:02}Z")
}

/// Snapshot ids come from the UI; only allow a safe charset so they can never escape the folder.
pub fn valid_id(id: &str) -> bool {
    !id.is_empty() && id.len() <= 80 && id.chars().all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_')
}

pub struct Store {
    root: PathBuf,
}

impl Store {
    pub fn new(root: PathBuf) -> Self {
        Store { root }
    }

    fn snapshots_dir(&self) -> Result<PathBuf, String> {
        let d = self.root.join("snapshots");
        fs::create_dir_all(&d).map_err(|e| format!("create {}: {e}", d.display()))?;
        Ok(d)
    }

    fn write_atomic(path: &Path, value: &Value) -> Result<(), String> {
        let tmp = path.with_extension("json.tmp");
        let text = serde_json::to_string_pretty(value).map_err(|e| e.to_string())?;
        fs::write(&tmp, text).map_err(|e| format!("write {}: {e}", tmp.display()))?;
        fs::rename(&tmp, path).map_err(|e| format!("rename {}: {e}", path.display()))
    }

    pub fn list_snapshots(&self) -> Result<Vec<Value>, String> {
        let mut out = Vec::new();
        for entry in fs::read_dir(self.snapshots_dir()?).map_err(|e| e.to_string())? {
            let p = entry.map_err(|e| e.to_string())?.path();
            if p.extension().and_then(|e| e.to_str()) != Some("json") {
                continue;
            }
            match fs::read_to_string(&p).ok().and_then(|t| serde_json::from_str::<Value>(&t).ok()) {
                Some(v) => out.push(v),
                None => eprintln!("skipping unreadable snapshot {}", p.display()),
            }
        }
        out.sort_by(|a, b| b["createdAt"].as_str().unwrap_or("").cmp(a["createdAt"].as_str().unwrap_or("")));
        Ok(out)
    }

    pub fn save_snapshot(&self, snapshot: Value) -> Result<(), String> {
        let id = snapshot["id"].as_str().ok_or("snapshot has no id")?.to_string();
        if !valid_id(&id) {
            return Err(format!("invalid snapshot id {id:?}"));
        }
        Self::write_atomic(&self.snapshots_dir()?.join(format!("{id}.json")), &snapshot)
    }

    /// Deletes our own snapshot record file — never anything on the desktop.
    pub fn delete_snapshot(&self, id: &str) -> Result<(), String> {
        if !valid_id(id) {
            return Err(format!("invalid snapshot id {id:?}"));
        }
        let p = self.snapshots_dir()?.join(format!("{id}.json"));
        if p.exists() {
            fs::remove_file(&p).map_err(|e| e.to_string())?;
        }
        Ok(())
    }

    pub fn load_workspace(&self) -> Result<Option<Value>, String> {
        let p = self.root.join("workspace.json");
        if !p.exists() {
            return Ok(None);
        }
        let t = fs::read_to_string(&p).map_err(|e| e.to_string())?;
        serde_json::from_str(&t).map(Some).map_err(|e| e.to_string())
    }

    pub fn save_workspace(&self, ws: Value) -> Result<(), String> {
        fs::create_dir_all(&self.root).map_err(|e| e.to_string())?;
        Self::write_atomic(&self.root.join("workspace.json"), &ws)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn temp_store(tag: &str) -> Store {
        let d = std::env::temp_dir().join(format!("desktop-studio-test-{tag}-{}", std::process::id()));
        let _ = fs::remove_dir_all(&d);
        Store::new(d)
    }

    #[test]
    fn rejects_path_traversal_ids() {
        assert!(valid_id("snap-abc_1"));
        for bad in ["", "../x", "a/b", "a\\b", "c:", "x.json"] {
            assert!(!valid_id(bad), "{bad}");
        }
        let s = temp_store("ids");
        assert!(s.save_snapshot(json!({"id": "../evil"})).is_err());
        assert!(s.delete_snapshot("..\\evil").is_err());
    }

    #[test]
    fn snapshot_roundtrip_sorted_newest_first() {
        let s = temp_store("rt");
        s.save_snapshot(json!({"id": "a", "createdAt": "2026-01-01T00:00:00Z"})).unwrap();
        s.save_snapshot(json!({"id": "b", "createdAt": "2026-02-01T00:00:00Z"})).unwrap();
        let ids: Vec<_> = s.list_snapshots().unwrap().iter().map(|v| v["id"].as_str().unwrap().to_string()).collect();
        assert_eq!(ids, ["b", "a"]);
        s.delete_snapshot("a").unwrap();
        assert_eq!(s.list_snapshots().unwrap().len(), 1);
    }

    #[test]
    fn workspace_roundtrip() {
        let s = temp_store("ws");
        assert!(s.load_workspace().unwrap().is_none());
        s.save_workspace(json!({"groups": [], "assignments": {}})).unwrap();
        assert_eq!(s.load_workspace().unwrap().unwrap()["groups"], json!([]));
    }

    #[test]
    fn iso_time_shape() {
        let t = now_iso();
        assert_eq!(t.len(), 20);
        assert!(t.ends_with('Z'));
    }
}
