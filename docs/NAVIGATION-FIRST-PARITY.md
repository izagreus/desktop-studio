# Navigation-first UI: feature parity matrix

Branch `feature/navigation-first-ui` (from `c894a41`). Every feature of the production app before the change, where
it lives now, and how it was checked. Nothing was removed on purpose; the backend (Rust, `src/core`, `useStudio`
actions) is the same, only the studio window's UI moved from the old top bar + side inspector to pages.

Status:
- **verified**: implemented and checked (test, browser preview, or the real app over CDP; the column says which).
- **unverified**: implemented and wired to the same action as before, but not exercised in this phase.
- **partial**: some of it is there; the gap is named.
- **missing** / **blocked**: not there / cannot be done here (reason given).

| Feature (before) | Where now | Status | Checked by |
|---|---|---|---|
| Real desktop icons in the editor | Desktop page canvas (`item_icons`, bounded LRU 800) | verified | `shellIcons.test.ts` (LRU); real app over CDP: 73 real icons on Desktop, 40 in Groups |
| Groups: create, rename, colour, icon, rules, delete | Groups page (detail + `GroupSettings`), Desktop menus | verified | browser preview; existing `useStudio` tests |
| Move icons between groups | Desktop drag / menu "Move to group", Groups "Move to" + drag rows | verified | browser preview (selection bar, menus); `useStudio` assign tests |
| Multi-select icons | Desktop (Ctrl+click) + selection bar | verified | `selection.test.ts`; browser preview (2 selected) |
| Zoom in/out/fit/reset | Desktop page (buttons, Ctrl+= / Ctrl+- / Ctrl+0) | verified | `selection.test.ts`; browser preview (100% → 156% → 100%) |
| Undo | Top bar, Ctrl+Z | verified | existing `useStudio` undo tests |
| Redo (new) | Top bar, Ctrl+Y / Ctrl+Shift+Z | verified | `useStudio.test.tsx` "redo" |
| Auto-sort / re-sort / sort loose icons | Settings › Recovery (re-sort), Groups › Unsorted, Desktop › Layout menu | unverified | moves real icons: not run on the real desktop |
| Duplicates to the Recycle Bin | Groups › Duplicates (`GroupSettings`) | unverified | same component as before; not run (real files) |
| Layout presets, icons per row, spacing, put back in rows | Appearance › Layout and spacing; Desktop › Layout menu | verified | browser preview |
| Desktop themes (looks), panel/folder shape | Appearance › Desktop themes | verified | browser preview |
| Per-group / per-widget look | Appearance › Per-group looks (`StylePanel`), jumps from Groups and Widgets | verified | browser preview |
| Widgets: clock, calendar, weather, folder, note, usage, specs, mixer | Widgets › Gallery (add) and On your desktop (settings, remove) | verified | browser preview (add clock → active tab); `WidgetSettings` unchanged |
| "Add widget" always opens the Gallery | Desktop quick action, menus, search | verified | browser preview; `searchTargets.test.ts` |
| Notch / Island (mode, material, colours, screen, extras, above apps) | Notch & Island page (shape preview + `NotchPanel`) | verified (UI) / unverified (live window) | browser preview; live island needs the real app |
| Wallpapers incl. Wallpaper Engine videos, per screen, change every | Wallpapers page (`WallpaperPanel`) | verified (UI) / unverified (changing it) | real app over CDP: page renders, 12 thumbnails; nothing changed |
| Profiles: add, rename, switch (asks first), remove, daily time | Profiles page; top-bar profile menu (2+ profiles) | partial | UI checked in the preview; switching moves icons, not run |
| App theme colour, black (OLED) | Settings › App Appearance | verified | browser preview |
| App light/dark/system, animations (new, UI-only, localStorage) | Settings › App Appearance | verified | `useAppLook.test.ts`; browser preview (light) |
| Language (5 locales) | Settings › General | verified | i18n test (all strings ×4); preview in Arabic (RTL) |
| Start with Windows | Settings › General (live only) | unverified | needs the real app |
| Group panels on/off, widgets on/off, live layer | Settings › Desktop Integration / Performance (live only) | unverified | needs the real app |
| Edit on desktop (Ctrl+Alt+E) | Top bar button + Settings › Keyboard Shortcuts | verified (setting) | `useStudio.test.tsx` "Ctrl+Alt+E choice comes back" (was never read back before) |
| Clean screen (Ctrl+Alt+H), now/toggle | Settings › Keyboard Shortcuts | unverified | needs the real app |
| Quick search (Ctrl+Alt+F), also apps, search now | Settings › Keyboard Shortcuts | unverified | needs the real app |
| Quick note (Ctrl+Alt+N) | Settings › Keyboard Shortcuts | unverified | needs the real app |
| Settings search (synonyms, Arabic, multi-word, keyboard) | Settings page | verified | `settingsSearch.test.ts`, `searchTargets.test.ts`; preview |
| Save / load a look file | Settings › Import & Export | unverified | file dialogs need the real app |
| Problem report, feedback | Settings › Diagnostics | unverified | needs the real app |
| Updates (auto, check, install; Store note) | Settings › Updates + update toast | unverified | needs the real app; nothing published |
| Reset settings, restore original desktop | Settings › Recovery (asks first) | unverified | changes real icons: not run |
| Snapshots (automatic) | unchanged (`useStudio`) | verified | existing tests |
| Tray, profiles in tray | unchanged (Rust + `useProfiles`) | unverified | needs the real app |
| Consent dialog, startup note, error / blocker toasts | Shell (`parts.tsx`, toasts) | unverified | same logic moved; preview has no consent step |
| Accessibility: keyboard nav, focus, tooltips, reduced motion | Shell, `shared/ui` | verified | preview: arrow keys, tooltips when collapsed, Escape |
| Page state kept between pages, scroll restore, Back | Shell (`pageState`, `nav`) | verified | `nav.test.ts`, `pageState.test.tsx`; preview |
| Widget windows do not load the editor | `main.tsx` lazy views | verified | vite build: `StudioApp` is its own chunk |
| Old settings files load | unchanged schema | verified | existing "old files" tests; no schema change in this branch |

Not migrated on purpose: nothing. Removed files: `src/ui/App.tsx`, `src/ui/Inspector.tsx` (no imports left; every
action they offered is listed above).

## Real app check (2026-12-14)

Test build (`target/fast`) started hidden with `--autostart`, read over CDP: all 8 pages open from the sidebar with
no error boundary and no console errors; all 6 windows load (studio, layer, island, edit, pin, note). Over 20 s idle
no window made a Tauri IPC call and none had a running CSS animation. Nothing on the desktop was clicked or changed.
