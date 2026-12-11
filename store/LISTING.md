# Microsoft Store submission

## Steps
1. Register an **Individual** developer account (free): <https://storedeveloper.microsoft.com>. The country can't be changed later.
2. Partner Center > Apps and games > New product > **MSIX or PWA app**. Reserve the name `Desktop Studio` (or another if it is taken).
3. Product management > Product identity: copy *Package/Identity/Name*, *Publisher* and *PublisherDisplayName* into `store/identity.json` (and the reserved name into `displayName`).
4. `npx tauri build`, then `powershell -ExecutionPolicy Bypass -File store\build-msix.ps1`.
5. Upload `src-tauri\target\msix\DesktopStudio_*_x64.msix`, fill in the texts below, submit.

The package version is the app version with 1 added in front (0.1.5 → 1.1.5.0), because the Store refuses versions starting with 0.

## Texts
**Category:** Utilities & tools · **Price:** Free · **Privacy policy:** https://desktop.nezerostudio.com/privacy.html · **Website:** https://desktop.nezerostudio.com/

**Short description:** Sorts your Windows desktop icons into glass groups and keeps them tidy.

**Description:**
Desktop Studio sorts the icons on your Windows desktop into glass groups that you style yourself. Your files stay where they are. Only icon positions change.

- Sorts icons into groups such as games, work and documents. Drag any icon to another group.
- Keeps it that way: new files join their group and stray icons go back.
- Edit right on the desktop with Ctrl+Alt+E: drag and resize groups with the mouse.
- Choose color, transparency, image and corners, per group or for all.
- Add a clock (five faces), a calendar with the Hijri date, or your city's weather (data by Open-Meteo.com).
- Optional notch or floating island with time, weather, the song's cover and media buttons, and bars that move with the sound, solid or glass. It stays on the desktop, under your open apps.
- Optional wallpapers, off until you turn them on: ten built-in scenes such as a black hole, rain on the window and a city at night, still or moving up to 4K, or your own pictures and videos. It can change by itself every day or every week. Movement pauses while a game or a maximised window covers the desktop.
- More widgets: a folder widget with your newest downloads, a group widget that shows any group's icons in a box (double-click one to open it), and a note you write in the app.
- Quick search with Ctrl+Alt+F finds anything on your desktop and the apps in your Start menu, and opens it with Enter.
- Sorting rules per group, by word or file type such as .psd: new icons that fit go to that group.
- Clean screen with Ctrl+Alt+H hides icons, taskbar, groups and widgets, and brings them back.
- App colors, including Black for OLED screens. Lighter on small PCs.
- Save the look to a file and load it later or on another PC.
- Save profiles, for example Gaming and Work, and switch the whole desktop set-up from the app or the tray, or by itself at a time you choose each day.
- The notch and widgets can take the wallpaper's colors.
- Copied icons gather in a Duplicates group, and one button moves the copies to the Recycle Bin.
- Reset the look and layout to the defaults with one button.
- Turn icon sorting, group panels, widgets and the live layer on or off, each with its own switch.
- Works with Wallpaper Engine.
- Asks once before moving any icon, saves a restore point before each arrangement and can bring back your original desktop.

"Auto arrange icons" must be off on your desktop. The live panels behind the icons are experimental. If your Windows version does not support them, groups are drawn into the wallpaper.

**Screenshots:** `1-desktop-v028.png`, `2-running-v028.png`, `3-app-v028.png`, `4-wallpapers-v028.png`, `5-looks-v028.png`, `6-add-v028.png` and `7-sunset-v028.png` in `store/screenshots/`, in this order (2880 to 3200 px wide). They are rendered from the app's real interface (demo page `.local/shots.tmp.tsx`) with made-up icons, apps, weather and song; no personal files. The other files there show older looks; do not upload them.

## Why runFullTrust (Submission options)
Desktop Studio is a Win32 desktop app. It reads and sets the positions of the user's desktop icons through the Windows Shell interfaces IShellWindows and IFolderView2, and shows decorative panels behind the icons. These APIs are not available in an app container. It does not need administrator rights and does not move, rename or change files on the desktop. The only file action is optional: when the user presses "Move copies to the Recycle Bin" and confirms, exact copies of desktop icons (for example "App - Copy") go to the Recycle Bin, where they can be restored. Icons are moved only after the user allows it once in the app.

The globalMediaControl capability lets the optional island show the playing song and its previous, play and next buttons.

## Notes for the tester
1. Open the app and pick a layout at the bottom. 2. Press Allow: the icons move into groups. 3. Ctrl+Alt+E edits groups on the desktop, Esc leaves. 4. Settings > Restore my original desktop puts the icons back. Closing the window keeps the app in the tray. Quit from the tray menu. Add widget (left panel) adds a clock, calendar, weather, folder, group or note widget; Ctrl+Alt+F opens quick search; Settings > Top of the screen turns on the notch or island.
The live panels use an undocumented desktop window (WorkerW), as live wallpaper apps do. If it is not available, the app uses the documented IDesktopWallpaper API instead.
