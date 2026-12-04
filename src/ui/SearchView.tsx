// Quick search window (Ctrl+Alt+F): type, arrows, Enter opens, Esc closes. Reads the desktop; changes nothing.
import { useEffect, useMemo, useRef, useState } from "react";
import { setLang, storedLangPref, t } from "../core/i18n";
import { appItem, isApp, openPath, searchAll, type StartApp } from "../core/search";
import type { DesktopItem, Workspace } from "../core/types";
import { platform } from "../platform/api";
import { tools } from "../platform/tools";
import { applyTheme, storedTheme } from "./theme";
import { GroupGlyph } from "./icons";
import { groupIconOf } from "../core/groupIcons";
import { iconOf, loadIcons } from "./shellIcons";
import "./search.css";

const isTauri = () => typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
const invoke = async <T,>(cmd: string, args?: Record<string, unknown>) => (await import("@tauri-apps/api/core")).invoke<T>(cmd, args);


export function SearchView() {
  const [items, setItems] = useState<DesktopItem[]>([]);
  const [ws, setWs] = useState<Workspace | null>(null);
  const [apps, setApps] = useState<DesktopItem[]>([]); // Start menu apps (when that is switched on)
  const [q, setQ] = useState("");
  const [sel, setSel] = useState(0);
  const [icons, setIcons] = useState(0); // bumps when new icons arrive
  const [err, setErr] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLUListElement>(null);

  const hide = () => { setErr(null); if (isTauri()) void invoke("search_hide"); };

  const refresh = async () => {
    setLang(storedLangPref(), false);
    applyTheme(storedTheme());
    try {
      const [state, saved] = await Promise.all([platform.adapterFor("explorer").read(), platform.load()]);
      setItems(state.items);
      setWs(saved.workspace);
      if (isTauri() && saved.prefs?.searchApps !== false) void invoke<StartApp[]>("start_apps").then((l) => setApps(l.map(appItem))).catch(() => setApps([]));
      else setApps([]);
      void loadIcons(state.items.map(openPath)).then((n) => { if (n) setIcons((k) => k + 1); });
    } catch (e) {
      setErr(String(e));
    }
  };

  useEffect(() => {
    document.documentElement.classList.add("search-page");
    const open = () => {
      setQ(""); setSel(0); setErr(null);
      void refresh().finally(() => {
        if (isTauri()) void invoke("search_ready");
        setTimeout(() => input.current?.focus(), 30);
      });
    };
    open();
    let off: (() => void) | undefined;
    if (isTauri()) void import("@tauri-apps/api/event").then((m) => m.listen("search-open", open)).then((u) => { off = u; });
    const blur = () => hide();
    window.addEventListener("blur", blur);
    return () => { off?.(); window.removeEventListener("blur", blur); };
  }, []);

  const hits = useMemo(() => searchAll(items, apps, ws, q, 50), [items, apps, ws, q]);
  // App icons only for what is shown (there can be hundreds of apps).
  useEffect(() => {
    const want = hits.filter((h) => isApp(h.item)).map((h) => openPath(h.item));
    if (want.length) void loadIcons(want).then((n) => { if (n) setIcons((k) => k + 1); });
  }, [hits]);
  useEffect(() => setSel(0), [q]);
  useEffect(() => { list.current?.querySelector(".on")?.scrollIntoView({ block: "nearest" }); }, [sel]);

  const open = async (i: number) => {
    const h = hits[i];
    if (!h) return;
    try { await tools.open(openPath(h.item)); hide(); setQ(""); } catch (e) { setErr(t("Could not open {name}: {e}", { name: h.item.name, e: String(e) })); }
  };

  const key = (e: React.KeyboardEvent) => {
    if (e.key === "Escape") { e.preventDefault(); if (q) setQ(""); else hide(); }
    else if (e.key === "ArrowDown") { e.preventDefault(); setSel((s) => Math.min(hits.length - 1, s + 1)); }
    else if (e.key === "ArrowUp") { e.preventDefault(); setSel((s) => Math.max(0, s - 1)); }
    else if (e.key === "Enter") { e.preventDefault(); void open(sel); }
  };

  return (
    <div className="qs" onKeyDown={key}>
      <div className="qs-box">
        <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></svg>
        <input ref={input} value={q} onChange={(e) => setQ(e.target.value)} placeholder={apps.length ? t("Search your desktop and apps") : t("Search your desktop")} aria-label={t("Search your desktop")}
          role="combobox" aria-expanded aria-controls="qs-list" aria-activedescendant={hits[sel] ? `qs-${sel}` : undefined} spellCheck={false} autoComplete="off" />
        <kbd>Esc</kbd>
      </div>
      {err && <p className="qs-err">{err}</p>}
      <ul className="qs-list" id="qs-list" role="listbox" ref={list} data-icons={icons}>
        {hits.map((h, i) => {
          const url = iconOf(openPath(h.item));
          const g = ws?.groups.find((x) => x.id === ws.assignments[h.item.id]);
          return (
            <li key={h.item.id} id={`qs-${i}`} role="option" aria-selected={i === sel} className={i === sel ? "on" : ""}
              onMouseMove={() => setSel(i)} onClick={() => void open(i)}>
              {url ? <img src={url} alt="" width={32} height={32} /> : <span className="qs-letter">{(h.item.name[0] ?? "?").toUpperCase()}</span>}
              <span className="qs-name">{h.item.name}</span>
              {isApp(h.item) && <span className="qs-app">{t("App")}</span>}
              {h.group && <span className="qs-group" style={{ ["--g" as string]: h.color ?? "#888" }}>{g && <GroupGlyph icon={groupIconOf(g)} />}{h.group}</span>}
            </li>
          );
        })}
        {!hits.length && !err && <li className="qs-none">{items.length ? t("Nothing on your desktop is called that") : t("Reading your desktop…")}</li>}
      </ul>
      <footer className="qs-foot"><span><kbd>↑</kbd><kbd>↓</kbd> {t("choose")}</span><span><kbd>Enter</kbd> {t("open")}</span></footer>
    </div>
  );
}
