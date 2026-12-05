//! Small facts for the notch / island: the battery, which apps are using the microphone or the camera right now,
//! and the microphone's mute switch. Everything is read from what Windows already keeps; nothing is listened to.
//! It changes only the microphones' mute switch and the sound volume, and only when the user presses or drags in the island.
use serde::Serialize;

#[derive(Serialize, Default)]
pub struct Battery {
    percent: u8,
    charging: bool,
    plugged: bool,
}

#[derive(Serialize, Default)]
pub struct Status {
    /// None on a PC without a battery.
    battery: Option<Battery>,
    /// Names of the apps using the microphone / camera now (Windows' own privacy record).
    mic: Vec<String>,
    camera: Vec<String>,
    /// None when there is no microphone.
    #[serde(rename = "micMuted")]
    mic_muted: Option<bool>,
}

#[tauri::command]
pub async fn island_status(battery: bool, privacy: bool) -> Status {
    tauri::async_runtime::spawn_blocking(move || {
        let mut s = Status::default();
        #[cfg(windows)]
        unsafe {
            if battery {
                s.battery = win::battery();
            }
            if privacy {
                // Live audio sessions on every microphone first: newer Windows builds no longer keep the record below.
                s.mic = win::recording().unwrap_or_default();
                for app in win::users("microphone") {
                    if !s.mic.iter().any(|a| a.eq_ignore_ascii_case(&app)) {
                        s.mic.push(app);
                    }
                }
                s.camera = win::users("webcam");
                s.mic_muted = win::mic_muted();
            }
        }
        #[cfg(not(windows))]
        let _ = (battery, privacy);
        s
    })
    .await
    .unwrap_or_default()
}

/// Mutes or unmutes every microphone. Returns the state they are in afterwards.
#[tauri::command]
pub async fn mic_mute(mute: bool) -> Result<bool, String> {
    tauri::async_runtime::spawn_blocking(move || {
        #[cfg(windows)]
        unsafe {
            return win::set_mic_mute(mute).map_err(|e| e.to_string());
        }
        #[cfg(not(windows))]
        Err::<bool, String>(format!("not on this system ({mute})"))
    })
    .await
    .map_err(|e| e.to_string())?
}

/// The PC's sound volume (0..1) and mute switch, for the slider in the notch / island.
#[derive(Serialize, Clone, Copy)]
pub struct Volume {
    level: f32,
    muted: bool,
}

/// None when there is no sound device.
#[tauri::command]
pub async fn volume_get() -> Option<Volume> {
    tauri::async_runtime::spawn_blocking(|| {
        #[cfg(windows)]
        unsafe {
            return win::volume();
        }
        #[cfg(not(windows))]
        None
    })
    .await
    .ok()
    .flatten()
}

/// Sets the volume and/or the mute switch (only when the user moves the slider or presses the button).
#[tauri::command]
pub async fn volume_set(level: Option<f32>, mute: Option<bool>) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || {
        #[cfg(windows)]
        unsafe {
            return win::set_volume(level, mute).map_err(|e| e.to_string());
        }
        #[cfg(not(windows))]
        Err::<(), String>(format!("not on this system ({level:?} {mute:?})"))
    })
    .await
    .map_err(|e| e.to_string())?
}

/// "C:#Program Files#Discord#app#Discord.exe" -> "Discord"; "Microsoft.WindowsCamera_8wekyb3d8bbwe" -> "WindowsCamera".
pub fn app_name(key: &str, packaged: bool) -> String {
    if packaged {
        let id = key.split('_').next().unwrap_or(key);
        id.rsplit('.').next().unwrap_or(id).to_string()
    } else {
        let file = key.rsplit(['#', '\\', '/']).next().unwrap_or(key);
        let stem = file.strip_suffix(".exe").or_else(|| file.strip_suffix(".EXE")).unwrap_or(file);
        // "WhatsApp.Root" -> "WhatsApp"
        stem.split('.').next().unwrap_or(stem).to_string()
    }
}

#[cfg(windows)]
mod win {
    use super::{app_name, Battery};
    use windows::core::HSTRING;
    use windows::Win32::Media::Audio::Endpoints::IAudioEndpointVolume;
    use windows::core::Interface;
    use windows::Win32::Foundation::CloseHandle;
    use windows::Win32::Media::Audio::{
        eCapture, eMultimedia, eRender, AudioSessionStateActive, IAudioSessionControl2, IAudioSessionManager2, IMMDeviceEnumerator,
        MMDeviceEnumerator, DEVICE_STATE_ACTIVE,
    };
    use windows::Win32::System::Threading::{OpenProcess, QueryFullProcessImageNameW, PROCESS_NAME_WIN32, PROCESS_QUERY_LIMITED_INFORMATION};
    use windows::Win32::System::Com::{CoCreateInstance, CoInitializeEx, CLSCTX_ALL, COINIT_MULTITHREADED};
    use windows::Win32::System::Power::{GetSystemPowerStatus, SYSTEM_POWER_STATUS};
    use windows::Win32::System::Registry::{
        RegCloseKey, RegEnumKeyExW, RegGetValueW, RegOpenKeyExW, HKEY, HKEY_CURRENT_USER, KEY_READ, RRF_RT_REG_QWORD,
    };

    pub unsafe fn battery() -> Option<Battery> {
        let mut p = SYSTEM_POWER_STATUS::default();
        GetSystemPowerStatus(&mut p).ok()?;
        // 128: no battery. 255: unknown.
        if p.BatteryFlag & 128 != 0 || p.BatteryFlag == 255 || p.BatteryLifePercent > 100 {
            return None;
        }
        Some(Battery { percent: p.BatteryLifePercent, charging: p.BatteryFlag & 8 != 0, plugged: p.ACLineStatus == 1 })
    }

    const STORE: &str = r"Software\Microsoft\Windows\CurrentVersion\CapabilityAccessManager\ConsentStore\";

    unsafe fn open(path: &str) -> Option<HKEY> {
        let mut k = HKEY::default();
        RegOpenKeyExW(HKEY_CURRENT_USER, &HSTRING::from(path), Some(0), KEY_READ, &mut k).ok().ok()?;
        Some(k)
    }

    unsafe fn subkeys(k: HKEY) -> Vec<String> {
        let mut out = Vec::new();
        for i in 0.. {
            let mut buf = [0u16; 512];
            let mut len = buf.len() as u32;
            if RegEnumKeyExW(k, i, Some(windows::core::PWSTR(buf.as_mut_ptr())), &mut len, None, None, None, None).is_err() {
                break;
            }
            out.push(String::from_utf16_lossy(&buf[..len as usize]));
        }
        out
    }

    unsafe fn qword(k: HKEY, sub: &str, name: &str) -> Option<u64> {
        let mut v = 0u64;
        let mut size = 8u32;
        RegGetValueW(k, &HSTRING::from(sub), &HSTRING::from(name), RRF_RT_REG_QWORD, None, Some(&mut v as *mut u64 as *mut _), Some(&mut size))
            .ok()
            .ok()?;
        Some(v)
    }

    /// In use now = started and not stopped yet.
    unsafe fn in_use(k: HKEY, sub: &str) -> bool {
        qword(k, sub, "LastUsedTimeStart").unwrap_or(0) > 0 && qword(k, sub, "LastUsedTimeStop") == Some(0)
    }

    /// Apps using a capability ("microphone", "webcam") right now, from Windows' privacy record.
    pub unsafe fn users(what: &str) -> Vec<String> {
        let mut out = Vec::new();
        let Some(root) = open(&format!("{STORE}{what}")) else { return out };
        for sub in subkeys(root) {
            if sub == "NonPackaged" {
                if let Some(np) = open(&format!("{STORE}{what}\\NonPackaged")) {
                    for app in subkeys(np) {
                        if in_use(np, &app) {
                            out.push(app_name(&app, false));
                        }
                    }
                    let _ = RegCloseKey(np);
                }
            } else if in_use(root, &sub) {
                out.push(app_name(&sub, true));
            }
        }
        let _ = RegCloseKey(root);
        out.sort();
        out.dedup();
        out
    }

    unsafe fn process_name(pid: u32) -> Option<String> {
        let h = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, false, pid).ok()?;
        let mut buf = [0u16; 512];
        let mut len = buf.len() as u32;
        let ok = QueryFullProcessImageNameW(h, PROCESS_NAME_WIN32, windows::core::PWSTR(buf.as_mut_ptr()), &mut len).is_ok();
        let _ = CloseHandle(h);
        ok.then(|| app_name(&String::from_utf16_lossy(&buf[..len as usize]), false))
    }

    /// Apps recording from any microphone right now (their audio session is active). Documented WASAPI, works on all builds.
    pub unsafe fn recording() -> windows::core::Result<Vec<String>> {
        let _ = CoInitializeEx(None, COINIT_MULTITHREADED);
        let all: IMMDeviceEnumerator = CoCreateInstance(&MMDeviceEnumerator, None, CLSCTX_ALL)?;
        let devices = all.EnumAudioEndpoints(eCapture, DEVICE_STATE_ACTIVE)?;
        let me = std::process::id();
        let mut out = Vec::new();
        for i in 0..devices.GetCount()? {
            let Ok(manager) = devices.Item(i).and_then(|d| d.Activate::<IAudioSessionManager2>(CLSCTX_ALL, None)) else { continue };
            let Ok(list) = manager.GetSessionEnumerator() else { continue };
            for j in 0..list.GetCount().unwrap_or(0) {
                let Ok(session) = list.GetSession(j) else { continue };
                if session.GetState().ok() != Some(AudioSessionStateActive) {
                    continue;
                }
                let Ok(s2) = session.cast::<IAudioSessionControl2>() else { continue };
                let pid = s2.GetProcessId().unwrap_or(0);
                if pid == 0 || pid == me {
                    continue;
                }
                if let Some(name) = process_name(pid) {
                    out.push(name);
                }
            }
        }
        out.sort();
        out.dedup();
        Ok(out)
    }

    /// Every microphone that is plugged in and on. A PC often has two (a USB mic and the webcam's, or one
    /// device seen twice) and an app may use any of them, not only the default one: the button covers them all.
    unsafe fn mics() -> windows::core::Result<Vec<IAudioEndpointVolume>> {
        let _ = CoInitializeEx(None, COINIT_MULTITHREADED);
        let all: IMMDeviceEnumerator = CoCreateInstance(&MMDeviceEnumerator, None, CLSCTX_ALL)?;
        let devices = all.EnumAudioEndpoints(eCapture, DEVICE_STATE_ACTIVE)?;
        let mut out = Vec::new();
        for i in 0..devices.GetCount()? {
            if let Ok(v) = devices.Item(i).and_then(|d| d.Activate::<IAudioEndpointVolume>(CLSCTX_ALL, None)) {
                out.push(v);
            }
        }
        Ok(out)
    }

    /// Muted only when every microphone is. None when there is none.
    pub unsafe fn mic_muted() -> Option<bool> {
        let states: Vec<bool> = mics().ok()?.iter().filter_map(|v| v.GetMute().ok().map(|b| b.as_bool())).collect();
        (!states.is_empty()).then(|| states.iter().all(|&m| m))
    }

    pub unsafe fn set_mic_mute(mute: bool) -> windows::core::Result<bool> {
        for v in mics()? {
            let _ = v.SetMute(mute, std::ptr::null());
        }
        Ok(mic_muted().unwrap_or(false))
    }

    /// The speakers or headphones Windows plays to now (the same one the taskbar's volume shows).
    unsafe fn speaker() -> windows::core::Result<IAudioEndpointVolume> {
        let _ = CoInitializeEx(None, COINIT_MULTITHREADED);
        let all: IMMDeviceEnumerator = CoCreateInstance(&MMDeviceEnumerator, None, CLSCTX_ALL)?;
        all.GetDefaultAudioEndpoint(eRender, eMultimedia)?.Activate::<IAudioEndpointVolume>(CLSCTX_ALL, None)
    }

    pub unsafe fn volume() -> Option<super::Volume> {
        let v = speaker().ok()?;
        Some(super::Volume { level: v.GetMasterVolumeLevelScalar().ok()?, muted: v.GetMute().ok()?.as_bool() })
    }

    /// Raising the volume also unmutes, like the taskbar's slider.
    pub unsafe fn set_volume(level: Option<f32>, mute: Option<bool>) -> windows::core::Result<()> {
        let v = speaker()?;
        if let Some(l) = level {
            v.SetMasterVolumeLevelScalar(l.clamp(0.0, 1.0), std::ptr::null())?;
            if l > 0.0 && mute.is_none() {
                let _ = v.SetMute(false, std::ptr::null());
            }
        }
        if let Some(m) = mute {
            v.SetMute(m, std::ptr::null())?;
        }
        Ok(())
    }

}

#[cfg(test)]
mod tests {
    use super::app_name;

    #[test]
    fn names() {
        assert_eq!(app_name("C:#Program Files#Discord#app-1.0#Discord.exe", false), "Discord");
        assert_eq!(app_name("Microsoft.WindowsCamera_8wekyb3d8bbwe", true), "WindowsCamera");
        assert_eq!(app_name("Zoom", true), "Zoom");
        assert_eq!(app_name(r"C:\Program Files\WindowsApps\WhatsApp\WhatsApp.Root.exe", false), "WhatsApp");
    }
}
