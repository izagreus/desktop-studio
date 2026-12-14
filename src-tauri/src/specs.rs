//! The PC's parts and who made them, for the PC parts widget: processor, graphics cards, memory, motherboard, drives
//! and Windows. Read without admin rights from the registry, DXGI, the SMBIOS table Windows keeps, and the drives' own
//! descriptions. Nothing is written anywhere.
use serde::Serialize;
use std::sync::Mutex;
use std::time::{Duration, Instant};

#[derive(Serialize, Clone, Debug, Default, PartialEq)]
pub struct Part {
    /// cpu, gpu, ram, board, pc, disk, os
    pub kind: String,
    /// The company by its usual short name ("MSI", "Samsung"); None when it can't be told.
    pub brand: Option<String>,
    pub name: String,
    /// "6 cores · 12 threads", "20 GB", "2 × 16 GB · 3600 MT/s", "1 TB · NVMe".
    pub detail: Option<String>,
}

static CACHE: Mutex<Option<(Instant, Vec<Part>)>> = Mutex::new(None);

/// The parts, read again at most every 10 minutes (a drive may be plugged in).
#[tauri::command]
pub async fn pc_specs() -> Vec<Part> {
    if let Some((at, p)) = CACHE.lock().unwrap().as_ref() {
        if at.elapsed() < Duration::from_secs(600) && !p.is_empty() {
            return p.clone();
        }
    }
    let parts = tauri::async_runtime::spawn_blocking(read).await.unwrap_or_default();
    *CACHE.lock().unwrap() = Some((Instant::now(), parts.clone()));
    parts
}

/// Puts text on the clipboard (the widget lives behind the icons, so its page can't do it itself).
/// Async: waiting for a busy clipboard must not hold the main thread.
#[tauri::command]
pub async fn copy_text(text: String) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || put_clipboard(text)).await.map_err(|e| e.to_string())?
}

fn put_clipboard(text: String) -> Result<(), String> {
    const CF_UNICODETEXT: u32 = 13;
    let w: Vec<u8> = text.encode_utf16().chain([0]).flat_map(|c| c.to_le_bytes()).collect();
    put_formats(vec![(CF_UNICODETEXT, w)])
}

/// Files on the clipboard the way Explorer's Copy puts them (paste in a folder, a chat, an email copies them).
#[tauri::command]
pub async fn copy_files(paths: Vec<String>) -> Result<(), String> {
    let paths: Vec<String> = paths.into_iter().map(|p| p.trim().to_string()).filter(|p| !p.is_empty() && std::path::Path::new(p).exists()).collect();
    if paths.is_empty() {
        return Err("It is not there any more".into());
    }
    tauri::async_runtime::spawn_blocking(move || put_formats(file_formats(&paths))).await.map_err(|e| e.to_string())?
}

/// CF_HDROP (a DROPFILES header, then each path in UTF-16 with a 0, then one more 0) and "Preferred DropEffect" = copy.
fn file_formats(paths: &[String]) -> Vec<(u32, Vec<u8>)> {
    const CF_HDROP: u32 = 15;
    let mut drop: Vec<u8> = Vec::new();
    for v in [20u32, 0, 0, 0, 1] {
        drop.extend_from_slice(&v.to_le_bytes()); // pFiles = 20, pt = (0, 0), fNC = 0, fWide = 1
    }
    for p in paths {
        drop.extend(p.encode_utf16().chain([0]).flat_map(|c| c.to_le_bytes()));
    }
    drop.extend_from_slice(&[0, 0]);
    let mut out = vec![(CF_HDROP, drop)];
    if let Some(effect) = registered("Preferred DropEffect") {
        out.push((effect, 1u32.to_le_bytes().to_vec())); // DROPEFFECT_COPY
    }
    out
}

fn registered(name: &str) -> Option<u32> {
    #[cfg(windows)]
    unsafe {
        let n = windows::core::HSTRING::from(name);
        let id = windows::Win32::System::DataExchange::RegisterClipboardFormatW(&n);
        return (id != 0).then_some(id);
    }
    #[allow(unreachable_code)]
    {
        let _ = name;
        None
    }
}

fn put_formats(items: Vec<(u32, Vec<u8>)>) -> Result<(), String> {
    #[cfg(windows)]
    unsafe {
        use windows::Win32::Foundation::{GlobalFree, HANDLE, HGLOBAL};
        use windows::Win32::System::DataExchange::{CloseClipboard, EmptyClipboard, OpenClipboard, SetClipboardData};
        use windows::Win32::System::Memory::{GlobalAlloc, GlobalLock, GlobalUnlock, GMEM_MOVEABLE};
        let mut opened = false;
        for _ in 0..10 {
            if OpenClipboard(None).is_ok() {
                opened = true;
                break;
            }
            std::thread::sleep(Duration::from_millis(30)); // another app may hold it for a moment
        }
        if !opened {
            return Err("The clipboard is busy".into());
        }
        let done = (|| -> Result<(), String> {
            EmptyClipboard().map_err(|e| e.to_string())?;
            for (format, bytes) in &items {
                let h: HGLOBAL = GlobalAlloc(GMEM_MOVEABLE, bytes.len()).map_err(|e| e.to_string())?;
                let p = GlobalLock(h) as *mut u8;
                if p.is_null() {
                    let _ = GlobalFree(Some(h));
                    return Err("Out of memory".into());
                }
                std::ptr::copy_nonoverlapping(bytes.as_ptr(), p, bytes.len());
                let _ = GlobalUnlock(h);
                if let Err(e) = SetClipboardData(*format, Some(HANDLE(h.0))) {
                    let _ = GlobalFree(Some(h));
                    return Err(e.to_string());
                }
                // the clipboard owns this one now
            }
            Ok(())
        })();
        let _ = CloseClipboard();
        return done;
    }
    #[allow(unreachable_code)]
    {
        let _ = items;
        Err("Not supported here".into())
    }
}

/// A maker's usual short name, found in a name such as "Micro-Star International Co., Ltd." or "Samsung SSD 970".
pub fn brand_of(text: &str) -> Option<String> {
    const B: &[(&str, &str)] = &[
        ("micro-star", "MSI"),
        ("msi", "MSI"),
        ("asustek", "ASUS"),
        ("asus", "ASUS"),
        ("rog", "ASUS"),
        ("gigabyte", "Gigabyte"),
        ("aorus", "Gigabyte"),
        ("asrock", "ASRock"),
        ("biostar", "Biostar"),
        ("advanced micro devices", "AMD"),
        ("amd", "AMD"),
        ("radeon", "AMD"),
        ("ryzen", "AMD"),
        ("intel", "Intel"),
        ("nvidia", "NVIDIA"),
        ("geforce", "NVIDIA"),
        ("samsung", "Samsung"),
        ("kingston", "Kingston"),
        ("hyperx", "Kingston"),
        ("corsair", "Corsair"),
        ("g.skill", "G.Skill"),
        ("g skill", "G.Skill"),
        ("crucial", "Crucial"),
        ("micron", "Micron"),
        ("sk hynix", "SK hynix"),
        ("hynix", "SK hynix"),
        ("western digital", "WD"),
        ("wdc", "WD"),
        ("seagate", "Seagate"),
        ("toshiba", "Toshiba"),
        ("kioxia", "Kioxia"),
        ("sandisk", "SanDisk"),
        ("adata", "ADATA"),
        ("xpg", "ADATA"),
        ("teamgroup", "TeamGroup"),
        ("team group", "TeamGroup"),
        ("patriot", "Patriot"),
        ("lexar", "Lexar"),
        ("phison", "Phison"),
        ("lenovo", "Lenovo"),
        ("dell", "Dell"),
        ("alienware", "Dell"),
        ("hewlett", "HP"),
        ("hp", "HP"),
        ("acer", "Acer"),
        ("razer", "Razer"),
        ("microsoft", "Microsoft"),
        ("huawei", "Huawei"),
        ("xiaomi", "Xiaomi"),
        ("apple", "Apple"),
        ("evga", "EVGA"),
        ("zotac", "Zotac"),
        ("sapphire", "Sapphire"),
        ("xfx", "XFX"),
        ("powercolor", "PowerColor"),
        ("palit", "Palit"),
    ];
    let t = text.to_ascii_lowercase();
    let b = t.as_bytes();
    let edge = |i: usize| i >= b.len() || !b[i].is_ascii_alphanumeric();
    for (key, name) in B {
        let mut from = 0;
        while let Some(p) = t[from..].find(key) {
            let at = from + p;
            if (at == 0 || edge(at - 1)) && edge(at + key.len()) {
                return Some((*name).to_string());
            }
            from = at + 1;
        }
    }
    // Model numbers that start with the maker's code.
    let u = text.trim().to_ascii_uppercase();
    let starts = |p: &str| u.starts_with(p) && u[p.len()..].chars().next().is_some_and(|c| c.is_ascii_digit() || c == '-');
    if u.starts_with("WDS") || u.starts_with("WD_") || starts("WD") {
        return Some("WD".into());
    }
    if starts("ST") {
        return Some("Seagate".into());
    }
    if starts("CT") || starts("BL") {
        return Some("Crucial".into());
    }
    if u.starts_with("MZ") || u.starts_with("M378") || u.starts_with("M471") {
        return Some("Samsung".into());
    }
    if u.starts_with("HFM") || u.starts_with("HFS") || u.starts_with("HMA") || u.starts_with("HMC") {
        return Some("SK hynix".into());
    }
    if u.starts_with("F4-") || u.starts_with("F5-") || u.starts_with("F3-") {
        return Some("G.Skill".into());
    }
    if u.starts_with("CMK") || u.starts_with("CMW") || u.starts_with("CMH") || u.starts_with("CMT") {
        return Some("Corsair".into());
    }
    if u.starts_with("HKED") {
        return Some("HIKSEMI".into());
    }
    if u.starts_with("KHX") || u.starts_with("KF") || u.starts_with("SNV") || u.starts_with("SA400") {
        return Some("Kingston".into());
    }
    jedec(&u)
}

/// Memory makers' JEDEC codes, which some boards report instead of a name ("04CD" is G.Skill).
fn jedec(u: &str) -> Option<String> {
    let h: String = u.chars().filter(|c| c.is_ascii_hexdigit()).collect();
    if h.len() < 4 || h.len() != u.trim().len() {
        return None;
    }
    let k = &h[..4];
    let name = match k {
        "04CD" | "CD04" => "G.Skill",
        "029E" | "9E02" | "8A9E" => "Corsair",
        "0198" | "9801" => "Kingston",
        "80CE" | "CE00" | "00CE" => "Samsung",
        "80AD" | "AD00" | "00AD" => "SK hynix",
        "802C" | "2C00" | "002C" => "Micron",
        "859B" | "9B85" => "Crucial",
        "04EF" | "EF04" => "TeamGroup",
        "04CB" | "CB04" => "ADATA",
        "0215" | "1502" => "Patriot",
        _ => return None,
    };
    Some(name.into())
}

/// Text boards use when nothing was filled in.
fn placeholder(s: &str) -> bool {
    let l = s.trim().to_ascii_lowercase();
    l.is_empty()
        || [
            "to be filled",
            "system product name",
            "system manufacturer",
            "default string",
            "not specified",
            "unknown",
            "o.e.m.",
            "undefined",
            "not applicable",
            "none",
        ]
        .iter()
        .any(|p| l.contains(p))
}

#[derive(Debug, Default, PartialEq)]
pub struct Dimm {
    pub size_mb: u64,
    pub maker: String,
    pub part: String,
    pub speed: u32,
    pub kind: u8,
}

#[derive(Debug, Default, PartialEq)]
pub struct Smbios {
    pub board: Option<(String, String)>,
    pub system: Option<(String, String)>,
    pub cores: Option<u32>,
    pub threads: Option<u32>,
    pub memory: Vec<Dimm>,
}

/// Reads the SMBIOS structures (the table only, without Windows' 8-byte header).
pub fn parse_smbios(t: &[u8]) -> Smbios {
    let mut out = Smbios::default();
    let mut i = 0usize;
    while i + 4 <= t.len() {
        let (typ, len) = (t[i], t[i + 1] as usize);
        if len < 4 || i + len > t.len() {
            break;
        }
        let mut j = i + len;
        while j + 1 < t.len() && !(t[j] == 0 && t[j + 1] == 0) {
            j += 1;
        }
        let strings: Vec<String> =
            if j > i + len { t[i + len..j].split(|&c| c == 0).map(|s| String::from_utf8_lossy(s).trim().to_string()).collect() } else { vec![] };
        let s = &t[i..i + len];
        let st = |o: usize| -> String { s.get(o).and_then(|&k| if k == 0 { None } else { strings.get(k as usize - 1).cloned() }).unwrap_or_default() };
        let u16_at = |o: usize| -> Option<u16> { (o + 1 < s.len()).then(|| u16::from_le_bytes([s[o], s[o + 1]])) };
        let u32_at = |o: usize| -> Option<u32> { (o + 3 < s.len()).then(|| u32::from_le_bytes([s[o], s[o + 1], s[o + 2], s[o + 3]])) };
        match typ {
            1 if out.system.is_none() => out.system = Some((st(4), st(5))),
            2 if out.board.is_none() => out.board = Some((st(4), st(5))),
            4 if out.cores.is_none() => {
                let mut cores = s.get(0x23).map(|&c| c as u32).filter(|&c| c > 0);
                let mut threads = s.get(0x25).map(|&c| c as u32).filter(|&c| c > 0);
                if cores == Some(0xFF) {
                    cores = u16_at(0x2A).map(|c| c as u32);
                }
                if threads == Some(0xFF) {
                    threads = u16_at(0x2E).map(|c| c as u32);
                }
                out.cores = cores;
                out.threads = threads;
            }
            17 => {
                let size = u16_at(0x0C).unwrap_or(0);
                let mb = match size {
                    0 | 0xFFFF => 0,
                    0x7FFF => u32_at(0x1C).unwrap_or(0) as u64 & 0x7FFF_FFFF,
                    s if s & 0x8000 != 0 => (s & 0x7FFF) as u64 / 1024,
                    s => s as u64,
                };
                if mb > 0 {
                    let speed = u16_at(0x20).filter(|&v| v > 0 && v != 0xFFFF).or(u16_at(0x15).filter(|&v| v > 0 && v != 0xFFFF)).unwrap_or(0) as u32;
                    out.memory.push(Dimm { size_mb: mb, maker: st(0x17), part: st(0x1A), speed, kind: s.get(0x12).copied().unwrap_or(0) });
                }
            }
            127 => break,
            _ => {}
        }
        i = j + 2;
    }
    out
}

fn ddr(kind: u8) -> Option<&'static str> {
    Some(match kind {
        0x18 => "DDR3",
        0x1A => "DDR4",
        0x1E => "LPDDR4",
        0x22 => "DDR5",
        0x23 => "LPDDR5",
        _ => return None,
    })
}

/// "1 TB", "512 GB", "2.5 TB" (decimal, the way drives are sold).
pub fn size_text(bytes: u64) -> String {
    let gb = bytes as f64 / 1e9;
    if gb >= 1000.0 {
        let tb = gb / 1000.0;
        if (tb - tb.round()).abs() < 0.08 {
            format!("{} TB", tb.round())
        } else {
            format!("{:.1} TB", tb)
        }
    } else {
        format!("{} GB", gb.round())
    }
}

/// The memory line: "32 GB DDR4" and "2 × 16 GB · 3600 MT/s".
pub fn memory_part(dimms: &[Dimm], total_gb: f64) -> Part {
    let mut p = Part { kind: "ram".into(), ..Default::default() };
    let total = if dimms.is_empty() { total_gb.round() as u64 } else { (dimms.iter().map(|d| d.size_mb).sum::<u64>() as f64 / 1024.0).round() as u64 };
    let kind = dimms.iter().find_map(|d| ddr(d.kind));
    p.name = match kind {
        Some(k) => format!("{total} GB {k}"),
        None => format!("{total} GB"),
    };
    if !dimms.is_empty() {
        let first = dimms[0].size_mb;
        let sizes = if dimms.iter().all(|d| d.size_mb == first) {
            format!("{} × {} GB", dimms.len(), (first as f64 / 1024.0).round())
        } else {
            dimms.iter().map(|d| format!("{} GB", (d.size_mb as f64 / 1024.0).round())).collect::<Vec<_>>().join(" + ")
        };
        let speed = dimms.iter().map(|d| d.speed).max().unwrap_or(0);
        p.detail = Some(if speed > 0 { format!("{sizes} · {speed} MT/s") } else { sizes });
        p.brand =
            dimms.iter().find_map(|d| (!placeholder(&d.maker)).then(|| brand_of(&d.maker)).flatten()).or_else(|| dimms.iter().find_map(|d| brand_of(&d.part)));
    }
    p
}

fn read() -> Vec<Part> {
    #[cfg(windows)]
    {
        win::read()
    }
    #[cfg(not(windows))]
    {
        vec![]
    }
}

#[cfg(windows)]
mod win {
    use super::*;
    use windows::core::PCWSTR;
    use windows::Win32::System::Registry::{RegGetValueW, HKEY, HKEY_LOCAL_MACHINE, RRF_RT_REG_DWORD, RRF_RT_REG_SZ};

    fn wide(s: &str) -> Vec<u16> {
        s.encode_utf16().chain([0]).collect()
    }

    fn reg_str(root: HKEY, key: &str, name: &str) -> Option<String> {
        let (k, n) = (wide(key), wide(name));
        let mut buf = [0u16; 512];
        let mut len = (buf.len() * 2) as u32;
        unsafe { RegGetValueW(root, PCWSTR(k.as_ptr()), PCWSTR(n.as_ptr()), RRF_RT_REG_SZ, None, Some(buf.as_mut_ptr() as _), Some(&mut len)).ok().ok()? };
        let s = String::from_utf16_lossy(&buf[..(len as usize / 2).saturating_sub(1)]);
        let s = s.split_whitespace().collect::<Vec<_>>().join(" ");
        (!s.is_empty()).then_some(s)
    }

    fn reg_dword(root: HKEY, key: &str, name: &str) -> Option<u32> {
        let (k, n) = (wide(key), wide(name));
        let mut v = 0u32;
        let mut len = 4u32;
        unsafe { RegGetValueW(root, PCWSTR(k.as_ptr()), PCWSTR(n.as_ptr()), RRF_RT_REG_DWORD, None, Some(&mut v as *mut u32 as _), Some(&mut len)).ok().ok()? };
        Some(v)
    }

    fn smbios() -> Smbios {
        use windows::Win32::System::SystemInformation::{GetSystemFirmwareTable, FIRMWARE_TABLE_PROVIDER};
        let rsmb = FIRMWARE_TABLE_PROVIDER(u32::from_be_bytes(*b"RSMB"));
        unsafe {
            let n = GetSystemFirmwareTable(rsmb, 0, None);
            if n < 8 {
                return Smbios::default();
            }
            let mut buf = vec![0u8; n as usize];
            let got = GetSystemFirmwareTable(rsmb, 0, Some(&mut buf)) as usize;
            if got < 8 {
                return Smbios::default();
            }
            let len = u32::from_le_bytes([buf[4], buf[5], buf[6], buf[7]]) as usize;
            parse_smbios(&buf[8..(8 + len).min(got)])
        }
    }

    fn gpus() -> Vec<Part> {
        use windows::Win32::Graphics::Dxgi::{CreateDXGIFactory1, IDXGIFactory1, DXGI_ADAPTER_FLAG_SOFTWARE};
        let mut out: Vec<Part> = vec![];
        unsafe {
            let Ok(f) = CreateDXGIFactory1::<IDXGIFactory1>() else { return out };
            let mut i = 0;
            while let Ok(a) = f.EnumAdapters1(i) {
                i += 1;
                let Ok(d) = a.GetDesc1() else { continue };
                if d.Flags & DXGI_ADAPTER_FLAG_SOFTWARE.0 as u32 != 0 || d.VendorId == 0x1414 {
                    continue;
                }
                let n = d.Description.iter().position(|&c| c == 0).unwrap_or(d.Description.len());
                let name = String::from_utf16_lossy(&d.Description[..n]).trim().to_string();
                if name.is_empty() || out.iter().any(|p| p.name == name) {
                    continue;
                }
                let brand = match d.VendorId {
                    0x1002 => Some("AMD".to_string()),
                    0x10DE => Some("NVIDIA".to_string()),
                    0x8086 => Some("Intel".to_string()),
                    _ => brand_of(&name),
                };
                let gb = d.DedicatedVideoMemory as f64 / (1u64 << 30) as f64;
                let detail = (gb >= 0.5).then(|| format!("{} GB", (gb).round()));
                out.push(Part { kind: "gpu".into(), brand, name, detail });
            }
        }
        out
    }

    fn disks() -> Vec<Part> {
        use windows::Win32::Storage::FileSystem::{CreateFileW, FILE_FLAGS_AND_ATTRIBUTES, FILE_SHARE_READ, FILE_SHARE_WRITE, OPEN_EXISTING};
        use windows::Win32::System::IO::DeviceIoControl;
        const QUERY: u32 = 0x002D_1400; // IOCTL_STORAGE_QUERY_PROPERTY
        const GEOMETRY: u32 = 0x0007_00A0; // IOCTL_DISK_GET_DRIVE_GEOMETRY_EX (any access)
        let mut out = vec![];
        for n in 0..16 {
            let path = wide(&format!(r"\\.\PhysicalDrive{n}"));
            unsafe {
                let Ok(h) = CreateFileW(PCWSTR(path.as_ptr()), 0, FILE_SHARE_READ | FILE_SHARE_WRITE, None, OPEN_EXISTING, FILE_FLAGS_AND_ATTRIBUTES(0), None)
                else {
                    continue;
                };
                let q = [0u8; 12]; // StorageDeviceProperty, PropertyStandardQuery
                let mut d = [0u8; 1024];
                let mut got = 0u32;
                let ok = DeviceIoControl(h, QUERY, Some(q.as_ptr() as _), 12, Some(d.as_mut_ptr() as _), d.len() as u32, Some(&mut got), None).is_ok();
                let mut g = [0u8; 256];
                let mut gg = 0u32;
                let size = if DeviceIoControl(h, GEOMETRY, None, 0, Some(g.as_mut_ptr() as _), g.len() as u32, Some(&mut gg), None).is_ok() && gg >= 32 {
                    i64::from_le_bytes(g[24..32].try_into().unwrap()).max(0) as u64
                } else {
                    0
                };
                let _ = windows::Win32::Foundation::CloseHandle(h);
                if !ok || got < 32 {
                    continue;
                }
                let u32_at = |o: usize| u32::from_le_bytes([d[o], d[o + 1], d[o + 2], d[o + 3]]) as usize;
                let s_at = |o: usize| -> String {
                    if o == 0 || o >= got as usize {
                        return String::new();
                    }
                    let e = d[o..got as usize].iter().position(|&c| c == 0).map(|e| o + e).unwrap_or(got as usize);
                    String::from_utf8_lossy(&d[o..e]).trim().to_string()
                };
                let removable = d[10] != 0;
                let (vendor, product, bus) = (s_at(u32_at(12)), s_at(u32_at(16)), u32_at(28));
                if removable || size == 0 {
                    continue;
                }
                let vendor =
                    if vendor.eq_ignore_ascii_case("nvme") || vendor.eq_ignore_ascii_case("ata") || placeholder(&vendor) { String::new() } else { vendor };
                let name = format!("{vendor} {product}").split_whitespace().collect::<Vec<_>>().join(" ");
                let bus = match bus {
                    17 => Some("NVMe"),
                    11 => Some("SATA"),
                    7 => Some("USB"),
                    10 => Some("SAS"),
                    _ => None,
                };
                let detail = Some(match bus {
                    Some(b) => format!("{} · {b}", size_text(size)),
                    None => size_text(size),
                });
                out.push(Part { kind: "disk".into(), brand: brand_of(&name), name: if name.is_empty() { "Drive".into() } else { name }, detail });
            }
        }
        out
    }

    pub fn read() -> Vec<Part> {
        let sm = smbios();
        let mut parts = vec![];
        // Processor.
        if let Some(name) = reg_str(HKEY_LOCAL_MACHINE, r"HARDWARE\DESCRIPTION\System\CentralProcessor\0", "ProcessorNameString") {
            let threads = sm.threads.or_else(|| std::thread::available_parallelism().ok().map(|n| n.get() as u32));
            let detail = match (sm.cores, threads) {
                (Some(c), Some(t)) => Some(format!("{c} cores · {t} threads")),
                (None, Some(t)) => Some(format!("{t} threads")),
                _ => None,
            };
            parts.push(Part { kind: "cpu".into(), brand: brand_of(&name), name, detail });
        }
        parts.extend(gpus());
        // Memory.
        let total = unsafe {
            use windows::Win32::System::SystemInformation::{GlobalMemoryStatusEx, MEMORYSTATUSEX};
            let mut m = MEMORYSTATUSEX { dwLength: std::mem::size_of::<MEMORYSTATUSEX>() as u32, ..Default::default() };
            let _ = GlobalMemoryStatusEx(&mut m);
            m.ullTotalPhys as f64 / (1u64 << 30) as f64
        };
        parts.push(memory_part(&sm.memory, total));
        // Motherboard, and the PC's own name when it is a laptop or a ready-made PC.
        let board_brand = sm.board.as_ref().and_then(|(m, _)| brand_of(m));
        if let Some((m, p)) = sm.board.as_ref().filter(|(_, p)| !placeholder(p)) {
            parts.push(Part {
                kind: "board".into(),
                brand: board_brand.clone().or_else(|| (!placeholder(m)).then(|| m.clone())),
                name: p.clone(),
                detail: None,
            });
        }
        if let Some((m, p)) = sm.system.as_ref().filter(|(m, p)| !placeholder(m) && !placeholder(p)) {
            let brand = brand_of(m);
            if brand.is_none() || brand != board_brand {
                parts.push(Part { kind: "pc".into(), brand: brand.or_else(|| Some(m.clone())), name: p.clone(), detail: None });
            }
        }
        parts.extend(disks());
        // Windows.
        let key = r"SOFTWARE\Microsoft\Windows NT\CurrentVersion";
        if let Some(mut name) = reg_str(HKEY_LOCAL_MACHINE, key, "ProductName") {
            let build: u32 = reg_str(HKEY_LOCAL_MACHINE, key, "CurrentBuild").and_then(|b| b.parse().ok()).unwrap_or(0);
            if build >= 22000 {
                name = name.replace("Windows 10", "Windows 11");
            }
            let ubr = reg_dword(HKEY_LOCAL_MACHINE, key, "UBR");
            let ver = reg_str(HKEY_LOCAL_MACHINE, key, "DisplayVersion");
            let b = match ubr {
                Some(u) if build > 0 => format!("build {build}.{u}"),
                _ if build > 0 => format!("build {build}"),
                _ => String::new(),
            };
            let detail = [ver.unwrap_or_default(), b].into_iter().filter(|s| !s.is_empty()).collect::<Vec<_>>().join(" · ");
            parts.push(Part { kind: "os".into(), brand: Some("Microsoft".into()), name, detail: (!detail.is_empty()).then_some(detail) });
        }
        parts
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn files_go_on_the_clipboard_like_explorer_copy() {
        let f = file_formats(&["C:\\a.txt".into(), "D:\\b".into()]);
        let (format, bytes) = &f[0];
        assert_eq!(*format, 15);
        assert_eq!(&bytes[..4], &20u32.to_le_bytes());
        assert_eq!(&bytes[16..20], &1u32.to_le_bytes(), "wide paths");
        let text: Vec<u16> = bytes[20..].chunks(2).map(|c| u16::from_le_bytes([c[0], c[1]])).collect();
        assert_eq!(String::from_utf16_lossy(&text), "C:\\a.txt\0D:\\b\0\0");
    }

    #[test]
    fn brands_from_names() {
        assert_eq!(brand_of("Micro-Star International Co., Ltd.").as_deref(), Some("MSI"));
        assert_eq!(brand_of("ASUSTeK COMPUTER INC.").as_deref(), Some("ASUS"));
        assert_eq!(brand_of("AMD Ryzen 5 5600X 6-Core Processor").as_deref(), Some("AMD"));
        assert_eq!(brand_of("Samsung SSD 970 EVO Plus 1TB").as_deref(), Some("Samsung"));
        assert_eq!(brand_of("WDS100T3X0C-00SJG0").as_deref(), Some("WD"));
        assert_eq!(brand_of("F4-3600C16-16GVKC").as_deref(), Some("G.Skill"));
        assert_eq!(brand_of("04CD").as_deref(), Some("G.Skill"));
        assert_eq!(brand_of("HKED4161CAB2F1HB2").as_deref(), Some("HIKSEMI"));
        assert_eq!(brand_of("SSD 1TB"), None);
        assert_eq!(brand_of("Lambda drive"), None); // "amd" inside a word is not AMD
    }

    #[test]
    fn sizes_like_the_box() {
        assert_eq!(size_text(1_000_204_886_016), "1 TB");
        assert_eq!(size_text(512_110_190_592), "512 GB");
        assert_eq!(size_text(2_500_000_000_000), "2.5 TB");
    }

    fn structure(typ: u8, body: &[u8], strings: &[&str]) -> Vec<u8> {
        let mut v = vec![typ, (4 + body.len()) as u8, 0, 0];
        v.extend_from_slice(body);
        if strings.is_empty() {
            v.extend_from_slice(&[0, 0]);
        } else {
            for s in strings {
                v.extend_from_slice(s.as_bytes());
                v.push(0);
            }
            v.push(0);
        }
        v
    }

    #[test]
    fn reads_smbios() {
        let mut t = structure(2, &[1, 2], &["Micro-Star International Co., Ltd.", "MAG B550 TOMAHAWK (MS-7C91)"]);
        // A 16 GB DDR4 stick at 3600 MT/s, made by G.Skill.
        let mut dimm = vec![0u8; 0x22 - 4];
        let put16 = |b: &mut Vec<u8>, o: usize, v: u16| {
            b[o - 4..o - 2].copy_from_slice(&v.to_le_bytes());
        };
        put16(&mut dimm, 0x0C, 16384);
        dimm[0x12 - 4] = 0x1A;
        put16(&mut dimm, 0x15, 3200);
        dimm[0x17 - 4] = 1;
        dimm[0x1A - 4] = 2;
        put16(&mut dimm, 0x20, 3600);
        t.extend(structure(17, &dimm, &["G Skill Intl", "F4-3600C16-16GVKC"]));
        t.extend(structure(17, &dimm, &["G Skill Intl", "F4-3600C16-16GVKC"]));
        t.extend(structure(127, &[], &[]));
        let s = parse_smbios(&t);
        assert_eq!(s.board, Some(("Micro-Star International Co., Ltd.".into(), "MAG B550 TOMAHAWK (MS-7C91)".into())));
        assert_eq!(s.memory.len(), 2);
        let m = memory_part(&s.memory, 31.9);
        assert_eq!(m.name, "32 GB DDR4");
        assert_eq!(m.detail.as_deref(), Some("2 × 16 GB · 3600 MT/s"));
        assert_eq!(m.brand.as_deref(), Some("G.Skill"));
    }
}
