# Phase 5 completion report — Desktop Studio

Date: 2026-12-15. Released version: **0.1.36** (GitHub, automatic update, website). The Store package 1.1.36.0 waits for
Hassan's Submit. Two improvements were committed after the release (`bc9d747`, `2ae7ee8`) and ship in the next version.

Statuses used: **Completed and verified** · **Implemented but unverified** · **Partially completed** · **Blocked** ·
**Failed** · **Not applicable**.

## 1. Executive summary

- **UX (5A).** Done:
  - one shared, sticky Live Preview for widgets, groups and the notch;
  - the real notch component in its preview;
  - Arrange Desktop, which moves only X/Y;
  - Layout options that move widgets aside;
  - folder, mixer and notch polish;
  - gallery sketches;
  - checks at small sizes and in RTL.
- **Performance (5B).** Measured old against new, 3 runs each, median and range. Idle CPU fell from 0.90% to
  **0.39%** (−57%) and private working set from 373 MB to **266–270 MB** (−29%). The **180 MB** and **0.3%** targets
  are **not met**; see §12 and §16.
- **Stability (5C).** No leak in 60 minutes or across 30 studio open/close cycles. No crash, no orphan process,
  handles stable, and settings identical after every test.
- **Release.** v0.1.36 is published, its signature and download verified, and the site updated.
- **Phase status: Partially completed.** The performance targets, Windows 10, real display-scale checks, GPU readings
  and some stress loops remain (§16 and §17).

## 2. Audit findings

This phase was driven by the Phase 5 brief, not a separate audit list. Its claims, checked:

| Claim | Result |
|---|---|
| The preview was not persistent or shared | Confirmed, fixed (§5) |
| Gallery cards use generic placeholders | Confirmed for 6 of 8 widgets, fixed (§4) |
| Layout buttons looked like they did nothing | Confirmed: widgets on the right blocked Right, Spread, Edges, and partly Board and Center. Fixed (`d334cff`) |
| Idle resource use is high | Confirmed. Causes in §3 |
| A memory leak when opening and closing the studio | **Rejected.** Growth levels off: 257 → 313 → 328 → 331 MB after 10/20/30 cycles |

## 3. Root causes

- **CPU, Rust host.** Measured per thread over 60 s.
  - The widget watcher went over **every open window, twice per widget, every 300 ms** to find the desktop window.
  - It asked the main thread for each widget's handle, place, size and visibility, each call waiting on the event loop.
  - The Caps Lock and language check ran 20 times a second.
- **CPU and memory, web side.**
  - The studio kept drawing while closed to the tray.
  - The note and edit windows were built at start, even though most sessions never open them.
  - Polling was frequent (icons, mixer, covered check), and the unchanged wallpaper info resent the whole layer every 10 s.
- **Arrange Desktop.** The first packer resized groups. Rewritten so only positions change, and checked in code (§6).

## 4. UX improvements

| Item | Status |
|---|---|
| Persistent Live Preview (widgets, groups, notch) | Completed and verified (browser preview and real app) |
| Notch preview accuracy (real component, sample data, no PC actions) | Completed and verified |
| Drag icons into groups, including empty ones | Completed and verified on the real desktop |
| Undo/redo after sliders, tick boxes and lists | Completed and verified (unit tests and real app) |
| Widget polish: folder fit and keep-open, mixer per-app output, seek bar, song title | Completed and verified on the real desktop |
| Arrange Desktop: groups left, widgets right, sizes unchanged, nothing moves if there is no room | Completed and verified (11 unit tests, live run with screenshot `.local/arrange-mine-v4.jpg`) |
| Layout options move widgets aside | Implemented but unverified live (unit tests and preview only; a live test moves real icons and needs Hassan's OK) |
| Widget gallery sketches and settings list (`2ae7ee8`) | Completed and verified in the browser preview, EN and AR |
| Missing translations: Hijri date, Fahrenheit, Seconds, 12-hour | Completed and verified |
| Responsive design and accessibility | Partially completed, see below |

**Responsive design and accessibility** (browser preview, simulated sizes, *not* real display scaling):

- **Sizes tested**, all 8 pages in English and Arabic:
  - 940×600, the smallest window;
  - 1280×720, a 1920 screen at 150%;
  - 1920×1080, a 1920 screen at 100% or 4K at 200%.

  Result: no horizontal overflow and no unintended text clipping. The Desktop page icon names are cut to one line with
  "…" on purpose.
- **Keyboard:** 30 Tab stops in a logical order, every one with a visible focus ring.
- **Contrast:** every text element on every page meets WCAG AA (4.5:1, or 3:1 for large text) in both the dark and
  light modes.
- **Long mixed Arabic and English names:** stay inside the row with "…".
- **Reduced motion:** `prefers-reduced-motion` rules exist for the shell, notch, list flash and page scroll. Their
  effect was not watched live.
- **Not verified:**
  - real Windows scaling at 125/150/175/200% (it needs a Windows settings change, which is not allowed here);
  - 2560×1440 and 3840×2160 at 100%;
  - a screen reader.

## 5. Live Preview implementation

- `shared/ui/preview.tsx`: one `LivePreview` with zoom in and out, fit, 1:1 and fold, kept per page.
  - Wide windows: a sticky side column.
  - Narrow windows: a strip on top.
- **Widgets page:** draws the selected widget with its own settings over the wallpaper still.
- **Groups page:** draws the group's glass box and icons (`GroupPreview`).
- **Notch & Island page:** renders the real `IslandView`.
  - It is fed through `IslandApiCtx` with sample readings (`previewApi`).
  - Every command there does nothing, so the preview never plays media, changes volume or opens files.
- No extra WebView2 instance is created for previews.

## 6. Architecture changes

- `core/arrangeDesktop.ts` packs separate regions: groups against one edge, widgets against the other.
  - It changes only `pin` (groups) and `cell` (widgets).
  - If something does not fit, it returns the workspace unchanged plus the names that did not fit.
- `moveWidgetsAside` makes Layout options usable when widgets sit on the right.
- `core/layout.ts`: groups with no icons are not shown on the desktop.
- **Rust host (`bc9d747`):**
  - `icon_window()` remembers the desktop window and re-checks it cheaply.
  - The widget watcher keeps window handles and calls Win32 directly.
  - The keys watcher runs 10 times a second.
- **Studio:** stops drawing while hidden (`studio-shown`). The note and edit webviews are built when first used.
- **Diagnostics:** a hang watchdog (`diag::watch_main`, `platform/watchdog.ts`).
- **Measurement tools:**
  - `tools/perf/measure.ps1`: first-time all-windows-up, and a reading every 10 open/close cycles.
  - `tools/perf/summary.mjs`: reads UTF-16 results.

## 7. Before and after screenshots

- Arrange Desktop on the real desktop: `.local/arrange-mine-v4.jpg`. Before: a messy layout restored from
  `.local/bak-p5-arrange-*`.
- Gallery: checked in the browser preview (EN and AR) but not saved as files. **Partially completed.**

## 8. Measurement method

- **Tool:** `tools/perf/measure.ps1` on the installed production build, Hassan's real configuration (9 groups, about 9
  widgets, moving wallpaper).
- **What it measures:**
  - the whole process tree (host and every WebView2 process);
  - CPU as a share of all cores;
  - private working set and private bytes.
- **Each run:**
  - 3 cold starts;
  - 45 s settle, then 120 s idle;
  - 10 studio open/close cycles.
- **Comparisons:** old and new builds run alternately, 3 runs each, reported as median (range).
- **Per-thread CPU:** `QueryThreadCycleTime` with thread names, over 60 s.
- **Raw results:** `.local/perf/p5-*.json`.

## 9. Memory breakdown

From the 60-minute run, at its end:

| Part | Private WS |
|---|---|
| Rust host | 49.5 MB |
| WebView2 processes | 206 MB |
| **Total** | **256 MB** |

The WebView2 GPU process holds 271 MB private bytes, which is not counted in the working set above.

## 10. CPU and GPU

| | 0.1.35 | 0.1.36 | after `bc9d747` |
|---|---|---|---|
| Idle CPU, median (range) | 0.90% (0.72–0.94) | 0.55% / 0.51% (0.49–0.61)* | **0.39% (0.36–0.40)** |

\* 0.1.36 was measured in two separate sessions (0.55% and 0.51%). The ranges of the last comparison do not overlap,
so the gain is real.

**Rust host per thread (60 s, million cycles), before → after:**

| Thread | Before | After |
|---|---|---|
| `pins-watch` | 1385 | 61 |
| `island-watch` | 729 | 217 |
| `main` | 2213 | 1128 |
| `keys-watch` | 730 | 395 |

**GPU:** not measured. **Implemented but unverified.**

## 11. WebView2 process inventory

- **0.1.35:** 13 processes, 7 renderers.
- **0.1.36:** 11 processes, 5 renderers. The note and edit webviews are built only when used.
- **Remaining renderers:**
  - the layer (one per screen), which carries the wallpaper, groups and widgets;
  - the studio;
  - the island;
  - the widget pin windows, which share renderer processes.

## 12. Improvements and targets

| Metric | 0.1.35 | Now | Change | Target | Met |
|---|---|---|---|---|---|
| Idle CPU | 0.90% | 0.39% | −57% | < 0.3% | **No** |
| Private WS, Hassan's configuration | 373 MB | 266–270 MB | −103 MB (−29%) | < 180 MB | **No** |
| No widgets | — | not measured | — | 80–120 MB | Not measured |
| About 10 widgets (heavy) | — | 266–270 MB (about 9 widgets) | — | < 250 MB | **No** (close) |
| Processes | 13 | 11 | −2 | — | — |
| Start, all windows up | 1.59 s | 1.23 s | −23% | — | — |
| IPC per 30 s | 131 (studio open) | not measured again after the cuts | — | < 30 | Not verified |
| Preview feedback | — | not measured | — | < 50 ms | Not verified |

The targets need architectural work; see §16.

## 13. Stability and memory leaks

| Test | Status |
|---|---|
| 60-minute run | **Completed and verified.** Start 259 MB, end 256 MB; peak 325 MB at 41 min, then Windows trimmed it. Private bytes rose 50 MB in the first 30 min and 16 MB in the second, so it is levelling. Processes 11 throughout; host threads 44 |
| Studio open/close cycles | **Partially completed.** 30 in one run (growth levels off), plus 6 runs of 10. The brief asks for at least 50 in one run |
| Orphan processes, crashes, panics | None seen. Process count returned to its starting value after every test |
| Data corruption | None. Settings compared to backups after every test and identical (`.local/bak-p5-*`) |
| Repeated widget, group, page, slider, notch-switch and wallpaper-pause loops | **Not done** as automated stress loops (exercised by hand during the work only) |
| GPU while the wallpaper is paused | Not measured |

## 14. Regression tests

| Check | Result |
|---|---|
| Frontend (vitest) | 367 passed, 3 skipped (whole suite); after the gallery change the touched files pass 50/50 |
| `arrangeDesktop.test.ts` | 11/11, including "only positions change" and "not enough room changes nothing" |
| Rust | 68 passed, 7 ignored; clippy with `-D warnings` clean; fmt clean |
| TypeScript | clean |
| Lint | 0 problems |
| Production build | installer built, signed and installed |

## 15. Windows compatibility

- **Windows 11, build 26300:** Completed and verified (Hassan's PC, one 1920×1080-class screen).
- **Windows 10:** **not verified**; no Windows 10 machine was available.
  - The MSIX minimum version is 10.0.17763.
  - No new Windows 11-only API was added in this phase; the Win32 calls used are available on Windows 10.
- **Not verified:**
  - more than one screen;
  - display scaling other than the current one;
  - other GPUs.

## 16. Remaining technical debt and next steps

| Item | What | Expected gain | Complexity |
|---|---|---|---|
| Idle CPU | The Rust main thread is still the largest user (1128 Mcycles a minute). Next: the island watcher's Tauri getters, and the usage sampler (894) when no usage widget is visible | Toward 0.3% | Small to medium |
| Memory | Each widget is its own window. Moving all widgets into the layer window would cut processes and memory | About 60–100 MB (estimate) | Large (needs approval; separate plan) |
| IPC | Re-measure after the polling cuts; move remaining polls to events | — | Small |
| Stress loops | Automate 50+ open/close cycles in one run, plus widget, group and page loops, with handle tracking | — | Small |
| Layout options with widgets | Live check on the real desktop (needs Hassan's OK) | — | Small |

## 17. Remaining limitations

- A glass effect over a live wallpaper can only be a tint; Windows cannot blur it.
- The usage widget necessarily reads processes about once a second while it is shown.
- All checks were on one PC.

## 18. Release

- **Version:** 0.1.36.
- **GitHub release:** https://github.com/izagreus/desktop-studio/releases/tag/v0.1.36
- **Website:** https://desktop.nezerostudio.com shows 0.1.36, and its download link returns 200.
- **Microsoft Store:** Submission 11 holds MSIX 1.1.36.0 (validated) and new release notes. Waiting for Hassan's
  Submit.
- **Not released yet:** `bc9d747` (lighter watchers) and `2ae7ee8` (gallery) are committed locally and go out with the
  next version.

## 19. Automatic update

- `latest.json` on the release reports 0.1.36 with its signature.
- The installer downloaded from GitHub has the same SHA-256 as the build:
  `e65269ff854a16fecfc331e4321440f68385f706b596e758e946a8287fac67f6`.
- Upgrading Hassan's install over 0.1.35 kept the workspace, options and preferences identical.
- **Update detection from an older install, through the in-app updater:** **Implemented but unverified.** The
  manifest and signature were checked, but the click-through was not watched.

## 20. Rollback

- **App:** download and install the 0.1.35 installer from
  https://github.com/izagreus/desktop-studio/releases/tag/v0.1.35. Settings are compatible.
- **Updater:** to stop 0.1.36 from being offered, mark the 0.1.35 release as latest again:
  ```powershell
  gh release edit v0.1.35 --latest
  ```
- **Website:** push an earlier `gh-pages` commit back. `c4f0103` is the site before 0.1.36. `3b6eccb` is 0.1.36 before
  the redesign (the redesign was published later from its own session).
  ```powershell
  git push origin c4f0103:refs/heads/gh-pages --force-with-lease
  ```
- **Store:** delete Submission 11 in Partner Center before it is submitted. After it is submitted, submit 1.1.35.0
  again with a higher version number.
