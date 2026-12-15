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
#[allow(clippy::needless_return, reason = "the cfg(windows) branch returns early and the non-Windows stub follows it")]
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
#[allow(clippy::needless_return, reason = "the cfg(windows) branch returns early and the non-Windows stub follows it")]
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
#[allow(clippy::needless_return, reason = "the cfg(windows) branch returns early and the non-Windows stub follows it")]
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
    use windows::core::Interface;
    use windows::core::HSTRING;
    use windows::Win32::Foundation::CloseHandle;
    use windows::Win32::Media::Audio::Endpoints::IAudioEndpointVolume;
    use windows::Win32::Media::Audio::{
        eCapture, eMultimedia, eRender, AudioSessionStateActive, IAudioSessionControl2, IAudioSessionManager2, IMMDeviceEnumerator, MMDeviceEnumerator,
        DEVICE_STATE_ACTIVE,
    };
    use windows::Win32::System::Com::{CoCreateInstance, CoInitializeEx, CLSCTX_ALL, COINIT_MULTITHREADED};
    use windows::Win32::System::Power::{GetSystemPowerStatus, SYSTEM_POWER_STATUS};
    use windows::Win32::System::Registry::{RegCloseKey, RegEnumKeyExW, RegGetValueW, RegOpenKeyExW, HKEY, HKEY_CURRENT_USER, KEY_READ, RRF_RT_REG_QWORD};
    use windows::Win32::System::Threading::{OpenProcess, QueryFullProcessImageNameW, PROCESS_NAME_WIN32, PROCESS_QUERY_LIMITED_INFORMATION};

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
        RegGetValueW(k, &HSTRING::from(sub), &HSTRING::from(name), RRF_RT_REG_QWORD, None, Some(&mut v as *mut u64 as *mut _), Some(&mut size)).ok().ok()?;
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

    /// Every device of one kind (microphones or speakers) that is plugged in and on, with its id. A PC often has
    /// several (a USB mic and the webcam's; speakers and a headset) and an app such as Discord may use any of them,
    /// not only the default one: the mute buttons cover them all.
    unsafe fn endpoints(flow: windows::Win32::Media::Audio::EDataFlow) -> windows::core::Result<Vec<(String, IAudioEndpointVolume)>> {
        let _ = CoInitializeEx(None, COINIT_MULTITHREADED);
        let all: IMMDeviceEnumerator = CoCreateInstance(&MMDeviceEnumerator, None, CLSCTX_ALL)?;
        let devices = all.EnumAudioEndpoints(flow, DEVICE_STATE_ACTIVE)?;
        let mut out = Vec::new();
        for i in 0..devices.GetCount()? {
            let Ok(d) = devices.Item(i) else { continue };
            let id = d
                .GetId()
                .ok()
                .and_then(|p| {
                    let s = p.to_string().ok();
                    windows::Win32::System::Com::CoTaskMemFree(Some(p.0 as *const _));
                    s
                })
                .unwrap_or_default();
            if let Ok(v) = d.Activate::<IAudioEndpointVolume>(CLSCTX_ALL, None) {
                out.push((id, v));
            }
        }
        Ok(out)
    }

    /// The microphones that were there when the notch's mute button muted them; None when it did not (or unmuted).
    /// A microphone plugged in later is muted too while this holds. One the user turns on again elsewhere is left on.
    static MIC_HELD: std::sync::Mutex<Option<std::collections::HashSet<String>>> = std::sync::Mutex::new(None);

    /// Muted only when every microphone is. None when there is none. Read every few seconds while the notch shows the
    /// microphone: that is also when a newly plugged microphone gets muted.
    pub unsafe fn mic_muted() -> Option<bool> {
        let mics = endpoints(eCapture).ok()?;
        if let Ok(mut held) = MIC_HELD.lock() {
            if let Some(known) = held.as_mut() {
                for (id, v) in &mics {
                    if known.insert(id.clone()) {
                        let _ = v.SetMute(true, std::ptr::null());
                    }
                }
                // Every microphone turned on again elsewhere (Windows' settings): the button's mute is over.
                if !mics.is_empty() && mics.iter().all(|(_, v)| v.GetMute().is_ok_and(|m| !m.as_bool())) {
                    *held = None;
                }
            }
        }
        let states: Vec<bool> = mics.iter().filter_map(|(_, v)| v.GetMute().ok().map(|b| b.as_bool())).collect();
        (!states.is_empty()).then(|| states.iter().all(|&m| m))
    }

    pub unsafe fn set_mic_mute(mute: bool) -> windows::core::Result<bool> {
        let mics = endpoints(eCapture)?;
        for (_, v) in &mics {
            let _ = v.SetMute(mute, std::ptr::null());
        }
        if let Ok(mut held) = MIC_HELD.lock() {
            *held = mute.then(|| mics.iter().map(|(id, _)| id.clone()).collect());
        }
        Ok(mic_muted().unwrap_or(false))
    }

    /// The speakers or headphones Windows plays to now (the same one the taskbar's volume shows).
    pub unsafe fn speaker() -> windows::core::Result<IAudioEndpointVolume> {
        let _ = CoInitializeEx(None, COINIT_MULTITHREADED);
        let all: IMMDeviceEnumerator = CoCreateInstance(&MMDeviceEnumerator, None, CLSCTX_ALL)?;
        all.GetDefaultAudioEndpoint(eRender, eMultimedia)?.Activate::<IAudioEndpointVolume>(CLSCTX_ALL, None)
    }

    pub unsafe fn volume() -> Option<super::Volume> {
        let v = speaker().ok()?;
        Some(super::Volume { level: v.GetMasterVolumeLevelScalar().ok()?, muted: v.GetMute().ok()?.as_bool() })
    }

    /// The level is the default speakers' (as the taskbar's slider). Mute covers every speaker and headset that is on,
    /// so an app playing to another one (Discord on a headset) goes quiet too. Raising the volume also unmutes them all.
    pub unsafe fn set_volume(level: Option<f32>, mute: Option<bool>) -> windows::core::Result<()> {
        let v = speaker()?;
        let all = |m: bool| {
            for (_, o) in endpoints(eRender).unwrap_or_default() {
                let _ = o.SetMute(m, std::ptr::null());
            }
        };
        if let Some(l) = level {
            v.SetMasterVolumeLevelScalar(l.clamp(0.0, 1.0), std::ptr::null())?;
            if l > 0.0 && mute.is_none() {
                all(false);
            }
        }
        if let Some(m) = mute {
            v.SetMute(m, std::ptr::null())?;
            all(m);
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

/// The keyboard language of the window in use (its two-letter code, "ar", "en") and whether Caps Lock is on,
/// for the notch to show when either changes. Reading only.
#[derive(serde::Serialize, Clone, Debug, Default)]
pub struct Keys {
    pub lang: String,
    pub caps: bool,
    /// The input thread of the window in use: each window keeps its own language, so a switch of windows is not a change.
    pub win: u32,
}

#[derive(PartialEq)]
struct KeysCmp(String, bool, u32);

static KEYS_ON: std::sync::atomic::AtomicBool = std::sync::atomic::AtomicBool::new(false);
static KEYS_RUNNING: std::sync::atomic::AtomicBool = std::sync::atomic::AtomicBool::new(false);

static VOL_ON: std::sync::atomic::AtomicBool = std::sync::atomic::AtomicBool::new(false);
static RESEND: std::sync::atomic::AtomicBool = std::sync::atomic::AtomicBool::new(false);

/// One light thread for the closed notch's pop-ups: the keyboard language, Caps Lock and the volume, read 20 times a
/// second and told to the notch only when one changes ("island-keys", "island-volume").
/// - The language is read directly (GetKeyboardLayout of the window in use).
/// - Caps Lock: read once through the main thread (the toggle is kept per input thread), then flipped on each press of
///   the key seen with GetAsyncKeyState; read again through the main thread only when the window in use changes.
///   Never a timer on the main thread.
/// - The volume: one audio endpoint kept open (looked up again every few seconds, in case the device changed), read
///   five times a second. Nothing else is created per read.
/// Stops when the page switches it off, or when the notch window is gone.
#[tauri::command]
pub fn island_keys_watch(app: tauri::AppHandle, on: bool, volume: Option<bool>) {
    use std::sync::atomic::Ordering;
    use tauri::{Emitter, Manager};
    KEYS_ON.store(on, Ordering::SeqCst);
    VOL_ON.store(on && volume.unwrap_or(false), Ordering::SeqCst);
    if !on {
        return;
    }
    if KEYS_RUNNING.swap(true, Ordering::SeqCst) {
        RESEND.store(true, Ordering::SeqCst); // a page that just started needs the current state
        return;
    }
    crate::diag::spawn("keys-watch", move || {
        let caps_main = |app: &tauri::AppHandle| -> Option<bool> {
            let (tx, rx) = std::sync::mpsc::channel();
            app.run_on_main_thread(move || {
                let _ = tx.send(island_keys().caps);
            })
            .ok()?;
            rx.recv_timeout(std::time::Duration::from_millis(500)).ok()
        };
        let mut caps = caps_main(&app).unwrap_or(false);
        let (mut down, mut tid) = (caps_held(), 0u32);
        let mut last: Option<KeysCmp> = None;
        #[cfg(windows)]
        let mut speaker: Option<windows::Win32::Media::Audio::Endpoints::IAudioEndpointVolume> = None;
        let mut last_vol: Option<Volume> = None;
        let mut tick: u32 = 0;
        while KEYS_ON.load(Ordering::SeqCst) && app.get_webview_window("island").is_some() {
            if RESEND.swap(false, Ordering::SeqCst) {
                last = None;
                last_vol = None;
            }
            let (lang, win) = lang_now();
            let held = caps_held();
            if held && !down {
                caps = !caps;
            }
            down = held;
            if win != tid {
                tid = win;
                if let Some(c) = caps_main(&app) {
                    caps = c;
                }
            }
            let now = KeysCmp(lang.clone(), caps, win);
            if last.as_ref() != Some(&now) {
                last = Some(now);
                let _ = app.emit_to("island", "island-keys", Keys { lang, caps, win });
            }
            #[cfg(windows)]
            if VOL_ON.load(Ordering::SeqCst) && tick.is_multiple_of(2) {
                if tick.is_multiple_of(50) {
                    speaker = None;
                }
                if speaker.is_none() {
                    speaker = unsafe { win::speaker().ok() };
                }
                let v =
                    speaker.as_ref().and_then(|s| unsafe { Some(Volume { level: s.GetMasterVolumeLevelScalar().ok()?, muted: s.GetMute().ok()?.as_bool() }) });
                match v {
                    Some(v) => {
                        if last_vol.is_none_or(|o| (o.level - v.level).abs() > 0.004 || o.muted != v.muted) {
                            last_vol = Some(v);
                            let _ = app.emit_to("island", "island-volume", v);
                        }
                    }
                    None => speaker = None,
                }
            }
            tick = tick.wrapping_add(1);
            // 10 times a second: Caps Lock and the language still show at once; 20 cost the app a noticeable share of its CPU.
            std::thread::sleep(std::time::Duration::from_millis(100));
        }
        KEYS_RUNNING.store(false, Ordering::SeqCst);
        if KEYS_ON.load(Ordering::SeqCst) && app.get_webview_window("island").is_some() {
            island_keys_watch(app, true, Some(VOL_ON.load(Ordering::SeqCst)));
        }
    });
}

fn caps_held() -> bool {
    #[cfg(windows)]
    unsafe {
        use windows::Win32::UI::Input::KeyboardAndMouse::{GetAsyncKeyState, VK_CAPITAL};
        return (GetAsyncKeyState(VK_CAPITAL.0 as i32) as u16 & 0x8000) != 0;
    }
    #[allow(unreachable_code)]
    false
}

/// The language of the window in use and its input thread.
fn lang_now() -> (String, u32) {
    #[cfg(windows)]
    unsafe {
        use windows::Win32::Globalization::{LCIDToLocaleName, LOCALE_ALLOW_NEUTRAL_NAMES};
        use windows::Win32::UI::Input::KeyboardAndMouse::GetKeyboardLayout;
        use windows::Win32::UI::WindowsAndMessaging::{GetForegroundWindow, GetWindowThreadProcessId};
        let tid = GetWindowThreadProcessId(GetForegroundWindow(), None);
        let langid = (GetKeyboardLayout(tid).0 as usize & 0xFFFF) as u32;
        let mut buf = [0u16; 85];
        let n = if langid == 0 { 0 } else { LCIDToLocaleName(langid, Some(&mut buf), LOCALE_ALLOW_NEUTRAL_NAMES) };
        let name = String::from_utf16_lossy(&buf[..(n.max(1) as usize - 1)]);
        return (name.split('-').next().unwrap_or("").to_lowercase(), tid);
    }
    #[allow(unreachable_code)]
    (String::new(), 0)
}

#[tauri::command]
pub fn island_keys() -> Keys {
    let (lang, win) = lang_now();
    #[cfg(windows)]
    unsafe {
        use windows::Win32::UI::Input::KeyboardAndMouse::{GetKeyState, VK_CAPITAL};
        return Keys { lang, caps: GetKeyState(VK_CAPITAL.0 as i32) & 1 != 0, win };
    }
    #[allow(unreachable_code)]
    Keys { lang, caps: false, win }
}
