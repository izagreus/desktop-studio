// The studio window: top bar, collapsible sidebar, one page at a time (lazy-loaded), toasts and dialogs.
import { lazy, Suspense, useCallback, useEffect, useLayoutEffect, useMemo, useReducer, useRef, useState, type ComponentType } from "react";
import { t, LANGS, getLang } from "../core/i18n";
import { ErrorBoundary } from "../ui/ErrorBoundary";
import { Icon, Logo } from "../ui/icons";
import type { Studio } from "../ui/useStudio";
import type { Updates } from "../ui/useUpdate";
import { IconButton, Button, Loading, TipLayer } from "../shared/ui";
import { Menu, Toasts, useConfirm, useMenu, type ToastMsg } from "../shared/ui/overlays";
import { layerErrorKey, layerErrorText } from "../features/layer/layerError";
import { useAppLook } from "../shared/hooks/useAppLook";
import { StudioCtx, type Nav, type Ui } from "./context";
import { navReduce, PAGES, scrollFor, START, type PageId } from "./nav";
import { PageStateProvider } from "./pageState";
import { useStudioShown } from "../platform/studioShown";
import { ConsentDialog, SaveIndicator, StatusControl } from "./parts";
import "../shared/styles/tokens.css";
import "../shared/styles/components.css";
import "./shell.css";
import { askSwitch } from "../features/profiles/askSwitch";

// Each page is its own chunk, loaded the first time it opens; only the open page is mounted.
const PAGE_VIEWS: Record<PageId, ComponentType> = {
  desktop: lazy(() => import("../features/desktop/DesktopPage")),
  groups: lazy(() => import("../features/groups/GroupsPage")),
  widgets: lazy(() => import("../features/widgets/WidgetsPage")),
  island: lazy(() => import("../features/island/IslandPage")),
  wallpapers: lazy(() => import("../features/wallpapers/WallpapersPage")),
  appearance: lazy(() => import("../features/appearance/AppearancePage")),
  profiles: lazy(() => import("../features/profiles/ProfilesPage")),
  settings: lazy(() => import("../features/settings/SettingsPage")),
};

const NAV_KEY = "desktop-studio.nav";
/** Text being typed keeps Ctrl+Z for itself. A slider, tick box, colour or list that has the focus after a change does
 *  not: Ctrl+Z there undoes the app's last change (it used to do nothing). */
const TEXT_TYPES = new Set(["", "text", "search", "email", "number", "password", "url", "tel"]);
export const typing = (el: EventTarget | null) => el instanceof HTMLElement && (el.isContentEditable || el.tagName === "TEXTAREA"
  || (el instanceof HTMLInputElement && TEXT_TYPES.has((el.getAttribute("type") ?? "").toLowerCase())));

export function Shell({ s, up }: { s: Studio; up: Updates }) {
  const [nav, dispatch] = useReducer(navReduce, START);
  const [mini, setMini] = useState(() => localStorage.getItem(NAV_KEY) === "min");
  const main = useRef<HTMLElement>(null);
  const look = useAppLook();
  const menu = useMenu();
  const confirm = useConfirm();
  const [layerSeen, setLayerSeen] = useState(""); // the live-layer failure the user closed: the same one never shows again
  const [notes, setNotes] = useState<{ id: string; text: string; action?: { label: string; run: () => void } }[]>([]);

  const go = useCallback((page: PageId, target?: string) => dispatch({ type: "go", page, scrollTop: main.current?.scrollTop ?? 0, target }), []);
  const back = useCallback(() => dispatch({ type: "back", scrollTop: main.current?.scrollTop ?? 0 }), []);
  const consumeTarget = useCallback(() => dispatch({ type: "consumed" }), []);
  // Restore the page's scroll after it is drawn (a lazy page draws a moment later: try again when it has).
  const wantScroll = useRef(0);
  wantScroll.current = scrollFor(nav);
  useLayoutEffect(() => {
    const el = main.current; if (!el) return;
    const want = wantScroll.current;
    el.scrollTop = want;
    if (!want) return;
    const ro = new ResizeObserver(() => { if (el.scrollHeight - el.clientHeight >= want) { el.scrollTop = want; ro.disconnect(); } });
    ro.observe(el.firstElementChild ?? el);
    const stop = setTimeout(() => ro.disconnect(), 1500);
    return () => { ro.disconnect(); clearTimeout(stop); };
  }, [nav.page]);

  const note = useCallback((text: string, action?: { label: string; run: () => void }) => {
    const id = String(Math.random());
    const gone = () => setNotes((n) => n.filter((x) => x.id !== id));
    setNotes((n) => [...n.slice(-2), { id, text, ...(action ? { action: { label: action.label, run: () => { gone(); action.run(); } } } : {}) }]);
    setTimeout(gone, action ? 8000 : 4000);
  }, []);
  const ui: Ui = useMemo(() => ({ confirm: confirm.ask, note, menuAt: menu.openAt, menuUnder: menu.openUnder }), [confirm.ask, note, menu.openAt, menu.openUnder]);
  const navApi: Nav = { page: nav.page, go, back, canBack: nav.back.length > 0, target: nav.target, consumeTarget };

  // Window keys: undo / redo (not while typing, where they undo text), Alt+Left goes back.
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (document.querySelector(".ds-scrim, .scrim")) return;
      const k = e.key.toLowerCase();
      if ((e.ctrlKey || e.metaKey) && !typing(e.target) && !e.altKey) {
        if (k === "z" && !e.shiftKey && s.canUndo && !s.busy) { e.preventDefault(); s.undo(); }
        else if (((k === "z" && e.shiftKey) || k === "y") && s.canRedo && !s.busy) { e.preventDefault(); s.redo(); }
      }
      if (e.altKey && e.key === (document.dir === "rtl" ? "ArrowRight" : "ArrowLeft") && !typing(e.target)) { e.preventDefault(); back(); }
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [s, back]);

  const toggleNav = () => setMini((m) => { localStorage.setItem(NAV_KEY, m ? "full" : "min"); return !m; });
  const toasts: ToastMsg[] = [
    ...(s.isLive && s.autostart === false && !look.startupHidden ? [{ id: "startup", text: t("To keep your desktop organized after you restart the computer, Desktop Studio has to start with Windows. Without it, the groups and panels disappear until you open the app again.") + " " + t("You can change this later in Settings › General."),
      action: { label: t("Turn on"), run: () => void s.setAutostart(true) }, onDismiss: look.hideStartup, dismissLabel: t("Don't ask again") }] : []),
    ...(s.widgetError && layerErrorKey(s.widgetError) !== layerSeen ? [{ id: "layer", kind: "error" as const, text: layerErrorText(s.widgetError),
      action: { label: t("Try again"), run: () => void s.setWidgetsOn(true) }, onDismiss: () => setLayerSeen(layerErrorKey(s.widgetError)) }] : []),
    ...(up.phase === "ready" || up.phase === "installing" ? [{ id: "update", text: up.note ? t("The update could not be installed ({note}). Try again, or download it from the website.", { note: up.note }) : t("Version {v} is ready. Your groups and settings are kept.", { v: up.version ?? "" }),
      action: { label: up.phase === "installing" ? t("Installing…") : t("Update now"), run: up.install, disabled: up.phase === "installing" } }] : []),
    ...(s.blocker ? [{ id: "blocker", text: s.blocker, kind: "error" as const }] : []),
    ...(s.error ? [{ id: "error", text: s.error, kind: "error" as const, onDismiss: () => s.setError(null) }] : []),
    ...notes.map((n) => ({ id: n.id, text: n.text, ...(n.action ? { action: n.action } : {}) })),
  ];
  const Page = PAGE_VIEWS[nav.page];
  // Closed to the tray: the page is not drawn (its place in the page and its choices are kept by PageStateProvider).
  const shown = useStudioShown();
  const navKeys = (e: React.KeyboardEvent, i: number) => {
    const all = [...(e.currentTarget.parentElement?.parentElement?.querySelectorAll<HTMLButtonElement>(".sh-nav-item") ?? [])];
    const j = e.key === "ArrowDown" ? i + 1 : e.key === "ArrowUp" ? i - 1 : e.key === "Home" ? 0 : e.key === "End" ? all.length - 1 : null;
    if (j === null) return;
    e.preventDefault(); all[(j + all.length) % all.length]?.focus();
  };
  const counts: Partial<Record<PageId, number>> = { groups: s.workspace?.groups.length, widgets: s.widgets.length };
  const active = s.profiles.list.find((p) => p.id === s.profiles.active);

  return (
    <StudioCtx.Provider value={{ s, up, nav: navApi, ui }}>
      <PageStateProvider>
        <div className={`shell ${mini ? "nav-min" : ""}`} data-mode={look.mode} data-motion={look.motion ? undefined : "off"}>
          <header className="sh-top">
            <IconButton icon="panel" label={mini ? t("Expand navigation") : t("Collapse navigation")} pressed={!mini} onClick={toggleNav} />
            <div className="sh-brand"><Logo size={26} /><span>Desktop Studio</span></div>
            {s.profiles.list.length > 1 && <>
              <span className="sh-sep" />
              <button type="button" className="ds-btn subtle sh-profile" title={t("Switch between whole desktop set-ups")}
                onClick={(e) => ui.menuUnder(e.currentTarget, [{ title: t("Profiles") }, ...s.profiles.list.map((p) => ({ label: p.name, icon: p.id === s.profiles.active ? "check" as const : undefined, disabled: s.busy || s.editing,
                  onSelect: () => { if (p.id !== s.profiles.active) askSwitch(ui, p, s.switchProfile); } })), "-", { label: t("Manage profiles"), icon: "profiles", onSelect: () => go("profiles") }], t("Profiles"))}>
                <Icon name="profiles" size={16} /><span dir="auto">{active?.name ?? t("Profiles")}</span><Icon name="down" size={14} />
              </button>
            </>}
            <span className="sh-sep" />
            <IconButton icon="undo" label={`${t("Undo")} (Ctrl+Z)`} disabled={!s.canUndo || s.busy} onClick={s.undo} />
            <IconButton icon="redo" label={`${t("Redo")} (Ctrl+Y)`} disabled={!s.canRedo || s.busy} onClick={s.redo} />
            <span className="ds-grow" />
            <SaveIndicator />
            <button type="button" className="ds-btn subtle sh-lang" title={t("Language")} aria-label={t("Language")} data-test="top-lang"
              onClick={(e) => ui.menuUnder(e.currentTarget, [{ title: t("Language") },
                { label: t("Windows language"), icon: s.langPref === "auto" ? "check" as const : undefined, onSelect: () => s.setLangPref("auto") },
                ...LANGS.map((l) => ({ label: l.name, icon: s.langPref === l.id ? "check" as const : undefined, onSelect: () => s.setLangPref(l.id) }))], t("Language"))}>
              <span>{getLang().toUpperCase()}</span><Icon name="down" size={14} />
            </button>
            {s.isLive && <Button kind="primary" icon="wand" className="sh-arrange-all" disabled={s.busy || s.editing || !s.layout} data-test="arrange-desktop"
              onClick={() => ui.confirm({ title: t("Arrange Desktop?"), body: t("Your desktop icons, groups and widgets will be automatically arranged."), yes: t("Arrange"),
                onYes: () => {
                  const missing = s.arrangeDesktop();
                  if (missing.length) ui.note(t("Not enough room to arrange {names} at their current size. Nothing was moved or resized.", { names: missing.join(", ") }));
                  else ui.note(t("Desktop arranged."), { label: t("Undo"), run: s.undo });
                } })}>{t("Arrange Desktop")}</Button>}
            <StatusControl s={s} />
            {s.isLive && (s.editing
              ? <Button kind="primary" icon="check" onClick={() => void s.closeEdit()}>{t("Done editing")}</Button>
              : <Button kind="subtle" icon="edit" onClick={() => void s.openEdit()} title={t("Change groups and widgets right on your desktop")}>{t("Edit on desktop")}</Button>)}
          </header>
          <div className="sh-body">
            <nav className="sh-nav" aria-label={t("Main navigation")}>
              <div className="sh-nav-list">
                {PAGES.filter((p) => p.id !== "settings").map((p, i) => (
                  <button key={p.id} type="button" className="sh-nav-item" aria-current={nav.page === p.id ? "page" : undefined} data-tip={mini ? t(p.label) : undefined} data-tip-side="end"
                    aria-label={mini ? t(p.label) : undefined} onClick={() => go(p.id)} onKeyDown={(e) => navKeys(e, i)}>
                    <Icon name={p.icon} size={20} /><span className="sh-nav-label">{t(p.label)}</span>{counts[p.id] !== undefined && <span className="sh-nav-count">{counts[p.id]}</span>}
                  </button>
                ))}
              </div>
              <div className="sh-nav-foot">
                <button type="button" className="sh-nav-item" aria-current={nav.page === "settings" ? "page" : undefined} data-tip={mini ? t("Settings") : undefined} data-tip-side="end"
                  aria-label={mini ? t("Settings") : undefined} onClick={() => go("settings")} onKeyDown={(e) => navKeys(e, PAGES.length - 1)}>
                  <Icon name="settings" size={20} /><span className="sh-nav-label">{t("Settings")}</span>
                </button>
              </div>
            </nav>
            <main ref={main} className={`sh-main page-${nav.page}`} id="studio-main">
              <ErrorBoundary name={`studio:${nav.page}`} resetKey={nav.page}>
                <Suspense fallback={<Loading label={t("Loading…")} />}>
                  {shown && <Page key={nav.page} />}
                </Suspense>
              </ErrorBoundary>
            </main>
          </div>
          <Toasts items={toasts} />
          {menu.menu && <Menu {...menu.menu} onClose={menu.close} />}
          {confirm.node}
          {s.askConsent && <ConsentDialog s={s} />}
          <TipLayer />
        </div>
      </PageStateProvider>
    </StudioCtx.Provider>
  );
}
