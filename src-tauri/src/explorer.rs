//! Explorer desktop adapter: read (Stage 1) and position write (Stage 3).
//!
//! Path (documented COM only, see docs/RESEARCH.md):
//!   IShellWindows::FindWindowSW(CSIDL_DESKTOP, SWC_DESKTOP) -> IServiceProvider
//!   -> QueryService(SID_STopLevelBrowser) -> IShellBrowser::QueryActiveShellView -> IFolderView2
//!
//! The only writes are `IFolderView::SelectAndPositionItems(SVSI_POSITIONITEM)` (icon positions) followed by
//! `IShellView::SaveViewState` (so a refresh keeps them). `SetCurrentFolderFlags` (auto-arrange / align-to-grid) is
//! called only by "Restore my original desktop", to put back the user's own settings from before the first run.
//! It never touches files.
//! The wire format matches `ScanPayload` in src/core/scan.ts and tools/probe-desktop.ps1.

use serde::{Deserialize, Serialize};

#[derive(Serialize, Deserialize, Clone, Copy, Debug, Default)]
pub struct WireRect {
    pub x: i32,
    pub y: i32,
    pub w: i32,
    pub h: i32,
}

#[derive(Serialize, Deserialize, Clone, Copy, Debug, Default, PartialEq)]
pub struct WirePoint {
    pub x: i32,
    pub y: i32,
}

#[derive(Serialize, Debug)]
pub struct WireMonitor {
    pub device: String,
    pub primary: bool,
    pub bounds: WireRect,
    pub work: WireRect,
    pub dpi: u32,
}

#[derive(Serialize, Debug)]
#[serde(rename_all = "camelCase")]
pub struct WireView {
    pub window_rect: WireRect,
    pub view_mode: u32,
    pub icon_size: i32,
    pub spacing: WirePoint,
    pub auto_arrange: bool,
    pub snap_to_grid: bool,
    /// Explorer's system dpi (GetSystemDpiForProcess on the desktop view's process): GetSpacing is expressed for this
    /// dpi, which stays as it was when Explorer started when the display scale changes (measured 2026-12-15 and
    /// 2026-12-16: 114x124 reported at 125 % with the icons on a 95x103 grid, Explorer's system dpi 144).
    /// The app converts it once, in src/core/scan.ts.
    pub system_dpi: u32,
}

#[derive(Serialize, Debug)]
#[serde(rename_all = "camelCase")]
pub struct WireItem {
    pub name: String,
    pub parsing_path: String,
    pub attributes: u32,
    pub position: WirePoint,
}

#[derive(Serialize, Debug)]
#[serde(rename_all = "camelCase")]
pub struct ScanPayload {
    pub captured_at: String,
    pub monitors: Vec<WireMonitor>,
    pub virtual_screen: WireRect,
    pub view: WireView,
    pub items: Vec<WireItem>,
}

/// Explorer restarts surface as RPC errors; the UI maps this prefix to "reconnect and retry".
pub const DISCONNECTED: &str = "disconnected";

#[cfg(windows)]
pub use imp::scan;

#[cfg(not(windows))]
pub fn scan() -> Result<ScanPayload, String> {
    Err("not-available: the Explorer desktop exists only on Windows".into())
}

/// Windows in a right-to-left language (Arabic, Hebrew, ...) mirrors the desktop: Explorer's icon x counts from the
/// right edge, to the icon's right side. The rest of the app (panels, widgets, layout) works in screen x from the
/// left, so icon x is turned around on every read and write. Measured on Arabic Windows 11 at 150 %: position 153
/// with a 30 px icon on a 3840 px desktop is the icon at 3657 (its 112 px cell at 3616-3728, as the list view
/// reports). The same formula turns it back, so reads and writes agree.
pub fn mirror_x(x: i32, width: i32, icon: i32) -> i32 {
    width - x - icon
}

#[cfg(windows)]
mod imp {
    use super::*;
    use windows::core::{Interface, PWSTR};
    use windows::Win32::Foundation::{HWND, LPARAM, POINT, RECT, RPC_E_DISCONNECTED};
    use windows::Win32::Graphics::Gdi::{EnumDisplayMonitors, GetMonitorInfoW, HDC, HMONITOR, MONITORINFO, MONITORINFOEXW};
    use windows::Win32::System::Com::{
        CoCreateInstance, CoInitializeEx, CoTaskMemFree, CoUninitialize, IServiceProvider, CLSCTX_ALL, COINIT_APARTMENTTHREADED,
    };
    use windows::Win32::System::SystemServices::{SFGAO_FILESYSTEM, SFGAO_FOLDER, SFGAO_HIDDEN, SFGAO_LINK, SFGAO_STREAM};
    use windows::Win32::System::Variant::VARIANT;
    use windows::Win32::UI::HiDpi::{
        GetDpiForMonitor, GetDpiForSystem, SetThreadDpiAwarenessContext, DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2, MDT_EFFECTIVE_DPI,
    };
    use windows::Win32::UI::Shell::Common::ITEMIDLIST;
    use windows::Win32::UI::Shell::{
        IFolderView2, IShellBrowser, IShellItem, IShellView, IShellWindows, SID_STopLevelBrowser, ShellWindows, CSIDL_DESKTOP, FOLDERVIEWMODE, FWF_AUTOARRANGE,
        FWF_SNAPTOGRID, SIGDN_DESKTOPABSOLUTEPARSING, SIGDN_NORMALDISPLAY, SVGIO_ALLVIEW, SVSI_POSITIONITEM, SWC_DESKTOP, SWFO_NEEDDISPATCH,
    };
    use windows::Win32::UI::WindowsAndMessaging::{
        GetSystemMetrics, GetWindowRect, SM_CXVIRTUALSCREEN, SM_CYVIRTUALSCREEN, SM_XVIRTUALSCREEN, SM_YVIRTUALSCREEN,
    };

    /// The desktop is laid out right to left (see mirror_x): its list view's width and icon width, physical px.
    /// None on left-to-right Windows, which then works exactly as before. Needs a per-monitor-aware thread.
    unsafe fn mirrored(view_hwnd: HWND, fv: &IFolderView2) -> Option<(i32, i32)> {
        use windows::core::{w, PCWSTR};
        use windows::Win32::UI::HiDpi::GetDpiForWindow;
        use windows::Win32::UI::WindowsAndMessaging::{FindWindowExW, GetClientRect, GetWindowLongPtrW, GWL_EXSTYLE, WS_EX_LAYOUTRTL};
        // The browser window holds SHELLDLL_DefView, which holds the list view (or the view window is DefView itself).
        let def = FindWindowExW(Some(view_hwnd), None, w!("SHELLDLL_DefView"), PCWSTR::null()).unwrap_or(view_hwnd);
        let lv = FindWindowExW(Some(def), None, w!("SysListView32"), PCWSTR::null()).ok()?;
        if GetWindowLongPtrW(lv, GWL_EXSTYLE) as u32 & WS_EX_LAYOUTRTL.0 == 0 {
            return None;
        }
        let mut r = RECT::default();
        GetClientRect(lv, &mut r).ok()?;
        let (mut vm, mut icon) = (FOLDERVIEWMODE::default(), 0i32);
        fv.GetViewModeAndIconSize(&mut vm, &mut icon).ok()?;
        let dpi = GetDpiForWindow(lv) as i32;
        Some((r.right - r.left, (icon * dpi + 48) / 96))
    }

    fn rect(r: RECT) -> WireRect {
        WireRect { x: r.left, y: r.top, w: r.right - r.left, h: r.bottom - r.top }
    }

    /// System dpi of the Explorer process that owns the desktop view (fixed when Explorer started, usually at
    /// sign-in). GetSpacing is expressed for it. Our own GetDpiForSystem is fixed when THIS app started, which differs
    /// after a scale change followed by an app restart (seen live 2026-12-16: a fresh process read 120, Explorer 144).
    unsafe fn explorer_system_dpi(view_hwnd: HWND) -> u32 {
        use windows::Win32::Foundation::CloseHandle;
        use windows::Win32::System::Threading::{OpenProcess, PROCESS_QUERY_LIMITED_INFORMATION};
        use windows::Win32::UI::HiDpi::GetSystemDpiForProcess;
        use windows::Win32::UI::WindowsAndMessaging::GetWindowThreadProcessId;
        let mut pid = 0u32;
        GetWindowThreadProcessId(view_hwnd, Some(&mut pid));
        let dpi = if pid == 0 {
            0
        } else {
            match OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, false, pid) {
                Ok(h) => {
                    let d = GetSystemDpiForProcess(h);
                    let _ = CloseHandle(h);
                    d
                }
                Err(_) => 0,
            }
        };
        if dpi > 0 {
            dpi
        } else {
            GetDpiForSystem()
        }
    }

    fn map_err(context: &str, e: windows::core::Error) -> String {
        if e.code() == RPC_E_DISCONNECTED || e.code().0 as u32 == 0x800706BA {
            format!("{DISCONNECTED}: {context}: Explorer restarted or is not running")
        } else {
            format!("{context}: {e}")
        }
    }

    /// COM apartment scoped to the worker thread that runs the scan.
    struct Apartment;
    impl Apartment {
        fn enter() -> Result<Self, String> {
            unsafe { CoInitializeEx(None, COINIT_APARTMENTTHREADED) }.ok().map_err(|e| map_err("CoInitializeEx", e))?;
            Ok(Apartment)
        }
    }
    impl Drop for Apartment {
        fn drop(&mut self) {
            unsafe { CoUninitialize() };
        }
    }

    unsafe fn take_pwstr(p: PWSTR) -> String {
        let s = p.to_string().unwrap_or_default();
        CoTaskMemFree(Some(p.0 as *const _));
        s
    }

    unsafe extern "system" fn monitor_cb(hmon: HMONITOR, _hdc: HDC, _r: *mut RECT, data: LPARAM) -> windows::core::BOOL {
        let out = &mut *(data.0 as *mut Vec<WireMonitor>);
        let mut mi = MONITORINFOEXW::default();
        mi.monitorInfo.cbSize = std::mem::size_of::<MONITORINFOEXW>() as u32;
        if GetMonitorInfoW(hmon, &mut mi as *mut MONITORINFOEXW as *mut MONITORINFO).as_bool() {
            let (mut dx, mut dy) = (96u32, 96u32);
            let _ = GetDpiForMonitor(hmon, MDT_EFFECTIVE_DPI, &mut dx, &mut dy);
            let len = mi.szDevice.iter().position(|&c| c == 0).unwrap_or(mi.szDevice.len());
            out.push(WireMonitor {
                device: String::from_utf16_lossy(&mi.szDevice[..len]),
                primary: mi.monitorInfo.dwFlags & 1 == 1,
                bounds: rect(mi.monitorInfo.rcMonitor),
                work: rect(mi.monitorInfo.rcWork),
                dpi: dx,
            });
        }
        true.into()
    }

    unsafe fn desktop_view() -> Result<(IFolderView2, HWND), String> {
        let windows: IShellWindows = CoCreateInstance(&ShellWindows, None, CLSCTX_ALL).map_err(|e| map_err("ShellWindows", e))?;
        let loc = VARIANT::from(CSIDL_DESKTOP as i32);
        let root = VARIANT::default();
        let mut hwnd = 0i32;
        let disp = windows.FindWindowSW(&loc, &root, SWC_DESKTOP, &mut hwnd, SWFO_NEEDDISPATCH).map_err(|e| map_err("FindWindowSW(desktop)", e))?;
        let sp: IServiceProvider = disp.cast().map_err(|e| map_err("IServiceProvider", e))?;
        let browser: IShellBrowser = sp.QueryService(&SID_STopLevelBrowser).map_err(|e| map_err("SID_STopLevelBrowser", e))?;
        let view = browser.QueryActiveShellView().map_err(|e| map_err("QueryActiveShellView", e))?;
        let fv: IFolderView2 = view.cast().map_err(|e| map_err("IFolderView2", e))?;
        let view_hwnd = browser.GetWindow().map_err(|e| map_err("IShellBrowser::GetWindow", e))?;
        Ok((fv, view_hwnd))
    }

    fn scan_on_this_thread() -> Result<ScanPayload, String> {
        let _apt = Apartment::enter()?;
        unsafe {
            // Physical pixels for monitor rects, matching Explorer's per-monitor-aware coordinates.
            let _ = SetThreadDpiAwarenessContext(DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2);

            let mut monitors: Vec<WireMonitor> = Vec::new();
            let _ = EnumDisplayMonitors(None, None, Some(monitor_cb), LPARAM(&mut monitors as *mut _ as isize));

            let (fv, view_hwnd) = desktop_view()?;
            let mut wr = RECT::default();
            GetWindowRect(view_hwnd, &mut wr).map_err(|e| map_err("GetWindowRect", e))?;

            let flags = fv.GetCurrentFolderFlags().map_err(|e| map_err("GetCurrentFolderFlags", e))?;
            let view_mode = fv.GetCurrentViewMode().map_err(|e| map_err("GetCurrentViewMode", e))?;
            let (mut vm, mut icon) = (FOLDERVIEWMODE::default(), 0i32);
            fv.GetViewModeAndIconSize(&mut vm, &mut icon).map_err(|e| map_err("GetViewModeAndIconSize", e))?;
            let mut spacing = POINT::default();
            fv.GetSpacing(&mut spacing).map_err(|e| map_err("GetSpacing", e))?;

            let count = fv.ItemCount(SVGIO_ALLVIEW).map_err(|e| map_err("ItemCount", e))?;
            let flip = mirrored(view_hwnd, &fv);
            let mut items = Vec::with_capacity(count as usize);
            for i in 0..count {
                let pidl: *mut ITEMIDLIST = fv.Item(i).map_err(|e| map_err("IFolderView::Item", e))?;
                let pos = fv.GetItemPosition(pidl);
                CoTaskMemFree(Some(pidl as *const _));
                let pos = pos.map_err(|e| map_err("GetItemPosition", e))?;
                let si: IShellItem = fv.GetItem(i).map_err(|e| map_err("IFolderView2::GetItem", e))?;
                let name = si.GetDisplayName(SIGDN_NORMALDISPLAY).map(|p| take_pwstr(p)).unwrap_or_default();
                let path = si.GetDisplayName(SIGDN_DESKTOPABSOLUTEPARSING).map(|p| take_pwstr(p)).unwrap_or_default();
                let mask = SFGAO_LINK | SFGAO_FOLDER | SFGAO_FILESYSTEM | SFGAO_HIDDEN | SFGAO_STREAM;
                let attrs = si.GetAttributes(mask).map(|a| a.0).unwrap_or(0);
                let x = flip.map_or(pos.x, |(width, icon)| mirror_x(pos.x, width, icon));
                items.push(WireItem { name, parsing_path: path, attributes: attrs, position: WirePoint { x, y: pos.y } });
            }

            Ok(ScanPayload {
                captured_at: crate::store::now_iso(),
                monitors,
                virtual_screen: WireRect {
                    x: GetSystemMetrics(SM_XVIRTUALSCREEN),
                    y: GetSystemMetrics(SM_YVIRTUALSCREEN),
                    w: GetSystemMetrics(SM_CXVIRTUALSCREEN),
                    h: GetSystemMetrics(SM_CYVIRTUALSCREEN),
                },
                view: WireView {
                    window_rect: rect(wr),
                    view_mode,
                    icon_size: icon,
                    spacing: WirePoint { x: spacing.x, y: spacing.y },
                    system_dpi: explorer_system_dpi(view_hwnd),
                    auto_arrange: flags & (FWF_AUTOARRANGE.0 as u32) != 0,
                    snap_to_grid: flags & (FWF_SNAPTOGRID.0 as u32) != 0,
                },
                items,
            })
        }
    }

    /// Runs on a dedicated thread so the STA apartment and DPI context never leak into Tauri's runtime.
    pub fn scan() -> Result<ScanPayload, String> {
        crate::diag::spawn("explorer-scan", scan_on_this_thread).join().map_err(|_| "scan thread panicked".to_string())?
    }

    fn write_on_this_thread(moves: Vec<MoveIn>, persist: bool) -> Result<usize, String> {
        if moves.is_empty() {
            return Ok(0);
        }
        let _apt = Apartment::enter()?;
        unsafe {
            // Physical pixels for the mirror width, like the scan (this thread only).
            let _ = SetThreadDpiAwarenessContext(DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2);
            let (fv, view_hwnd) = desktop_view()?;
            let flags = fv.GetCurrentFolderFlags().map_err(|e| map_err("GetCurrentFolderFlags", e))?;
            if flags & (FWF_AUTOARRANGE.0 as u32) != 0 {
                return Err("auto-arrange-on: Explorer ignores positions while Auto arrange is on".into());
            }
            let flip = mirrored(view_hwnd, &fv);
            // Resolve ids against a fresh enumeration so we never act on stale indices.
            let count = fv.ItemCount(SVGIO_ALLVIEW).map_err(|e| map_err("ItemCount", e))?;
            let mut paths = Vec::with_capacity(count as usize);
            for i in 0..count {
                let si: IShellItem = fv.GetItem(i).map_err(|e| map_err("IFolderView2::GetItem", e))?;
                paths.push(si.GetDisplayName(SIGDN_DESKTOPABSOLUTEPARSING).map(|p| take_pwstr(p)).unwrap_or_default());
            }
            let targets = match_moves(&ids_for(&paths), &moves)?;

            let mut pidls: Vec<*mut ITEMIDLIST> = Vec::with_capacity(targets.len());
            let mut points: Vec<POINT> = Vec::with_capacity(targets.len());
            let free = |pidls: &[*mut ITEMIDLIST]| {
                for p in pidls {
                    CoTaskMemFree(Some(*p as *const _));
                }
            };
            for (i, to) in &targets {
                match fv.Item(*i as i32) {
                    Ok(pidl) => {
                        pidls.push(pidl);
                        let x = flip.map_or(to.x, |(width, icon)| mirror_x(to.x, width, icon));
                        points.push(POINT { x, y: to.y });
                    }
                    Err(e) => {
                        free(&pidls);
                        return Err(map_err("IFolderView::Item", e));
                    }
                }
            }
            let apidl: Vec<*const ITEMIDLIST> = pidls.iter().map(|p| *p as *const ITEMIDLIST).collect();
            let result = fv.SelectAndPositionItems(apidl.len() as u32, apidl.as_ptr(), Some(points.as_ptr()), SVSI_POSITIONITEM.0 as u32);
            free(&pidls);
            result.map_err(|e| map_err("SelectAndPositionItems", e))?;
            // SelectAndPositionItems only changes the live view. Explorer writes positions to its saved view
            // state (the IconLayouts bag) lazily, so a refresh (F5) or Explorer restart reloaded the OLD layout
            // and the icons jumped back. Ask the view to persist now (documented IShellView method).
            // Skipped for the many small moves of a drag (it writes to disk each time); the drop persists.
            if !persist {
                return Ok(targets.len());
            }
            if let Ok(sv) = fv.cast::<IShellView>() {
                let _ = sv.SaveViewState();
            }
            Ok(targets.len())
        }
    }

    /// Positions icons only. Callers (the TS apply engine) snapshot first and verify with a fresh scan after.
    pub fn set_positions(moves: Vec<MoveIn>, persist: bool) -> Result<usize, String> {
        crate::diag::spawn("explorer-move", move || write_on_this_thread(moves, persist)).join().map_err(|_| "write thread panicked".to_string())?
    }

    /// Puts Auto arrange and Align icons to grid back as they were (Restore my original desktop). None = leave as is.
    fn flags_on_this_thread(auto_arrange: Option<bool>, snap: Option<bool>) -> Result<(), String> {
        let _apt = Apartment::enter()?;
        unsafe {
            let (fv, _) = desktop_view()?;
            let (mut mask, mut value) = (0u32, 0u32);
            if let Some(on) = auto_arrange {
                mask |= FWF_AUTOARRANGE.0 as u32;
                if on {
                    value |= FWF_AUTOARRANGE.0 as u32;
                }
            }
            if let Some(on) = snap {
                mask |= FWF_SNAPTOGRID.0 as u32;
                if on {
                    value |= FWF_SNAPTOGRID.0 as u32;
                }
            }
            if mask == 0 {
                return Ok(());
            }
            fv.SetCurrentFolderFlags(mask, value).map_err(|e| map_err("SetCurrentFolderFlags", e))?;
            if let Ok(sv) = fv.cast::<IShellView>() {
                let _ = sv.SaveViewState();
            }
            Ok(())
        }
    }
    pub fn set_view_flags(auto_arrange: Option<bool>, snap: Option<bool>) -> Result<(), String> {
        crate::diag::spawn("explorer-flags", move || flags_on_this_thread(auto_arrange, snap)).join().map_err(|_| "flags thread panicked".to_string())?
    }

    /// How many desktop icons are selected (read only). A click on an empty spot leaves none selected.
    pub fn selected_count() -> Option<i32> {
        crate::diag::spawn("explorer-select", || {
            let _apt = Apartment::enter().ok()?;
            let (fv, _) = unsafe { desktop_view() }.ok()?;
            unsafe { fv.ItemCount(windows::Win32::UI::Shell::SVGIO_SELECTION) }.ok()
        })
        .join()
        .ok()
        .flatten()
    }
}

#[cfg(windows)]
pub use imp::selected_count;
#[cfg(windows)]
pub use imp::set_view_flags;
#[cfg(not(windows))]
pub fn set_view_flags(_a: Option<bool>, _s: Option<bool>) -> Result<(), String> {
    Err("not-available: the Explorer desktop exists only on Windows".into())
}

/// One requested icon move. `id` is the domain identity from src/core/identity.ts.
#[derive(Deserialize, Debug, Clone)]
pub struct MoveIn {
    pub id: String,
    pub to: WirePoint,
}

/// Must stay identical to `identityKey` in src/core/identity.ts.
pub fn identity_key(parsing_path: &str) -> String {
    parsing_path.trim().replace('/', "\\").trim_end_matches('\\').to_lowercase()
}

/// Ids for items in view order, with the same "#n" disambiguation as `buildItems` in identity.ts.
pub fn ids_for(paths: &[String]) -> Vec<String> {
    let mut seen = std::collections::HashMap::<String, usize>::new();
    paths
        .iter()
        .map(|p| {
            let key = identity_key(p);
            let n = seen.entry(key.clone()).or_insert(0);
            *n += 1;
            if *n > 1 {
                format!("{key}#{n}")
            } else {
                key
            }
        })
        .collect()
}

/// Resolve moves to view indices. Every id must exist exactly once; otherwise nothing is written.
pub fn match_moves(ids: &[String], moves: &[MoveIn]) -> Result<Vec<(usize, WirePoint)>, String> {
    let index: std::collections::HashMap<&str, usize> = ids.iter().enumerate().map(|(i, id)| (id.as_str(), i)).collect();
    let mut seen = std::collections::HashSet::new();
    let mut out = Vec::with_capacity(moves.len());
    let mut missing = Vec::new();
    for m in moves {
        if !seen.insert(m.id.as_str()) {
            return Err(format!("duplicate move for {}", m.id));
        }
        match index.get(m.id.as_str()) {
            Some(&i) => out.push((i, m.to)),
            None => missing.push(m.id.clone()),
        }
    }
    if !missing.is_empty() {
        return Err(format!("missing: {} item(s) are no longer on the desktop: {}", missing.len(), missing.join(", ")));
    }
    Ok(out)
}

#[cfg(windows)]
pub use imp::set_positions;

#[cfg(not(windows))]
pub fn set_positions(_moves: Vec<MoveIn>, _persist: bool) -> Result<usize, String> {
    Err("not-available: the Explorer desktop exists only on Windows".into())
}

#[cfg(test)]
mod id_tests {
    use super::*;

    #[test]
    fn identity_matches_ts_rules() {
        assert_eq!(identity_key(" C:/Users/Demo/Desktop/Steam.LNK "), "c:\\users\\demo\\desktop\\steam.lnk");
        assert_eq!(identity_key("C:\\Users\\Demo\\"), "c:\\users\\demo");
        assert_eq!(identity_key("::{645FF040-5081-101B-9F08-00AA002F954E}"), "::{645ff040-5081-101b-9f08-00aa002f954e}");
    }

    #[test]
    fn duplicates_get_numbered_like_ts() {
        let ids = ids_for(&["C:\\a.txt".into(), "c:\\A.txt".into(), "c:\\b.txt".into(), "C:\\a.txt".into()]);
        assert_eq!(ids, ["c:\\a.txt", "c:\\a.txt#2", "c:\\b.txt", "c:\\a.txt#3"]);
    }

    #[test]
    fn mirror_matches_arabic_windows() {
        // Measured on Arabic Windows 11, 3840 px desktop at 150 % (icon 20 -> 30 px, cell 112 px, 41 px either side):
        // Explorer's 153 is the icon at 3657 (cell 3616-3728); its 3625 is the icon at 185 (cell 144-256).
        assert_eq!(mirror_x(153, 3840, 30), 3657);
        assert_eq!(mirror_x(153, 3840, 30) - 41, 3616);
        assert_eq!(mirror_x(3625, 3840, 30) - 41, 144);
        // A write turns it back to what Explorer expects.
        for x in [0, 153, 1049, 3625] {
            assert_eq!(mirror_x(mirror_x(x, 3840, 30), 3840, 30), x);
        }
    }

    #[test]
    fn match_moves_is_all_or_nothing() {
        let ids = ids_for(&["C:\\a.lnk".into(), "C:\\b.lnk".into()]);
        let mv = |id: &str, x| MoveIn { id: id.into(), to: WirePoint { x, y: 2 } };
        let ok = match_moves(&ids, &[mv("c:\\b.lnk", 141), mv("c:\\a.lnk", 29)]).unwrap();
        assert_eq!(ok, vec![(1, WirePoint { x: 141, y: 2 }), (0, WirePoint { x: 29, y: 2 })]);
        assert!(match_moves(&ids, &[mv("c:\\a.lnk", 1), mv("c:\\gone.lnk", 2)]).unwrap_err().starts_with("missing"));
        assert!(match_moves(&ids, &[mv("c:\\a.lnk", 1), mv("c:\\a.lnk", 2)]).unwrap_err().starts_with("duplicate"));
    }
}

#[cfg(all(test, windows))]
mod tests {
    /// Read-only smoke test against the real Explorer desktop. Opt in with:
    ///   cargo test -- --ignored real_desktop_scan --nocapture
    #[test]
    #[ignore]
    fn real_desktop_scan() {
        let s = super::scan().expect("scan");
        let v = &s.view;
        println!(
            "items={} monitors={} spacing={}x{} autoArrange={} snap={} iconSize={} window={:?}",
            s.items.len(),
            s.monitors.len(),
            v.spacing.x,
            v.spacing.y,
            v.auto_arrange,
            v.snap_to_grid,
            v.icon_size,
            v.window_rect
        );
        for i in &s.items {
            println!("ITEM\t{}\t{}\t{}", i.name, i.position.x, i.position.y);
        }
        assert!(!s.monitors.is_empty());
        assert!(!s.items.is_empty());
        assert!(s.items.iter().all(|i| !i.parsing_path.is_empty()));
        assert!(v.spacing.x > 0 && v.spacing.y > 0);
    }
}
