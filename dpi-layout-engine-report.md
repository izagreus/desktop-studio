# DPI scaling and adaptive layout engine — report

Branch `feature/dpi-layout-engine` (from `main` at `c1fcd5c`). Not merged, not pushed, not released.

Status in one line: the confirmed root cause is fixed. Automated tests built on the real readings from Hassan's 4K
screen cover it. A **live 150 → 125 → 150 % test on his desktop passed**: every icon was inside its glass at each step,
the start state came back exactly, and no setting changed (§4). Performance has not been measured on the real
desktop yet.

## 1. Confirmed root causes

### 1.1 Explorer's spacing is in the wrong unit after a scale change (confirmed from real data)

`IFolderView::GetSpacing` returns the icon spacing **expressed for the system dpi** (`GetDpiForSystem`, fixed at
sign-in), not for the monitor's current dpi. The app used it as physical pixels on the current grid.

Evidence: `.local/bak-scale-235605` (3840×2160, signed in at 150 %, switched to 125 % without signing out):

| reading | monitor dpi | GetSpacing | grid the icons really sit on | origin |
|---|---|---|---|---|
| probe-150 | 144 | 112×127 | 112×127 | (31, 2) |
| probe-125 | 120 | **114×124** | **95×103** | (27, 2) |
| probe-150b | 144 | 112×127 | 112×127 (same 75 positions as before) | (31, 2) |

114 × 120/144 = 95 and 124 × 120/144 = 103.3: an exact match. All 75 icons at 125 % are on the 95×103 grid. On the
114×124 grid the app used, most of them are not (`coords.test.ts`, "the old code put the 125 % grid in the wrong
place").

Effect of the old code at any scale other than the sign-in scale:
- `inferGridOrigin` found a wrong origin (the most common remainder on a wrong pitch).
- The glass panels, group headers, the Canvas, hit testing and the edit overlay were drawn on a grid that Explorer
  does not use. Icons sat beside or between their panels ("groups lose alignment").
- Every planned move targeted a point on the wrong grid. With "Align icons to grid" on, Explorer snapped each icon to
  its own grid, so verification failed. That caused rollbacks, `tryLater` retries and up to 4 watch repairs a minute
  ("icons misplaced", plus repair churn). A before-apply snapshot was written each time.
- Snapshots saved in that state recorded the wrong spacing and origin.

This also explains why the 15 Dec test looked clean: icons were only read, never arranged at 125 %. Back at 150 %,
which was the sign-in scale, the reported spacing was right again.

![Before/after on the real 125 % reading](docs/dpi/grid-125-before-after.png)

*Simulation from the real probe positions (no screenshot of the desktop). Left: the old grid, with red icons off
their cell. Right: the resolved grid.*

### 1.2 Reading the desktop while Explorer is still re-laying icons (confirmed in code)

The 2.5 s watch (`useDesktopWatch`) treated a display change like any other icon change. The first reading after a
change was committed at once and repaired immediately. That reading can be a mix: the monitor dpi already new, the
positions partly re-laid by Explorer, the work area not yet updated. Arranging from it moved icons by a transient
geometry, and the layout computed from it was saved (prefs autosave plus a before-apply snapshot). The repair limit
(4 a minute) only slowed this down; it never stopped it. With wrong spacing (1.1), every repair failed, so the limit
was reached each minute.

### 1.3 Side-screen grids scaled from the wrong dpi (confirmed in code)

`sideGrid(state, m, mainDpi)` was called with the dpi of the screen the layout was picked for
(`grid.monitor.dpi`). The shared spacing belongs to the primary screen's dpi, so with the layout on a non-primary
screen of another scale, widget grids on the other screens came out scaled by the wrong ratio.

### 1.4 Checked and not a cause

- **Physical vs logical:** the scan and write both run on a per-monitor-aware V2 thread. Monitor rects, work areas,
  `GetWindowRect`, `GetItemPosition` and `SelectAndPositionItems` all share one unit: physical px. No double scaling
  was found in that path.
- **Notch and island:** `islandArea` scales its logical size by the monitor's own dpi, once. `island.rs` reads
  `scale_factor` and `GetDpiForWindow` fresh each time, so it keeps no stale cache.
- **Layer windows:** `desktop_layer.rs` already rebuilds when the monitor scale differs from the one it was built at
  (lesson of 12 Dec). `DesktopViews.useScale` derives CSS px from window width / monitor width instead of trusting
  `devicePixelRatio` behind WorkerW, which is correct.
- **Clicks and pins:** low-level mouse hook and `GetCursorPos` coordinates are physical in a PMv2 process, the same
  unit as the layout.
- **Saved layout data:** group pins, widths and widget cells are grid cells and were never re-scaled. Drift could
  only come from the wrong grid, not from repeated scaling.
- **2.5 s poll and repair limit:** neither is a cause on its own. The poll is the only detector of new or moved files
  and stays. What was wrong is that it had no notion of a display change (1.2).

## 2. Architecture

### Canonical coordinate system (`src/core/coords.ts`)

The canonical unit is **physical screen pixels as a PMv2 thread sees them**. The header of `coords.ts` lists the
verified unit of every Windows API the app reads, and the one exception (`GetSpacing`). Each other system is
converted only at its own boundary, with one named function each:

| system | conversion |
|---|---|
| virtual screen ↔ Explorer view | `viewToVirtual` / `virtualToView` (view origin may be negative) |
| virtual ↔ monitor-relative | `virtualToMonitor` / `monitorToVirtual` |
| physical ↔ logical | `toLogical` (never rounded) / `toPhysical` (rounded once); fractional scales such as 110 % and 137.5 % are fine |
| physical ↔ CSS | `physToCss` / `cssToPhys` |
| view ↔ grid cells | `grid.ts` `cellToPoint` / `pointToCell` |

Explorer's grid is resolved **once**, at the scan boundary (`scan.ts` → `resolveGrid`):
1. Convert GetSpacing from Explorer's system dpi (`GetSystemDpiForProcess`, sent by `explorer.rs` and the probe as `systemDpi`) to the main screen's dpi.
2. Check it against the icons: ≥ 90 % of them must sit on it (±1 px).
3. Otherwise try the spacing as reported, then a pitch measured from the icons (within ½–2× the reported value).

Older scans without `systemDpi` resolve by step 3. `view.spacingSource`, `reportedSpacing`, `spacingDpi` and
`systemDpi` are kept in the state for the problem report. Everything downstream (layout, glass, Canvas, plan, engine
verification, `orderMoves`, snapshots) uses the resolved `view.spacing` and needed no change.

### Display change detection

- **Rust `display_watch.rs`:** a hidden top-level window on its own PMv2 thread, blocked in `GetMessageW` (no polling).
  It receives `WM_DISPLAYCHANGE`, `WM_DPICHANGED`, `WM_SETTINGCHANGE` (`SPI_SETWORKAREA` and icon spacing),
  `WM_POWERBROADCAST` resume, and `TaskbarCreated` (Explorer restart). A coalescer sends **one**
  `display-changed` event per burst, with the reasons (400 ms quiet, 2 s at most). No lock is held while emitting.
- **TS `useDesktopWatch`:** an event triggers a read 300 ms later. A reading whose `displaySignature` differs from the
  last good state, or the first good read after failed reads (Explorer restart), starts a settle phase
  (`core/displaySettle.ts`):
  - the last good state stays on screen, `settling` blocks the apply effect, and nothing is remembered or saved;
  - it reads again (about 0.7 s, growing) until two readings in a row agree and the icons sit on the resolved grid;
  - it is bounded: 10 readings, and failed reads get their own limit;
  - a settled reading is committed once and gets at most one repair. A reading that never settles is shown but never
    arranged from automatically.
- The 2.5 s check stays as the fallback and as the file and move detector (`WATCH_MS`). The 4-a-minute repair limit
  is unchanged.

### Layout memory per display configuration

- **`core/displayConfig.ts`, `displaySignature`:** each monitor's id, primary flag, bounds, work area, dpi and
  orientation, in a fixed order, plus Explorer's resolved spacing and icon size. It ignores icon positions and the
  order Windows lists monitors in. `displayLabel` gives text like "3840×2160 · 150 %".
- **`core/layoutMemory.ts`:**
  - It stores the *arrangement* only: group pins (or "automatic") and widget cells, in grid cells, with that grid's
    size.
  - Entries are keyed by profile + signature, newest first, with at most 24 in all and 8 per profile. A profile's
    current entry is never pruned.
  - `migrateMemory` drops malformed entries one by one. A file from a newer version is used **read-only**.
  - `transition()`, on a display or profile change:
    1. it remembers the arrangement of the configuration being left;
    2. then it **restores** the arrangement remembered for the new one. Groups and widgets made since then are adapted;
       deleted ones are never brought back;
    3. or, the first time, it **adapts** the last one (`adaptArrangement`). Each element keeps its distance to its
       nearest edge, so groups on the left stay left and widgets on the right stay right, and the empty centre stays
       empty. Sizes in cells never change. Automatic groups stay automatic, and the layout places them left.
  - Only `pin` and `cell` change. Membership, rules, names, icons, looks, widths, icons per row, widget sizes,
    collapsed states, locks, monitor assignments (`display`), profiles, wallpaper and notch settings are untouched
    (asserted after 20+ cycles).
- **Storage:** `layout-memory.json` beside the settings (Rust `store.rs`: atomic write, damaged file set aside, 1 MB
  cap). It is separate from `workspace.json`. Bridge: `src/platform/display.ts` (localStorage in the browser preview).
- **`ui/studio/useLayoutMemory.ts`:**
  - It matches the memory to the current configuration at startup, so a restart on another setup moves icons once,
    not twice. Until then `ready` is false and the apply effect does nothing.
  - It keeps the current entry up to date (debounced 1.5 s), only from settled, fitting layouts.
  - **Not enough room:** if the new layout leaves out more groups or widgets than the last one did, it sets `hold`.
    Nothing is moved, shrunk, hidden or stacked, and a message (MSA Arabic, plus zh, fr and es) offers the recovery:
    press Arrange to place what fits, or go back to the previous display settings. Arrange releases the hold, and so
    does a display change back.

### Explorer sync

- After a change, spacing and origin are re-read and re-resolved from fresh readings, never scaled from old ones.
- Overlays, hit tests, the Canvas and widget windows all use the same resolved grid.
- Engine verification (`engine.ts`) compares real positions with the resolved grid after each apply.
- Windows Auto Arrange and Snap are never changed. The existing "auto-arrange-on" blocker is kept.

### Snapshots

`plan.ts` `snapshotGrid` re-derives the spacing and origin of a snapshot from its own positions when the saved ones
do not fit. These are snapshots that older versions took after a scale change. Restoring maps cell for cell.
Snapshots whose grid fits are used exactly as saved.

## 3. Changed files

New:
- `src/core/coords.ts` (+ `coords.test.ts`)
- `src/core/displayConfig.ts`
- `src/core/displaySettle.ts`
- `src/core/layoutMemory.ts`
- `src/core/dpiLayout.test.ts`
- `src/fixtures/realScale.ts` (real readings, names and paths anonymised)
- `src/platform/display.ts`
- `src/ui/studio/useLayoutMemory.ts` (+ `.test.tsx`)
- `src-tauri/src/display_watch.rs`
- `docs/dpi/grid-125-before-after.png`, `docs/dpi/live-150-125-150.png`

Changed:
- `src/core/scan.ts`: resolves the grid at the boundary.
- `src/core/types.ts`: adds the view fields.
- `src/core/displays.ts`: `sideGrid` uses `spacingDpi`.
- `src/core/plan.ts`: `snapshotGrid`.
- `src/core/locales.ts`: one string.
- `src/ui/studio/useDesktopWatch.ts`: settle phase and events.
- `src/ui/useStudio.ts`: gates the apply effect, wires the memory, Arrange releases a hold.
- `src-tauri/src/explorer.rs`: `systemDpi`, read from Explorer's process.
- `src-tauri/src/store.rs`: memory file plus a test.
- `src-tauri/src/lib.rs`: commands and the watcher.
- `tools/probe-desktop.ps1`: `systemDpi`, still read-only.

## 4. Tests

### Automated (run on this branch)

- `npm run typecheck`, `npm run lint`: clean.
- `npm test` (Vitest): **409 passed**, 3 skipped (the same 3 skipped as on `main`).
- `cargo fmt --check`, `cargo clippy --all-targets -D warnings`: clean.
- `cargo test`: **71 passed**, 7 ignored. The ignored ones are the existing real-desktop tests (apps, audio,
  explorer, island, mixer); they were not run.

### Simulated (Vitest, a model of Explorer built from the real readings)

`coords.test.ts`:
- Conversions at 100–300 % and custom scales (110 %, 137.5 %), with no drift on physical → logical → physical.
- CSS px; negative origins.
- The real 150/125/150 readings: 125 % resolves to 95×103 with origin (27, 2), and every icon round-trips.
- The old grid misplaces more than 50 of them.

`dpiLayout.test.ts`:
- 12 resolutions (1280×720 … 7680×4320, ultrawide, portrait, 3:2) × 10 scales × 3 system dpis:
  - the resolved grid equals Explorer's to the pixel, and every icon is on a cell;
  - layouts never stack or leave the screen, and whatever does not fit is reported.
- Older scans without `systemDpi` still resolve.
- **Repeated transitions, ≥ 20 cycles each, with Explorer re-laying icons between steps.** In each cycle, every
  revisit gives a layout identical to the first visit (icons, panels and widgets in physical px), and all settings
  except pins and cells are byte-identical at the end:
  - 100 → 125 → 150 → 175 → 100 %;
  - 150 → 200 → 125 → 150 %;
  - 4K → 1440p → 1080p → 4K;
  - landscape ↔ portrait ↔ 5120×1440.
- Restoring the user's own arrangement per configuration.
- Edge-anchored adaptation; clamping without shrinking; deleted groups and widgets not restored.
- Not enough room: overflow reported, nothing stacked.
- Signatures: stable under reordering; sensitive to scale, resolution, work area, primary, orientation, topology and
  grid.
- Mixed dpi with three monitors at 150/100/125 % and negative coordinates; side grids independent of the caller's dpi;
  unplug and replug keep monitor assignments and restore.
- Memory bounds, migration (malformed and newer files), separate profiles.
- Settling: agreement, off-grid readings, the bound, Explorer restart.
- Snapshots: migration of stale-spacing snapshots; fitting snapshots unchanged.

`useLayoutMemory.test.tsx`: ready gate; a restart on another display restores that display's arrangement; hold on
less room and release by Arrange; nothing saved while settling.

### Rust

- `display_watch`: coalescing a burst into one event; the longest wait.
- `store`: memory round-trip, damaged file, size limit.

### Real Windows: done 2026-12-16, with Hassan's OK

Setup: Windows 11 build 26300, one 3840×2160 monitor, signed in at 150 %. Test build `npm run build:test` of this
branch (commit `3f83705`), started with `--autostart` and CDP, in place of the running app. The desktop was handed over
by the Smart Groups session.

Hassan changed the scale himself in Settings (150 → 125 → 150 %, resolution unchanged, no sign-out). Nothing
else on the desktop was touched.

Evidence is kept privately in `.local\bak-dpi-live-20261216-085431`, outside Git:
- probes `probe-150-before`, `probe-150-start`, `probe-125`, `probe-150-after`, `probe-150-restored`;
- layer scenes read over CDP (`layer_scene`);
- layer-only captures;
- the settings backup and the test's `layout-memory.json`.

| step | Explorer reports | grid the app used | icons on the grid | icons inside their own group's glass | arranges |
|---|---|---|---|---|---|
| 150 % start | 112×127 | 112×127 (`reported`) | 74 / 74 | 74 / 74 | 0 (none needed) |
| 125 % | **114×124** | **95×103** (`measured`, origin 27,2) | 74 / 74 (old code: 2 / 74) | 74 / 74 | 1 |
| 150 % back | 112×127 | 112×127 | 74 / 74 | 74 / 74 | 0 |

- **Return to 150 %:** all 74 icon positions are identical to the start (0 differences). Glass frames, panel rects
  and widgets in the layer scene are byte-identical to the start.
- **Display watcher:** `display_watch` logged `display changed reasons=["display","workarea"]` within about 1 s of
  each change. No `WM_DPICHANGED` reached the hidden window; the other two reasons were enough.
- **Health:** no hang-watch entries, no errors, and no repeated repairs. One before-apply snapshot was written, for the
  single arrange at 125 %.
- **Layout memory:** two entries were written, "3840×2160 · 150 %" and "3840×2160 · 125 %". The current entry is
  back to 150 % at the end.
- **Settings:** `workspace.json` at the end is **byte-identical** to the backup taken before the test, so no
  preference changed.
- **Restored:** the installed 0.1.37 runs again with `--autostart`, the icons are where they started, and the
  settings are identical. The test's `layout-memory.json` was moved into the backup folder, so the appdata is as it
  was.

![Live 150 → 125 → 150 %](docs/dpi/live-150-125-150.png)

*Drawn from the live data: the layer's panel rects from `layer_scene` and the real icon positions from the probes.
No names and no widget contents. At 125 % the automatic stack reflows to the taller grid; back at 150 % it is
exactly the start.*

Found during the live test and fixed in the next commit:
- `GetDpiForSystem` is fixed when the *calling* process starts. A probe started after the change read 120 there,
  while Explorer (started at sign-in) still used 144.
- The app now reads **Explorer's** system dpi with `GetSystemDpiForProcess` on the desktop view's process (fallback:
  its own), and so does the probe.
- During the test the app had been started at 150 %, the same as Explorer, so its conversion was right. The icon
  check would have caught a wrong value anyway, which is why the grid source above is `measured`.

Not covered live: resolution changes, mixed-dpi multi-monitor, Explorer restart, sleep and resume, Windows 10. Those
are covered only by the simulated tests.

## 5. Performance

Not measured with `tools/perf/measure.ps1` yet: it needs a production build and its own slot on the desktop, and the
Smart Groups session's perf runs came next. In the live test (a `fast` build, not comparable for numbers) there were
no hang-watch entries, and only one arrange per display change.

Expected impact, from the code:
- Idle work is unchanged: the same 2.5 s read, with a `displaySignature` string compare added.
- The new Rust thread sleeps in `GetMessageW`: 0 CPU while idle, one hidden window, no webview.
- Extra reads happen only during a display change: at most 10, about 0.7–1.8 s apart.
- The memory effect runs only when the state or settings change. Its work is a small JSON compare, and saves are
  debounced.
- No new webviews and no extra IPC while idle. Event listeners are cleaned up on unmount.
- Phase 5 changes are untouched.

## 6. Windows 10 / 11

- Windows 11 (build 26300): verified live with a scale change, 150 → 125 → 150 % (§4).
- Windows 10: not verified. All APIs used exist on Windows 10 1607+: `GetDpiForSystem`, `GetDpiForMonitor`,
  `SetThreadDpiAwarenessContext` (already used), the window messages and `TaskbarCreated`. The Windows 10 bump-on-collision
  behaviour is unchanged (`orderMoves`).

## 7. Limitations

- The "spacing is in Explorer's system dpi" rule is measured on one machine (150 → 125, on two days). The icon-based check
  and measurement make the app independent of that rule when there are 4 or more icons. With fewer icons, or with
  Align to grid off, the conversion is trusted.
- Mixed-dpi: Explorer's actual icon grid on a secondary monitor of another scale was not measured. Layouts for icons
  are computed on the chosen main monitor as before. Only widget grids on other screens use `sideGrid`.
- Layer window placement in `desktop_layer.rs` converts with one scale factor per window. This is correct for a window
  on one monitor; a window spanning monitors of different scales was not reworked.
- `hold` compares how many groups and widgets are left out, not where they are. A smaller screen that still fits
  everything adapts automatically, as specified.
- The work area is part of the signature. Toggling taskbar auto-hide is a new configuration: it adapts once, then
  remembers.

## 8. Rollback

- Code: do not merge `feature/dpi-layout-engine`, or revert its commit. No settings migration happens:
  `workspace.json` keeps its format. Pins and cells written by a transition are ordinary values that older versions
  read as before.
- Data: `layout-memory.json` is a separate file that older versions ignore. It can be deleted safely, and the memory
  then starts empty.
- New scan fields (`systemDpi`, `spacingSource`, `reportedSpacing`, `spacingDpi`) are optional and ignored by older
  code.
