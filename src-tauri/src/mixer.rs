//! Volume mixer: every app that plays sound, with its own volume and mute, as Windows' volume mixer has them.
//! Covers all speakers and headsets, so an app playing to another device (Discord on a headset) is listed too.
//! An app with several processes (browsers, Discord) is one row; changing it changes all of its sounds.
use serde::Serialize;

#[derive(Serialize, Clone, Debug, PartialEq)]
pub struct MixApp {
    /// The program's file, lower case ("discord.exe"): what mixer_set is given back.
    pub key: String,
    pub name: String,
    pub path: String,
    pub volume: f32,
    pub muted: bool,
    /// Making sound now (an active session), not only open with sound.
    pub playing: bool,
}

/// Adds one session to its app's row: the row plays when any session does, is muted only when all are, and shows the
/// loudest volume.
pub fn merge(rows: &mut Vec<MixApp>, s: MixApp) {
    match rows.iter_mut().find(|r| r.key == s.key) {
        Some(r) => {
            r.playing |= s.playing;
            r.muted &= s.muted;
            r.volume = r.volume.max(s.volume);
        }
        None => rows.push(s),
    }
}

/// Playing first, then by name.
pub fn order(rows: &mut [MixApp]) {
    rows.sort_by(|a, b| b.playing.cmp(&a.playing).then_with(|| a.name.to_lowercase().cmp(&b.name.to_lowercase())));
}

#[cfg(windows)]
mod win {
    use super::MixApp;
    use windows::core::Interface;
    use windows::Win32::Foundation::CloseHandle;
    use windows::Win32::Media::Audio::{
        eRender, AudioSessionStateActive, AudioSessionStateExpired, IAudioSessionControl2, IAudioSessionManager2, IMMDeviceEnumerator,
        ISimpleAudioVolume, MMDeviceEnumerator, DEVICE_STATE_ACTIVE,
    };
    use windows::Win32::System::Com::{CoCreateInstance, CoInitializeEx, CLSCTX_ALL, COINIT_MULTITHREADED};
    use windows::Win32::System::Threading::{OpenProcess, QueryFullProcessImageNameW, PROCESS_NAME_WIN32, PROCESS_QUERY_LIMITED_INFORMATION};

    fn path_of(pid: u32) -> Option<String> {
        unsafe {
            let h = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, false, pid).ok()?;
            let mut buf = [0u16; 1024];
            let mut len = buf.len() as u32;
            let ok = QueryFullProcessImageNameW(h, PROCESS_NAME_WIN32, windows::core::PWSTR(buf.as_mut_ptr()), &mut len).is_ok();
            let _ = CloseHandle(h);
            ok.then(|| String::from_utf16_lossy(&buf[..len as usize]))
        }
    }

    /// Every app sound session on every output device that is on, with the program it belongs to.
    /// Our own, Windows' system sounds and ended sessions are left out.
    pub fn sessions() -> windows::core::Result<Vec<(String, String, ISimpleAudioVolume, bool)>> {
        unsafe {
            let _ = CoInitializeEx(None, COINIT_MULTITHREADED);
            let all: IMMDeviceEnumerator = CoCreateInstance(&MMDeviceEnumerator, None, CLSCTX_ALL)?;
            let devices = all.EnumAudioEndpoints(eRender, DEVICE_STATE_ACTIVE)?;
            let me = std::process::id();
            let mut out = Vec::new();
            for i in 0..devices.GetCount()? {
                let Ok(manager) = devices.Item(i).and_then(|d| d.Activate::<IAudioSessionManager2>(CLSCTX_ALL, None)) else { continue };
                let Ok(list) = manager.GetSessionEnumerator() else { continue };
                for j in 0..list.GetCount().unwrap_or(0) {
                    let Ok(session) = list.GetSession(j) else { continue };
                    let state = session.GetState().unwrap_or(AudioSessionStateExpired);
                    if state == AudioSessionStateExpired {
                        continue;
                    }
                    let Ok(s2) = session.cast::<IAudioSessionControl2>() else { continue };
                    if s2.IsSystemSoundsSession() == windows::Win32::Foundation::S_OK {
                        continue;
                    }
                    let pid = s2.GetProcessId().unwrap_or(0);
                    if pid == 0 || pid == me {
                        continue;
                    }
                    let Some(path) = path_of(pid) else { continue };
                    let Ok(v) = session.cast::<ISimpleAudioVolume>() else { continue };
                    let key = std::path::Path::new(&path).file_name().map(|f| f.to_string_lossy().to_lowercase()).unwrap_or_default();
                    out.push((key, path, v, state == AudioSessionStateActive));
                }
            }
            Ok(out)
        }
    }

    pub fn apps() -> Vec<MixApp> {
        let mut rows = Vec::new();
        let mut names = std::collections::HashMap::<String, String>::new();
        for (key, path, v, playing) in sessions().unwrap_or_default() {
            let (Ok(volume), Ok(muted)) = (unsafe { v.GetMasterVolume() }, unsafe { v.GetMute() }) else { continue };
            let name = names.entry(key.clone()).or_insert_with(|| crate::usage::win::friendly(&path)).clone();
            super::merge(&mut rows, MixApp { key, name, path, volume, muted: muted.as_bool(), playing });
        }
        super::order(&mut rows);
        rows
    }

    pub fn set(key: &str, volume: Option<f32>, mute: Option<bool>) -> windows::core::Result<()> {
        for (k, _, v, _) in sessions()? {
            if k != key {
                continue;
            }
            unsafe {
                if let Some(l) = volume {
                    v.SetMasterVolume(l.clamp(0.0, 1.0), std::ptr::null())?;
                }
                if let Some(m) = mute {
                    v.SetMute(m, std::ptr::null())?;
                }
            }
        }
        Ok(())
    }
}

#[tauri::command]
pub async fn mixer_apps() -> Vec<MixApp> {
    tauri::async_runtime::spawn_blocking(|| {
        #[cfg(windows)]
        return win::apps();
        #[cfg(not(windows))]
        Vec::new()
    })
    .await
    .unwrap_or_default()
}

/// Sets one app's volume (0..1) and/or mute, for all of its sounds. Only when the user moves its slider or presses its button.
#[tauri::command]
pub async fn mixer_set(key: String, volume: Option<f32>, mute: Option<bool>) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || {
        #[cfg(windows)]
        return win::set(&key, volume, mute).map_err(|e| e.to_string());
        #[cfg(not(windows))]
        Err::<(), String>(format!("not on this system ({key} {volume:?} {mute:?})"))
    })
    .await
    .map_err(|e| e.to_string())?
}

#[cfg(test)]
mod tests {
    use super::*;
    fn row(key: &str, name: &str, volume: f32, muted: bool, playing: bool) -> MixApp {
        MixApp { key: key.into(), name: name.into(), path: String::new(), volume, muted, playing }
    }
    #[test]
    fn one_row_per_app() {
        let mut rows = Vec::new();
        merge(&mut rows, row("discord.exe", "Discord", 0.4, true, false));
        merge(&mut rows, row("discord.exe", "Discord", 0.8, false, true));
        merge(&mut rows, row("chrome.exe", "Chrome", 1.0, false, false));
        assert_eq!(rows.len(), 2);
        assert_eq!(rows[0], row("discord.exe", "Discord", 0.8, false, true));
    }
    #[test]
    fn playing_first_then_by_name() {
        let mut rows = vec![row("b.exe", "beta", 1.0, false, false), row("a.exe", "Alpha", 1.0, false, false), row("z.exe", "Zed", 1.0, false, true)];
        order(&mut rows);
        assert_eq!(rows.iter().map(|r| r.name.as_str()).collect::<Vec<_>>(), ["Zed", "Alpha", "beta"]);
    }
}
