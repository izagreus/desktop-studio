import { useEffect, useState } from "react";
import type { LayoutKind, LayoutOptions } from "../core/types";
import { importScan } from "../platform/api";
import { Canvas } from "./Canvas";
import { GroupsPanel } from "./GroupsPanel";
import { SidePanel } from "./SidePanel";
import { useStudio } from "./useStudio";

type Theme = "system" | "light" | "dark";

function useTheme(): [Theme, (t: Theme) => void] {
  const [theme, setTheme] = useState<Theme>(() => {
    try { return (localStorage.getItem("desktop-studio.theme") as Theme) || "system"; } catch { return "system"; }
  });
  useEffect(() => {
    const root = document.documentElement;
    if (theme === "system") root.removeAttribute("data-theme");
    else root.setAttribute("data-theme", theme);
    try { localStorage.setItem("desktop-studio.theme", theme); } catch { /* ignore */ }
  }, [theme]);
  return [theme, setTheme];
}

const ARRANGE: { id: NonNullable<LayoutOptions["panelArrange"]>; label: string; hint: string }[] = [
  { id: "stack", label: "Stack", hint: "Columns of panels on one side" },
  { id: "spread", label: "Spread", hint: "Columns spread evenly across the whole screen" },
  { id: "board", label: "Board", hint: "Rows of panels across the top, centred, like a dashboard" },
  { id: "center", label: "Center", hint: "Panels gathered in the middle of the screen" },
  { id: "edges", label: "Edges", hint: "Panels on both sides, the middle left clear for your wallpaper" },
];
const SPACING: { id: NonNullable<LayoutOptions["panelSpacing"]>; label: string; hint: string }[] = [
  { id: "compact", label: "Compact", hint: "1 column between panels" },
  { id: "comfortable", label: "Comfortable", hint: "2 columns between panels" },
  { id: "airy", label: "Airy", hint: "3 columns between panels and an extra row between stacked panels" },
];

const LAYOUTS: { id: LayoutKind; label: string; hint: string }[] = [
  { id: "panels", label: "Panels", hint: "Glass panels with a name above each group; drag a panel to move the whole group" },
  { id: "columns", label: "Columns", hint: "Each group is a vertical band of columns" },
  { id: "zones", label: "Zones", hint: "Groups as compact blocks packed across the screen" },
  { id: "dock", label: "Dock row", hint: "A centered row along an edge (Explorer has no real dock)" },
];

export function App() {
  const s = useStudio();
  const [theme, setTheme] = useTheme();
  const [mode, setMode] = useState<"before" | "after">("after");
  const [selected, setSelected] = useState<string | null>(null);
  const o = s.opts;
  const set = <K extends keyof typeof o>(k: K, v: (typeof o)[K]) => s.setOpts((x) => ({ ...x, [k]: v }));

  const onImport = async (file: File) => {
    try {
      const src = importScan(file.name, JSON.parse(await file.text()));
      s.setSourceId(src.id);
    } catch (e) {
      alert(`Could not read scan JSON: ${(e as Error).message}`);
    }
  };

  return (
    <div className="app">
      <header className="titlebar">
        <div className="brand"><span className="logo" aria-hidden>▦</span>Desktop Studio</div>
        <select className="source" value={s.sourceId} onChange={(e) => s.setSourceId(e.target.value)} aria-label="Desktop source">
          {s.sources.map((src) => <option key={src.id} value={src.id}>{src.label}</option>)}
        </select>
        <button className="btn subtle" onClick={() => s.scan()} disabled={s.busy}>{s.busy ? "Scanning…" : "Rescan"}</button>
        {s.platformKind === "browser" && (
          <label className="btn subtle file-btn" title="Load JSON written by tools/probe-desktop.ps1 (read-only scan of your desktop)">
            Import scan…
            <input type="file" accept="application/json,.json" onChange={(e) => e.target.files?.[0] && onImport(e.target.files[0])} />
          </label>
        )}
        <span className="spacer" />
        {s.current && (
          <span className={`pill ${s.current.view.autoArrange ? "warn" : ""}`} title="Explorer view settings (read-only)">
            {s.current.view.autoArrange ? "Auto arrange on" : "Free placement"} · {s.current.view.snapToGrid ? "grid" : "no grid"} · {s.current.items.length} items
          </span>
        )}
        <span className={`pill ${s.isLiveSource && !s.sim ? "live" : ""}`} title="Where Apply writes">
          {s.sim ? "Simulation · mock desktop" : s.caps.canWrite ? "Live · real desktop" : "Read-only sample"}
        </span>
        <div className="seg small" role="group" aria-label="Theme">
          {(["system", "light", "dark"] as Theme[]).map((t) => <button key={t} className={theme === t ? "on" : ""} onClick={() => setTheme(t)}>{t[0].toUpperCase() + t.slice(1)}</button>)}
        </div>
      </header>

      {s.error && <div className="banner">{s.error}</div>}

      <main className="body">
        <GroupsPanel s={s} selected={selected} onSelect={setSelected} />

        <section className="stage">
          <div className="toolbar">
            <div className="seg" role="group" aria-label="Layout">
              {LAYOUTS.map((l) => <button key={l.id} title={l.hint} className={o.kind === l.id ? "on" : ""} onClick={() => set("kind", l.id)}>{l.label}</button>)}
            </div>
            <label className="field inline">Sort
              <select value={o.sort} onChange={(e) => set("sort", e.target.value as typeof o.sort)}>
                <option value="manual">Manual</option><option value="name">Name</option><option value="kind">Type</option>
              </select>
            </label>
            {o.kind !== "panels" && <label className="field inline" title="Empty grid cells between groups">Gap
              <input type="range" min={0} max={3} value={o.groupGap} onChange={(e) => set("groupGap", +e.target.value)} /><output>{o.groupGap}</output>
            </label>}
            {o.kind === "panels" && (
              <>
                <div className="seg small" role="group" aria-label="Arrangement">
                  {ARRANGE.map((a) => (
                    <button key={a.id} title={a.hint} className={(o.panelArrange ?? "stack") === a.id ? "on" : ""}
                      onClick={() => { s.releasePins(); s.setOpts((x) => ({ ...x, panelArrange: a.id })); }}>{a.label}</button>
                  ))}
                </div>
                <div className="seg small" role="group" aria-label="Spacing">
                  {SPACING.map((a) => (
                    <button key={a.id} title={a.hint} className={(o.panelSpacing ?? "comfortable") === a.id ? "on" : ""}
                      onClick={() => { s.releasePins(); s.setOpts((x) => ({ ...x, panelSpacing: a.id })); }}>{a.label}</button>
                  ))}
                </div>
                {(o.panelArrange ?? "stack") === "stack" && (
                  <div className="seg small" role="group" aria-label="Side">
                    <button className={o.anchor === "left" ? "on" : ""} onClick={() => { s.releasePins(); s.setOpts((x) => ({ ...x, anchor: "left" })); }}>Left</button>
                    <button className={o.anchor === "right" ? "on" : ""} onClick={() => { s.releasePins(); s.setOpts((x) => ({ ...x, anchor: "right" })); }}>Right</button>
                  </div>
                )}
                <label className="field inline" title="Icons per row in each panel">Per row
                  <input type="range" min={2} max={6} value={o.panelWidth} onChange={(e) => set("panelWidth", +e.target.value)} /><output>{o.panelWidth}</output>
                </label>
                {s.workspace?.groups.some((g) => g.pin || g.width) && <button className="btn subtle" onClick={s.clearPins} title="Put every group back to automatic position and size">Reset groups</button>}
              </>
            )}
            {o.kind === "columns" && (
              <label className="field inline" title="Columns each group starts with">Width
                <input type="range" min={1} max={4} value={o.columnsPerGroup} onChange={(e) => set("columnsPerGroup", +e.target.value)} /><output>{o.columnsPerGroup}</output>
              </label>
            )}
            {o.kind === "panels" ? null : o.kind !== "dock" ? (
              <div className="seg small" role="group" aria-label="Anchor">
                <button className={o.anchor === "left" ? "on" : ""} onClick={() => set("anchor", "left")}>Left</button>
                <button className={o.anchor === "right" ? "on" : ""} onClick={() => set("anchor", "right")}>Right</button>
              </div>
            ) : (
              <div className="seg small" role="group" aria-label="Dock edge">
                <button className={o.dockEdge === "bottom" ? "on" : ""} onClick={() => set("dockEdge", "bottom")}>Bottom</button>
                <button className={o.dockEdge === "top" ? "on" : ""} onClick={() => set("dockEdge", "top")}>Top</button>
              </div>
            )}
            {(s.current?.monitors.length ?? 0) > 1 && (
              <label className="field inline">Monitor
                <select value={o.monitorId} onChange={(e) => set("monitorId", e.target.value)}>
                  {s.current!.monitors.map((m, i) => <option key={m.id} value={m.id}>{i + 1}{m.primary ? " (primary)" : ""} · {m.bounds.w}×{m.bounds.h}</option>)}
                </select>
              </label>
            )}
            <span className="spacer" />
            <div className="seg" role="group" aria-label="Preview">
              <button className={mode === "before" ? "on" : ""} onClick={() => setMode("before")}>Current</button>
              <button className={mode === "after" ? "on" : ""} onClick={() => setMode("after")}>Preview</button>
            </div>
          </div>
          <Canvas s={s} mode={mode} selected={selected} onSelect={setSelected} />
          <footer className="stage-foot">
            {s.grid && <span>Grid {s.grid.cols}×{s.grid.rows} cells · spacing {s.current?.view.spacing.x}×{s.current?.view.spacing.y}px</span>}
            <span>Group labels and frames appear only in this preview; on the desktop, groups are spatial clusters.</span>
          </footer>
        </section>

        <SidePanel s={s} selected={selected} />
      </main>
    </div>
  );
}
