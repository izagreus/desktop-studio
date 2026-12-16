mod apps;
mod audio;
mod clean;
mod desktop_clicks;
mod desktop_layer;
mod diag;
mod display_watch;
mod dupes;
mod explorer;
mod folders;
mod icons;
mod island;
mod mixer;
mod note;
mod pins;
mod render;
mod search;
mod specs;
mod status;
pub mod store;
mod store_package;
mod tools;
mod updates;
mod usage;
mod wallpaper;
mod walls;
mod we;

use serde_json::Value;
use std::sync::Mutex;
use tauri::{Emitter, Manager};

struct AppState {
    store: Mutex<store::Store>,
}

/// Read-only scan of the real Explorer desktop.
#[tauri::command]
async fn scan_desktop() -> Result<explorer::ScanPayload, String> {
    tauri::async_runtime::spawn_blocking(explorer::scan).await.map_err(|e| e.to_string())?
}

/// Live icon positioning (Stage 3). Only called by the UI after the user confirms a specific plan;
/// the TS engine snapshots before and verifies/rolls back after. Returns the number of icons positioned.
/// `persist: false` while a group is being dragged in the edit overlay: the view is only saved on the drop.
#[tauri::command]
async fn set_desktop_positions(moves: Vec<explorer::MoveIn>, persist: Option<bool>) -> Result<usize, String> {
    let persist = persist.unwrap_or(true);
    logged("set_desktop_positions", tauri::async_runtime::spawn_blocking(move || explorer::set_positions(moves, persist)).await.map_err(|e| e.to_string())?)
}

/// Auto arrange / Align icons to grid back to the user's own settings (Restore my original desktop only).
#[tauri::command]
async fn set_desktop_view_flags(auto_arrange: Option<bool>, snap_to_grid: Option<bool>) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || explorer::set_view_flags(auto_arrange, snap_to_grid)).await.map_err(|e| e.to_string())?
}

/// Runs a settings/snapshot file operation on a worker thread, never on the main (window) thread: these read,
/// write and fsync files. The Store's lock keeps them one at a time, in the order they take it.
async fn with_store<T: Send + 'static>(app: tauri::AppHandle, f: impl FnOnce(&mut store::Store) -> Result<T, String> + Send + 'static) -> Result<T, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let state = app.state::<AppState>();
        let mut store = state.store.lock().unwrap_or_else(|e| e.into_inner());
        f(&mut store)
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn list_snapshots(app: tauri::AppHandle) -> Result<Vec<Value>, String> {
    with_store(app, |s| s.list_snapshots()).await
}

#[tauri::command]
async fn save_snapshot(app: tauri::AppHandle, snapshot: Value) -> Result<(), String> {
    logged("save_snapshot", with_store(app, move |s| s.save_snapshot(snapshot)).await)
}

#[tauri::command]
async fn delete_snapshot(app: tauri::AppHandle, id: String) -> Result<(), String> {
    with_store(app, move |s| s.delete_snapshot(&id)).await
}

/// Layout memory per display configuration (layout-memory.json, apart from the settings).
#[tauri::command]
async fn load_layout_memory(app: tauri::AppHandle) -> Result<Option<Value>, String> {
    logged("load_layout_memory", with_store(app, |s| s.load_layout_memory()).await)
}

#[tauri::command]
async fn save_layout_memory(app: tauri::AppHandle, memory: Value) -> Result<(), String> {
    logged("save_layout_memory", with_store(app, move |s| s.save_layout_memory(memory)).await)
}

#[tauri::command]
async fn load_workspace(app: tauri::AppHandle) -> Result<Option<Value>, String> {
    let v = logged("load_workspace", with_store(app, |s| s.load_workspace()).await)?;
    if let Some(how) = v.as_ref().and_then(|v| v["recovered"].as_str()) {
        tracing::warn!(how, "workspace.json was damaged and was set aside");
    }
    Ok(v)
}

/// `seq` (newer pages send it) keeps an older save from landing after a newer one.
#[tauri::command]
async fn save_workspace(app: tauri::AppHandle, workspace: Value, seq: Option<u64>) -> Result<store::Saved, String> {
    logged("save_workspace", with_store(app, move |s| s.save_workspace(workspace, seq)).await)
}

/// Quit asked from the tray: the studio page is told first so it can write what is still waiting, then calls
/// app_quit. If the page doesn't answer within 3 s (not loaded, hung), the app quits anyway.
fn quit_soon(app: &tauri::AppHandle) {
    if app.emit_to("main", "app-quit", ()).is_err() {
        app.exit(0);
        return;
    }
    let app = app.clone();
    diag::spawn("quit-fallback", move || {
        std::thread::sleep(std::time::Duration::from_secs(3));
        tracing::warn!("the studio page did not confirm quitting in time; quitting anyway");
        app.exit(0);
    });
}

#[tauri::command]
fn app_quit(app: tauri::AppHandle) {
    app.exit(0);
}

/// A failed command that touches the user's data or desktop leaves a line in the log (paths hidden).
fn logged<T>(what: &str, r: Result<T, String>) -> Result<T, String> {
    if let Err(e) = &r {
        tracing::error!(command = what, "{}", diag::redact(e));
    }
    r
}

fn data_dir(app: &tauri::AppHandle) -> Result<std::path::PathBuf, String> {
    if let Some(d) = store_package::data_dir() {
        return Ok(d);
    }
    app.path().app_data_dir().map_err(|e| e.to_string())
}

#[tauri::command]
async fn wallpaper_info(app: tauri::AppHandle) -> Result<wallpaper::WallInfo, String> {
    let dir = data_dir(&app)?;
    tauri::async_runtime::spawn_blocking(move || wallpaper::info(&dir)).await.map_err(|e| e.to_string())?
}

/// Raw bytes of the current wallpaper image (read only), so the UI can blur it for the glass panels.
#[tauri::command]
async fn wallpaper_image(app: tauri::AppHandle, path: String) -> Result<tauri::ipc::Response, String> {
    let dir = data_dir(&app)?;
    let bytes = tauri::async_runtime::spawn_blocking(move || wallpaper::read_image(&dir, &path)).await.map_err(|e| e.to_string())??;
    Ok(tauri::ipc::Response::new(bytes))
}

/// Body = PNG bytes rendered by the UI; header `x-device` = IDesktopWallpaper monitor device path.
#[tauri::command]
async fn set_glass_wallpaper(app: tauri::AppHandle, request: tauri::ipc::Request<'_>) -> Result<String, String> {
    let tauri::ipc::InvokeBody::Raw(png) = request.body() else { return Err("expected raw PNG body".into()) };
    let device = request.headers().get("x-device").and_then(|v| v.to_str().ok()).ok_or("missing x-device header")?.to_string();
    let png = png.clone();
    let dir = data_dir(&app)?;
    tauri::async_runtime::spawn_blocking(move || wallpaper::set_glass(&dir, &device, &png)).await.map_err(|e| e.to_string())?
}

#[tauri::command]
async fn restore_wallpaper(app: tauri::AppHandle) -> Result<(), String> {
    let dir = data_dir(&app)?;
    tauri::async_runtime::spawn_blocking(move || wallpaper::restore(&dir)).await.map_err(|e| e.to_string())?
}

/// Whether the studio window is on screen. While it is hidden (closed to the tray, or started at sign-in) the studio
/// draws only what it needs: its Desktop page and widget previews stop (see useStudioShown in the studio).
static STUDIO_SHOWN: std::sync::atomic::AtomicBool = std::sync::atomic::AtomicBool::new(true);

fn studio_shown_set(app: &tauri::AppHandle, on: bool) {
    STUDIO_SHOWN.store(on, std::sync::atomic::Ordering::Relaxed);
    let _ = app.emit_to("main", "studio-shown", on);
}

/// Read by the studio once at start (no window call: safe from any thread).
#[tauri::command]
fn studio_shown() -> bool {
    STUDIO_SHOWN.load(std::sync::atomic::Ordering::Relaxed)
}

/// Bring the studio window back (from the tray, a second launch, or the shortcut).
fn show_main(app: &tauri::AppHandle) {
    if let Some(w) = app.get_webview_window("main") {
        let _ = w.show();
        let _ = w.unminimize();
        let _ = w.set_focus();
        studio_shown_set(app, true);
    }
}

/// Windows' own Startup-apps switch (Settings > Apps > Startup, Task Manager > Startup). It is stored apart from
/// the Run entry, so the app can be "enabled" in Run and still never start. First byte odd = switched off.
#[cfg(windows)]
mod startup_switch {
    use windows::core::w;
    use windows::Win32::System::Registry::{RegDeleteKeyValueW, RegGetValueW, HKEY_CURRENT_USER, RRF_RT_REG_BINARY};
    const KEY: windows::core::PCWSTR = w!("Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\StartupApproved\\Run");
    const NAME: windows::core::PCWSTR = w!("Desktop Studio");

    pub fn blocked() -> bool {
        let mut buf = [0u8; 12];
        let mut len = buf.len() as u32;
        let r = unsafe { RegGetValueW(HKEY_CURRENT_USER, KEY, NAME, RRF_RT_REG_BINARY, None, Some(buf.as_mut_ptr() as *mut _), Some(&mut len)) };
        r.is_ok() && len > 0 && buf[0] & 1 == 1
    }

    /// Clear the "off" marker (only when the user turns Start with Windows on). Absent value = allowed.
    pub fn allow() {
        let _ = unsafe { RegDeleteKeyValueW(HKEY_CURRENT_USER, KEY, NAME) };
    }
}

/// The language picked in the installer (written by windows/hooks.nsh), as "en", "ar", "zh", "fr" or "es".
#[allow(clippy::needless_return, reason = "the cfg(windows) branch returns early and the non-Windows stub follows it")]
#[tauri::command]
fn installer_language() -> Option<String> {
    #[cfg(windows)]
    {
        use windows::core::w;
        use windows::Win32::System::Registry::{RegGetValueW, HKEY_CURRENT_USER, RRF_RT_REG_DWORD};
        let mut id = 0u32;
        let mut len = 4u32;
        let r = unsafe {
            RegGetValueW(
                HKEY_CURRENT_USER,
                w!("Software\\Desktop Studio"),
                w!("Language"),
                RRF_RT_REG_DWORD,
                None,
                Some(&mut id as *mut u32 as *mut _),
                Some(&mut len),
            )
        };
        if r.is_err() {
            return None;
        }
        return lang_code(id).map(String::from);
    }
    #[cfg(not(windows))]
    None
}

/// Windows language ids used by the installer.
fn lang_code(id: u32) -> Option<&'static str> {
    match id & 0x3ff {
        0x09 => Some("en"),
        0x01 => Some("ar"),
        0x04 => Some("zh"),
        0x0c => Some("fr"),
        0x0a => Some("es"),
        _ => None,
    }
}

/// The Ctrl+Alt+E shortcut can be switched off, e.g. when another program needs those keys.
#[tauri::command]
fn edit_shortcut(app: tauri::AppHandle, enabled: bool) -> Result<(), String> {
    use tauri_plugin_global_shortcut::GlobalShortcutExt;
    let keys = app.global_shortcut();
    if enabled == keys.is_registered("ctrl+alt+e") {
        return Ok(());
    }
    if enabled { keys.register("ctrl+alt+e") } else { keys.unregister("ctrl+alt+e") }.map_err(|e| e.to_string())
}

/// The Ctrl+Alt+H "clean screen" shortcut can be switched off the same way. Switching it off also brings back
/// anything it was hiding.
#[tauri::command]
fn clean_shortcut(app: tauri::AppHandle, enabled: bool) -> Result<(), String> {
    use tauri_plugin_global_shortcut::GlobalShortcutExt;
    if !enabled {
        clean::restore(&app);
        let _ = app.emit_to("main", "clean-screen", false);
    }
    let keys = app.global_shortcut();
    if enabled == keys.is_registered("ctrl+alt+h") {
        return Ok(());
    }
    if enabled { keys.register("ctrl+alt+h") } else { keys.unregister("ctrl+alt+h") }.map_err(|e| e.to_string())
}

/// Ctrl+Alt+H from the app's own button.
#[tauri::command]
fn clean_toggle(app: tauri::AppHandle) {
    clean::toggle(&app);
}

/// "Start with Windows" (per-user Run entry via the official autostart plugin; launched with --autostart).
/// Off if either the Run entry is missing or Windows' Startup-apps switch is off.
#[tauri::command]
async fn autostart_get(app: tauri::AppHandle) -> Result<bool, String> {
    if store_package::active() {
        return tauri::async_runtime::spawn_blocking(store_package::startup_get).await.map_err(|e| e.to_string())?;
    }
    run_entry_on(&app)
}

fn run_entry_on(app: &tauri::AppHandle) -> Result<bool, String> {
    use tauri_plugin_autostart::ManagerExt;
    let on = app.autolaunch().is_enabled().map_err(|e| e.to_string())?;
    #[cfg(windows)]
    let on = on && !startup_switch::blocked();
    Ok(on)
}

#[tauri::command]
async fn autostart_set(app: tauri::AppHandle, enabled: bool) -> Result<bool, String> {
    if store_package::active() {
        return tauri::async_runtime::spawn_blocking(move || store_package::startup_set(enabled)).await.map_err(|e| e.to_string())?;
    }
    use tauri_plugin_autostart::ManagerExt;
    let l = app.autolaunch();
    if enabled { l.enable() } else { l.disable() }.map_err(|e| e.to_string())?;
    #[cfg(windows)]
    if enabled {
        startup_switch::allow();
    }
    run_entry_on(&app)
}

/// Tray icon: the app keeps running there so the desktop widgets stay alive when the window is closed.
#[derive(serde::Deserialize)]
struct TrayProfile {
    id: String,
    name: String,
    active: bool,
}

/// Menu texts in the app's language (English until the app sends them).
#[derive(serde::Deserialize, Default)]
struct TrayLabels {
    open: String,
    edit: String,
    quit: String,
    profiles: String,
}

/// Also called again whenever the profiles change. A clicked check item flips itself, so the list is always rebuilt.
fn tray_menu(app: &tauri::AppHandle, profiles: &[TrayProfile], labels: Option<&TrayLabels>) -> tauri::Result<tauri::menu::Menu<tauri::Wry>> {
    use tauri::menu::{CheckMenuItem, Menu, MenuItem, PredefinedMenuItem, Submenu};
    let pick = |f: fn(&TrayLabels) -> &str, en: &'static str| labels.map(f).filter(|s| !s.is_empty()).unwrap_or(en).replace('&', "&&");
    let open = MenuItem::with_id(app, "open", pick(|l| &l.open, "Open Desktop Studio"), true, None::<&str>)?;
    let edit = MenuItem::with_id(app, "edit", pick(|l| &l.edit, "Edit desktop"), true, None::<&str>)?;
    let quit = MenuItem::with_id(app, "quit", pick(|l| &l.quit, "Quit (removes the widgets)"), true, None::<&str>)?;
    let menu = Menu::with_items(app, &[&open, &edit])?;
    if profiles.len() > 1 {
        let sub = Submenu::new(app, pick(|l| &l.profiles, "Profiles"), true)?;
        for p in profiles {
            // "&" would underline the next letter.
            sub.append(&CheckMenuItem::with_id(app, format!("profile:{}", p.id), p.name.replace('&', "&&"), true, p.active, None::<&str>)?)?;
        }
        menu.append(&sub)?;
    }
    menu.append_items(&[&PredefinedMenuItem::separator(app)?, &quit])?;
    Ok(menu)
}

#[tauri::command]
fn tray_profiles(app: tauri::AppHandle, profiles: Vec<TrayProfile>, labels: Option<TrayLabels>) -> Result<(), String> {
    let menu = tray_menu(&app, &profiles, labels.as_ref()).map_err(|e| e.to_string())?;
    app.tray_by_id("main-tray").ok_or("no tray")?.set_menu(Some(menu)).map_err(|e| e.to_string())
}

fn build_tray(app: &tauri::App) -> tauri::Result<()> {
    use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
    let menu = tray_menu(app.handle(), &[], None)?;
    let mut tray = TrayIconBuilder::with_id("main-tray")
        .tooltip("Desktop Studio")
        .menu(&menu)
        .show_menu_on_left_click(false)
        .on_menu_event(|app, e| match e.id.as_ref() {
            "open" => show_main(app),
            "edit" => {
                let _ = app.emit_to("main", "edit-toggle", ());
            }
            "quit" => quit_soon(app),
            id => {
                if let Some(p) = id.strip_prefix("profile:") {
                    let _ = app.emit_to("main", "profile-switch", p);
                }
            }
        })
        .on_tray_icon_event(|tray, e| {
            if let TrayIconEvent::Click { button: MouseButton::Left, button_state: MouseButtonState::Up, .. } = e {
                show_main(tray.app_handle());
            }
        });
    if let Some(icon) = app.default_window_icon() {
        tray = tray.icon(icon.clone());
    }
    tray.build(app)?;
    Ok(())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    diag::install_panic_hook();
    render::init("app.desktopstudio.local");
    tauri::Builder::default()
        // A second launch (e.g. double-clicking the exe while it runs at startup) just shows the window.
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| show_main(app)))
        .plugin(tauri_plugin_autostart::init(tauri_plugin_autostart::MacosLauncher::LaunchAgent, Some(vec!["--autostart"])))
        // Closing the window hides it to the tray; the widgets keep running. Quit from the tray menu.
        .on_window_event(|window, event| {
            if window.label() == "main" {
                if let tauri::WindowEvent::CloseRequested { api, .. } = event {
                    api.prevent_close();
                    let _ = window.hide();
                    studio_shown_set(window.app_handle(), false);
                }
            }
        })
        .setup(|app| {
            let dir = data_dir(app.handle())?;
            std::fs::create_dir_all(&dir).ok();
            diag::init(&dir);
            diag::watch_main(app.handle().clone());
            if store_package::active() {
                store_package::import_from(&app.path().app_data_dir()?, &dir);
            }
            // Started by Windows at sign-in: stay in the tray, only the desktop widgets come up.
            if std::env::args().any(|a| a == "--autostart") || store_package::started_at_sign_in() {
                if let Some(w) = app.get_webview_window("main") {
                    let _ = w.hide();
                }
                STUDIO_SHOWN.store(false, std::sync::atomic::Ordering::Relaxed);
            }
            // First run: turn "Start with Windows" on (requested by the user); afterwards the in-app toggle decides.
            // The Store version starts with it off and the app's notice offers to turn it on.
            let flag = dir.join("autostart-initialized");
            if !store_package::active() {
                use tauri_plugin_autostart::ManagerExt;
                if !flag.exists() {
                    let _ = app.autolaunch().enable();
                    let _ = std::fs::write(&flag, "1");
                } else if app.autolaunch().is_enabled().unwrap_or(false) {
                    // Keep the startup entry pointing at the copy that is running now (e.g. after installing),
                    // but never at a development build in a `target` folder.
                    let exe = std::env::current_exe().map(|p| p.to_string_lossy().to_lowercase()).unwrap_or_default();
                    if !exe.contains("\\target\\") {
                        let _ = app.autolaunch().enable();
                    }
                }
            }
            app.handle().plugin(tauri_plugin_updater::Builder::new().build())?;
            app.manage(updates::Ready::default());
            build_tray(app)?;
            walls::allow_all(app.handle());
            app.manage(AppState { store: Mutex::new(store::Store::new(dir)) });
            app.manage(desktop_layer::LayerState::default());
            app.manage(desktop_layer::SideState::default());
            app.manage(island::IslandState::default());
            app.manage(clean::CleanState::default());
            clean::heal_taskbar();
            desktop_clicks::heal();
            desktop_layer::start_watcher(app.handle().clone());
            display_watch::start(app.handle().clone());
            // The edit overlay and the note box are built when first used, not at start: each is a webview of its own
            // (tens of MB) that most sessions never open. Both read their content when they load (layer_scene,
            // note-ready), so a late build shows the same thing; the first open just takes a moment longer.
            // Ctrl+Alt+E from anywhere (e.g. the desktop) toggles "Edit desktop" mode in the main window;
            // Ctrl+Alt+H hides / shows everything on the desktop, taskbar included.
            #[cfg(desktop)]
            {
                use tauri_plugin_global_shortcut::{Builder as Shortcuts, Code, ShortcutState};
                app.handle().plugin(
                    Shortcuts::new()
                        .with_shortcuts(["ctrl+alt+h"])? // edit mode opens by double-clicking a group or widget
                        .with_handler(|app, shortcut, event| {
                            if event.state != ShortcutState::Pressed {
                                return;
                            }
                            if shortcut.key == Code::KeyH {
                                clean::toggle(app);
                            } else if shortcut.key == Code::KeyF {
                                search::toggle(app);
                            } else if shortcut.key == Code::KeyI {
                                island::toggle_skip(app);
                            } else if shortcut.key == Code::KeyN {
                                note::quick(app);
                            } else {
                                let _ = app.emit_to("main", "edit-toggle", ());
                            }
                        })
                        .build(),
                )?;
            }
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            render::render_gpu,
            specs::pc_specs,
            specs::copy_text,
            specs::copy_files,
            dupes::dup_keys,
            dupes::recycle_copies,
            usage::usage_now,
            usage::app_focus,
            usage::end_task,
            we::we_backdrop,
            we::we_videos,
            render::render_restart,
            tools::open_item,
            tools::open_feedback,
            tools::save_look,
            tools::save_report,
            folders::folder_list,
            diag::log_write,
            app_quit,
            tools::pick_folder,
            tools::drag_file,
            icons::item_icons,
            desktop_clicks::desktop_clicks,
            desktop_clicks::desktop_drops,
            desktop_clicks::desktop_icons_shown,
            search::search_ready,
            note::note_open,
            mixer::mixer_apps,
            mixer::mixer_set,
            mixer::mixer_devices,
            mixer::mixer_output,
            pins::pin_spots,
            pins::pin_spot,
            pins::pin_open,
            pins::pin_drop_size,
            studio_shown,
            note::note_hide,
            note::note_shortcut,
            apps::start_apps,
            search::search_hide,
            search::search_toggle,
            search::search_shortcut,
            tray_profiles,
            installer_language,
            edit_shortcut,
            clean_shortcut,
            clean_toggle,
            status::island_status,
            status::mic_mute,
            status::volume_get,
            status::volume_set,
            scan_desktop,
            set_desktop_positions,
            set_desktop_view_flags,
            list_snapshots,
            save_snapshot,
            delete_snapshot,
            load_layout_memory,
            save_layout_memory,
            load_workspace,
            save_workspace,
            wallpaper_info,
            wallpaper_image,
            set_glass_wallpaper,
            restore_wallpaper,
            desktop_layer::layer_show,
            desktop_layer::layer_hide,
            desktop_layer::layer_active,
            desktop_layer::layer_update,
            desktop_layer::layer_scene,
            desktop_layer::side_show,
            desktop_layer::side_keep,
            desktop_layer::side_update,
            desktop_layer::side_scene,
            desktop_layer::edit_open,
            desktop_layer::edit_close,
            desktop_layer::edit_sides,
            desktop_layer::edit_focused,
            desktop_layer::cursor_point,
            desktop_layer::desktop_tree,
            desktop_layer::desktop_covered,
            walls::walls_list,
            walls::walls_add_files,
            walls::walls_pick_folder,
            walls::walls_forget_folder,
            walls::walls_forget,
            walls::walls_open_site,
            island::fullscreen_app,
            island::island_set,
            island::island_info,
            island::island_size,
            status::island_keys,
            status::island_keys_watch,
            audio::island_levels,
            island::media_now,
            island::media_art,
            island::media_press,
            island::media_seek,
            autostart_get,
            autostart_set,
            updates::update_supported,
            updates::update_download,
            updates::update_install
        ])
        .build(tauri::generate_context!())
        .expect("error while running Desktop Studio")
        .run(|app, event| {
            // Never leave the taskbar or the icons hidden behind us.
            if let tauri::RunEvent::Exit = event {
                clean::restore(app);
                diag::flush();
            }
        });
}
