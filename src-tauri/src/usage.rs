//! How busy the PC is, for the usage widget and the "Running" list of quick search (Ctrl+Alt+F).
//! One sampler thread reads everything every second while someone is looking (a widget, the search box) and stops by
//! itself 15 s after the last look; while a game or video fills a screen it reads nothing. Reading only: the one thing
//! here that changes anything is `end_task`, which the person asks for app by app.
use serde::Serialize;
use std::collections::{HashMap, VecDeque};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Mutex;
use std::time::{Duration, Instant};

/// How often to read, as asked by whoever is looking (a widget's own setting; quick search asks for 1 s).
/// The quickest ask wins, until it has not been repeated for a while.
static WANT: Mutex<(Option<Instant>, u64)> = Mutex::new((None, 1000));
const FASTEST_MS: u64 = 1000;
const SLOWEST_MS: u64 = 5000;

/// The reading gap in ms to keep, after a look that asked for `want` ms (`now` is when; held = the gap kept so far).
pub fn next_gap(held: (Option<Instant>, u64), want: u64, now: Instant) -> (Option<Instant>, u64) {
    let want = want.clamp(FASTEST_MS, SLOWEST_MS);
    let lapsed = held.0.is_none_or(|at| now.duration_since(at) > Duration::from_millis(held.1 * 2 + 2000));
    if want <= held.1 || lapsed {
        (Some(now), want)
    } else {
        held
    }
}
const IDLE: Duration = Duration::from_secs(15);
/// One minute of history at one point a second (as often as Task Manager).
const KEEP: usize = 60;

#[derive(Serialize, Clone, Debug, Default, PartialEq)]
pub struct RunningApp {
    /// The program file's name, lower case ("chrome.exe"): what End task works on.
    pub exe: String,
    /// Every program file under this name (an app can run several, e.g. "EA" or Steam's helpers).
    pub exes: Vec<String>,
    /// What people call it ("Google Chrome"), from the file's description.
    pub name: String,
    pub path: String,
    /// Share of the whole processor, 0-100, all its processes together.
    pub cpu: f64,
    /// Memory it holds (private working set), MB.
    pub ram: f64,
    pub windows: usize,
    /// No window: in the notification area (tray) or running unseen.
    pub background: bool,
}

#[derive(Serialize, Clone, Debug, Default)]
pub struct Usage {
    pub cpu: f64,
    pub gpu: Option<f64>,
    pub ram: f64,
    pub ram_used_gb: f64,
    pub ram_total_gb: f64,
    pub disk: Option<f64>,
    /// Network, all connections together, KB/s.
    pub net_down: Option<f64>,
    pub net_up: Option<f64>,
    /// Graphics card memory in use, GB.
    pub vram_gb: Option<f64>,
    /// The graphics card's own memory, GB (the biggest card's, from DXGI).
    pub vram_total_gb: Option<f64>,
    /// °C. The graphics card's comes from Windows (as in Task Manager); the processor's only from HWiNFO when it runs.
    pub gpu_temp: Option<f64>,
    pub cpu_temp: Option<f64>,
    /// °C, the warmest drive (NVMe/SATA report it to Windows; no admin needed).
    pub disk_temp: Option<f64>,
    pub history: History,
    /// Open apps (with a window), busiest first.
    pub apps: Vec<RunningApp>,
    /// Not read just now: a full-screen game or video is in front.
    pub paused: bool,
    /// At least two readings taken (the first has no processor figures yet).
    pub ready: bool,
}

#[derive(Serialize, Clone, Debug, Default)]
pub struct History {
    pub cpu: VecDeque<f64>,
    pub gpu: VecDeque<f64>,
    pub ram: VecDeque<f64>,
}

static LAST: Mutex<Option<Usage>> = Mutex::new(None);
static ASKED: Mutex<Option<Instant>> = Mutex::new(None);
static RUNNING: AtomicBool = AtomicBool::new(false);

/// The latest reading; starts the sampler if it is not running.
/// Async: it runs off the main thread (a sync command runs on it, and widgets ask often).
#[tauri::command]
pub async fn usage_now(every_ms: Option<u64>) -> Usage {
    {
        let mut w = WANT.lock().unwrap();
        *w = next_gap(*w, every_ms.unwrap_or(1000), Instant::now());
    }
    *ASKED.lock().unwrap() = Some(Instant::now());
    if !RUNNING.swap(true, Ordering::SeqCst) {
        crate::diag::spawn("usage-sampler", sampler);
    }
    LAST.lock().unwrap().clone().unwrap_or_default()
}

fn sampler() {
    let mut s = Sampler::new();
    // A first reading at once and a second half a second later, so the list has figures quickly.
    s.read();
    std::thread::sleep(Duration::from_millis(500));
    loop {
        // Only a game in exclusive full screen pauses the readings: a full-screen window on one screen must not freeze
        // the widget showing on another.
        let paused = crate::island::exclusive_fullscreen();
        if paused {
            if let Some(u) = LAST.lock().unwrap().as_mut() {
                u.paused = true;
            }
        } else {
            let u = s.read();
            *LAST.lock().unwrap() = Some(u);
        }
        // Read first, then sleep: a lock taken inside the sleep call stays held for the whole sleep, and
        // usage_now (on the main thread) then waits on it, freezing the app.
        let gap = WANT.lock().unwrap().1;
        std::thread::sleep(Duration::from_millis(gap));
        let idle = ASKED.lock().unwrap().is_none_or(|t| t.elapsed() > IDLE);
        if idle {
            *LAST.lock().unwrap() = None;
            RUNNING.store(false, Ordering::SeqCst);
            return;
        }
    }
}

/// Programs from Windows itself, Desktop Studio and what runs as administrator (it can't be read) are left out of the
/// list: closing them by mistake would break things.
pub fn hidden(path: &str, windows_dir: &str) -> bool {
    let p = path.to_lowercase();
    p.is_empty()
        || (!windows_dir.is_empty() && p.starts_with(&format!("{}\\", windows_dir.to_lowercase().trim_end_matches('\\'))))
        || p.ends_with("\\desktop-studio.exe")
}

/// Background programs below this much memory (MB) are small helpers (crash reporters, updaters, command-line
/// tools), not apps people look for.
const SMALL_MB: f64 = 3.0;

/// One row per name (all of an app's files together), background helpers too small to matter left out.
pub fn tidy(list: Vec<RunningApp>) -> Vec<RunningApp> {
    let mut out: Vec<RunningApp> = Vec::new();
    for mut a in list {
        a.exes = vec![a.exe.clone()];
        let key = a.name.to_lowercase();
        match out.iter_mut().find(|o| o.name.to_lowercase() == key) {
            Some(o) => {
                o.cpu += a.cpu;
                o.ram += a.ram;
                o.windows += a.windows;
                o.background = o.windows == 0;
                if a.windows > 0 && o.exes.iter().all(|e| *e != a.exe) {
                    o.path = a.path.clone();
                }
                o.exes.push(a.exe);
            }
            None => out.push(a),
        }
    }
    out.retain(|a| !a.background || a.ram >= SMALL_MB || a.cpu >= 0.5);
    out
}

/// Busiest first: processor, then memory.
pub fn busiest_first(list: &mut [RunningApp]) {
    list.sort_by(|a, b| b.cpu.total_cmp(&a.cpu).then(b.ram.total_cmp(&a.ram)).then(a.name.cmp(&b.name)));
}

/// Share of the processor from two readings of processor time (100 ns units), over all its cores.
pub fn cpu_share(busy_100ns: u64, wall: Duration, cores: usize) -> f64 {
    let total = wall.as_secs_f64() * 1e7 * cores.max(1) as f64;
    if total <= 0.0 {
        0.0
    } else {
        (busy_100ns as f64 / total * 100.0).clamp(0.0, 100.0)
    }
}

/// GPU busy % the way Task Manager shows it: each engine adds up the share of every program using it, and the busiest
/// engine is the figure. `items` are counter instances like "pid_1234_luid_0x0_0x1_phys_0_eng_0_engtype_3D".
pub fn gpu_busy(items: &[(String, f64)]) -> Option<f64> {
    if items.is_empty() {
        return None;
    }
    let mut by: HashMap<&str, f64> = HashMap::new();
    for (name, v) in items {
        let key = name.find("luid_").map(|i| &name[i..]).unwrap_or(name);
        *by.entry(key).or_default() += v;
    }
    Some(by.values().cloned().fold(0.0, f64::max).clamp(0.0, 100.0))
}

/// Disk busy %: the busiest drive (Task Manager shows each drive; an average would hide a busy one).
pub fn disk_busy(items: &[(String, f64)]) -> Option<f64> {
    items.iter().filter(|(n, _)| n != "_Total").map(|(_, idle)| (100.0 - idle).clamp(0.0, 100.0)).reduce(f64::max)
}

/// Which HWiNFO reading is the processor's temperature (Intel: "CPU Package", AMD: "CPU (Tctl/Tdie)").
pub fn cpu_temp_label(label: &str) -> bool {
    let l = label.to_lowercase();
    ["cpu package", "cpu (tctl/tdie)", "tctl/tdie", "cpu die (average)", "cpu (tctl)"].iter().any(|w| l == *w || l.starts_with(w))
}

fn push(q: &mut VecDeque<f64>, v: f64) {
    q.push_back((v * 10.0).round() / 10.0);
    while q.len() > KEEP {
        q.pop_front();
    }
}

struct Sampler {
    at: Option<Instant>,
    sys: Option<(u64, u64)>,
    procs: HashMap<u32, u64>,
    names: HashMap<String, String>,
    history: History,
    reads: u32,
    /// Slow or slow-changing readings, kept between reads so the once-a-second figures stay cheap:
    /// the app list (every 2 s), temperatures (graphics card and processor every 2 s, drives every 10 s).
    apps: (Option<Instant>, Vec<RunningApp>),
    temps: (Option<Instant>, Option<f64>, Option<f64>),
    disk_temp: (Option<Instant>, Option<f64>),
    #[cfg(windows)]
    pdh: Option<win::Pdh>,
}

/// Whether a kept reading is older than `every` (or was never taken).
fn stale(at: Option<Instant>, now: Instant, every: Duration) -> bool {
    at.is_none_or(|a| now - a >= every)
}

impl Sampler {
    fn new() -> Self {
        Self {
            at: None,
            sys: None,
            procs: HashMap::new(),
            names: HashMap::new(),
            history: History::default(),
            reads: 0,
            apps: (None, vec![]),
            temps: (None, None, None),
            disk_temp: (None, None),
            #[cfg(windows)]
            pdh: win::Pdh::open(),
        }
    }

    #[cfg(not(windows))]
    fn read(&mut self) -> Usage {
        Usage::default()
    }

    #[cfg(windows)]
    fn read(&mut self) -> Usage {
        let now = Instant::now();
        self.at = Some(now);
        self.reads += 1;
        let cores = std::thread::available_parallelism().map(|n| n.get()).unwrap_or(1);

        let p = self.pdh.as_mut().map(|p| p.read()).unwrap_or_default();
        // Task Manager's figure ("% Processor Utility", which counts the boost clock); from processor times if unavailable.
        let times = match (win::system_times(), self.sys) {
            (Some((idle, total)), Some((pi, pt))) if total > pt => {
                let (di, dt) = (idle.saturating_sub(pi), total - pt);
                self.sys = Some((idle, total));
                (100.0 * (dt.saturating_sub(di)) as f64 / dt as f64).clamp(0.0, 100.0)
            }
            (now_t, _) => {
                self.sys = now_t;
                0.0
            }
        };
        let cpu = p.cpu.map(|c| c.clamp(0.0, 100.0)).unwrap_or(times);
        let (gpu, disk) = (p.gpu, p.disk);
        let (ram_used, ram_total) = win::memory();
        let ram = if ram_total > 0.0 { ram_used / ram_total * 100.0 } else { 0.0 };

        // The early reads always look, so the list has figures quickly.
        if self.reads <= 2 || stale(self.apps.0, now, Duration::from_millis(1900)) {
            let wall = self.apps.0.map(|a| now - a);
            let mut apps = win::processes(&mut self.procs, wall, cores, &mut self.names);
            busiest_first(&mut apps);
            self.apps = (Some(now), apps);
        }
        if stale(self.temps.0, now, Duration::from_millis(1900)) {
            self.temps = (Some(now), win::gpu_temp(), win::hwinfo_cpu_temp());
        }
        if stale(self.disk_temp.0, now, Duration::from_secs(10)) {
            self.disk_temp = (Some(now), win::disk_temp());
        }
        let apps = self.apps.1.clone();

        push(&mut self.history.cpu, cpu);
        push(&mut self.history.gpu, gpu.unwrap_or(0.0));
        push(&mut self.history.ram, ram);
        Usage {
            cpu,
            gpu,
            ram,
            ram_used_gb: ram_used,
            ram_total_gb: ram_total,
            disk,
            net_down: p.down,
            net_up: p.up,
            vram_gb: p.vram,
            vram_total_gb: win::vram_total_gb(),
            gpu_temp: self.temps.1,
            cpu_temp: self.temps.2,
            disk_temp: self.disk_temp.1,
            history: self.history.clone(),
            apps,
            paused: false,
            ready: self.reads >= 2,
        }
    }
}

/// Bring the app's window to the front (from the Running list).
#[tauri::command]
pub fn app_focus(exes: Vec<String>) -> bool {
    #[cfg(windows)]
    return exes.iter().any(|e| win::focus(e));
    #[cfg(not(windows))]
    false
}

/// End task. First politely (its windows are asked to close, so it can ask to save); `force` ends its processes at
/// once, unsaved work included: the page asks the person before that. Returns whether it is still running.
#[tauri::command]
pub async fn end_task(exes: Vec<String>, force: bool) -> Result<bool, String> {
    #[cfg(windows)]
    return tauri::async_runtime::spawn_blocking(move || {
        let mut still = false;
        for exe in &exes {
            still |= win::end(exe, force)?;
        }
        Ok(still)
    })
    .await
    .map_err(|e| e.to_string())?;
    #[cfg(not(windows))]
    Err("Windows only".into())
}

#[cfg(windows)]
pub mod win {
    use super::{cpu_share, cpu_temp_label, hidden, tidy, RunningApp};
    use std::collections::{HashMap, HashSet};
    use std::time::Duration;
    use windows::core::{BOOL, PCWSTR, PWSTR};
    use windows::Win32::Foundation::{CloseHandle, FILETIME, HANDLE, HWND, LPARAM, WPARAM};
    use windows::Win32::System::Diagnostics::ToolHelp::{CreateToolhelp32Snapshot, Process32FirstW, Process32NextW, PROCESSENTRY32W, TH32CS_SNAPPROCESS};
    use windows::Win32::System::Threading::{
        GetProcessTimes, GetSystemTimes, OpenProcess, QueryFullProcessImageNameW, TerminateProcess, PROCESS_NAME_WIN32, PROCESS_QUERY_LIMITED_INFORMATION,
        PROCESS_TERMINATE,
    };
    use windows::Win32::UI::WindowsAndMessaging::{
        EnumWindows, GetWindow, GetWindowLongW, GetWindowTextLengthW, GetWindowThreadProcessId, IsIconic, IsWindowVisible, PostMessageW, SetForegroundWindow,
        ShowWindow, GWL_EXSTYLE, GW_OWNER, SW_RESTORE, WM_CLOSE, WS_EX_TOOLWINDOW,
    };

    fn ft(f: FILETIME) -> u64 {
        ((f.dwHighDateTime as u64) << 32) | f.dwLowDateTime as u64
    }

    /// (idle, kernel + user) in 100 ns units.
    pub fn system_times() -> Option<(u64, u64)> {
        let (mut i, mut k, mut u) = (FILETIME::default(), FILETIME::default(), FILETIME::default());
        unsafe { GetSystemTimes(Some(&mut i), Some(&mut k), Some(&mut u)) }.ok()?;
        Some((ft(i), ft(k) + ft(u)))
    }

    /// (used, total) GB.
    pub fn memory() -> (f64, f64) {
        use windows::Win32::System::SystemInformation::{GlobalMemoryStatusEx, MEMORYSTATUSEX};
        let mut m = MEMORYSTATUSEX { dwLength: std::mem::size_of::<MEMORYSTATUSEX>() as u32, ..Default::default() };
        if unsafe { GlobalMemoryStatusEx(&mut m) }.is_err() {
            return (0.0, 0.0);
        }
        let g = (1u64 << 30) as f64;
        ((m.ullTotalPhys - m.ullAvailPhys) as f64 / g, m.ullTotalPhys as f64 / g)
    }

    fn windows_dir() -> String {
        std::env::var("SystemRoot").unwrap_or_else(|_| "C:\\Windows".into())
    }

    struct Handle(HANDLE);
    impl Drop for Handle {
        fn drop(&mut self) {
            unsafe {
                let _ = CloseHandle(self.0);
            }
        }
    }

    fn image(h: HANDLE) -> String {
        let mut buf = [0u16; 1024];
        let mut len = buf.len() as u32;
        if unsafe { QueryFullProcessImageNameW(h, PROCESS_NAME_WIN32, PWSTR(buf.as_mut_ptr()), &mut len) }.is_err() {
            return String::new();
        }
        String::from_utf16_lossy(&buf[..len as usize])
    }

    /// Every process: (pid, exe name lower case).
    fn all() -> Vec<(u32, String)> {
        let mut out = Vec::new();
        unsafe {
            let Ok(snap) = CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0) else { return out };
            let snap = Handle(snap);
            let mut e = PROCESSENTRY32W { dwSize: std::mem::size_of::<PROCESSENTRY32W>() as u32, ..Default::default() };
            let mut ok = Process32FirstW(snap.0, &mut e).is_ok();
            while ok {
                let n = e.szExeFile.iter().position(|&c| c == 0).unwrap_or(e.szExeFile.len());
                out.push((e.th32ProcessID, String::from_utf16_lossy(&e.szExeFile[..n]).to_lowercase()));
                ok = Process32NextW(snap.0, &mut e).is_ok();
            }
        }
        out
    }

    /// The windows a person sees as apps (in the taskbar / Alt+Tab): visible, not owned, not tool windows, titled,
    /// not hidden by Windows (cloaked: suspended Store apps, other desktops).
    pub fn app_windows() -> Vec<(HWND, u32)> {
        unsafe extern "system" fn each(h: HWND, l: LPARAM) -> BOOL {
            let out = &mut *(l.0 as *mut Vec<(HWND, u32)>);
            if IsWindowVisible(h).as_bool()
                && GetWindow(h, GW_OWNER).map_or(true, |o| o.is_invalid())
                && (GetWindowLongW(h, GWL_EXSTYLE) as u32 & WS_EX_TOOLWINDOW.0) == 0
                && GetWindowTextLengthW(h) > 0
                && !cloaked(h)
            {
                let mut pid = 0u32;
                GetWindowThreadProcessId(h, Some(&mut pid));
                out.push((h, pid));
            }
            BOOL(1)
        }
        let mut out: Vec<(HWND, u32)> = Vec::new();
        unsafe {
            let _ = EnumWindows(Some(each), LPARAM(&mut out as *mut _ as isize));
        }
        out
    }

    fn cloaked(h: HWND) -> bool {
        use windows::Win32::Graphics::Dwm::{DwmGetWindowAttribute, DWMWA_CLOAKED};
        let mut c = 0u32;
        unsafe { DwmGetWindowAttribute(h, DWMWA_CLOAKED, &mut c as *mut u32 as *mut _, 4) }.is_ok() && c != 0
    }

    /// The file's description ("Google Chrome"), else its name without ".exe".
    pub fn friendly(path: &str) -> String {
        use windows::Win32::Storage::FileSystem::{GetFileVersionInfoSizeW, GetFileVersionInfoW, VerQueryValueW};
        let stem = std::path::Path::new(path).file_stem().map(|s| s.to_string_lossy().to_string()).unwrap_or_default();
        let wide: Vec<u16> = path.encode_utf16().chain([0]).collect();
        unsafe {
            let size = GetFileVersionInfoSizeW(PCWSTR(wide.as_ptr()), None);
            if size == 0 {
                return stem;
            }
            let mut data = vec![0u8; size as usize];
            if GetFileVersionInfoW(PCWSTR(wide.as_ptr()), Some(0), size, data.as_mut_ptr() as *mut _).is_err() {
                return stem;
            }
            // The first language the file lists.
            let mut p: *mut std::ffi::c_void = std::ptr::null_mut();
            let mut len = 0u32;
            let q: Vec<u16> = "\\VarFileInfo\\Translation".encode_utf16().chain([0]).collect();
            if !VerQueryValueW(data.as_ptr() as *const _, PCWSTR(q.as_ptr()), &mut p, &mut len).as_bool() || len < 4 {
                return stem;
            }
            let (lang, cp) = (*(p as *const u16), *(p as *const u16).add(1));
            let q: Vec<u16> = format!("\\StringFileInfo\\{lang:04x}{cp:04x}\\FileDescription").encode_utf16().chain([0]).collect();
            if !VerQueryValueW(data.as_ptr() as *const _, PCWSTR(q.as_ptr()), &mut p, &mut len).as_bool() || len < 2 {
                return stem;
            }
            // Up to the first end mark: some files give a length past it (with leftovers after).
            let raw = std::slice::from_raw_parts(p as *const u16, len as usize);
            let s = String::from_utf16_lossy(&raw[..raw.iter().position(|&c| c == 0).unwrap_or(raw.len())]).trim().to_string();
            if s.is_empty() {
                stem
            } else {
                s
            }
        }
    }

    /// Open apps with their processor share and memory. `prev` keeps each process's processor time for the next call.
    pub fn processes(prev: &mut HashMap<u32, u64>, wall: Option<Duration>, cores: usize, names: &mut HashMap<String, String>) -> Vec<RunningApp> {
        use windows::Win32::System::ProcessStatus::{GetProcessMemoryInfo, PROCESS_MEMORY_COUNTERS, PROCESS_MEMORY_COUNTERS_EX2};
        let wins = app_windows();
        let with_window: HashSet<u32> = wins.iter().map(|w| w.1).collect();
        let win_dir = windows_dir();
        let mut by: HashMap<String, RunningApp> = HashMap::new();
        let mut shown: HashSet<String> = HashSet::new();
        // Background apps: this person's own (same sign-in session), not services and not the WebView2 engine that
        // many apps share (ending it would break all of them).
        let mine = session(std::process::id());
        let mut own: HashSet<String> = HashSet::new();
        let mut next = HashMap::new();
        for (pid, exe) in all() {
            if pid == 0 {
                continue;
            }
            let Ok(h) = (unsafe { OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, false, pid) }) else { continue };
            let h = Handle(h);
            let path = image(h.0);
            if hidden(&path, &win_dir) {
                continue;
            }
            let (mut c, mut e, mut k, mut u) = (FILETIME::default(), FILETIME::default(), FILETIME::default(), FILETIME::default());
            let busy = if unsafe { GetProcessTimes(h.0, &mut c, &mut e, &mut k, &mut u) }.is_ok() { ft(k) + ft(u) } else { 0 };
            next.insert(pid, busy);
            let cpu = match (wall, prev.get(&pid)) {
                (Some(w), Some(&b0)) => cpu_share(busy.saturating_sub(b0), w, cores),
                _ => 0.0,
            };
            let mut m = PROCESS_MEMORY_COUNTERS_EX2 { cb: std::mem::size_of::<PROCESS_MEMORY_COUNTERS_EX2>() as u32, ..Default::default() };
            let ram = if unsafe { GetProcessMemoryInfo(h.0, &mut m as *mut _ as *mut PROCESS_MEMORY_COUNTERS, m.cb) }.is_ok() {
                m.PrivateWorkingSetSize as f64 / (1u64 << 20) as f64
            } else {
                0.0
            };
            let a = by.entry(exe.clone()).or_insert_with(|| RunningApp { exe: exe.clone(), path: path.clone(), ..Default::default() });
            a.cpu += cpu;
            a.ram += ram;
            if with_window.contains(&pid) {
                a.windows += wins.iter().filter(|w| w.1 == pid).count();
                a.path = path; // the process with the window: its file and icon
                shown.insert(exe);
            } else if mine.is_some() && session(pid) == mine && exe != "msedgewebview2.exe" {
                own.insert(exe);
            }
        }
        *prev = next;
        let list: Vec<RunningApp> = by
            .into_values()
            .filter(|a| shown.contains(&a.exe) || own.contains(&a.exe))
            .map(|mut a| {
                a.background = a.windows == 0;
                // Looked up only for apps with a window (reading a file's details takes time; there are hundreds of processes).
                a.name = names.entry(a.path.to_lowercase()).or_insert_with(|| friendly(&a.path)).clone();
                a.cpu = (a.cpu * 10.0).round() / 10.0;
                a.ram = a.ram.round();
                a
            })
            .collect();
        tidy(list)
    }

    fn session(pid: u32) -> Option<u32> {
        use windows::Win32::System::RemoteDesktop::ProcessIdToSessionId;
        let mut s = 0u32;
        unsafe { ProcessIdToSessionId(pid, &mut s) }.ok().map(|_| s)
    }

    fn kill(pids: &[u32]) {
        for pid in pids {
            if let Ok(h) = unsafe { OpenProcess(PROCESS_TERMINATE, false, *pid) } {
                let h = Handle(h);
                let _ = unsafe { TerminateProcess(h.0, 1) };
            }
        }
    }

    fn gone(exe: &str, tenths: u32) -> bool {
        for _ in 0..tenths {
            std::thread::sleep(Duration::from_millis(100));
            if pids_of(exe).is_empty() {
                return true;
            }
        }
        false
    }

    /// Processes of this program that may be touched (not Windows', not admin ones, not ours).
    fn pids_of(exe: &str) -> Vec<u32> {
        let win_dir = windows_dir();
        let exe = exe.to_lowercase();
        all()
            .into_iter()
            .filter(|(pid, e)| *pid != 0 && *e == exe)
            .filter(|(pid, _)| {
                unsafe { OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, false, *pid) }.map(|h| !hidden(&image(Handle(h).0), &win_dir)).unwrap_or(false)
            })
            .map(|(pid, _)| pid)
            .collect()
    }

    pub fn focus(exe: &str) -> bool {
        let pids: HashSet<u32> = pids_of(exe).into_iter().collect();
        let Some((h, _)) = app_windows().into_iter().find(|w| pids.contains(&w.1)) else { return false };
        unsafe {
            if IsIconic(h).as_bool() {
                let _ = ShowWindow(h, SW_RESTORE);
            }
            SetForegroundWindow(h).as_bool()
        }
    }

    pub fn end(exe: &str, force: bool) -> Result<bool, String> {
        let pids = pids_of(exe);
        if pids.is_empty() {
            return Ok(false);
        }
        let windows_of = |pids: &[u32]| {
            let set: HashSet<u32> = pids.iter().copied().collect();
            app_windows().into_iter().filter(|w| set.contains(&w.1)).map(|w| w.0).collect::<Vec<_>>()
        };
        let open = windows_of(&pids);
        // Ended like Task Manager does. A window gets asked first, so it can ask to save; an app with no window left
        // (in the tray, or that only hid its window when asked) has nothing to save and is ended right away.
        if force || open.is_empty() {
            kill(&pids);
            return Ok(!gone(exe, 20));
        }
        for h in open {
            let _ = unsafe { PostMessageW(Some(h), WM_CLOSE, WPARAM(0), LPARAM(0)) };
        }
        if gone(exe, 25) {
            return Ok(false);
        }
        let left = pids_of(exe);
        if windows_of(&left).is_empty() {
            kill(&left);
            return Ok(!gone(exe, 20));
        }
        Ok(true) // a window is still up: probably asking to save; the page offers Force close
    }

    /// GPU busy % (3D engines, as Task Manager's main graph) and disk busy %.
    pub struct Pdh {
        q: isize,
        cpu: isize,
        gpu: isize,
        disk: isize,
        down: isize,
        up: isize,
        vram: isize,
    }
    #[derive(Default)]
    pub struct Readings {
        pub cpu: Option<f64>,
        pub gpu: Option<f64>,
        pub disk: Option<f64>,
        pub down: Option<f64>,
        pub up: Option<f64>,
        pub vram: Option<f64>,
    }
    impl Pdh {
        pub fn open() -> Option<Self> {
            use windows::Win32::System::Performance::{PdhAddEnglishCounterW, PdhCollectQueryData, PdhOpenQueryW, PDH_HCOUNTER, PDH_HQUERY};
            unsafe {
                let mut q = PDH_HQUERY::default();
                if PdhOpenQueryW(PCWSTR::null(), 0, &mut q) != 0 {
                    return None;
                }
                let add = |path: &str| {
                    let w: Vec<u16> = path.encode_utf16().chain([0]).collect();
                    let mut c = Default::default();
                    if PdhAddEnglishCounterW(q, PCWSTR(w.as_ptr()), 0, &mut c) == 0 {
                        c
                    } else {
                        Default::default()
                    }
                };
                let cpu = add(r"\Processor Information(_Total)\% Processor Utility");
                let gpu = add(r"\GPU Engine(*)\Utilization Percentage");
                let disk = add(r"\PhysicalDisk(*)\% Idle Time");
                let down = add(r"\Network Interface(*)\Bytes Received/sec");
                let up = add(r"\Network Interface(*)\Bytes Sent/sec");
                let vram = add(r"\GPU Adapter Memory(*)\Dedicated Usage");
                let _ = PdhCollectQueryData(q);
                let h = |c: PDH_HCOUNTER| std::mem::transmute::<PDH_HCOUNTER, isize>(c);
                Some(Self { q: std::mem::transmute::<PDH_HQUERY, isize>(q), cpu: h(cpu), gpu: h(gpu), disk: h(disk), down: h(down), up: h(up), vram: h(vram) })
            }
        }
        pub fn read(&mut self) -> Readings {
            use windows::Win32::System::Performance::{
                PdhCollectQueryData, PdhGetFormattedCounterArrayW, PDH_FMT_COUNTERVALUE_ITEM_W, PDH_FMT_DOUBLE, PDH_HCOUNTER, PDH_HQUERY,
            };
            unsafe {
                if PdhCollectQueryData(std::mem::transmute::<isize, PDH_HQUERY>(self.q)) != 0 {
                    return Readings::default();
                }
                let items = |c: isize| -> Option<Vec<(String, f64)>> {
                    if c == 0 {
                        return None;
                    }
                    let c: PDH_HCOUNTER = std::mem::transmute(c);
                    let (mut size, mut n) = (0u32, 0u32);
                    let _ = PdhGetFormattedCounterArrayW(c, PDH_FMT_DOUBLE, &mut size, &mut n, None);
                    if size == 0 {
                        return None;
                    }
                    let mut buf = vec![0u8; size as usize];
                    if PdhGetFormattedCounterArrayW(c, PDH_FMT_DOUBLE, &mut size, &mut n, Some(buf.as_mut_ptr() as *mut PDH_FMT_COUNTERVALUE_ITEM_W)) != 0 {
                        return None;
                    }
                    let items = std::slice::from_raw_parts(buf.as_ptr() as *const PDH_FMT_COUNTERVALUE_ITEM_W, n as usize);
                    Some(
                        items
                            .iter()
                            .filter(|i| i.FmtValue.CStatus == 0)
                            .map(|i| (i.szName.to_string().unwrap_or_default(), i.FmtValue.Anonymous.doubleValue))
                            .collect(),
                    )
                };
                let sum = |c: isize| items(c).map(|v| v.iter().map(|x| x.1).sum::<f64>());
                let gpu = items(self.gpu).and_then(|v| super::gpu_busy(&v));
                let disk = items(self.disk).and_then(|v| super::disk_busy(&v));
                let kb = |v: f64| (v / 1024.0 * 10.0).round() / 10.0;
                Readings {
                    cpu: sum(self.cpu),
                    gpu,
                    disk,
                    down: sum(self.down).map(kb),
                    up: sum(self.up).map(kb),
                    vram: items(self.vram)
                        .map(|v| {
                            // Only the card whose total is shown; all cards when its name is not found.
                            let card = vram_card();
                            let mine: Vec<f64> = v.iter().filter(|x| card.as_ref().is_some_and(|c| x.0.to_lowercase().contains(c))).map(|x| x.1).collect();
                            if mine.is_empty() {
                                v.iter().map(|x| x.1).sum::<f64>()
                            } else {
                                mine.iter().sum()
                            }
                        })
                        .map(|b| (b / (1u64 << 30) as f64 * 100.0).round() / 100.0),
                }
            }
        }
    }
    impl Drop for Pdh {
        fn drop(&mut self) {
            use windows::Win32::System::Performance::{PdhCloseQuery, PDH_HQUERY};
            unsafe {
                let _ = PdhCloseQuery(std::mem::transmute::<isize, PDH_HQUERY>(self.q));
            }
        }
    }

    // The graphics card's temperature, the way Task Manager reads it (D3DKMT, gdi32). Tenths of a degree; 0 = none.
    #[repr(C)]
    #[derive(Default, Clone, Copy)]
    struct AdapterInfo {
        h_adapter: u32,
        luid_low: u32,
        luid_high: i32,
        sources: u32,
        precise: i32,
    }
    #[repr(C)]
    struct EnumAdapters2 {
        count: u32,
        adapters: *mut AdapterInfo,
    }
    #[repr(C)]
    struct QueryAdapterInfo {
        h_adapter: u32,
        kind: u32,
        data: *mut std::ffi::c_void,
        size: u32,
    }
    #[repr(C)]
    #[derive(Default)]
    struct PerfData {
        physical_adapter_index: u32,
        memory_frequency: u64,
        max_memory_frequency: u64,
        max_memory_frequency_oc: u64,
        memory_bandwidth: u64,
        pcie_bandwidth: u64,
        fan_rpm: u32,
        power: u32,
        temperature: u32,
        power_state_override: u8,
    }
    #[link(name = "gdi32")]
    extern "system" {
        fn D3DKMTEnumAdapters2(p: *mut EnumAdapters2) -> i32;
        fn D3DKMTQueryAdapterInfo(p: *mut QueryAdapterInfo) -> i32;
        fn D3DKMTCloseAdapter(p: *mut u32) -> i32;
    }
    const ADAPTER_PERF_DATA: u32 = 62;

    pub fn gpu_temp() -> Option<f64> {
        unsafe {
            let mut e = EnumAdapters2 { count: 0, adapters: std::ptr::null_mut() };
            if D3DKMTEnumAdapters2(&mut e) != 0 || e.count == 0 {
                return None;
            }
            let mut list = vec![AdapterInfo::default(); e.count as usize];
            e.adapters = list.as_mut_ptr();
            if D3DKMTEnumAdapters2(&mut e) != 0 {
                return None;
            }
            let mut best: Option<f64> = None;
            for a in list.iter_mut().take(e.count as usize) {
                let mut perf = PerfData::default();
                let mut q = QueryAdapterInfo {
                    h_adapter: a.h_adapter,
                    kind: ADAPTER_PERF_DATA,
                    data: &mut perf as *mut _ as *mut _,
                    size: std::mem::size_of::<PerfData>() as u32,
                };
                if D3DKMTQueryAdapterInfo(&mut q) == 0 && perf.temperature > 0 && perf.temperature < 1500 {
                    let t = perf.temperature as f64 / 10.0;
                    best = Some(best.map_or(t, |b: f64| b.max(t)));
                }
                D3DKMTCloseAdapter(&mut a.h_adapter);
            }
            best
        }
    }

    /// The biggest hardware graphics card: its own memory in GB and its LUID as Windows' counters name it
    /// ("luid_0x00000000_0x0000d1f2"), so used and total memory come from the same card on PCs with two.
    /// Kept once found; looked for again while not found.
    fn main_card() -> Option<(f64, String)> {
        use windows::Win32::Graphics::Dxgi::{CreateDXGIFactory1, IDXGIFactory1, DXGI_ADAPTER_FLAG_SOFTWARE};
        static CARD: std::sync::Mutex<Option<(f64, String)>> = std::sync::Mutex::new(None);
        if let Some(c) = CARD.lock().unwrap().clone() {
            return Some(c);
        }
        let found = unsafe {
            let f: IDXGIFactory1 = CreateDXGIFactory1().ok()?;
            let mut best: Option<(u64, String)> = None;
            let mut i = 0;
            while let Ok(a) = f.EnumAdapters1(i) {
                i += 1;
                if let Ok(d) = a.GetDesc1() {
                    let mem = d.DedicatedVideoMemory as u64;
                    if d.Flags & DXGI_ADAPTER_FLAG_SOFTWARE.0 as u32 == 0 && best.as_ref().is_none_or(|b| mem > b.0) {
                        let luid = format!("luid_0x{:08x}_0x{:08x}", d.AdapterLuid.HighPart as u32, d.AdapterLuid.LowPart);
                        best = Some((mem, luid));
                    }
                }
            }
            best.filter(|b| b.0 > 0).map(|(m, l)| ((m as f64 / (1u64 << 30) as f64 * 10.0).round() / 10.0, l))
        };
        *CARD.lock().unwrap() = found.clone();
        found
    }

    pub fn vram_total_gb() -> Option<f64> {
        main_card().map(|c| c.0)
    }

    pub fn vram_card() -> Option<String> {
        main_card().map(|c| c.1)
    }

    /// The warmest drive's temperature, as Task Manager reads it: IOCTL_STORAGE_QUERY_PROPERTY with
    /// StorageDeviceTemperatureProperty. The drive is opened with no access rights, so no admin is needed.
    pub fn disk_temp() -> Option<f64> {
        use windows::Win32::Storage::FileSystem::{CreateFileW, FILE_FLAGS_AND_ATTRIBUTES, FILE_SHARE_READ, FILE_SHARE_WRITE, OPEN_EXISTING};
        use windows::Win32::System::IO::DeviceIoControl;
        const IOCTL_STORAGE_QUERY_PROPERTY: u32 = 0x002D_1400;
        const DEVICE_TEMPERATURE: u32 = 52;
        // Which drives open is found once: opening an empty card-reader slot every 10 s can be slow.
        static DRIVES: std::sync::OnceLock<Vec<u32>> = std::sync::OnceLock::new();
        let drives = DRIVES.get_or_init(|| {
            (0..8u32)
                .filter(|n| {
                    let path: Vec<u16> = format!(r"\\.\PhysicalDrive{n}").encode_utf16().chain([0]).collect();
                    unsafe {
                        CreateFileW(PCWSTR(path.as_ptr()), 0, FILE_SHARE_READ | FILE_SHARE_WRITE, None, OPEN_EXISTING, FILE_FLAGS_AND_ATTRIBUTES(0), None)
                            .map(|h| drop(Handle(h)))
                            .is_ok()
                    }
                })
                .collect()
        });
        let mut best: Option<f64> = None;
        for &n in drives {
            let path: Vec<u16> = format!(r"\\.\PhysicalDrive{n}").encode_utf16().chain([0]).collect();
            unsafe {
                let Ok(h) = CreateFileW(PCWSTR(path.as_ptr()), 0, FILE_SHARE_READ | FILE_SHARE_WRITE, None, OPEN_EXISTING, FILE_FLAGS_AND_ATTRIBUTES(0), None)
                else {
                    continue;
                };
                let h = Handle(h);
                let mut query = [0u8; 12];
                query[..4].copy_from_slice(&DEVICE_TEMPERATURE.to_le_bytes());
                let mut out = [0u8; 512];
                let mut got = 0u32;
                let ok = DeviceIoControl(
                    h.0,
                    IOCTL_STORAGE_QUERY_PROPERTY,
                    Some(query.as_ptr() as _),
                    12,
                    Some(out.as_mut_ptr() as _),
                    out.len() as u32,
                    Some(&mut got),
                    None,
                )
                .is_ok();
                // STORAGE_TEMPERATURE_DATA_DESCRIPTOR: info count at 12, first STORAGE_TEMPERATURE_INFO at 24 (temperature at +2).
                if ok && got >= 48 && u16::from_le_bytes([out[12], out[13]]) > 0 {
                    let t = i16::from_le_bytes([out[26], out[27]]) as f64;
                    if t > 0.0 && t < 120.0 && best.is_none_or(|b| t > b) {
                        best = Some(t);
                    }
                }
            }
        }
        best
    }

    /// HWiNFO's shared memory (when it runs with "Shared Memory Support" on): the processor's temperature.
    pub fn hwinfo_cpu_temp() -> Option<f64> {
        use windows::Win32::System::Memory::{MapViewOfFile, OpenFileMappingW, UnmapViewOfFile, FILE_MAP_READ, MEMORY_MAPPED_VIEW_ADDRESS};
        unsafe {
            let name: Vec<u16> = "Global\\HWiNFO_SENS_SM2".encode_utf16().chain([0]).collect();
            let map = Handle(OpenFileMappingW(FILE_MAP_READ.0, false, PCWSTR(name.as_ptr())).ok()?);
            let view = MapViewOfFile(map.0, FILE_MAP_READ, 0, 0, 0);
            if view.Value.is_null() {
                return None;
            }
            let base = view.Value as *const u8;
            let u32_at = |o: usize| std::ptr::read_unaligned(base.add(o) as *const u32);
            let mut out = None;
            // Header: signature, version, revision, poll time (8), sensor offset/size/count, reading offset/size/count.
            if u32_at(0) == 0x5369_5748 {
                let (off, size, n) = (u32_at(32) as usize, u32_at(36) as usize, u32_at(40) as usize);
                for i in 0..n.min(4096) {
                    let r = base.add(off + i * size);
                    if std::ptr::read_unaligned(r as *const u32) != 1 {
                        continue; // not a temperature
                    }
                    let label = |o: usize| {
                        let s = std::slice::from_raw_parts(r.add(o), 128);
                        String::from_utf8_lossy(&s[..s.iter().position(|&c| c == 0).unwrap_or(128)]).to_string()
                    };
                    if cpu_temp_label(&label(12)) || cpu_temp_label(&label(140)) {
                        let v = std::ptr::read_unaligned(r.add(284) as *const f64);
                        if v > 0.0 && v < 150.0 {
                            out = Some((v * 10.0).round() / 10.0);
                            break;
                        }
                    }
                }
            }
            let _ = UnmapViewOfFile(MEMORY_MAPPED_VIEW_ADDRESS { Value: view.Value });
            out
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn quickest_ask_wins_until_it_stops() {
        let t0 = Instant::now();
        let s = super::next_gap((None, 1000), 3000, t0);
        assert_eq!(s.1, 3000);
        let s = super::next_gap(s, 1000, t0 + Duration::from_millis(100));
        assert_eq!(s.1, 1000);
        // A slower look does not slow it down while the quick one keeps asking...
        let s = super::next_gap(s, 3000, t0 + Duration::from_millis(600));
        assert_eq!(s.1, 1000);
        // ...but once the quick one is gone, the slower one takes over.
        let s = super::next_gap(s, 3000, t0 + Duration::from_secs(5));
        assert_eq!(s.1, 3000);
        assert_eq!(super::next_gap(s, 10, t0 + Duration::from_secs(6)).1, 1000);
        assert_eq!(super::next_gap((None, 1000), 60_000, t0).1, 5000);
    }

    #[test]
    fn gpu_like_task_manager() {
        let it = |n: &str, v: f64| (n.to_string(), v);
        // Two programs on the 3D engine add up; the video engine is less busy; the figure is the busiest engine.
        let v = [
            it("pid_1_luid_0x0_0x1_phys_0_eng_0_engtype_3D", 30.0),
            it("pid_2_luid_0x0_0x1_phys_0_eng_0_engtype_3D", 25.0),
            it("pid_2_luid_0x0_0x1_phys_0_eng_3_engtype_VideoDecode", 40.0),
        ];
        assert_eq!(gpu_busy(&v), Some(55.0));
        assert_eq!(gpu_busy(&[]), None);
    }

    #[test]
    fn busiest_disk() {
        let v = [("0 C:".to_string(), 90.0), ("1 D:".to_string(), 40.0), ("_Total".to_string(), 65.0)];
        assert_eq!(disk_busy(&v), Some(60.0));
    }

    #[test]
    fn windows_own_programs_and_ours_are_left_out() {
        assert!(hidden("C:\\Windows\\explorer.exe", "C:\\Windows"));
        assert!(hidden("c:\\windows\\System32\\svchost.exe", "C:\\WINDOWS\\"));
        assert!(hidden("", "C:\\Windows"));
        assert!(hidden("C:\\Program Files\\Desktop Studio\\desktop-studio.exe", "C:\\Windows"));
        assert!(!hidden("C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe", "C:\\Windows"));
        assert!(!hidden("C:\\WindowsApps\\x.exe", "C:\\Windows"));
    }

    #[test]
    fn one_row_per_app_and_small_helpers_left_out() {
        let app = |exe: &str, name: &str, ram: f64, windows: usize| RunningApp {
            exe: exe.into(),
            name: name.into(),
            ram,
            windows,
            background: windows == 0,
            ..Default::default()
        };
        let l = tidy(vec![
            app("ea.exe", "EA", 22.0, 0),
            app("eabackground.exe", "EA", 99.0, 0),
            app("crash.exe", "Crash Handler", 0.5, 0),
            app("tiny.exe", "Tiny window", 0.5, 1),
        ]);
        assert_eq!(l.len(), 2);
        assert_eq!(l[0].exes, ["ea.exe", "eabackground.exe"]);
        assert_eq!(l[0].ram, 121.0);
        assert_eq!(l[1].name, "Tiny window"); // an app with a window always shows
    }

    #[test]
    fn busiest_comes_first() {
        let app = |n: &str, cpu: f64, ram: f64| RunningApp { exe: n.into(), name: n.into(), cpu, ram, ..Default::default() };
        let mut l = vec![app("a", 1.0, 900.0), app("b", 12.0, 100.0), app("c", 1.0, 2000.0)];
        busiest_first(&mut l);
        assert_eq!(l.iter().map(|a| a.name.as_str()).collect::<Vec<_>>(), ["b", "c", "a"]);
    }

    #[test]
    fn processor_share_is_over_all_cores() {
        // 1 s of processor time in 2 s on 4 cores = 12.5 %.
        assert!((cpu_share(10_000_000, Duration::from_secs(2), 4) - 12.5).abs() < 1e-9);
        assert_eq!(cpu_share(5, Duration::ZERO, 4), 0.0);
        assert_eq!(cpu_share(u64::MAX / 2, Duration::from_secs(1), 1), 100.0);
    }

    #[test]
    fn hwinfo_processor_temperature_names() {
        assert!(cpu_temp_label("CPU Package"));
        assert!(cpu_temp_label("CPU (Tctl/Tdie)"));
        assert!(!cpu_temp_label("GPU Temperature"));
        assert!(!cpu_temp_label("Motherboard"));
    }
}
