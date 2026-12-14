//! Differences when the app runs as a Microsoft Store (MSIX) package. Detected at run time, so the Store package and
//! the normal installer ship the same exe.
//!   * Startup: Run-key writes are private to the package, so the manifest's startup task is used instead.
//!   * Data: %APPDATA% is redirected, and Explorer could not open a wallpaper written there. The package's own
//!     LocalState folder is a real path.
//!   * Updates come from the Store (see updates.rs).

#[cfg(windows)]
mod imp {
    use std::path::{Path, PathBuf};
    use windows::core::h;
    use windows::ApplicationModel::Activation::ActivationKind;
    use windows::ApplicationModel::{AppInstance, Package, StartupTask, StartupTaskState};
    use windows::Storage::ApplicationData;

    pub fn active() -> bool {
        static PACKAGED: std::sync::OnceLock<bool> = std::sync::OnceLock::new();
        *PACKAGED.get_or_init(|| Package::Current().is_ok())
    }

    /// Started by Windows at sign-in (the task can't carry the `--autostart` argument on older Windows 10).
    pub fn started_at_sign_in() -> bool {
        active() && AppInstance::GetActivatedEventArgs().and_then(|a| a.Kind()).is_ok_and(|k| k == ActivationKind::StartupTask)
    }

    pub fn data_dir() -> Option<PathBuf> {
        if !active() {
            return None;
        }
        let p = ApplicationData::Current().ok()?.LocalFolder().ok()?.Path().ok()?;
        Some(PathBuf::from(p.to_string()))
    }

    /// First start of the Store version: take over settings and restore points of the normally installed version.
    /// Copies only; the old folder stays as it is.
    pub fn import_from(old: &Path, new: &Path) {
        if new.join("workspace.json").exists() || !old.join("workspace.json").exists() {
            return;
        }
        // workspace.json last: its presence marks a finished import.
        if copy_files(&old.join("snapshots"), &new.join("snapshots")).is_err() {
            return;
        }
        for name in ["wallpaper_backup.json", "workspace.json"] {
            if old.join(name).exists() && std::fs::copy(old.join(name), new.join(name)).is_err() {
                return;
            }
        }
    }

    fn copy_files(from: &Path, to: &Path) -> std::io::Result<()> {
        if !from.exists() {
            return Ok(());
        }
        std::fs::create_dir_all(to)?;
        for e in std::fs::read_dir(from)? {
            let e = e?;
            if e.file_type()?.is_file() {
                std::fs::copy(e.path(), to.join(e.file_name()))?;
            }
        }
        Ok(())
    }

    fn task() -> Result<StartupTask, String> {
        StartupTask::GetAsync(h!("DesktopStudioStartup")).and_then(|t| t.get()).map_err(|e| e.to_string())
    }

    /// Blocks on WinRT calls: not for the UI thread.
    pub fn startup_get() -> Result<bool, String> {
        let s = task()?.State().map_err(|e| e.to_string())?;
        Ok(s == StartupTaskState::Enabled || s == StartupTaskState::EnabledByPolicy)
    }

    pub fn startup_set(on: bool) -> Result<bool, String> {
        let t = task()?;
        if on {
            let s = t.RequestEnableAsync().and_then(|r| r.get()).map_err(|e| e.to_string())?;
            if s == StartupTaskState::DisabledByUser {
                // Windows does not let an app undo this itself.
                return Err("it is switched off in Windows. Turn on Desktop Studio in Settings > Apps > Startup".into());
            }
        } else {
            t.Disable().map_err(|e| e.to_string())?;
        }
        startup_get()
    }

    #[cfg(test)]
    mod tests {
        use super::*;

        #[test]
        fn imports_once_and_leaves_the_old_folder_alone() {
            let root = std::env::temp_dir().join(format!("desktop-studio-import-{}", std::process::id()));
            let _ = std::fs::remove_dir_all(&root);
            let (old, new) = (root.join("old"), root.join("new"));
            std::fs::create_dir_all(old.join("snapshots")).unwrap();
            std::fs::create_dir_all(&new).unwrap();
            std::fs::write(old.join("workspace.json"), "first").unwrap();
            std::fs::write(old.join("snapshots/a.json"), "a").unwrap();
            import_from(&old, &new);
            assert_eq!(std::fs::read_to_string(new.join("workspace.json")).unwrap(), "first");
            assert!(new.join("snapshots/a.json").exists() && old.join("snapshots/a.json").exists());
            std::fs::write(old.join("workspace.json"), "second").unwrap();
            import_from(&old, &new);
            assert_eq!(std::fs::read_to_string(new.join("workspace.json")).unwrap(), "first");
        }

        #[test]
        fn a_normal_exe_is_not_a_package() {
            assert!(!active() && data_dir().is_none() && !started_at_sign_in());
        }
    }
}

#[cfg(not(windows))]
mod imp {
    use std::path::{Path, PathBuf};
    pub fn active() -> bool {
        false
    }
    pub fn started_at_sign_in() -> bool {
        false
    }
    pub fn data_dir() -> Option<PathBuf> {
        None
    }
    pub fn import_from(_: &Path, _: &Path) {}
    pub fn startup_get() -> Result<bool, String> {
        Err("not-available".into())
    }
    pub fn startup_set(_: bool) -> Result<bool, String> {
        Err("not-available".into())
    }
}

pub use imp::*;
