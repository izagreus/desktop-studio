//! Volume mixer: every app that plays sound, with its own volume and mute, as Windows' volume mixer has them.
//! Covers all speakers and headsets, so an app playing to another device (Discord on a headset) is listed too.
//! An app with several processes (browsers, Discord) is one row; changing it changes all of its sounds.
//! Each app can also be sent to its own speaker or headset (Windows' "App volume and device preferences"); unset, it
//! plays on Windows' default output.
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
    /// The output device chosen for this app (its id from mixer_devices); empty = Windows' default output.
    pub output: String,
}

/// A speaker or headset an app can play on.
#[derive(Serialize, Clone, Debug, PartialEq)]
pub struct OutDevice {
    pub id: String,
    pub name: String,
    /// Windows' default output right now.
    pub default: bool,
}

/// The device path Windows' app device preferences use for an output device id ("{0.0.0.00000000}.{guid}").
pub fn policy_path(device_id: &str) -> String {
    format!(r"\\?\SWD#MMDEVAPI#{device_id}#{{e6327cad-dcec-4949-ae8a-991e976a79d2}}")
}

/// Back from that path to the device id; anything else (empty: the default) is no device.
pub fn device_of_path(path: &str) -> String {
    let p = path.trim();
    let Some(rest) = p.to_ascii_uppercase().find("#MMDEVAPI#").map(|i| &p[i + 10..]) else { return String::new() };
    rest.split('#').next().unwrap_or("").to_string()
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
        eRender, AudioSessionStateActive, AudioSessionStateExpired, IAudioSessionControl2, IAudioSessionManager2, IMMDeviceEnumerator, ISimpleAudioVolume,
        MMDeviceEnumerator, DEVICE_STATE_ACTIVE,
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
    /// (program, output device, volume control, muted, process id)
    pub type Session = (String, String, ISimpleAudioVolume, bool, u32);

    pub fn sessions() -> windows::core::Result<Vec<Session>> {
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
                    out.push((key, path, v, state == AudioSessionStateActive, pid));
                }
            }
            Ok(out)
        }
    }

    pub fn apps() -> Vec<MixApp> {
        let mut rows = Vec::new();
        let mut names = std::collections::HashMap::<String, String>::new();
        let policy = super::policy::Policy::new();
        for (key, path, v, playing, pid) in sessions().unwrap_or_default() {
            let (Ok(volume), Ok(muted)) = (unsafe { v.GetMasterVolume() }, unsafe { v.GetMute() }) else { continue };
            let first = !names.contains_key(&key);
            let name = names.entry(key.clone()).or_insert_with(|| crate::usage::win::friendly(&path)).clone();
            // The device chosen for the app is the same for all of its processes: asked once, for its first one.
            let output = if first { policy.as_ref().map(|p| p.get(pid)).unwrap_or_default() } else { String::new() };
            super::merge(&mut rows, MixApp { key, name, path, volume, muted: muted.as_bool(), playing, output });
        }
        super::order(&mut rows);
        rows
    }

    /// The speakers and headsets that are on, by name, the default one marked.
    pub fn devices() -> windows::core::Result<Vec<super::OutDevice>> {
        use windows::Win32::Devices::FunctionDiscovery::PKEY_Device_FriendlyName;
        use windows::Win32::Media::Audio::eConsole;
        use windows::Win32::System::Com::STGM_READ;
        unsafe {
            let _ = CoInitializeEx(None, COINIT_MULTITHREADED);
            let all: IMMDeviceEnumerator = CoCreateInstance(&MMDeviceEnumerator, None, CLSCTX_ALL)?;
            let default = all.GetDefaultAudioEndpoint(eRender, eConsole).and_then(|d| d.GetId()).map(|p| p.to_string().unwrap_or_default()).unwrap_or_default();
            let list = all.EnumAudioEndpoints(eRender, DEVICE_STATE_ACTIVE)?;
            let mut out = Vec::new();
            for i in 0..list.GetCount()? {
                let Ok(d) = list.Item(i) else { continue };
                let Ok(id) = d.GetId().map(|p| p.to_string().unwrap_or_default()) else { continue };
                let name = d.OpenPropertyStore(STGM_READ).and_then(|s| s.GetValue(&PKEY_Device_FriendlyName)).map(|v| v.to_string()).unwrap_or_default();
                out.push(super::OutDevice { default: id == default, name: if name.is_empty() { id.clone() } else { name }, id });
            }
            Ok(out)
        }
    }

    /// Sends every process of one app to this device (None: back to Windows' default). Windows remembers it for the app.
    pub fn set_output(key: &str, device: Option<&str>) -> windows::core::Result<()> {
        let policy = super::policy::Policy::new().ok_or_else(|| windows::core::Error::from(windows::Win32::Foundation::E_NOTIMPL))?;
        let mut pids: Vec<u32> = sessions()?.into_iter().filter(|s| s.0 == key).map(|s| s.4).collect();
        pids.sort_unstable();
        pids.dedup();
        for pid in pids {
            policy.set(pid, device)?;
        }
        Ok(())
    }

    pub fn set(key: &str, volume: Option<f32>, mute: Option<bool>) -> windows::core::Result<()> {
        for (k, _, v, _, _) in sessions()? {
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

/// Windows' per-app output device setting. It has no public API: this is the interface Windows' own Settings page
/// uses (Windows.Media.Internal.AudioPolicyConfig), as EarTrumpet and SoundSwitch use it. Two versions of it exist
/// (before and after Windows 10 21H2); the newer is tried first. Anything unexpected: the feature is simply not offered.
#[cfg(windows)]
mod policy {
    use std::ffi::c_void;
    use windows::core::{GUID, HRESULT, HSTRING};

    #[link(name = "combase", kind = "raw-dylib")]
    extern "system" {
        fn RoGetActivationFactory(id: *mut c_void, iid: *const GUID, out: *mut *mut c_void) -> HRESULT;
    }

    const IIDS: [GUID; 2] = [GUID::from_u128(0xab3d4648_e242_459f_b02f_541c70306324), GUID::from_u128(0x2a59116d_6c4f_45e0_a74f_707e3fef9258)];
    // After IInspectable's 6 methods come 19 this app does not use; then these three.
    const SET: usize = 25;
    const GET: usize = 26;
    const RENDER: i32 = 0;
    const ROLES: [i32; 2] = [1, 0]; // multimedia, console: Windows' Settings sets both

    type SetFn = unsafe extern "system" fn(*mut c_void, u32, i32, i32, *mut c_void) -> HRESULT;
    type GetFn = unsafe extern "system" fn(*mut c_void, u32, i32, i32, *mut *mut c_void) -> HRESULT;
    type ReleaseFn = unsafe extern "system" fn(*mut c_void) -> u32;

    pub struct Policy(*mut c_void);

    impl Policy {
        pub fn new() -> Option<Policy> {
            let class = HSTRING::from("Windows.Media.Internal.AudioPolicyConfig");
            for iid in &IIDS {
                let mut out: *mut c_void = std::ptr::null_mut();
                // SAFETY: the class name is a live HSTRING; out receives an owned reference or stays null.
                let hr = unsafe { RoGetActivationFactory(std::mem::transmute_copy(&class), iid, &mut out) };
                if hr.is_ok() && !out.is_null() {
                    return Some(Policy(out));
                }
            }
            None
        }
        unsafe fn slot(&self, i: usize) -> usize {
            let vtbl = *(self.0 as *const *const usize);
            *vtbl.add(i)
        }
        /// The device chosen for this process ("" = Windows' default).
        pub fn get(&self, pid: u32) -> String {
            unsafe {
                let f: GetFn = std::mem::transmute(self.slot(GET));
                let mut out: *mut c_void = std::ptr::null_mut();
                if f(self.0, pid, RENDER, ROLES[0], &mut out).is_err() || out.is_null() {
                    return String::new();
                }
                // Takes ownership of the returned string (freed when dropped).
                let s: HSTRING = std::mem::transmute(out);
                super::device_of_path(&s.to_string())
            }
        }
        pub fn set(&self, pid: u32, device: Option<&str>) -> windows::core::Result<()> {
            let path = device.filter(|d| !d.is_empty()).map(|d| HSTRING::from(super::policy_path(d))).unwrap_or_default();
            unsafe {
                let f: SetFn = std::mem::transmute(self.slot(SET));
                for role in ROLES {
                    f(self.0, pid, RENDER, role, std::mem::transmute_copy(&path)).ok()?;
                }
            }
            Ok(())
        }
    }

    impl Drop for Policy {
        fn drop(&mut self) {
            unsafe {
                let f: ReleaseFn = std::mem::transmute(self.slot(2));
                f(self.0);
            }
        }
    }
}

/// The speakers and headsets an app can be sent to.
#[tauri::command]
pub async fn mixer_devices() -> Vec<OutDevice> {
    tauri::async_runtime::spawn_blocking(|| {
        #[cfg(windows)]
        return win::devices().unwrap_or_default();
        #[cfg(not(windows))]
        Vec::new()
    })
    .await
    .unwrap_or_default()
}

/// Sends one app to a device (empty: Windows' default output again). Only when the user picks one in the mixer.
#[tauri::command]
pub async fn mixer_output(key: String, device: String) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || {
        #[cfg(windows)]
        return win::set_output(&key, Some(device.as_str()).filter(|d| !d.is_empty())).map_err(|e| e.to_string());
        #[cfg(not(windows))]
        Err::<(), String>(format!("not on this system ({key} {device})"))
    })
    .await
    .map_err(|e| e.to_string())?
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
        MixApp { key: key.into(), name: name.into(), path: String::new(), volume, muted, playing, output: String::new() }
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
    fn device_paths_go_both_ways() {
        let id = "{0.0.0.00000000}.{a1b2c3d4-0000-1111-2222-333344445555}";
        let p = policy_path(id);
        assert_eq!(p, r"\\?\SWD#MMDEVAPI#{0.0.0.00000000}.{a1b2c3d4-0000-1111-2222-333344445555}#{e6327cad-dcec-4949-ae8a-991e976a79d2}");
        assert_eq!(device_of_path(&p), id);
        assert_eq!(device_of_path(""), "");
        assert_eq!(device_of_path("garbage"), "");
    }
    /// Read-only: lists the outputs and which one each playing app is set to. Run by hand with --ignored.
    #[cfg(windows)]
    #[test]
    #[ignore]
    fn read_outputs() {
        for d in win::devices().expect("devices") {
            println!("device {:?} default={} id={}", d.name, d.default, d.id);
        }
        println!("policy available: {}", policy::Policy::new().is_some());
        for a in win::apps() {
            println!("app {} playing={} output={:?}", a.key, a.playing, a.output);
        }
    }
    /// Changes a real setting: sends Spotify to another output, reads it back, then puts it back on the default and
    /// reads again. Only with the user's OK; run by hand with --ignored.
    #[cfg(windows)]
    #[test]
    #[ignore]
    fn route_spotify_and_back() {
        let devs = win::devices().expect("devices");
        let other = devs.iter().find(|d| !d.default).expect("a second output");
        let out = |k: &str| win::apps().into_iter().find(|a| a.key == k).map(|a| a.output);
        println!("before: {:?}", out("spotify.exe"));
        win::set_output("spotify.exe", Some(&other.id)).expect("set");
        let moved = out("spotify.exe");
        println!("moved to {:?}: {}", other.name, moved.as_deref() == Some(other.id.as_str()));
        win::set_output("spotify.exe", None).expect("reset");
        println!("back to default: {:?}", out("spotify.exe"));
    }
    #[test]
    fn playing_first_then_by_name() {
        let mut rows = vec![row("b.exe", "beta", 1.0, false, false), row("a.exe", "Alpha", 1.0, false, false), row("z.exe", "Zed", 1.0, false, true)];
        order(&mut rows);
        assert_eq!(rows.iter().map(|r| r.name.as_str()).collect::<Vec<_>>(), ["Zed", "Alpha", "beta"]);
    }
}
