// Quick search window (Ctrl+Alt+F): type, arrows, Enter opens, Esc closes. Reads the desktop; changes nothing.
import { useEffect, useMemo, useRef, useState } from "react";
import { setLang, storedLangPref, t } from "../core/i18n";
import { appItem, isApp, openPath, searchAll, type StartApp } from "../core/search";
import type { DesktopItem, Workspace } from "../core/types";
import { platform } from "../platform/api";
import { tools } from "../platform/tools";
import { memText, usage, type RunningApp, type Usage } from "../platform/usage";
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
  // Tab: the open apps, busiest first, with End task.
  const [mode, setMode] = useState<"search" | "running">("search");
  const [shown, setShown] = useState(true);
  const [use, setUse] = useState<Usage | null>(null);
  const [by, setBy] = useState<"cpu" | "ram">("cpu");
  const [ending, setEnding] = useState<{ exe: string; stuck: boolean } | null>(null);
  const list = useRef<HTMLUListElement>(null);

  const hide = () => { setErr(null); setShown(false); setEnding(null); if (isTauri()) void invoke("search_hide"); };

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
      setQ(""); setSel(0); setErr(null); setShown(true); setEnding(null);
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

  // Read every 2 s while the list is up (the reading itself runs once, in the app, for everyone who asks).
  useEffect(() => {
    if (mode !== "running" || !shown) return;
    let live = true;
    const ask = () => void usage.now().then((u) => { if (live) setUse(u); }).catch((e) => setErr(String(e)));
    ask();
    const id = setInterval(ask, 1000);
    return () => { live = false; clearInterval(id); };
  }, [mode, shown]);
  const running = useMemo(() => {
    const k = q.trim().toLowerCase();
    const l = (use?.apps ?? []).filter((a) => !k || a.name.toLowerCase().includes(k) || a.exe.includes(k));
    const sorted = by === "ram" ? [...l].sort((a, b) => b.ram - a.ram) : l;
    // Apps with a window first, then what runs in the background (tray apps and the like).
    return [...sorted.filter((a) => !a.background), ...sorted.filter((a) => a.background)];
  }, [use, q, by]);
  useEffect(() => { if (running.length) void loadIcons(running.map((a) => a.path).filter(Boolean)).then((n) => { if (n) setIcons((k) => k + 1); }); }, [running]);
  const switchTo = (m: "search" | "running") => { setMode(m); setSel(0); setEnding(null); setTimeout(() => input.current?.focus(), 0); };
  const focusApp = async (a?: RunningApp) => { if (!a) return; hide(); await usage.focus(a).catch(() => false); };
  const endApp = async (a: RunningApp, force: boolean) => {
    setEnding({ exe: a.exe, stuck: false });
    try {
      const still = await usage.end(a, force);
      setEnding(still ? { exe: a.exe, stuck: true } : null);
      if (!still) setUse((u) => (u ? { ...u, apps: u.apps.filter((x) => x.exe !== a.exe) } : u));
    } catch (e) { setEnding(null); setErr(String(e)); }
  };

  const hits = useMemo(() => searchAll(items, apps, ws, q, 50), [items, apps, ws, q]);
  // App icons only for what is shown (there can be hundreds of apps).
  useEffect(() => {
    const want = hits.filter((h) => isApp(h.item)).map((h) => openPath(h.item));
    if (want.length) void loadIcons(want).then((n) => { if (n) setIcons((k) => k + 1); });
  }, [hits]);
  useEffect(() => setSel(0), [q, by]);
  useEffect(() => { list.current?.querySelector(".on")?.scrollIntoView({ block: "nearest" }); }, [sel]);

  const open = async (i: number) => {
    const h = hits[i];
    if (!h) return;
    try { await tools.open(openPath(h.item)); hide(); setQ(""); } catch (e) { setErr(t("Could not open {name}: {e}", { name: h.item.name, e: String(e) })); }
  };

  const count = mode === "running" ? running.length : hits.length;
  const key = (e: React.KeyboardEvent) => {
    if (e.key === "Escape") { e.preventDefault(); if (ending?.stuck) setEnding(null); else if (q) setQ(""); else hide(); }
    else if (e.key === "Tab") { e.preventDefault(); switchTo(mode === "search" ? "running" : "search"); }
    else if (e.key === "ArrowDown") { e.preventDefault(); setSel((s) => Math.min(count - 1, s + 1)); }
    else if (e.key === "ArrowUp") { e.preventDefault(); setSel((s) => Math.max(0, s - 1)); }
    else if (e.key === "Enter") { e.preventDefault(); if (mode === "running") void focusApp(running[sel]); else void open(sel); }
    else if (e.key === "Delete" && mode === "running" && running[sel] && !ending) { e.preventDefault(); void endApp(running[sel], false); }
  };

  return (
    <div className="qs" onKeyDown={key}>
      <div className="qs-box">
        <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></svg>
        <input ref={input} value={q} onChange={(e) => setQ(e.target.value)} placeholder={mode === "running" ? t("Find an open app") : apps.length ? t("Search your desktop and apps") : t("Search your desktop")} aria-label={t("Search your desktop")}
          role="combobox" aria-expanded aria-controls="qs-list" aria-activedescendant={hits[sel] ? `qs-${sel}` : undefined} spellCheck={false} autoComplete="off" />
        <kbd>Esc</kbd>
      </div>
      <div className="qs-tabs" role="tablist">
        <button role="tab" aria-selected={mode === "search"} className={mode === "search" ? "on" : ""} onClick={() => switchTo("search")}>{t("Search")}</button>
        <button role="tab" aria-selected={mode === "running"} className={mode === "running" ? "on" : ""} onClick={() => switchTo("running")}>{t("Running")}</button>
        {mode === "running" && use?.ready && (
          <span className="qs-total" dir="ltr">CPU {Math.round(use.cpu)}% · RAM {Math.round(use.ram)}%{use.gpu != null ? ` · GPU ${Math.round(use.gpu)}%` : ""}</span>
        )}
      </div>
      {err && <p className="qs-err">{err}</p>}
      {mode === "running" ? (
        <ul className="qs-list qs-run" id="qs-list" role="listbox" ref={list} data-icons={icons}>
          <li className="qs-head" aria-hidden>
            <span className="qs-name" />
            <button className={by === "cpu" ? "on" : ""} onClick={() => setBy("cpu")}>{t("Processor")}</button>
            <button className={by === "ram" ? "on" : ""} onClick={() => setBy("ram")}>{t("Memory")}</button>
            <span className="qs-endcol" />
          </li>
          {running.map((a, i) => {
            const url = a.path ? iconOf(a.path) : null;
            const busy = ending?.exe === a.exe;
            const head = a.background && (i === 0 || !running[i - 1].background);
            return [
              head && <li key="bg-head" className="qs-sec" aria-hidden>{t("In the background")}</li>,
              <li key={a.exe} id={`qs-${i}`} role="option" aria-selected={i === sel} className={i === sel ? "on" : ""}
                onMouseMove={() => setSel(i)} onDoubleClick={() => void focusApp(a)} title={t("Double-click to switch to it")}>
                {url ? <img src={url} alt="" width={32} height={32} /> : <span className="qs-letter">{(a.name[0] ?? "?").toUpperCase()}</span>}
                <span className="qs-name">{a.name}{a.windows > 1 && <small> · {a.windows}</small>}</span>
                {busy && ending.stuck ? (
                  <span className="qs-stuck">
                    {t("Still open (it may be asking to save).")}
                    <button className="danger" onClick={() => void endApp(a, true)}>{t("Force close")}</button>
                    <button onClick={() => setEnding(null)}>{t("Cancel")}</button>
                  </span>
                ) : (
                  <>
                    <span className={`qs-num ${by === "cpu" ? "lead" : ""}`} dir="ltr">{use?.ready ? `${a.cpu.toFixed(a.cpu < 10 ? 1 : 0)}%` : "…"}</span>
                    <span className={`qs-num ${by === "ram" ? "lead" : ""}`} dir="ltr">{memText(a.ram)}</span>
                    <button className="qs-end" disabled={busy} onClick={(e) => { e.stopPropagation(); void endApp(a, false); }}>{busy ? t("Closing…") : t("End task")}</button>
                  </>
                )}
              </li>,
            ];
          })}
          {!running.length && !err && <li className="qs-none">{!use ? t("Reading what is open…") : use.paused ? t("Paused while a game or video is full screen") : q ? t("No open app is called that") : t("No open apps")}</li>}
        </ul>
      ) : (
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
      )}
      <footer className="qs-foot">
        <span><kbd>↑</kbd><kbd>↓</kbd> {t("choose")}</span>
        {mode === "running" ? <><span><kbd>Enter</kbd> {t("switch to it")}</span><span><kbd>Del</kbd> {t("End task")}</span></> : <span><kbd>Enter</kbd> {t("open")}</span>}
        <span className="qs-foot-end"><kbd>Tab</kbd> {mode === "running" ? t("Search") : t("Running")}</span>
      </footer>
    </div>
  );
}
