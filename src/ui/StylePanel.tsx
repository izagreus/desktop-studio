import { STYLE_PRESETS, type PanelFill } from "../core/style";
import type { Studio } from "./useStudio";

function Slider(p: { label: string; value: number; min: number; max: number; step: number; fmt?: (v: number) => string; onChange: (v: number) => void }) {
  return (
    <label className="slider">
      <span>{p.label}</span>
      <input type="range" min={p.min} max={p.max} step={p.step} value={p.value} onChange={(e) => p.onChange(+e.target.value)} />
      <output>{p.fmt ? p.fmt(p.value) : p.value}</output>
    </label>
  );
}

const pct = (v: number) => `${Math.round(v * 100)}%`;

export function StylePanel({ s }: { s: Studio }) {
  const st = s.style;
  const set = s.setStyle;
  return (
    <div className="panel-body style-panel">
      <div className="presets">
        {STYLE_PRESETS.map((p) => (
          <button key={p.id} className="btn subtle preset" onClick={() => set(p.style)}>{p.label}</button>
        ))}
      </div>

      <div className="field">Behind the panel
        <div className="seg" role="group" aria-label="Panel fill">
          {([["image", "Wallpaper"], ["solid", "Solid"], ["gradient", "Gradient"]] as [PanelFill, string][]).map(([v, l]) => (
            <button key={v} className={st.fill === v ? "on" : ""} onClick={() => set({ fill: v })}>{l}</button>
          ))}
        </div>
      </div>

      <div className="field">Color
        <div className="row">
          <div className="seg small" role="group" aria-label="Color source">
            <button className={st.perGroupColor ? "on" : ""} onClick={() => set({ perGroupColor: true })}>Each group</button>
            <button className={!st.perGroupColor ? "on" : ""} onClick={() => set({ perGroupColor: false })}>One color</button>
          </div>
          {!st.perGroupColor && <input type="color" value={st.color} onChange={(e) => set({ color: e.target.value })} aria-label="Panel color" />}
        </div>
        {st.perGroupColor && <span className="hint">Change a group's color from its dot in the Groups list.</span>}
      </div>

      <Slider label="Tint" value={st.tint} min={0} max={1} step={0.01} fmt={pct} onChange={(v) => set({ tint: v })} />
      <Slider label="Opacity" value={st.opacity} min={0} max={1} step={0.01} fmt={pct} onChange={(v) => set({ opacity: v })} />
      <Slider label="Blur" value={st.blur} min={0} max={60} step={1} fmt={(v) => `${v}px`} onChange={(v) => set({ blur: v })} />
      <Slider label="Brightness" value={st.brightness} min={0.3} max={1.6} step={0.01} fmt={pct} onChange={(v) => set({ brightness: v })} />
      <Slider label="Contrast" value={st.contrast} min={0.5} max={1.6} step={0.01} fmt={pct} onChange={(v) => set({ contrast: v })} />
      <Slider label="Corners" value={st.radius} min={0} max={32} step={1} fmt={(v) => `${v}px`} onChange={(v) => set({ radius: v })} />
      <label className="check">
        <input type="checkbox" checked={st.labels} onChange={(e) => set({ labels: e.target.checked })} />
        Show group names
      </label>
      <p className="hint">Changes show live in the preview and on the desktop widget layer.</p>
    </div>
  );
}
