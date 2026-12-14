# Diagnostics: logs, crashes, performance

Everything here stays on the user's PC. Nothing is uploaded, and there is no telemetry.

## Where the files are

In the data folder: `%APPDATA%\app.desktopstudio.local` (Store version: the package's LocalState folder).

| File | What it holds | Limit |
|---|---|---|
| `logs\desktop-studio.log` | the current log | rotates at 1 MB |
| `logs\desktop-studio.1.log`, `.2.log` | older logs | 3 files at most, so about 3 MB |
| `logs\crash.log` | every panic: time, thread, place in the code, version, Windows build, backtrace | at 256 KB it becomes `crash.old.log` |

### Asking a user for diagnostics

Ask them to zip the `logs` folder and send it themselves. The app never sends it.

## Log levels

The default level is INFO.

For more detail, set `DESKTOP_STUDIO_LOG` before starting the app. It accepts `trace`, `debug`, `info`, `warn` or `error`.

```powershell
$env:DESKTOP_STUDIO_LOG = "debug"; & "$env:LOCALAPPDATA\Desktop Studio\desktop-studio.exe"
```

## What a line looks like

```
2026-12-14T03:12:09.123456Z  INFO main desktop_studio_lib::diag: Desktop Studio started version="0.1.33" os=10.0.26300 data=%USERPROFILE%\AppData\Roaming\app.desktopstudio.local
2026-12-14T03:15:41.002113Z  WARN tokio-runtime-worker page: view="pin-widget-x" scope="ui:pin:folder" count=1 TypeError: ...
```

Each line has these fields, in order:
- time (UTC)
- level
- thread name
- module (`page` for lines from a window)
- message

The version is in the start line and in every crash record.

## How it works

### Rust

`src-tauri/src/diag.rs` uses `tracing` and `tracing-subscriber` (fmt).

**Writing the log**
- Lines go through `tracing-appender`'s non-blocking queue to a writer thread named `log-writer`.
- The queue is lossy. When it is full, lines are dropped instead of making the app wait.
- A write error, such as a full disk or a locked file, is swallowed, so logging can never stop or crash the app.
- On a normal exit (`RunEvent::Exit`) and before an update installs, `diag::flush()` waits for the queue to empty.

**Panic hook**
- The panic hook writes `crash.log` straight to the file, with no queue. It still works when the log is not running yet, and then it writes to `%TEMP%\desktop-studio-crash.log`.
- A guard stops it from looping on a panic inside the hook.
- After writing, it calls Rust's default handling, so behaviour is unchanged:
  - a panic on a background thread ends that thread only;
  - a panic on the main thread ends the app.
- The record says which of the two it was: `FATAL`, or "thread ended, app kept running".
- Release builds are stripped, so backtraces show addresses, not names.

**Thread names**
- Every thread the app starts has a name, for example `pins-watch`, `layer-watch`, `explorer-scan`, `keys-watch` or `usage-sampler`.
- The names show in Process Explorer, in debuggers and in log lines.

### Pages

**Logger**
- `src/platform/log.ts` is the one logger for all windows.
- Lines are batched (every 2 s; errors at once) and sent with the `log_write` command.
- The same line again within a minute is only counted, and the count goes with the next one.
- A window sends at most 30 lines a minute.
- If sending fails, the lines are dropped and nothing more is logged about it, so it can never loop.

**What gets caught**
- `catchUnhandled(view)` in `main.tsx` records uncaught errors (event handlers, timers) and unhandled promise rejections.
- Messages the studio shows the user (`setError`) are also logged as warnings.

**Error Boundaries**
- `src/ui/ErrorBoundary.tsx` protects:
  - each window (studio, layer, edit, notch, search, note, pin);
  - each widget (`WidgetFace`, `PinView`), so one broken widget doesn't blank the others;
  - the layer's groups-and-widgets part and its wallpaper separately;
  - the studio's preview and settings panel separately.
- A failure shows a small notice with "Try again".
- It retries by itself after 3 s, 30 s and 120 s, because a widget on the desktop can't be clicked. After 5 tries it stops and asks for a restart.
- When the widget's settings change, it tries again.
- It never touches settings or files.

## Privacy

**Never logged**
- note text
- clipboard contents
- file contents
- tokens or credentials

**Paths**
- Under the user's profile, paths become `%USERPROFILE%\...`.
- Any other `\Users\<name>\` becomes `\Users\<user>\`.
- This happens twice, in the page (`redact` in log.ts) and in Rust (`diag::redact`).

**Size limits**
- Messages are clipped: 1,500 characters per page line, 2,000 in Rust.
- Backtraces are clipped to 8,000 characters.

**Folder names**
- Folder names a user chose can still appear inside a path, after the redacted part. For example, a failing widget's folder becomes `%USERPROFILE%\Desktop\Projects`.

## Performance measurement

`tools/perf/measure.ps1` (PowerShell 5.1, no admin):

```powershell
powershell -ExecutionPolicy Bypass -File tools\perf\measure.ps1 -Exe "$env:LOCALAPPDATA\Desktop Studio\desktop-studio.exe" -Label installed
```

**What it does**
1. Starts the app 3 times with `--autostart`, as at sign-in. For each start it records two times:
   - the first visible window;
   - the moment all its windows are up.
2. Waits 45 s, then samples 120 s of idle.
3. Opens and closes the studio window 10 times. A second launch shows it, and WM_CLOSE hides it.

The JSON results go to `.local\perf`.

**Measured per process, with the Rust host apart from WebView2**
- CPU
- private working set (the RAM figure: shared pages are not counted twice)
- private bytes
- threads
- handles

**Caution**
- The GPU process's private bytes are not video memory.
- Run it with no other heavy apps open.
- Run it on a release build. A build with `WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS=--remote-debugging-port` set costs more.
