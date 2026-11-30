import { useState } from "react";
import { CORNER_PRESETS, overriddenKeys, STYLE_PRESETS, type PanelFill, type PanelStyle } from "../core/style";
import type { Studio } from "./useStudio";

function Slider(p: { label: string; value: number; min: number; max: number; step: number; custom?: boolean; fmt?: (v: number) => string; onChange: (v: number) => void; onReset?: () => void }) {
  return (
    <label className={`slider ${p.custom ? "custom" : ""}`}>
      <span>{p.label}{p.custom && <button type="button" className="mini-reset" title="Use the All groups value" onClick={(e) => { e.preventDefault(); p.onReset?.(); }}>↺</button>}</span>
      <input type="range" min={p.min} max={p.max} step={p.step} value={p.value} onChange={(e) => p.onChange(+e.target.value)} />
      <output>{p.fmt ? p.fmt(p.value) : p.value}</output>
    </label>
  );
}

const pct = (v: number) => `${Math.round(v * 100)}%`;

/**
 * Style tab. Scope "All groups" edits the shared look; picking a group edits only that group, and every field
 * it doesn't change keeps following "All groups" (changed fields are marked and can be reset one by one).
 */
export function StylePanel({ s }: { s: Studio }) {
  const [scope, setScope] = useState<string>("all");
  const groups = [...(s.workspace?.groups ?? [])].sort((a, b) => a.order - b.order);
  const group = groups.find((g) => g.id === scope);
  const st: PanelStyle = group ? s.styleFor(group.id) : s.style;
  const custom = new Set(overriddenKeys(group?.style));
  const set = (patch: Partial<PanelStyle>) => (group ? s.setGroupStyle(group.id, patch) : s.setStyle(patch));
  const reset = (k: keyof PanelStyle) => group && s.resetGroupStyle(group.id, [k]);
  const isCustom = (k: keyof PanelStyle) => !!group && custom.has(k);

  return (
    <div className="panel-body style-panel">
      <div className="field">Editing
        <div className="scope">
          <button className={`scope-chip ${scope === "all" ? "on" : ""}`} onClick={() => setScope("all")}>All groups</button>
          {groups.map((g) => (
            <button key={g.id} className={`scope-chip ${scope === g.id ? "on" : ""}`} onClick={() => setScope(g.id)}
              style={{ ["--c" as string]: g.color }} title={g.style && Object.keys(g.style).length ? "Has its own style" : "Follows All groups"}>
              <i className="scope-dot" />{g.name}{g.style && Object.keys(g.style).length ? <b className="scope-mark">•</b> : null}
            </button>
          ))}
        </div>
        <span className="hint">
          {group
            ? `Changes apply to “${group.name}” only. Anything you don't change here follows All groups.`
            : "Changes apply to every group that hasn't been given its own value."}
        </span>
        {group && custom.size > 0 && (
          <button className="btn subtle" onClick={() => s.resetGroupStyle(group.id)}>Reset “{group.name}” to All groups</button>
        )}
      </div>

      <div className="presets">
        {STYLE_PRESETS.map((p) => (
          <button key={p.id} className="btn subtle preset" onClick={() => set(p.style)}>{p.label}</button>
        ))}
      </div>

      <div className={`field ${isCustom("fill") ? "custom" : ""}`}>Behind the panel{isCustom("fill") && <button className="mini-reset" title="Use the All groups value" onClick={() => reset("fill")}>↺</button>}
        <div className="seg" role="group" aria-label="Panel fill">
          {([["image", "Wallpaper"], ["solid", "Solid"], ["gradient", "Gradient"]] as [PanelFill, string][]).map(([v, l]) => (
            <button key={v} className={st.fill === v ? "on" : ""} onClick={() => set({ fill: v })}>{l}</button>
          ))}
        </div>
      </div>

      <div className="field">Color
        {group ? (
          <div className="row">
            <input type="color" value={group.color} onChange={(e) => s.recolorGroup(group.id, e.target.value)} aria-label={`${group.name} color`} />
            <span className="hint">Any color for “{group.name}”.</span>
          </div>
        ) : (
          <>
            <div className="row">
              <div className="seg small" role="group" aria-label="Color source">
                <button className={st.perGroupColor ? "on" : ""} onClick={() => set({ perGroupColor: true })}>Each group</button>
                <button className={!st.perGroupColor ? "on" : ""} onClick={() => set({ perGroupColor: false })}>One color</button>
              </div>
              {!st.perGroupColor && <input type="color" value={st.color} onChange={(e) => set({ color: e.target.value })} aria-label="Panel color" />}
            </div>
            {st.perGroupColor && <span className="hint">Pick a group above to give it any color.</span>}
          </>
        )}
      </div>

      <Slider label="Tint" value={st.tint} min={0} max={1} step={0.01} fmt={pct} custom={isCustom("tint")} onReset={() => reset("tint")} onChange={(v) => set({ tint: v })} />
      <Slider label="Opacity" value={st.opacity} min={0} max={1} step={0.01} fmt={pct} custom={isCustom("opacity")} onReset={() => reset("opacity")} onChange={(v) => set({ opacity: v })} />
      <Slider label="Blur" value={st.blur} min={0} max={60} step={1} fmt={(v) => `${v}px`} custom={isCustom("blur")} onReset={() => reset("blur")} onChange={(v) => set({ blur: v })} />
      <Slider label="Brightness" value={st.brightness} min={0.3} max={1.6} step={0.01} fmt={pct} custom={isCustom("brightness")} onReset={() => reset("brightness")} onChange={(v) => set({ brightness: v })} />
      <Slider label="Contrast" value={st.contrast} min={0.5} max={1.6} step={0.01} fmt={pct} custom={isCustom("contrast")} onReset={() => reset("contrast")} onChange={(v) => set({ contrast: v })} />
      <div className={`field ${isCustom("roundness") ? "custom" : ""}`}>Corners{isCustom("roundness") && <button className="mini-reset" title="Use the All groups value" onClick={() => reset("roundness")}>↺</button>}
        <div className="corner-presets">
          {CORNER_PRESETS.map((c) => (
            <button key={c.label} className={`corner ${Math.abs(st.roundness - c.roundness) < 0.005 ? "on" : ""}`} onClick={() => set({ roundness: c.roundness })} title={c.label}>
              <i style={{ borderRadius: c.roundness >= 1 ? "999px" : `${Math.round(c.roundness * 12)}px` }} />{c.label}
            </button>
          ))}
        </div>
      </div>
      <Slider label="Roundness" value={st.roundness} min={0} max={1} step={0.01} fmt={pct} custom={isCustom("roundness")} onReset={() => reset("roundness")} onChange={(v) => set({ roundness: v })} />
      {!group && (
        <label className="check">
          <input type="checkbox" checked={st.labels} onChange={(e) => set({ labels: e.target.checked })} />
          Show group names
        </label>
      )}
      <p className="hint">Changes show live in the preview and on the desktop widgets.</p>
    </div>
  );
}
