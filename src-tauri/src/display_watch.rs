//! Tells the page when the display configuration changes, so it re-reads the desktop at once instead of at its next
//! check (src/ui/studio/useDesktopWatch.ts), and waits for Explorer to settle before laying anything out.
//!
//! One hidden top-level window on its own thread (per-monitor-aware V2) receives what Windows broadcasts to top-level
//! windows: WM_DISPLAYCHANGE (resolution, monitors added or removed), WM_DPICHANGED (scale of its monitor),
//! WM_SETTINGCHANGE with SPI_SETWORKAREA (taskbar moved or resized) or icon spacing, WM_POWERBROADCAST resume (sleep),
//! and "TaskbarCreated" (Explorer restarted). Bursts are coalesced into one "display-changed" event with the reasons.
//! No polling here: the thread sleeps in GetMessageW until Windows sends something. Layer and child windows behind the
//! icons never get these messages (they are children of WorkerW), which is why this lives in its own window.

use std::time::{Duration, Instant};

/// Quiet time after the last message before the event goes out, and the longest a burst can delay it.
const QUIET: Duration = Duration::from_millis(400);
const MAX_WAIT: Duration = Duration::from_millis(2000);

/// Collects reasons until the burst is over. Pure, so it is tested without Windows.
#[derive(Default, Debug)]
pub struct Coalescer {
    reasons: Vec<&'static str>,
    first: Option<Instant>,
    last: Option<Instant>,
}

impl Coalescer {
    pub fn note(&mut self, reason: &'static str, now: Instant) {
        if !self.reasons.contains(&reason) {
            self.reasons.push(reason);
        }
        self.first.get_or_insert(now);
        self.last = Some(now);
    }
    /// The reasons to send now, if the burst is over (quiet long enough, or going on too long).
    pub fn due(&mut self, now: Instant) -> Option<Vec<&'static str>> {
        let (first, last) = (self.first?, self.last?);
        if now.duration_since(last) >= QUIET || now.duration_since(first) >= MAX_WAIT {
            self.first = None;
            self.last = None;
            return Some(std::mem::take(&mut self.reasons));
        }
        None
    }
    pub fn pending(&self) -> bool {
        self.first.is_some()
    }
}

#[cfg(windows)]
mod imp {
    use super::Coalescer;
    use std::sync::{Mutex, OnceLock};
    use std::time::Instant;
    use tauri::{AppHandle, Emitter};
    use windows::core::w;
    use windows::Win32::Foundation::{HWND, LPARAM, LRESULT, WPARAM};
    use windows::Win32::UI::HiDpi::{SetThreadDpiAwarenessContext, DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2};
    use windows::Win32::UI::WindowsAndMessaging::{
        CreateWindowExW, DefWindowProcW, DispatchMessageW, GetMessageW, KillTimer, RegisterClassW, RegisterWindowMessageW, SetTimer, TranslateMessage, MSG,
        PBT_APMRESUMEAUTOMATIC, PBT_APMRESUMESUSPEND, SPI_ICONHORIZONTALSPACING, SPI_ICONVERTICALSPACING, SPI_SETICONMETRICS, SPI_SETWORKAREA, WINDOW_EX_STYLE,
        WM_DISPLAYCHANGE, WM_DPICHANGED, WM_POWERBROADCAST, WM_SETTINGCHANGE, WM_TIMER, WNDCLASSW, WS_EX_TOOLWINDOW, WS_POPUP,
    };

    static APP: OnceLock<AppHandle> = OnceLock::new();
    static BURST: Mutex<Option<Coalescer>> = Mutex::new(None);
    static TASKBAR_CREATED: OnceLock<u32> = OnceLock::new();
    const TIMER: usize = 1;

    fn note(hwnd: HWND, reason: &'static str) {
        if let Ok(mut b) = BURST.lock() {
            b.get_or_insert_with(Coalescer::default).note(reason, Instant::now());
        }
        unsafe { SetTimer(Some(hwnd), TIMER, 100, None) };
    }

    fn flush(hwnd: HWND) {
        // Take the reasons under the lock; emit after it is released (never call out while holding it).
        let (due, pending) = match BURST.lock() {
            Ok(mut b) => {
                let c = b.get_or_insert_with(Coalescer::default);
                (c.due(Instant::now()), c.pending())
            }
            Err(_) => (None, false),
        };
        if !pending {
            let _ = unsafe { KillTimer(Some(hwnd), TIMER) };
        }
        if let (Some(reasons), Some(app)) = (due, APP.get()) {
            tracing::info!(?reasons, "display changed");
            let _ = app.emit_to("main", "display-changed", reasons);
        }
    }

    unsafe extern "system" fn proc(hwnd: HWND, msg: u32, wp: WPARAM, lp: LPARAM) -> LRESULT {
        match msg {
            WM_DISPLAYCHANGE => note(hwnd, "display"),
            WM_DPICHANGED => note(hwnd, "dpi"),
            WM_SETTINGCHANGE => {
                let a = wp.0 as u32;
                if a == SPI_SETWORKAREA.0 {
                    note(hwnd, "workarea");
                } else if a == SPI_SETICONMETRICS.0 || a == SPI_ICONHORIZONTALSPACING.0 || a == SPI_ICONVERTICALSPACING.0 {
                    note(hwnd, "icons");
                }
            }
            WM_POWERBROADCAST if wp.0 as u32 == PBT_APMRESUMEAUTOMATIC || wp.0 as u32 == PBT_APMRESUMESUSPEND => note(hwnd, "resume"),
            WM_TIMER if wp.0 == TIMER => flush(hwnd),
            m if Some(&m) == TASKBAR_CREATED.get() => note(hwnd, "explorer"),
            _ => {}
        }
        // WM_DPICHANGED wants the window moved to the suggested rect; this window is never shown, so default handling is fine.
        DefWindowProcW(hwnd, msg, wp, lp)
    }

    pub fn start(app: AppHandle) {
        let _ = APP.set(app);
        crate::diag::spawn("display-watch", || unsafe {
            let _ = SetThreadDpiAwarenessContext(DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2);
            let _ = TASKBAR_CREATED.set(RegisterWindowMessageW(w!("TaskbarCreated")));
            let class = WNDCLASSW { lpfnWndProc: Some(proc), lpszClassName: w!("DesktopStudioDisplayWatch"), ..Default::default() };
            if RegisterClassW(&class) == 0 {
                tracing::warn!("display watch: could not register its window class; the page falls back to its own checks");
                return;
            }
            // A hidden top-level window (not message-only: those get no broadcasts). Never shown, not in the taskbar.
            let hwnd = match CreateWindowExW(
                WINDOW_EX_STYLE(WS_EX_TOOLWINDOW.0),
                w!("DesktopStudioDisplayWatch"),
                w!(""),
                WS_POPUP,
                0,
                0,
                0,
                0,
                None,
                None,
                None,
                None,
            ) {
                Ok(h) => h,
                Err(e) => {
                    tracing::warn!("display watch: no window ({e}); the page falls back to its own checks");
                    return;
                }
            };
            let _ = hwnd;
            let mut msg = MSG::default();
            while GetMessageW(&mut msg, None, 0, 0).as_bool() {
                let _ = TranslateMessage(&msg);
                DispatchMessageW(&msg);
            }
        });
    }
}

#[cfg(windows)]
pub use imp::start;

#[cfg(not(windows))]
pub fn start(_app: tauri::AppHandle) {}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_burst_becomes_one_event_with_each_reason_once() {
        let t0 = Instant::now();
        let mut c = Coalescer::default();
        assert!(c.due(t0).is_none());
        c.note("dpi", t0);
        c.note("display", t0 + Duration::from_millis(100));
        c.note("dpi", t0 + Duration::from_millis(200));
        assert!(c.due(t0 + Duration::from_millis(300)).is_none(), "still busy");
        assert_eq!(c.due(t0 + Duration::from_millis(650)), Some(vec!["dpi", "display"]));
        assert!(!c.pending());
        assert!(c.due(t0 + Duration::from_millis(5000)).is_none(), "sent once");
    }

    #[test]
    fn a_long_burst_is_sent_after_the_longest_wait() {
        let t0 = Instant::now();
        let mut c = Coalescer::default();
        for i in 0..30 {
            c.note("workarea", t0 + Duration::from_millis(i * 100));
            if i * 100 < 2000 {
                assert!(c.due(t0 + Duration::from_millis(i * 100)).is_none());
            }
        }
        assert_eq!(c.due(t0 + Duration::from_millis(2000)), Some(vec!["workarea"]));
    }
}
