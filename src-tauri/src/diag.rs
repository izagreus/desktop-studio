//! Diagnostics that stay on this PC: a small rotating log file and a crash record.
//!
//!   <data dir>\logs\desktop-studio.log     current log (INFO and up by default), then .1.log, .2.log: 3 x 1 MB at most
//!   <data dir>\logs\crash.log              panics, written directly (works even if the log writer is gone), 256 KB at most
//!
//! Nothing is sent anywhere. Paths under the user's profile are written as %USERPROFILE% (see `redact`), and callers
//! never log note text, clipboard contents or file contents. More detail: set DESKTOP_STUDIO_LOG=debug (or trace)
//! before starting the app. Writing happens on its own thread through a bounded queue that drops lines rather than
//! wait, so logging can never block or crash the app.
use std::fs::{self, File, OpenOptions};
use std::io::{self, Write};
use std::path::{Path, PathBuf};
use std::sync::{Mutex, OnceLock};

pub const VERSION: &str = env!("CARGO_PKG_VERSION");
const LOG_NAME: &str = "desktop-studio";
const MAX_LOG: u64 = 1024 * 1024;
const KEEP_OLD: u32 = 2;
const MAX_CRASH: u64 = 256 * 1024;

static LOG_DIR: OnceLock<PathBuf> = OnceLock::new();
static GUARD: Mutex<Option<tracing_appender::non_blocking::WorkerGuard>> = Mutex::new(None);

/// A named thread (shows in Task Manager / Process Explorer and in every log line from it). Panics only when the
/// OS can't make a thread at all, the same as `std::thread::spawn`.
pub fn spawn<F, T>(name: &str, f: F) -> std::thread::JoinHandle<T>
where
    F: FnOnce() -> T + Send + 'static,
    T: Send + 'static,
{
    std::thread::Builder::new().name(name.to_string()).spawn(f).expect("failed to start a thread")
}

/// Starts the log. Never fails the app: without a usable folder it just logs nothing.
pub fn init(data_dir: &Path) {
    use tracing_subscriber::fmt::writer::MakeWriterExt;
    let dir = data_dir.join("logs");
    if fs::create_dir_all(&dir).is_err() {
        return;
    }
    let _ = LOG_DIR.set(dir.clone());
    let level = std::env::var("DESKTOP_STUDIO_LOG").ok().and_then(|v| v.parse::<tracing::Level>().ok()).unwrap_or(tracing::Level::INFO);
    let (writer, guard) = tracing_appender::non_blocking::NonBlockingBuilder::default().lossy(true).thread_name("log-writer").finish(Rolling::new(dir));
    let ok = tracing_subscriber::fmt().with_writer(writer.with_max_level(level)).with_ansi(false).with_target(true).with_thread_names(true).try_init().is_ok();
    if ok {
        if let Ok(mut g) = GUARD.lock() {
            *g = Some(guard);
        }
        tracing::info!(version = VERSION, os = %os_version(), data = %redact(&data_dir.to_string_lossy()), "Desktop Studio started");
    }
}

/// Writes out what is still queued. Called once on a normal exit.
pub fn flush() {
    tracing::info!("Desktop Studio exiting");
    if let Ok(mut g) = GUARD.lock() {
        g.take(); // dropping the guard waits for the writer thread to finish the queue
    }
}

/// Records every panic in crash.log (directly, no queue) and in the log, then runs the default handling as before.
/// A panic on a background thread ends only that thread; on the main thread it ends the app.
pub fn install_panic_hook() {
    let previous = std::panic::take_hook();
    std::panic::set_hook(Box::new(move |info| {
        thread_local!(static INSIDE: std::cell::Cell<bool> = const { std::cell::Cell::new(false) });
        if !INSIDE.with(|c| c.replace(true)) {
            let thread = std::thread::current();
            let name = thread.name().unwrap_or("unnamed");
            let what = info
                .payload()
                .downcast_ref::<&str>()
                .map(|s| s.to_string())
                .or_else(|| info.payload().downcast_ref::<String>().cloned())
                .unwrap_or_else(|| "(no message)".into());
            let at = info.location().map(|l| format!("{}:{}", l.file(), l.line())).unwrap_or_default();
            let fatal = name == "main";
            let trace = std::backtrace::Backtrace::force_capture();
            let text = format!(
                "{} panic {} thread={} at={} v{} os={}\n  {}\n{}\n",
                crate::store::now_iso(),
                if fatal { "FATAL" } else { "(thread ended, app kept running)" },
                name,
                at,
                VERSION,
                os_version(),
                clip(&redact(&what), 2000),
                clip(&redact(&trace.to_string()), 8000),
            );
            write_crash(&text);
            tracing::error!(thread = name, at = %at, fatal, "panic: {}", clip(&redact(&what), 500));
            INSIDE.with(|c| c.set(false));
        }
        previous(info);
    }));
}

fn write_crash(text: &str) {
    let dir = LOG_DIR.get().cloned().unwrap_or_else(std::env::temp_dir);
    let path = dir.join(if LOG_DIR.get().is_some() { "crash.log".to_string() } else { "desktop-studio-crash.log".to_string() });
    if fs::metadata(&path).map(|m| m.len() > MAX_CRASH).unwrap_or(false) {
        let _ = fs::rename(&path, path.with_extension("old.log"));
    }
    if let Ok(mut f) = OpenOptions::new().create(true).append(true).open(&path) {
        let _ = f.write_all(text.as_bytes());
    }
}

/// Windows build, e.g. "10.0.26300" (Windows 11 reports 10.0.22000 and up).
pub fn os_version() -> String {
    #[cfg(windows)]
    {
        use windows::Wdk::System::SystemServices::RtlGetVersion;
        use windows::Win32::System::SystemInformation::OSVERSIONINFOW;
        let mut v = OSVERSIONINFOW { dwOSVersionInfoSize: std::mem::size_of::<OSVERSIONINFOW>() as u32, ..Default::default() };
        if unsafe { RtlGetVersion(&mut v) }.is_ok() {
            return format!("{}.{}.{}", v.dwMajorVersion, v.dwMinorVersion, v.dwBuildNumber);
        }
    }
    std::env::consts::OS.to_string()
}

/// Hides who the user is in text that may contain paths: the profile folder becomes %USERPROFILE% and any other
/// `\Users\<name>` becomes `\Users\<user>`.
pub fn redact(s: &str) -> String {
    let mut out = s.to_string();
    if let Ok(home) = std::env::var("USERPROFILE") {
        if home.len() > 3 {
            out = replace_ci(&out, &home, "%USERPROFILE%");
            out = replace_ci(&out, &home.replace('\\', "/"), "%USERPROFILE%");
        }
    }
    users_segment(&out)
}

fn replace_ci(s: &str, needle: &str, with: &str) -> String {
    let (lower, find) = (s.to_lowercase(), needle.to_lowercase());
    if find.is_empty() || lower.len() != s.len() {
        return s.to_string(); // a case change altered byte lengths: leave it to users_segment
    }
    let mut out = String::with_capacity(s.len());
    let mut i = 0;
    while let Some(k) = lower[i..].find(&find) {
        out.push_str(&s[i..i + k]);
        out.push_str(with);
        i += k + find.len();
    }
    out.push_str(&s[i..]);
    out
}

fn users_segment(s: &str) -> String {
    let mut out = String::with_capacity(s.len());
    let mut rest = s;
    loop {
        let lower = rest.to_ascii_lowercase();
        let hit = ["\\users\\", "/users/"].iter().filter_map(|p| lower.find(p).map(|i| (i, p.len()))).min();
        let Some((i, n)) = hit else { break };
        out.push_str(&rest[..i + n]);
        let after = &rest[i + n..];
        let end = after.find(|c: char| c == '\\' || c == '/' || c == '"' || c == '\'' || c.is_whitespace()).unwrap_or(after.len());
        let seg = &after[..end];
        let keep = ["public", "default", "<user>", "all users"].iter().any(|k| seg.eq_ignore_ascii_case(k));
        out.push_str(if keep || seg.is_empty() { seg } else { "<user>" });
        rest = &after[end..];
    }
    out.push_str(rest);
    out
}

pub fn clip(s: &str, max: usize) -> String {
    if s.len() <= max {
        return s.to_string();
    }
    let mut end = max;
    while !s.is_char_boundary(end) {
        end -= 1;
    }
    format!("{}… ({} more bytes)", &s[..end], s.len() - end)
}

/// One line from a page (studio, layer, notch, widgets...). Pages batch and de-duplicate before sending.
#[derive(serde::Deserialize)]
pub struct PageLine {
    level: String,
    scope: String,
    message: String,
    #[serde(default)]
    count: u32,
}

#[tauri::command]
pub async fn log_write(window: tauri::Window, lines: Vec<PageLine>) {
    let view = window.label().to_string();
    for l in lines.into_iter().take(20) {
        let scope = clip(&l.scope, 60);
        let msg = clip(&redact(&l.message), 2000);
        let count = l.count.max(1);
        match l.level.as_str() {
            "error" => tracing::error!(target: "page", view = %view, scope = %scope, count, "{msg}"),
            "warn" => tracing::warn!(target: "page", view = %view, scope = %scope, count, "{msg}"),
            _ => tracing::info!(target: "page", view = %view, scope = %scope, count, "{msg}"),
        }
    }
}

/// Size-capped log file: at MAX_LOG it becomes .1.log (the old .1 becomes .2, the oldest goes), so the logs never
/// take more than about (KEEP_OLD + 1) MB. Runs on the writer thread only. Write errors are swallowed.
struct Rolling {
    dir: PathBuf,
    file: Option<File>,
    len: u64,
}

impl Rolling {
    fn new(dir: PathBuf) -> Self {
        let mut r = Rolling { dir, file: None, len: 0 };
        r.open();
        r
    }
    fn path(&self, n: u32) -> PathBuf {
        if n == 0 {
            self.dir.join(format!("{LOG_NAME}.log"))
        } else {
            self.dir.join(format!("{LOG_NAME}.{n}.log"))
        }
    }
    fn open(&mut self) {
        let p = self.path(0);
        self.file = OpenOptions::new().create(true).append(true).open(&p).ok();
        self.len = fs::metadata(&p).map(|m| m.len()).unwrap_or(0);
    }
    fn rotate(&mut self) {
        self.file = None;
        let _ = fs::remove_file(self.path(KEEP_OLD));
        for n in (0..KEEP_OLD).rev() {
            let _ = fs::rename(self.path(n), self.path(n + 1));
        }
        self.open();
    }
}

impl Write for Rolling {
    fn write(&mut self, buf: &[u8]) -> io::Result<usize> {
        if self.len >= MAX_LOG {
            self.rotate();
        }
        if let Some(f) = self.file.as_mut() {
            if f.write_all(buf).is_ok() {
                self.len += buf.len() as u64;
            }
        }
        Ok(buf.len()) // never report an error: a full disk must not break logging callers
    }
    fn flush(&mut self) -> io::Result<()> {
        if let Some(f) = self.file.as_mut() {
            let _ = f.flush();
        }
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn hides_user_names_in_paths() {
        assert_eq!(users_segment(r"C:\Users\Hassa\Desktop\a.txt"), r"C:\Users\<user>\Desktop\a.txt");
        assert_eq!(users_segment("c:/users/bob/x and C:\\Users\\Public\\y"), "c:/users/<user>/x and C:\\Users\\Public\\y");
        assert_eq!(users_segment("no paths here"), "no paths here");
        assert_eq!(replace_ci(r"C:\USERS\me\x", r"C:\Users\me", "%USERPROFILE%"), r"%USERPROFILE%\x");
    }

    #[test]
    fn clips_on_a_char_boundary() {
        let s = "ببببب"; // 2 bytes each
        assert!(clip(s, 3).starts_with("ب"));
        assert_eq!(clip("short", 10), "short");
    }

    #[test]
    fn a_panic_on_a_thread_is_recorded_and_the_app_goes_on() {
        install_panic_hook();
        let crash = std::env::temp_dir().join("desktop-studio-crash.log"); // no log folder in tests
        let before = fs::metadata(&crash).map(|m| m.len()).unwrap_or(0);
        let r = spawn("test-panicker", || panic!("boom in C:\\Users\\SomeOne\\x")).join();
        assert!(r.is_err(), "the thread ended");
        let text = fs::read_to_string(&crash).unwrap();
        let new = &text[before as usize..];
        assert!(new.contains("thread=test-panicker"), "{new}");
        assert!(new.contains("diag.rs:"), "has the place in the code");
        assert!(new.contains(VERSION));
        assert!(new.contains(r"Users\<user>") && !new.contains("SomeOne"), "user name hidden: {new}");
    }

    #[test]
    fn log_files_stay_bounded() {
        let dir = std::env::temp_dir().join(format!("ds-log-{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();
        let mut r = Rolling::new(dir.clone());
        let line = vec![b'x'; 64 * 1024];
        for _ in 0..80 {
            r.write_all(&line).unwrap(); // 5 MB in all
        }
        r.flush().unwrap();
        let files: Vec<_> = fs::read_dir(&dir).unwrap().filter_map(|e| e.ok()).collect();
        let total: u64 = files.iter().map(|e| e.metadata().unwrap().len()).sum();
        assert_eq!(files.len(), (KEEP_OLD + 1) as usize);
        assert!(total <= (KEEP_OLD as u64 + 1) * (MAX_LOG + 64 * 1024), "{total}");
        let _ = fs::remove_dir_all(&dir);
    }
}

/// How a late answer from the main thread is logged: nothing, a hang, or (very long) most likely the PC sleeping.
pub fn main_stall(ms: u128) -> Option<&'static str> {
    match ms {
        0..=1999 => None,
        2000..=600_000 => Some("hang"),
        _ => Some("slept"),
    }
}

/// Hang watchdog for the main thread (it runs the windows and every non-async command). A ping is sent to it every
/// second; no answer within 2 s is written to the log at once, and again with the full length when it answers.
pub fn watch_main(app: tauri::AppHandle) {
    spawn("hang-watch", move || loop {
        std::thread::sleep(std::time::Duration::from_secs(1));
        let (tx, rx) = std::sync::mpsc::channel::<()>();
        let sent = std::time::Instant::now();
        if app
            .run_on_main_thread(move || {
                let _ = tx.send(());
            })
            .is_err()
        {
            return; // the app is closing
        }
        match rx.recv_timeout(std::time::Duration::from_secs(2)) {
            Ok(()) => continue,
            Err(std::sync::mpsc::RecvTimeoutError::Disconnected) => return,
            Err(std::sync::mpsc::RecvTimeoutError::Timeout) => {
                tracing::warn!(target: "hang", "the main thread has not answered for 2 s");
            }
        }
        if rx.recv().is_err() {
            return;
        }
        let ms = sent.elapsed().as_millis();
        match main_stall(ms) {
            Some("slept") => tracing::info!(target: "hang", ms = ms as u64, "the main thread answered after {ms} ms (the PC most likely slept)"),
            _ => tracing::warn!(target: "hang", ms = ms as u64, "the main thread answered again after {ms} ms"),
        }
        // No flush() here: it ends the log (it is for the app quitting). The log writer sends lines on its own.
    });
}

#[cfg(test)]
mod watch_tests {
    use super::main_stall;

    #[test]
    fn only_long_answers_are_logged() {
        assert_eq!(main_stall(30), None);
        assert_eq!(main_stall(1999), None);
        assert_eq!(main_stall(2000), Some("hang"));
        assert_eq!(main_stall(45_000), Some("hang"));
        assert_eq!(main_stall(3_600_000), Some("slept"));
    }
}
