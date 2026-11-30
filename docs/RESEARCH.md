# Desktop Studio — Windows Shell research (desktop icon positioning)

Date: 2026-11-30. Target: Windows 10/11 Explorer desktop.

## 1. How to reach the real desktop view (documented path)

The Explorer desktop is a shell view hosted by the "Progman" window. The supported way to talk to it is
through COM, the same technique Raymond Chen documents ("Manipulating the positions of desktop icons",
The Old New Thing, 2013):

1. `CoCreateInstance(CLSID_ShellWindows)` → `IShellWindows`
2. `IShellWindows::FindWindowSW(CSIDL_DESKTOP, <empty>, SWC_DESKTOP, &hwnd, SWFO_NEEDDISPATCH)` → `IDispatch`
3. `IServiceProvider::QueryService(SID_STopLevelBrowser, IID_IShellBrowser)`
4. `IShellBrowser::QueryActiveShellView()` → `IShellView` → QI `IFolderView` / `IFolderView2`

All calls are cross-process COM into explorer.exe. No DLL injection, no `LVM_*` messages into
`SysListView32`, no registry writes to the `Desktop\Bags` / `IconLayouts` blobs. Those techniques are
undocumented, break across builds, and are explicitly out of scope.

### Reads (used by the Stage 1 adapter)

| Need | API |
|---|---|
| enumerate | `IFolderView::ItemCount(SVGIO_ALLVIEW)` + `Item(i)` (child PIDL) / `IFolderView2::GetItem(i, IID_IShellItem)` |
| identity | `IShellItem::GetDisplayName(SIGDN_DESKTOPABSOLUTEPARSING)` — full path, or `::{CLSID}` for virtual items |
| display name | `SIGDN_NORMALDISPLAY` |
| kind | `IShellItem::GetAttributes(SFGAO_FOLDER, SFGAO_LINK, SFGAO_FILESYSTEM, SFGAO_HIDDEN, SFGAO_STREAM)` + extension |
| position | `IFolderView::GetItemPosition(pidl)` — listview client coordinates |
| grid | `IFolderView::GetSpacing`, `GetDefaultSpacing` |
| auto-arrange | `IFolderView::GetAutoArrange()` (S_OK = on), `IFolderView2::GetCurrentFolderFlags()` (`FWF_AUTOARRANGE` 0x1, `FWF_SNAPTOGRID` 0x4) |
| icon size | `IFolderView2::GetViewModeAndIconSize` |
| monitors / DPI | `EnumDisplayMonitors`, `GetMonitorInfoW`, `GetDpiForMonitor(MDT_EFFECTIVE_DPI)` with per-monitor-v2 awareness |
| shortcut target (Stage 2) | `IShellLinkW` + `IPersistFile::Load(STGM_READ)` — read only |

### Write (Stage 3 — implemented, gated by a per-apply confirmation)

`IFolderView::SelectAndPositionItems(cidl, apidl, apt, SVSI_POSITIONITEM)` is the documented way to place
items. Facts that shape the design:

* It has no effect while auto-arrange is on. Turning auto-arrange off is a desktop setting change
  (`IFolderView2::SetCurrentFolderFlags`), so Desktop Studio will never do it silently: it reports a blocker
  and the user changes it (right-click desktop → View → Auto arrange icons) or explicitly approves.
* With "Align icons to grid" on, Explorer snaps every point to the nearest cell. The layout engine therefore
  produces grid cells, not free pixels. Free placement needs snap-to-grid off (also a setting change).
* Explorer persists positions lazily (on its own schedule / shutdown). An Explorer crash right after a write
  can lose it; our own snapshot is the source of truth for rollback.
* Points are in the coordinate space of the desktop listview client area (physical pixels).

## 2. Observed on this PC (read-only probe, `tools/probe-desktop.ps1`)

* 1 monitor, 3840×2160, work area 3840×2088 (taskbar 72 px), 144 DPI (150 %).
* View window rect = virtual screen (0,0,3840,2160). Item positions = virtual-screen coordinates minus the
  view origin.
* Spacing 112×127, default spacing 160×54, icon size 35, auto-arrange **off**, snap-to-grid **on**.
* All 47 positions fit `x = 29 + 112·col`, `y = 2 + 127·row`. Grid origin is inferable from the items.
* Items merge two folders: `%USERPROFILE%\Desktop` and `C:\Users\Public\Desktop`, plus virtual items
  (`::{645FF040-…}` Recycle Bin, This PC, Network, Control Panel, the user folder) and a hidden folder.
* Probe output stays local (scratchpad), never committed. Fixtures in `src/fixtures` are synthetic.

## 3. Limits and risks (reported honestly)

| Topic | Reality | Design response |
|---|---|---|
| Group labels / frames on the real desktop | Explorer's desktop view has no group headers or backgrounds | Groups become spatial clusters with gaps; labels and colors exist only in the app preview |
| Dock arrangement | No real dock: it is a row of icons in a reserved band | Labeled "dock-style row" |
| Auto-arrange on | Writes ignored | Hard blocker in the plan |
| Snap-to-grid on | Points snapped | Layout in cells; verify within half a cell |
| Multiple monitors | Listview spans the virtual screen; negative monitor coords are shifted by the view origin | Convert monitor work rects into view space; per-monitor grid |
| Mixed DPI | Spacing is per view, not per monitor; Explorer is per-monitor DPI aware | Store DPI per monitor in snapshots; warn on DPI/resolution change; restore by cell when DPI changes |
| Resolution / monitor change | Explorer reflows icons it cannot fit | Snapshot stores a monitor signature; restore warns and offers "restore by cell" |
| Explorer restart | COM view pointer becomes invalid (RPC_E_DISCONNECTED / 0x800706BA) | Adapter re-acquires view per operation; plans are re-validated against a fresh read before apply |
| Identity collisions | Same display name in user + public desktop | Identity = normalized parsing path (case-insensitive); display-name collisions flagged in UI |
| Missing items | Deleted/renamed between snapshot and restore | Skipped and listed; never recreated |
| Rename / move outside the app | Path changes → new identity | Change detector pairs removed+added with same name/ext as "possible rename" (suggestion only) |
| Virtual items | No file path; `::{CLSID}` | Stable ids; categorized "System" |
| OneDrive Known Folder Move | Desktop path may be under OneDrive | Parsing path handles it; no assumptions about `%USERPROFILE%\Desktop` |
| Hidden items / "Show desktop icons" off | Hidden items are still enumerated; icons may be invisible | Hidden items flagged; view visibility checked in Stage 3 |
| Explorer replacement shells | No `SWC_DESKTOP` window | Adapter reports "Explorer desktop not available" |

## 4. Safety contract

* The app never deletes, renames, moves or edits files and never writes the desktop folders.
* Stage 3: the Explorer adapter writes only icon positions (`SelectAndPositionItems`), only through the apply engine, and only after the user ticks and confirms a dialog for that specific apply, undo or redo.
* All writes in tests go to `MockDesktopAdapter`, which models snap-to-grid, auto-arrange, partial failures and
  Explorer restarts.
* Every apply = fresh read → staleness check → automatic "before" snapshot → batched moves → verify →
  automatic rollback on any failure → undo entry.

## 5. Group visuals on the real desktop (added 2026-12-01)

| Approach | How | Status |
|---|---|---|
| Glass wallpaper | Renders the user's original wallpaper with frosted panels + name tags at each monitor's exact resolution (canvas), saves a PNG in app data, sets it with `IDesktopWallpaper::SetWallpaper` (documented). Original paths + position mode are backed up first; "Restore original wallpaper" puts them back. Original image files are only read. | Stable. Static: redrawn after each apply. A wallpaper slideshow or Wallpaper Engine hides it (both detected and reported). |
| Live widget layer (experimental, user opted in) | A borderless webview window re-parented into the wallpaper host behind the icons: `Progman` message `0x052C` creates a `WorkerW` (child of Progman on 24H2+, top-level after the DefView host before). Draws wallpaper + panels with live style. | Undocumented Explorer behaviour; may break on Windows updates or Explorer restarts. Every step is checked; failure closes the window and the UI offers the wallpaper method. |
| Edit on desktop | Ordinary transparent always-on-top overlay (documented) shown on demand (button or global `Ctrl+Alt+E` via tauri-plugin-global-shortcut). Drag a group by its name or stretch its edge; on drop the app pins/resizes the group and moves the real icons through the normal apply engine (snapshot, verify, rollback, undo). | Icons under the widget layer cannot receive our clicks (Explorer's icon view is above it), so editing needs this overlay mode. |

Measured on this PC: `IFolderView::GetItemPosition` is the top-left of the icon IMAGE (icon ≈ iconSize × DPI scale wide);
the label is centred under it and can be one cell wide, so panel geometry is centred on `x + icon/2`.
