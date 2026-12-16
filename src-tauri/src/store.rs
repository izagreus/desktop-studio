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
    /// Sequence number of the last workspace written this run: an older one arriving late is skipped.
    last_seq: Option<u64>,
}

/// What save_workspace did.
#[derive(Debug, PartialEq, Eq, serde::Serialize)]
#[serde(rename_all = "lowercase")]
pub enum Saved {
    Written,
    /// A newer state was already written: this older one was dropped (never put over newer settings).
    Stale,
}

impl Store {
    pub fn new(root: PathBuf) -> Self {
        Store { root, last_seq: None }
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

    /// `seq`: grows with every save from the page; a save older than the last one written is skipped. Callers hold
    /// the Store's lock, so saves never overlap. Same guarantees as before: write to a temp file, flush to disk,
    /// rename over; the replaced version becomes workspace.bak.json only if it is whole.
    pub fn save_workspace(&mut self, ws: Value, seq: Option<u64>) -> Result<Saved, String> {
        if let (Some(new), Some(last)) = (seq, self.last_seq) {
            if new <= last {
                return Ok(Saved::Stale);
            }
        }
        fs::create_dir_all(&self.root).map_err(|e| e.to_string())?;
        let p = self.root.join("workspace.json");
        // The version being replaced becomes the backup, but only if it is intact.
        if fs::read(&p).ok().and_then(|b| Self::parse_object(&b)).is_some() {
            let _ = fs::copy(&p, self.root.join("workspace.bak.json"));
        }
        Self::write_atomic(&p, &ws)?;
        if seq.is_some() {
            self.last_seq = seq;
        }
        Ok(Saved::Written)
    }

    /// Layout memory per display configuration (src/core/layoutMemory.ts). Its own file, apart from the settings: a
    /// damaged one is set aside and the memory starts empty (the settings are never affected).
    pub fn load_layout_memory(&self) -> Result<Option<Value>, String> {
        let p = self.root.join(LAYOUT_MEMORY);
        if !p.exists() {
            return Ok(None);
        }
        let bytes = fs::read(&p).map_err(|e| e.to_string())?;
        if let Some(v) = Self::parse_object(&bytes) {
            return Ok(Some(v));
        }
        let stamp = now_iso().replace(':', "-");
        let _ = fs::rename(&p, self.root.join(format!("layout-memory.damaged-{stamp}.json")));
        Ok(None)
    }

    /// Bounded in the app (24 configurations); refused here past 1 MB so a bug can never fill the disk.
    pub fn save_layout_memory(&self, memory: Value) -> Result<(), String> {
        if !memory.is_object() {
            return Err("layout memory must be an object".into());
        }
        if serde_json::to_vec(&memory).map(|v| v.len()).unwrap_or(usize::MAX) > LAYOUT_MEMORY_MAX_BYTES {
            return Err("layout memory is too large".into());
        }
        fs::create_dir_all(&self.root).map_err(|e| e.to_string())?;
        Self::write_atomic(&self.root.join(LAYOUT_MEMORY), &memory)
    }
}

const LAYOUT_MEMORY: &str = "layout-memory.json";
const LAYOUT_MEMORY_MAX_BYTES: usize = 1024 * 1024;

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
    fn layout_memory_roundtrip_damage_and_limit() {
        let s = temp_store("mem");
        assert!(s.load_layout_memory().unwrap().is_none());
        let m = json!({"version": 1, "entries": [], "current": {"main": "sig"}});
        s.save_layout_memory(m.clone()).unwrap();
        assert_eq!(s.load_layout_memory().unwrap(), Some(m));
        // Not an object, or too large: refused, the good file stays.
        assert!(s.save_layout_memory(json!([1, 2])).is_err());
        assert!(s.save_layout_memory(json!({"x": "y".repeat(LAYOUT_MEMORY_MAX_BYTES)})).is_err());
        assert!(s.load_layout_memory().unwrap().is_some());
        // A damaged file is set aside and the memory starts empty; the settings file is not touched.
        fs::write(s.root.join(LAYOUT_MEMORY), b"{not json").unwrap();
        assert!(s.load_layout_memory().unwrap().is_none());
        assert!(!s.root.join(LAYOUT_MEMORY).exists());
        assert!(!s.root.join("workspace.json").exists());
    }

    #[test]
    fn workspace_roundtrip() {
        let mut s = temp_store("ws");
        assert!(s.load_workspace().unwrap().is_none());
        s.save_workspace(json!({"groups": [], "assignments": {}}), None).unwrap();
        assert_eq!(s.load_workspace().unwrap().unwrap()["groups"], json!([]));
    }

    #[test]
    fn damaged_workspace_uses_backup_then_starts_over() {
        let mut s = temp_store("damaged");
        s.save_workspace(json!({"workspace": 1}), None).unwrap();
        s.save_workspace(json!({"workspace": 2}), None).unwrap();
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
    fn rapid_saves_keep_the_newest_and_skip_late_older_ones() {
        let mut s = temp_store("seq");
        for i in 1..=200u64 {
            assert_eq!(s.save_workspace(json!({"n": i}), Some(1_000 + i)).unwrap(), Saved::Written);
        }
        // A slow save from before arrives last: it must not put old settings back.
        assert_eq!(s.save_workspace(json!({"n": 7}), Some(1_007)).unwrap(), Saved::Stale);
        assert_eq!(s.save_workspace(json!({"n": 200}), Some(1_200)).unwrap(), Saved::Stale);
        assert_eq!(s.load_workspace().unwrap().unwrap()["n"], 200);
        // The backup is the state before the last write, and whole.
        let bak: Value = serde_json::from_slice(&fs::read(s.root.join("workspace.bak.json")).unwrap()).unwrap();
        assert_eq!(bak["n"], 199);
    }

    #[test]
    fn concurrent_saves_end_with_the_newest_state() {
        use std::sync::{Arc, Mutex};
        let store = Arc::new(Mutex::new(temp_store("concurrent")));
        let threads: Vec<_> = (0..8u64)
            .map(|t| {
                let store = store.clone();
                std::thread::spawn(move || {
                    for i in 0..25u64 {
                        let seq = 1 + i * 8 + t; // the 8 threads interleave: every seq once, arriving in any order
                        let _ = store.lock().unwrap().save_workspace(json!({"seq": seq}), Some(seq));
                    }
                })
            })
            .collect();
        for t in threads {
            t.join().unwrap();
        }
        let s = store.lock().unwrap();
        let v = s.load_workspace().unwrap().unwrap();
        assert_eq!(v["seq"], 200, "the newest of 200 saves won");
        assert!(v.get("recovered").is_none(), "never left a damaged file");
    }

    #[test]
    fn a_failed_write_is_reported_and_leaves_the_last_good_file() {
        let mut s = temp_store("fail");
        s.save_workspace(json!({"n": 1}), Some(1)).unwrap();
        // Make the temp file impossible to create: a folder with its name is in the way.
        fs::create_dir_all(s.root.join("workspace.json.tmp")).unwrap();
        assert!(s.save_workspace(json!({"n": 2}), Some(2)).is_err());
        assert_eq!(s.load_workspace().unwrap().unwrap()["n"], 1);
        // Once the disk works again the same (newest) state is written; a failed seq is not counted as written.
        fs::remove_dir_all(s.root.join("workspace.json.tmp")).unwrap();
        assert_eq!(s.save_workspace(json!({"n": 2}), Some(2)).unwrap(), Saved::Written);
        assert_eq!(s.load_workspace().unwrap().unwrap()["n"], 2);
    }

    #[test]
    fn settings_from_older_versions_load_unchanged_and_saves_without_seq_still_work() {
        let mut s = temp_store("compat");
        fs::create_dir_all(&s.root).unwrap();
        let old = json!({"workspace": {"groups": [{"id": "g1"}], "assignments": {}}, "baseline": null, "opts": {"cols": 3}, "prefs": {"consent": true, "paused": false}});
        fs::write(s.root.join("workspace.json"), serde_json::to_vec_pretty(&old).unwrap()).unwrap();
        assert_eq!(s.load_workspace().unwrap().unwrap(), old);
        assert_eq!(s.save_workspace(json!({"v": 1}), None).unwrap(), Saved::Written);
        assert_eq!(s.save_workspace(json!({"v": 2}), None).unwrap(), Saved::Written);
        assert_eq!(s.load_workspace().unwrap().unwrap()["v"], 2);
    }

    #[test]
    fn iso_time_shape() {
        let t = now_iso();
        assert_eq!(t.len(), 20);
        assert!(t.ends_with('Z'));
    }
}
