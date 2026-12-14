//! Local JSON persistence in the app data dir (%APPDATA%\app.desktopstudio.local):
//!   snapshots\<id>.json   one file per snapshot (schema owned by src/core/types.ts `Snapshot`)
//!   workspace.json        groups, colors, order, assignments
//! Only these files are ever written. Desktop files are never touched.

use serde_json::Value;
use std::fs;
use std::io::Write;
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

/// Automatic restore points kept besides the very first one (the desktop before Desktop Studio).
const KEEP_AUTO_SNAPSHOTS: usize = 50;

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
        // Flush to disk before the rename, so a power cut can't leave an empty file under the final name.
        let mut f = fs::File::create(&tmp).map_err(|e| format!("write {}: {e}", tmp.display()))?;
        f.write_all(text.as_bytes()).and_then(|_| f.sync_all()).map_err(|e| format!("write {}: {e}", tmp.display()))?;
        drop(f);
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
        Self::write_atomic(&self.snapshots_dir()?.join(format!("{id}.json")), &snapshot)?;
        self.prune_snapshots();
        Ok(())
    }

    /// Keep the oldest automatic restore point ("Restore my original desktop") and the newest ones; manual ones stay.
    /// Best effort: only our own record files are removed.
    fn prune_snapshots(&self) {
        let Ok(all) = self.list_snapshots() else { return }; // newest first
        let auto: Vec<&str> = all.iter().filter(|s| s["kind"] == "before-apply").filter_map(|s| s["id"].as_str()).collect();
        if auto.len() > KEEP_AUTO_SNAPSHOTS + 1 {
            for id in &auto[KEEP_AUTO_SNAPSHOTS..auto.len() - 1] {
                let _ = self.delete_snapshot(id);
            }
        }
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

    /// A damaged file is set aside (never deleted) and the last good copy is used; without one the app starts over.
    /// The result then carries `recovered` so the UI can say so. A file that can't be READ stays an error (retried).
    pub fn load_workspace(&self) -> Result<Option<Value>, String> {
        let p = self.root.join("workspace.json");
        if !p.exists() {
            return Ok(None);
        }
        let bytes = fs::read(&p).map_err(|e| e.to_string())?;
        if let Some(v) = Self::parse_object(&bytes) {
            return Ok(Some(v));
        }
        let stamp = now_iso().replace(':', "-");
        fs::rename(&p, self.root.join(format!("workspace.damaged-{stamp}.json"))).map_err(|e| e.to_string())?;
        let backup = fs::read(self.root.join("workspace.bak.json")).ok().and_then(|b| Self::parse_object(&b));
        let (mut v, how) = match backup {
            Some(v) => (v, "backup"),
            None => (serde_json::json!({}), "reset"),
        };
        v["recovered"] = how.into();
        Ok(Some(v))
    }

    fn parse_object(bytes: &[u8]) -> Option<Value> {
        serde_json::from_slice::<Value>(bytes).ok().filter(Value::is_object)
    }

    pub fn save_workspace(&self, ws: Value) -> Result<(), String> {
        fs::create_dir_all(&self.root).map_err(|e| e.to_string())?;
        let p = self.root.join("workspace.json");
        // The version being replaced becomes the backup, but only if it is intact.
        if fs::read(&p).ok().and_then(|b| Self::parse_object(&b)).is_some() {
            let _ = fs::copy(&p, self.root.join("workspace.bak.json"));
        }
        Self::write_atomic(&p, &ws)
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
    fn damaged_workspace_uses_backup_then_starts_over() {
        let s = temp_store("damaged");
        s.save_workspace(json!({"workspace": 1})).unwrap();
        s.save_workspace(json!({"workspace": 2})).unwrap();
        fs::write(s.root.join("workspace.json"), [0u8; 64]).unwrap(); // what a power cut can leave behind
        let v = s.load_workspace().unwrap().unwrap();
        assert_eq!((v["workspace"].as_i64(), v["recovered"].as_str()), (Some(1), Some("backup")));
        fs::write(s.root.join("workspace.json"), "{ broken").unwrap();
        fs::write(s.root.join("workspace.bak.json"), "also broken").unwrap();
        assert_eq!(s.load_workspace().unwrap().unwrap()["recovered"], "reset");
        let kept = fs::read_dir(&s.root).unwrap().flatten().filter(|e| e.file_name().to_string_lossy().contains("damaged")).count();
        assert!(kept >= 1);
    }

    #[test]
    fn automatic_restore_points_are_limited_but_the_first_and_manual_ones_stay() {
        let s = temp_store("prune");
        s.save_snapshot(json!({"id": "manual", "kind": "manual", "createdAt": "2026-01-01T00:00:00Z"})).unwrap();
        for i in 0..80 {
            s.save_snapshot(json!({"id": format!("a{i:02}"), "kind": "before-apply", "createdAt": format!("2026-02-01T00:{:02}:{:02}Z", i / 60, i % 60)}))
                .unwrap();
        }
        let ids: Vec<String> = s.list_snapshots().unwrap().iter().map(|v| v["id"].as_str().unwrap().to_string()).collect();
        assert_eq!(ids.len(), KEEP_AUTO_SNAPSHOTS + 2);
        assert!(ids.contains(&"a00".into()) && ids.contains(&"a79".into()) && ids.contains(&"manual".into()) && !ids.contains(&"a05".into()));
    }

    #[test]
    fn iso_time_shape() {
        let t = now_iso();
        assert_eq!(t.len(), 20);
        assert!(t.ends_with('Z'));
    }
}
