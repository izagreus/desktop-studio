# Desktop Studio — staged implementation plan

## Architecture

```
React UI (src/ui)            preview canvas, groups, drag & drop, snapshots, plan panel
   │
Core domain (src/core, TS)   identity · categorize · grid · layout · plan · engine (apply/verify/rollback/undo)
   │                         · diff (change detection) · snapshots — pure, unit-tested with Vitest
Platform bridge (src/platform/api.ts)
   ├─ Tauri: invoke() → Rust commands
   └─ Browser/dev: fixtures + MockDesktopAdapter + localStorage (lets the UI run without Rust)
Rust (src-tauri)              explorer.rs: read-only IFolderView2 adapter (windows crate)
                              store.rs: JSON snapshots/workspace in %APPDATA%\DesktopStudio
```

Why the domain lives in TypeScript: the live preview recalculates on every slider move, and the Rust part
stays a small native layer (enumerate, read positions, persist, later write). The apply engine talks to an
adapter interface, so the same engine will drive the real Explorer adapter in Stage 3.

## Stages

| Stage | Scope | Status |
|---|---|---|
| 0 | Research, read-only probe, plan | done |
| 1 | Read-only Explorer adapter (Rust + PS probe), categorization, grid inference, 3 layouts (grouped columns, zones, dock-style row), fixture-backed live preview, local snapshots, plan builder with blockers, mock apply/verify/rollback/undo, change detection (suggest only) | **this increment** |
| 2 | Tauri shell builds and scans the real desktop (done 2026-11-30); next: shortcut target resolution, real icons via `IShellItemImageFactory`, file-watcher (`ReadDirectoryChangesW` on both desktop folders) feeding the change detector, SQLite or JSON migration decision | next |
| 3 | Live write adapter: `SelectAndPositionItems` behind an explicit per-apply confirmation dialog, live undo/redo, persisted restore points. Implemented 2026-11-30; first real apply still to be run by the user | implemented, untested on real desktop |
| 3b | Panels layout (drag / resize groups), panel style controls, glass wallpaper (IDesktopWallpaper), experimental live widget layer + edit-on-desktop overlay (Ctrl+Alt+E) | implemented 2026-12-01 |
| 4 | Polish: multi-monitor layout across screens, per-monitor profiles, tray, auto-snapshot schedule, installer, Explorer-restart recovery for the widget layer | later |

## Stage 1 acceptance

* `npm test` — core unit tests pass (categorize, grid, layouts, plan blockers, apply/rollback/undo with mock).
* `npm run typecheck` and `npm run build` pass.
* UI runs in the browser with fixtures; preview shows before/after; groups editable with drag & drop.
* `tools/probe-desktop.ps1` reads the real desktop without changing it.
* Rust compiles (windows 0.61.3, tauri 2); `cargo test` passes; release exe scans the real desktop read-only.
