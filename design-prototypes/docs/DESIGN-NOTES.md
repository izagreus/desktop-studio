# Desktop Studio prototypes: design notes

Prototype A is **canvas first** and Prototype B is **navigation first**. This file covers:

1. The feature inventory, and where each feature lives in A and in B.
2. The information architecture (IA) comparison.
3. What is simulated or incomplete.
4. A recommended strategy for building it in the production app.
5. A short testing guide for the owner.

It does not pick a winner: the A/B test should decide that.

---

## 1. Feature inventory and where each one lives

| Feature (from the real app) | Prototype A: canvas first | Prototype B: navigation first |
|---|---|---|
| **Groups** (9 default: System, Games, Internet & Social, Media & Creative, Work & Dev, Utilities, Applications, Folders, Unsorted) | On the canvas. Click a group to open its inspector, which has jump chips: General / Apps / Layout / Look / Rules / Advanced | **Groups** page: searchable list on the left and a detail panel on the right. **Desktop** page: the same canvas |
| Move an app between groups | Drag on the canvas (drop target highlights, red for an invalid drop, "new group" drop zone); right-click › Move to; inspector "Move to" | Drag on the Desktop page; "Move to" per row on Groups; drag a row onto a group in the list; bulk select + Move selected |
| Move vs. move whole group | The title-bar grip moves the group; dragging an icon moves the app. The cursor, outline and status line all differ | Same editor on the Desktop page |
| Auto vs. manual placement | A pin badge ("By you") marks apps you placed. Rules never move pinned apps. A Rules callout explains this | "Auto" / "Manual" badge per group in the list, a mode banner in the detail panel, and Auto / By you per app |
| New group | Toolbar **New Group**; right-click › New group here; drop apps on "Drop here to make a new group" | **New group** button on Groups; quick action on Desktop; the same drop zone |
| Widgets (Clock, Calendar, Weather, Folder View, Notes, System Monitor, Hardware Info, Audio Mixer) | Toolbar **Add Widget** opens the gallery in the inspector. Click a widget on the canvas for its settings; drag to move it and drag a corner to resize | **Widgets** page: Gallery / On your desktop, a live preview and settings |
| Folder View sort | Widget inspector: Sort by name / date / size / type, plus direction; also a sort button on the widget face | Widgets page › On your desktop › the widget |
| Notch & Island (Off / Notch / Island, live states, Style, Appearance, Content, Live Activities, Behavior, Shortcuts) | Toolbar **Notch & Island**, or click the notch on the canvas. Inspector tabs, plus a "Large preview" studio | **Notch & Island** page: large preview, live-activity simulator, shape picker, vertical tabs |
| Wallpapers (6 samples, 2 "video"; fit; import adds a sample) | Toolbar **Wallpaper** opens it in the inspector | **Wallpapers** page |
| Look: 10 themes (Glass, Clear, Transparent, Frosted, Dark, Color, Minimal, Pastel, Neon, Sunset) | Toolbar **Appearance**: hover previews on the canvas, click applies. The per-group look is in the group inspector › Look | **Appearance** page with tabs: Themes / Per-group looks / Fine-tune / Layout and spacing, plus a live mini preview |
| Global vs. per-group look | Group › Look: "Same as all groups" / "Own look". The global page lists the groups that keep their own look | The same seg on Groups › detail › Appearance, plus the **Per-group looks** tab |
| Layout presets, spacing | Overview (nothing selected): Layout presets and Spacing | Desktop › **Layout preset** menu; Appearance › Layout and spacing |
| Profiles (Main, Gaming, Work) | Profile menu in the top bar › Manage profiles (sheet) | Profile menu + **Profiles** page; deleting asks first |
| Settings (10 categories, search, Recovery danger zone kept apart) | Gear button opens the settings sheet | **Settings** page in the nav |
| Re-sort, reset, restore original desktop | Settings › Recovery (each one confirms, and can be undone) | Same |
| Undo / redo | Top bar buttons with labels in the tooltip; Ctrl+Z, Ctrl+Shift+Z, Ctrl+Y; toasts with **Undo** | Same |
| Keyboard | Esc (cancel drag / close / deselect), Delete, Tab, arrows between icons, Enter/Space select, M or Menu key opens the context menu, Alt+arrows nudge, Ctrl+= / Ctrl+- / Ctrl+0 zoom | Same keys in the Desktop editor |
| Onboarding | Welcome: Quick Setup / Customize Manually / Explore / Skip; a restartable tour; Tips on/off | Same |
| Arabic + RTL | Language button in the top bar; all UI strings are MSA; app names stay in English | Same |

## 2. IA comparison

**A · Canvas first** (one screen):
`Top bar (profile, undo/redo, save, tips, tour, language, settings)` › `Toolbar (5 labelled tools + zoom)` ›
`Canvas ~70%` + `Inspector ~30%` that follows the selection: nothing › overview; group › group; apps › placement;
widget › widget; notch › island. Settings, Profiles and the large Island studio open as sheets over the canvas.

**B · Navigation first** (pages):
`Top bar` › `Left nav: Desktop, Groups, Widgets, Notch & Island, Wallpapers, Appearance, Profiles, Settings` ›
`one full page per area`. The Desktop page holds the same interactive canvas, with quick actions and a selection bar
that jumps to the right page.

| | A · Canvas first | B · Navigation first |
|---|---|---|
| Strengths (expected, to be tested) | Direct manipulation: what you edit is what you see. Fewer screen changes. Selection-driven help shows only what fits. Fast for drag tasks (move an app, make a group). Zoom and fit help on big screens | Every feature has a named place, which helps discovery ("where is the Island?"). Pages have room for big previews (Island studio, theme grid). Lists and search scale to many groups and apps. Bulk select. Closer to Windows Settings, which people know |
| Weaknesses / risks | Features with no object on the canvas (profiles, settings, wallpaper) rely on the toolbar or top bar. The inspector is narrow at 1280 px. Tiny icons at low zoom. People must understand that the canvas is interactive | More clicks and context switches; you lose sight of the desktop on non-Desktop pages. Duplicate paths (Desktop page vs Groups page) can confuse. The canvas on the Desktop page is smaller at 1280×720 (k≈0.44) |
| Likely fast tasks | 1 Move Steam, 4 Group "Design", 7 one group's look (click group › Look) | 2 Add Weather, 3 Island, 5 Frosted, 6 Folder View sort |
| Undo | Same store and shortcuts in both | Same |

## 3. Simulated or incomplete

- **No Windows calls at all.** Icon moves, wallpaper changes, "Open app", import, export, "Restore original desktop",
  updates, the problem report and "Start with Windows" only change prototype state or show a toast marked
  *simulated*.
- **Mock data**: 48 mock apps with drawn icons (not the real product icons), 40 mock files for the Folder View,
  fixed time 09:41 on 14 December 2026, and fixed weather, CPU and mixer values (they don't update live).
- **"Video" wallpapers** are still SVGs with a badge; there is no real playback.
- **Import wallpaper** adds a sample picture, with no file picker.
- **Profiles** switch a saved copy of the prototype state (groups, widgets, look, wallpaper, island). The real
  per-profile icon positions are not modelled.
- **Live activities** on the Island are a simulator: you pick the state.
- **Rules** are simple word / extension matches; re-sort uses them. The real classifier is richer.
- Widget faces have a fixed design per size. Not every setting of the real app is copied, for example every
  clock face option.
- The Arabic strings were written for the prototype (MSA). They are not the app's `locales.ts`.
- Browser viewport sizes ≠ Windows DPI scaling. Multi-monitor is not modelled.
- Mouse drag works. Touch and pen were not tested.

## 4. Recommended production strategy (whichever IA wins)

1. **Keep one action layer.** As in `shared/actions.js`, every change is a named, undoable command
   (`icon.move`, `group.style`…), used by every surface. In the app this maps onto `useStudio.ts`. Add a command
   journal with labels so the toasts and Undo/Redo tooltips can name the action.
2. **Apply changes to the real desktop through one queue.** Keep the edits in the editor's own state, then apply them in one batch. The existing
   rule (real moves only on Hassan's action/OK) stays. Undo of an applied change replays the reverse move.
3. **Port the editor as a React component** (`DesktopCanvas`) that reads `layout.ts`. Hit-testing, snapping and
   guides stay pure functions in `src/core/` with unit tests (snap targets, drop validity, new-group zone).
4. **The inspector or pages are views over the same selection model** (`none | group | icons | widget | island`).
   That keeps a hybrid open: A's inspector inside B's Desktop page, or B's pages as A's "More…" links.
5. **Per-group look** = `group.style` overrides merged over the global preset (`effectiveLook`). This already
   fits `style.ts`; add "Same as all groups / Own look" and the list of groups with their own look.
6. **Auto vs. manual**: store `pinned` per app per group. Re-sort and rules skip pinned apps. Show the pin.
7. **Strings**: add every new string to `locales.ts` (the i18n test enforces this). Arabic stays MSA.
8. **Performance**: render the canvas with CSS transforms and no per-frame React state while dragging (as in the
   prototype, which updates the DOM during a drag and commits once on drop).
9. **Test on real Windows** at 100/125/150/200% DPI and on a 1366×768 laptop before deciding sizes. Re-run the
   A/B test with the winning direction built in the app.

## 5. Short testing guide (for the owner)

1. Run `node serve.mjs` in `design-prototypes` and open `http://localhost:4321/usability-testing/`.
2. Enter nothing personal. The participant code is P01, P02… Odd codes do A then B; even codes do B then A.
3. Choose the language. Leave **Tips off** for the first round.
4. Press **Start session**. Read the task shown above the prototype aloud, then press **Start task**. Don't hint.
   - Completion is detected from the prototype state automatically.
   - Press **Assistance given (+1)** each time you help.
   - Press **Mark abandoned** if the participant gives up. **Skip task** moves on.
   - **Reset task** puts the prototype back to how it was when the task started.
5. After 8 tasks, take a short break. Then **Start prototype B/A**.
6. The **Results** tab shows A vs B for all runs, and for the first prototype only (no learning effect).
   Export JSON or CSV. With no data it says "no data": nothing is estimated.
7. **Targets** (goals, not results):
   - 80% unassisted completion.
   - The canvas is understood as interactive within 5 s.
   - Add a widget within 10 s.
   - Find the Island within 5 s.
   - Move an app within 15 s.
   - Change the theme within 10 s.
   - Create a group within 15 s.
8. Ask after each prototype: "What was easy? Where did you get stuck?" Write the answers down yourself. The runner does not
   record speech or names.

**Wrong-action rules** (in the runner):
- A saved change of a type the task does not need counts as wrong.
- An invalid drop counts as wrong.
- Undo during tasks 1–7 counts as a correction.
- Opening pages counts as navigation, not as an error.
