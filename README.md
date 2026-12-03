# Desktop Studio

Organizes the real Windows Explorer desktop icons into groups and layouts, with a live preview,
snapshots and rollback. Tauri 2 + React + TypeScript + Rust.

**Stage 3: the app can move real desktop icons, but only after you confirm each apply in a dialog.** It never moves, renames or deletes files,
never changes desktop settings, saves a restore point first, verifies and rolls back automatically. Simulate runs on an in-memory
mock desktop. See `docs/RESEARCH.md` (Shell APIs, limits) and `docs/PLAN.md` (stages).

## Layout

| Path | What |
|---|---|
| `src/core` | Domain: identity, categorize, grid, layout (columns / zones / dock row), plan, apply engine (verify, rollback, undo/redo), change detection, snapshots. Pure TS, unit-tested. |
| `src/ui` | React UI: groups with drag and drop, preview canvas, apply / snapshots / changes / item panels. |
| `src/platform/api.ts` | Tauri bridge, or browser-dev mode with fixtures + localStorage. |
| `src/fixtures` | Synthetic desktops (4K @150 %, dual monitor mixed DPI). No personal data. |
| `src-tauri` | Rust: read-only Explorer adapter (`explorer.rs`, IFolderView2), JSON store (`store.rs`), commands. |
| `tools/probe-desktop.ps1` | Read-only PowerShell/C# probe of the real desktop (same wire format as the Rust adapter). |

## Commands

```powershell
npm install
npm test                 # core unit tests (Vitest)
npm run typecheck
npm run build            # tsc + vite production build
npm run dev              # UI in a browser at http://localhost:1420 (fixtures, mock simulation)
```

Read-only check against your real desktop (writes the JSON only where you point it):

```powershell
powershell -STA -File tools/probe-desktop.ps1 -OutFile $env:TEMP\desktop.probe.json
$env:DS_PROBE="$env:TEMP\desktop.probe.json"; npx vitest run tools
```

In browser mode, **Import scan…** loads that JSON into the preview.

Desktop app (needs Visual Studio 2022 Build Tools with the C++ workload and Windows SDK; installed
on this machine):

```powershell
npx tauri icon src-tauri/app-icon.png  # regenerate icons if the logo changes
npm run tauri dev
npx tauri build --no-bundle            # release exe in src-tauri/target/release
cd src-tauri; cargo test               # store tests
cargo test -- --ignored real_desktop_scan --nocapture   # read-only scan of the real desktop
```

## Releasing an update

Installed copies (0.1.4 and later) read `latest.json` from the newest GitHub release. Packages must be signed with the
update key in `%USERPROFILE%\.tauri\desktop-studio.key` (never commit it; without it no update can be shipped).

```powershell
$env:TAURI_SIGNING_PRIVATE_KEY="$env:USERPROFILE\.tauri\desktop-studio.key"; $env:TAURI_SIGNING_PRIVATE_KEY_PASSWORD=""
npx tauri build
node tools/make-latest.mjs "What changed"   # then upload the installer and latest.json to release v<version>
```

The website is the static folder `site/`.

## Code signing

The installer on GitHub is not code-signed yet, so Windows SmartScreen warns about it. The plan: free signing by
[SignPath Foundation](https://signpath.org) for open-source projects (see `site/signing.html`, the code signing policy).
Signed builds can only come from GitHub Actions: `.github/workflows/release.yml` (run by hand) builds the installer,
sends it to SignPath when the `SIGNPATH_*` settings exist, signs it for the updater and makes a draft release.

## Licence

MIT, see [LICENSE](LICENSE).
