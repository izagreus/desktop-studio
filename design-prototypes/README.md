# Desktop Studio · A/B design prototypes

Two interactive, high-fidelity prototypes of Desktop Studio for usability testing, plus a test runner.
Everything is plain HTML, CSS and JavaScript with no build step and no network. **Mock data only**: nothing here
touches Windows, real desktop icons, the wallpaper or any personal file.

| Folder | What it is |
|---|---|
| `index.html` | Launcher: links to A, B and the test mode |
| `prototype-a/` | **A · Canvas first**: big desktop canvas, labelled toolbar, contextual inspector |
| `prototype-b/` | **B · Navigation first**: left navigation, one full page per area |
| `shared/` | Design system (tokens, components), data, store with real undo/redo, desktop editor, forms, widgets, island, themes, Arabic strings |
| `usability-testing/` | Moderated A/B test runner: 8 tasks, metrics, JSON/CSV export, A vs B summary |
| `docs/` | Feature inventory, IA comparison, implementation strategy, testing guide |
| `screenshots/` | Screenshots taken during QA (1440×900 browser viewport) |

## Run
```
node serve.mjs          # http://localhost:4321/  (127.0.0.1 only, no dependencies)
```
Opening `index.html` straight from disk also works in Edge/Chrome. Add `?onboarding=off` to skip the welcome
screen. Each prototype keeps its state in this browser's localStorage (`ds-proto-a`, `ds-proto-b`); the
launcher has a reset button.

## Same start for both
Both prototypes load the same `DS.initialState()` (48 apps in 9 groups, 3 widgets, Glass look, Notch on,
Dusk Ridge wallpaper) and call the same actions (`shared/actions.js`), so a task means the same change in A and B.
Only the information architecture and the way you reach things differ.

## Not real Windows tests
Window sizes were checked in a browser viewport (1243×811 up to 3840×2160). That is not a Windows DPI test:
check 100–200% scaling in the real app.
