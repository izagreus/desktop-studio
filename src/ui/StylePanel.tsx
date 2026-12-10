import { t } from "../core/i18n";
import { CORNER_PRESETS, MAX_ROUNDNESS, normalizeStyle, overriddenKeys, panelColor, panelCss, presetOf, STYLE_PRESETS, type PanelFill, type PanelStyle } from "../core/style";
import { widgetKey } from "../platform/desktopLayer";
import { noGlass } from "../core/widgets";
import type { Studio } from "./useStudio";

export function Slider(p: { label: string; value: number; min: number; max: number; step: number; custom?: boolean; fmt?: (v: number) => string; onChange: (v: number) => void; onReset?: () => void }) {
  return (
    <label className={`slider ${p.custom ? "custom" : ""}`}>
      <span>{p.label}{p.custom && <button type="button" className="mini-reset" title={t("Use the All groups value")} onClick={(e) => { e.preventDefault(); p.onReset?.(); }}>↺</button>}</span>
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
export function StylePanel({ s, scope, setScope }: { s: Studio; scope: string; setScope: (id: string) => void }) {
  const groups = [...(s.workspace?.groups ?? [])].sort((a, b) => a.order - b.order);
  const parts = [...groups, ...s.widgets.filter((w) => !noGlass(w)).map((w) => ({ id: widgetKey(w.id), name: t(w.kind[0].toUpperCase() + w.kind.slice(1)), color: w.color, style: w.style }))];
  const group = parts.find((g) => g.id === scope);
  const st: PanelStyle = group ? s.styleFor(group.id) : s.style;
  const custom = new Set(overriddenKeys(group?.style));
  const set = (patch: Partial<PanelStyle>) => (group ? s.setGroupStyle(group.id, patch) : s.setStyle(patch));
  const reset = (k: keyof PanelStyle) => group && s.resetGroupStyle(group.id, [k]);
  const isCustom = (k: keyof PanelStyle) => !!group && custom.has(k);

  return (
    <div className="drawer-body style-panel">
      <div className="field">{t("Editing")}
        <div className="scope">
          <button className={`scope-chip ${group ? "" : "on"}`} onClick={() => setScope("all")}>{t("All groups")}</button>
          {parts.map((g) => (
            <button key={g.id} className={`scope-chip ${scope === g.id ? "on" : ""}`} onClick={() => setScope(g.id)}
              style={{ ["--c" as string]: g.color }} title={g.style && Object.keys(g.style).length ? t("Has its own style") : t("Follows All groups")}>
              <i className="scope-dot" />{g.name}{g.style && Object.keys(g.style).length ? <b className="scope-mark">•</b> : null}
            </button>
          ))}
        </div>
        <span className="hint">
          {group
            ? t("Changes apply to “{name}” only. Anything you don't change here follows All groups.", { name: group.name })
            : t("Changes apply to every group that hasn't been given its own value.")}
        </span>
        {group && custom.size > 0 && (
          <button className="btn small" onClick={() => s.resetGroupStyle(group.id)}>{t("Reset “{name}” to All groups", { name: group.name })}</button>
        )}
      </div>

      {/* For all groups these are already on the Desktop page (Look); here only when styling one group. */}
      {group && <div className="field">{t("Suggested looks")}
        <div className="look-grid" role="group" aria-label={t("Suggested looks")}>
          {STYLE_PRESETS.map((p) => {
            const ps = normalizeStyle({ ...st, ...p.style });
            const cols = group ? [group.color, group.color] : p.palette ?? (parts.length ? parts.slice(0, 2).map((g) => g.color) : ["#3d8bff", "#c678dd"]);
            const on = presetOf(st)?.id === p.id;
            return (
              <button key={p.id} className={`look-tile ${on ? "on" : ""}`} aria-pressed={on} title={t(p.label)} onClick={() => s.applyPreset(p, group?.id)}>
                <span className="look-bg">
                  {[0, 1].map((i) => (
                    <i key={i} className={ps.folder ? "folder" : ""} style={{ ...panelCss(ps, cols[i % cols.length], 0.5, { w: 34, h: 26 }), ["--c" as string]: panelColor(ps, cols[i % cols.length]) }} />
                  ))}
                </span>
                {t(p.label)}
              </button>
            );
          })}
        </div>
        <span className="hint">{t("Applies to “{name}” only. Change anything below to make it yours.", { name: group.name })}</span>
      </div>}

      {!group?.id.startsWith("w:") && (
        <div className={`field ${isCustom("folder") ? "custom" : ""}`}>{t("Shape")}{isCustom("folder") && <button className="mini-reset" title={t("Use the All groups value")} onClick={() => reset("folder")}>↺</button>}
          <div className="seg" role="group" aria-label={t("Shape")}>
            <button className={!st.folder ? "on" : ""} onClick={() => set({ folder: false })}>{t("Panel")}</button>
            <button className={st.folder ? "on" : ""} onClick={() => set({ folder: true })}>{t("Folder")}</button>
          </div>
        </div>
      )}


      <div className={`field ${isCustom("fill") ? "custom" : ""}`}>{t("Behind the panel")}{isCustom("fill") && <button className="mini-reset" title={t("Use the All groups value")} onClick={() => reset("fill")}>↺</button>}
        <div className="seg" role="group" aria-label={t("Behind the panel")}>
          {([["image", "Wallpaper"], ["solid", "Solid"], ["gradient", "Gradient"]] as [PanelFill, string][]).map(([v, l]) => (
            <button key={v} className={st.fill === v ? "on" : ""} onClick={() => set({ fill: v })}>{t(l)}</button>
          ))}
        </div>
      </div>

      <div className="field">{t("Color")}
        {group ? (
          <div className="row">
            <input type="color" value={group.color} onChange={(e) => group.id.startsWith("w:") ? s.setWidget(group.id.slice(2), { color: e.target.value }) : s.recolorGroup(group.id, e.target.value)} aria-label={`${t("Color")}: ${group.name}`} />
            <span className="hint">{t("Any color for “{name}”.", { name: group.name })}</span>
          </div>
        ) : (
          <>
            <div className="row">
              <div className="seg small" role="group" aria-label={t("Color")}>
                <button className={st.perGroupColor ? "on" : ""} onClick={() => set({ perGroupColor: true })}>{t("Each group")}</button>
                <button className={!st.perGroupColor ? "on" : ""} onClick={() => set({ perGroupColor: false })}>{t("One color")}</button>
              </div>
              {!st.perGroupColor && <input type="color" value={st.color} onChange={(e) => set({ color: e.target.value })} aria-label={t("Color")} />}
            </div>
            {st.perGroupColor && <span className="hint">{t("Pick a group above to give it any color.")}</span>}
          </>
        )}
      </div>

      <Slider label={t("Tint")} value={st.tint} min={0} max={1} step={0.01} fmt={pct} custom={isCustom("tint")} onReset={() => reset("tint")} onChange={(v) => set({ tint: v })} />
      <Slider label={t("Opacity")} value={st.opacity} min={0} max={1} step={0.01} fmt={pct} custom={isCustom("opacity")} onReset={() => reset("opacity")} onChange={(v) => set({ opacity: v })} />
      <Slider label={t("Blur")} value={st.blur} min={0} max={60} step={1} fmt={(v) => `${v}px`} custom={isCustom("blur")} onReset={() => reset("blur")} onChange={(v) => set({ blur: v })} />
      <Slider label={t("Brightness")} value={st.brightness} min={0.3} max={1.6} step={0.01} fmt={pct} custom={isCustom("brightness")} onReset={() => reset("brightness")} onChange={(v) => set({ brightness: v })} />
      <Slider label={t("Contrast")} value={st.contrast} min={0.5} max={1.6} step={0.01} fmt={pct} custom={isCustom("contrast")} onReset={() => reset("contrast")} onChange={(v) => set({ contrast: v })} />
      <div className={`field ${isCustom("roundness") ? "custom" : ""}`}>{t("Corners")}{isCustom("roundness") && <button className="mini-reset" title={t("Use the All groups value")} onClick={() => reset("roundness")}>↺</button>}
        <div className="corner-presets">
          {CORNER_PRESETS.map((c) => (
            <button key={c.label} className={`corner ${Math.abs(st.roundness - c.roundness) < 0.005 ? "on" : ""}`} onClick={() => set({ roundness: c.roundness })} title={t(c.label)}>
              <i style={{ borderRadius: c.roundness >= 1 ? "999px" : `${Math.round(c.roundness * 12)}px` }} />{t(c.label)}
            </button>
          ))}
        </div>
      </div>
      <Slider label={t("Roundness")} value={st.roundness} min={0} max={MAX_ROUNDNESS} step={0.01} fmt={(v) => pct(v / MAX_ROUNDNESS)} custom={isCustom("roundness")} onReset={() => reset("roundness")} onChange={(v) => set({ roundness: v })} />

    </div>
  );
}
