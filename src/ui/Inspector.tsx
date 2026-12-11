import { t } from "../core/i18n";
import { DUPES, UNSORTED } from "../core/layout";
import { BOX_SPACE_MAX, BOX_SPACE_MIN, presetOf, STYLE_PRESETS } from "../core/style";
import type { LayoutOptions } from "../core/types";
import { widgetKey } from "../platform/desktopLayer";
import { GroupSettings, membersOf } from "./GroupsPanel";
import { GroupGlyph, Icon, Mini } from "./icons";
import { Confirm } from "./Confirm";
import { NotchPanel } from "./NotchPanel";
import { Slider, StylePanel } from "./StylePanel";
import type { Studio } from "./useStudio";
import { WallpaperPanel } from "./WallpaperPanel";
import { widgetLabel, WidgetSettings } from "./WidgetsPanel";
import { groupIconOf } from "../core/groupIcons";
import { fileUrl } from "../platform/walls";
import { sceneThumb } from "./WallpaperView";

type Arrange = { id: string; label: string; hint: string; patch: Partial<LayoutOptions> };
const ARRANGE: Arrange[] = [
  { id: "left", label: "Left", hint: "Columns of groups on the left", patch: { panelArrange: "stack", anchor: "left" } },
  { id: "right", label: "Right", hint: "Columns of groups on the right", patch: { panelArrange: "stack", anchor: "right" } },
  { id: "spread", label: "Spread", hint: "Spread across the whole screen", patch: { panelArrange: "spread" } },
  { id: "board", label: "Board", hint: "Rows along the top, centred", patch: { panelArrange: "board" } },
  { id: "center", label: "Center", hint: "Gathered in the middle", patch: { panelArrange: "center" } },
  { id: "edges", label: "Edges", hint: "Both sides, middle left clear", patch: { panelArrange: "edges" } },
];
const PRESET_SWATCH: Record<string, string> = {
  glass: "linear-gradient(140deg, rgba(255,255,255,.55), rgba(120,160,255,.25))",
  clear: "linear-gradient(140deg, rgba(255,255,255,.25), rgba(255,255,255,.05))",
  frosted: "linear-gradient(140deg, rgba(255,255,255,.85), rgba(200,215,240,.6))",
  dark: "linear-gradient(140deg, #2a2f3a, #0e1016)",
  color: "linear-gradient(140deg, #3d8bff, #c678dd)",
  mono: "linear-gradient(140deg, rgba(160,170,190,.6), rgba(70,78,96,.5))",
  pastel: "linear-gradient(140deg, #ffb3ba, #bae1ff 55%, #d7baff)",
  neon: "linear-gradient(140deg, #00e5ff, #ff2bd6 60%, #a6ff00)",
  sunset: "linear-gradient(140deg, #ff7e5f, #feb47b 50%, #c471ed)",
};
const swatch = (id: string) => `${PRESET_SWATCH[id]}, linear-gradient(160deg, #3f8df0, #5a3fc0 55%, #16244a)`;
const arrangeId = (o: LayoutOptions) => { const a = o.panelArrange ?? "stack"; return a === "stack" ? (o.anchor === "right" ? "right" : "left") : a; };

/** What the side panel shows: the desktop, one group or widget, or one of the bigger pages. */
export type Pick = { kind: "desktop" } | { kind: "group"; id: string } | { kind: "widget"; id: string } | { kind: "look"; scope: string; back: Pick } | { kind: "wallpaper" } | { kind: "notch" };
export const DESKTOP: Pick = { kind: "desktop" };

/** One side panel for everything: click a group or widget in the preview to change it, an empty spot for the desktop. */
export function Inspector({ s, pick, setPick }: { s: Studio; pick: Pick; setPick: (p: Pick) => void }) {
  const home = () => setPick(DESKTOP);
  const groups = [...(s.workspace?.groups ?? [])].sort((a, b) => a.order - b.order);
  if (pick.kind === "group") {
    const g = pick.id === UNSORTED.id ? UNSORTED : pick.id === DUPES.id ? DUPES : groups.find((x) => x.id === pick.id);
    if (!g) return <Inspector s={s} pick={DESKTOP} setPick={setPick} />;
    const fixed = g.id === UNSORTED.id || g.id === DUPES.id, icon = fixed ? null : groupIconOf(g);
    return (
      <aside className="insp" aria-label={g.name}>
        <Head back={home} color={g.color} glyph={<GroupGlyph icon={icon} size={18} />} sub={t("{n} icons · group", { n: membersOf(s, g).length })}>
          {fixed ? <h2>{t(g.name)}</h2> : <input className="insp-name" key={g.id} dir="auto" defaultValue={g.name} aria-label={t("Group name")} title={t("Click to rename")}
            onBlur={(e) => s.renameGroup(g.id, e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); }} />}
        </Head>
        <GroupSettings s={s} g={g} onStyle={() => setPick({ kind: "look", scope: g.id, back: pick })} onRemoved={home} />
      </aside>
    );
  }
  if (pick.kind === "widget") {
    const w = s.widgets.find((x) => x.id === pick.id);
    if (!w) return <Inspector s={s} pick={DESKTOP} setPick={setPick} />;
    return (
      <aside className="insp" aria-label={widgetLabel(w)}>
        <Head back={home} color={w.color} glyph={<Icon name={w.kind} size={18} />} sub={t("Widget")}><h2>{widgetLabel(w)}</h2></Head>
        <WidgetSettings s={s} w={w} onStyle={() => setPick({ kind: "look", scope: widgetKey(w.id), back: pick })} onRemoved={home} />
      </aside>
    );
  }
  if (pick.kind === "look") {
    return (
      <aside className="insp" aria-label={t("Look")}>
        <Head back={() => setPick(pick.back)}><h2>{t("Look")}</h2></Head>
        <StylePanel s={s} scope={pick.scope} setScope={(scope) => setPick({ ...pick, scope })} />
      </aside>
    );
  }
  if (pick.kind === "wallpaper" || pick.kind === "notch") {
    return (
      <aside className="insp" aria-label={pick.kind === "notch" ? t("Notch and island") : t("Wallpaper")}>
        <Head back={home}><h2>{pick.kind === "notch" ? t("Notch and island") : t("Wallpaper")}</h2></Head>
        {pick.kind === "notch" ? <NotchPanel s={s} /> : <WallpaperPanel s={s} />}
      </aside>
    );
  }
  return <DesktopSettings s={s} groups={groups} setPick={setPick} />;
}

/** The card's little picture: the picked wallpaper (a built-in scene's still, or the picture), else a soft gradient. */
function wallShot(w: Studio["wallpaper"]): React.CSSProperties {
  const url = !w ? "" : w.type === "scene" ? sceneThumb(w.id) : w.video ? "" : fileUrl(w.path);
  return url ? { backgroundImage: `url("${url}")` } : {};
}

function Head({ back, color, glyph, sub, children }: { back?: () => void; color?: string; glyph?: React.ReactNode; sub?: string; children: React.ReactNode }) {
  return (
    <div className="insp-head">
      {back && <button className="icon-btn insp-back" aria-label={t("Back")} title={t("Back")} onClick={back}><Icon name="down" size={18} /></button>}
      {glyph && <span className="insp-ic" style={{ ["--c" as string]: color }}>{glyph}</span>}
      <div className="insp-title">{children}{sub && <small>{sub}</small>}</div>
    </div>
  );
}

function DesktopSettings({ s, groups, setPick }: { s: Studio; groups: NonNullable<Studio["workspace"]>["groups"]; setPick: (p: Pick) => void }) {
  const o = s.opts;
  const arrange = arrangeId(o), look = presetOf(s.style)?.id;
  const unsorted = s.workspace ? membersOf(s, UNSORTED).length : 0;
  const copies = s.workspace ? membersOf(s, DUPES).length : 0;
  return (
    <aside className="insp" aria-label={t("Desktop")}>
      <Head glyph={<Icon name="image" size={18} />} color="var(--accent)" sub={t("{i} icons · {g} groups · {w} widgets", { i: s.state?.items.length ?? 0, g: groups.length, w: s.widgets.length })}><h2>{t("Desktop")}</h2></Head>
      <div className="insp-body">
        <div className="insp-cards">
          <button className="insp-card" onClick={() => setPick({ kind: "wallpaper" })}>
            <span className="ic-shot" style={wallShot(s.wallpaper)}>{!s.wallpaper && <Icon name="image" size={20} />}</span>
            <b>{t("Wallpaper")}</b>
            <em className={s.wallpaper ? "on" : ""}>{s.wallpaper ? (s.wallpaper.type === "scene" && s.wallpaper.moving ? t("Moving") : t("On")) : t("Off")}</em>
          </button>
          {s.isLive && <button className="insp-card" onClick={() => setPick({ kind: "notch" })}>
            <span className={`ic-shot ic-notch ${s.islandMode}`} style={{ ...wallShot(s.wallpaper), ["--n" as string]: s.islandLook.color }}><i /></span>
            <b>{t("Notch and island")}</b>
            <em className={s.islandMode !== "off" ? "on" : ""}>{s.islandMode === "off" ? t("Off") : s.islandMode === "notch" ? t("Notch") : t("Island")}</em>
          </button>}
        </div>
        <div className="insp-sec">
          <h3>{t("Layout")}</h3>
          <div className="insp-chips" role="group" aria-label={t("Layout")}>
            {ARRANGE.map((a) => (
              <button key={a.id} title={t(a.hint)} className={`pick ${arrange === a.id ? "on" : ""}`} aria-pressed={arrange === a.id} onClick={() => s.setArrange({ ...a.patch, panelSpacing: "compact" })}><Mini id={a.id} />{t(a.label)}</button>
            ))}
          </div>
          <Slider label={t("Icons per row")} value={o.panelWidth} min={2} max={8} step={1} fmt={(v) => String(v)} onChange={s.setIconsPerRow} />
          <Slider label={t("Space between boxes")} value={s.style.boxSpace} min={BOX_SPACE_MIN} max={BOX_SPACE_MAX} step={2} fmt={(v) => `${v} px`} onChange={(v) => s.setStyle({ boxSpace: v })} />
          {(() => {
            // Only groups moved or resized by hand can be put back; with none, say there is nothing to do.
            const moved = groups.filter((g) => g.pin || g.width).length;
            return (
              <div className="insp-tidy">
                <Confirm ask={t("Put {n} groups back in rows? Their icons move on the desktop. Undo puts them back.", { n: moved })} yes={t("Put back")} onYes={s.tidyUp}>
                  {(open) => <button className="btn small" disabled={!moved || s.busy || s.editing} onClick={open}><Icon name="tidy" size={15} />{t("Put groups back in rows")}</button>}
                </Confirm>
                <span className="hint">{moved ? t("{n} groups you moved or resized go back into neat rows.", { n: moved }) : t("Every group is in its row.")}</span>
              </div>
            );
          })()}
        </div>
        <div className="insp-sec">
          <h3>{t("Look")}</h3>
          <div className="seg small" role="group" aria-label={t("Shape")}>
            {[false, true].map((f) => <button key={String(f)} className={s.style.folder === f ? "on" : ""} aria-pressed={s.style.folder === f} onClick={() => s.setStyle({ folder: f })}>{t(f ? "Folder" : "Panel")}</button>)}
          </div>
          <div className="insp-looks" role="group" aria-label={t("Look")}>
            {STYLE_PRESETS.map((p) => (
              <button key={p.id} title={t(p.label)} className={look === p.id ? "on" : ""} aria-pressed={look === p.id} onClick={() => s.applyPreset(p)}><i style={{ background: swatch(p.id) }} /><span>{t(p.label)}</span></button>
            ))}
          </div>
          <button className="insp-row" onClick={() => setPick({ kind: "look", scope: "all", back: DESKTOP })}><span>{t("More look settings")}</span><em>›</em></button>
        </div>
        <div className="insp-sec">
          <h3>{t("Groups")} <button className="link" onClick={() => setPick({ kind: "group", id: s.addGroup() })}>{t("+ New group")}</button></h3>
          <ul className="insp-list">
            {groups.map((g) => <ListRow key={g.id} color={g.color} glyph={groupIconOf(g) ? <GroupGlyph icon={groupIconOf(g)} size={14} /> : undefined} name={g.name} count={membersOf(s, g).length} onClick={() => setPick({ kind: "group", id: g.id })}
              onDrop={(id) => s.assignItem(id, g.id, null)} />)}
            {copies > 0 && <ListRow color={DUPES.color} name={t(DUPES.name)} count={copies} onClick={() => setPick({ kind: "group", id: DUPES.id })} />}
            {unsorted > 0 && <ListRow color={UNSORTED.color} name={t(UNSORTED.name)} count={unsorted} onClick={() => setPick({ kind: "group", id: UNSORTED.id })} />}
          </ul>
          {unsorted > 0 && (
            <div className="insp-tidy">
              <Confirm ask={t("Sort {n} icons into groups? They move on the desktop. Undo puts them back.", { n: unsorted })} yes={t("Sort")} onYes={() => s.sortLooseIcons()}>
                {(open) => <button className="btn small" disabled={s.busy || s.editing} onClick={open}><Icon name="tidy" size={15} />{t("Sort into groups by type")}</button>}
              </Confirm>
              <span className="hint">{t("{n} icons without a group go into groups like Games, Work and Media. Your groups stay.", { n: unsorted })}</span>
            </div>
          )}
        </div>
        {s.widgets.length > 0 && (
          <div className="insp-sec">
            <h3>{t("Widgets")}</h3>
            <ul className="insp-list">
              {s.widgets.map((w) => <ListRow key={w.id} color={w.color} glyph={<Icon name={w.kind} size={14} />} name={widgetLabel(w)} onClick={() => setPick({ kind: "widget", id: w.id })} />)}
            </ul>
          </div>
        )}
      </div>
    </aside>
  );
}

function ListRow({ color, glyph, name, count, onClick, onDrop }: { color: string; glyph?: React.ReactNode; name: string; count?: number; onClick: () => void; onDrop?: (itemId: string) => void }) {
  return (
    <li>
      <button className="insp-li" style={{ ["--c" as string]: color }} onClick={onClick}
        onDragOver={onDrop && ((e) => e.preventDefault())} onDrop={onDrop && ((e) => { const id = e.dataTransfer.getData("text/item-id"); if (id) { e.preventDefault(); onDrop(id); } })}>
        <span className={`grp-dot ${glyph ? "has-icon" : ""}`}>{glyph}</span><span className="grp-name" dir="auto">{name}</span>{count !== undefined && <span className="grp-count">{count}</span>}<em>›</em>
      </button>
    </li>
  );
}
