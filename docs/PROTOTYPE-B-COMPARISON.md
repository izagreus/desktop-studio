# Prototype B against the app, feature by feature (2026-12-14)

Source of B: `design-prototypes/prototype-b/app.js` and `design-prototypes/shared/forms.js`, `island.js`, `data.js`.
App: branch `feature/navigation-first-ui`.

Legend: **in app** = there before this round · **added** = added in this round · **left out** = not in the app, with the reason.

## Top bar and navigation

| B | App | Status |
|---|---|---|
| Collapse navigation, brand | Shell top bar | in app |
| Profile button and menu | Top bar; now asks before switching (R-4) | in app |
| Undo / Redo | Top bar, Ctrl+Z / Ctrl+Y | in app |
| "All changes saved" | Top bar, from the real save queue (saving / saved / failed) | **added** |
| Language button | Top bar menu (Windows language + 5) | **added** |
| Tips on / off | — | **left out**: B's tips are a help layer across every page; the app shows its own hints in place. A new feature with its own setting, worth a separate decision |
| Take the tour (Help) | — | **left out**: a guided tour is a new onboarding feature (`shared/tour.js`, about 200 lines), not part of the move |
| Window buttons | Windows' own title bar | in app (native) |
| Side navigation with counts, keyboard, collapsed tooltips | Shell | in app |

## Desktop

| B | App | Status |
|---|---|---|
| Page head, zoom out / in / reset / fit | Desktop page | in app |
| Quick actions: add widget, new group, notch, change look, wallpaper, layout preset | Desktop page | in app |
| Editor canvas: groups, icons, widgets, drag between groups, drag a group | Desktop page (the editor canvas) | in app |
| Selection bar for icons, group, widget | Desktop page | in app |
| Several icons at once (Ctrl+click) | Desktop page | in app |
| Notch drawn on the canvas, selectable, "Edit Notch & Island" | — | **left out**: the canvas is the editor that also runs the desktop edit mode; drawing the notch there touches that shared code. The Notch & Island page has the shape preview |
| App names under icons on the canvas | — | **left out**: same canvas; at the app's real scale (73 icons) names overlap. A canvas change with its own testing |
| Status line under the editor (tips) | — | **left out**: part of Tips on/off |

## Groups

| B | App | Status |
|---|---|---|
| Searchable list, kept in step with the detail | Groups page | in app |
| Name, icon, colour | Groups page + group settings | in app |
| Apps in this group, Move to per row, drag onto a group | Groups page | in app |
| Tick boxes, "Move selected to…", "Remove from group" | Groups page (`MemberList`) | **added** |
| "By you" / "Auto" badge per app | — | **left out**: the app does not record who placed an icon; needs a stored flag (a settings change) |
| Icons per row | Group settings | in app |
| Order of apps (as placed / name / type) | — | **left out**: the app keeps the order you drag; a per-group sort is a new layout feature |
| Sorting rules, "Sort icons already here" | Group settings | in app |
| "Sort new apps into this group" switch | Rules decide it (a group with rules is automatic; the page says which) | in app (no separate switch) |
| Same look / own look | Group settings → Appearance (scoped, R-2 fixed) | in app |
| Delete group | Group settings + Desktop menu | in app |
| Duplicates, copies to the Recycle Bin | Groups › Duplicates | in app |

## Widgets

| B | App | Status |
|---|---|---|
| Gallery with search | Widgets › Gallery | in app |
| Gallery categories | Widgets › Gallery | **added** |
| Realistic previews with sample numbers | Drawn sketches (live faces for clock and note) | **left out on purpose**: a preview must not look like real readings of this PC (real-data rule). Reversible if Hassan prefers B's look |
| Clock: face, 12-hour, seconds, second city | Widget settings | in app |
| Calendar: Hijri | Widget settings (with correction) | in app |
| Weather: city | Widget settings | in app |
| Folder: folder, sort, direction, folders first | Widget settings + the widget's own menu | in app |
| Notes: text or checklist | Widget settings | in app |
| Size, glass background, colour, own look | Widget settings | in app |
| Lock position | — | **left out**: widgets move only in edit mode or on the Desktop page already; a lock needs a stored flag |
| Remove widget | Widget settings + Desktop | in app |

## Notch & Island

| B | App | Status |
|---|---|---|
| Large preview over the wallpaper | Notch & Island page | in app |
| Simulate a live activity (10 states) | "Try what it shows": idle, music, volume, microphone, camera, keyboard language, Caps Lock, timer, weather | **added** (9; B's "media controls" is the music state opened, shown as music here). Local demo only, marked "Example" |
| Shape: off / notch / island | Notch panel | in app |
| Material, colours from the wallpaper, background, text | Notch panel | in app |
| Open when the pointer is over it | Always on hover | in app (not a choice) |
| Hide automatically | "Tuck away over apps" | in app |
| Stay above open apps | "Above open apps" | in app |
| Hide in full-screen games | Always (noted under "Above open apps") | in app |
| Hide over the current app | Ctrl+Alt+I | in app |
| What it shows: time, weather, battery, microphone and camera, keyboard and Caps Lock, volume, timer | Notch panel | in app |
| Vertical tabs for the sections | One panel, restyled | **left out**: the same settings in one column; tabs are layout only |

## Wallpapers

| B | App | Status |
|---|---|---|
| Current wallpaper, large | Hero; now also Wallpaper Engine's preview and video frames | in app, **fixed** |
| Choose: built-in, your pictures and videos, Wallpaper Engine | Wallpaper panel | in app |
| Fit (cover / contain) | Wallpaper panel | in app |
| Screens, change by itself | Wallpaper panel | in app |

## Appearance

| B | App | Status |
|---|---|---|
| Themes | Appearance › Themes | in app |
| Per-group looks | Appearance › Per-group | in app |
| Fine-tune (tint, opacity, blur, brightness, contrast, corners) | Appearance › Per-group, "All groups" | in app (in the per-group tab, not a tab of its own) |
| One colour per group / one colour for all | Style panel | in app |
| Icon size, show app names, typography | — | **left out**: Windows draws the icons and names; the app cannot size them or change their font |
| Layout presets, spacing | Appearance › Layout | in app |
| Snap to other boxes | — | **left out**: dragging already lines groups up on the grid; a separate snap option would be a new feature |

## Profiles and Settings

| B | App | Status |
|---|---|---|
| Profiles: list, switch (asks), add, rename, remove, daily time | Profiles page | in app |
| Ten settings sections, search with synonyms and Arabic | Settings | in app |
| Language, app theme, reduce motion, effects | Settings › General / App Appearance / Performance | in app |
| Export / import look | Settings › Import & Export | in app |
| Problem report, re-sort, reset, restore original | Settings › Diagnostics / Recovery | in app |

## Also fixed in this round
- The five older panels inside the pages now use B's design system (switches, sentence-case titles, segments, buttons, fields, callouts, tiles).
- R-1 live layer error shown again, R-2 own look scoped, R-3 one installer, R-4 profile switch asks everywhere.
- Every window and page imports its own CSS (a test checks it).
