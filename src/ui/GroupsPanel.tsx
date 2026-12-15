import { useState } from "react";
import { t } from "../core/i18n";
import { DUPES, isBuiltInGroup, isTemporary, TEMP, UNSORTED } from "../core/layout";
import type { DesktopItem, Group } from "../core/types";
import { SWATCHES, type Studio } from "./useStudio";
import { Confirm } from "./Confirm";
import { GroupGlyph } from "./icons";
import { GROUP_ICON_IDS, groupIconOf, suggestGroupIcon } from "../core/groupIcons";
import { isSmart } from "../core/smart";

/** Unsorted icons that "Sort into groups by type" may move: not the ones the user put there by hand. */
export function looseOf(s: Studio): DesktopItem[] {
  return membersOf(s, UNSORTED).filter((i) => !s.workspace?.manual?.[i.id]);
}

/** The icons of a group, in the order they sit in it. Group "unsorted" holds every icon without a group. */
export function membersOf(s: Studio, g: Group): DesktopItem[] {
  const ws = s.workspace, items = s.state?.items ?? [];
  if (!ws) return [];
  const known = new Set(ws.groups.map((x) => x.id));
  const copy = (i: DesktopItem) => !!s.dupes[i.id];
  /** In a group of its own: a copy (Duplicates) or a temporary item (Temporary files). */
  const own = (i: DesktopItem) => copy(i) || isTemporary(i);
  const list = g.id === DUPES.id ? items.filter(copy) : g.id === TEMP.id ? items.filter((i) => !copy(i) && isTemporary(i))
    : g.id === UNSORTED.id ? items.filter((i) => !own(i) && !known.has(ws.assignments[i.id])) : items.filter((i) => !own(i) && ws.assignments[i.id] === g.id);
  const rank = new Map(g.itemOrder.map((id, k) => [id, k]));
  return list.sort((a, b) => (rank.get(a.id) ?? 1e9) - (rank.get(b.id) ?? 1e9) || a.name.localeCompare(b.name));
}

/**
 * One group, in the side panel: name, colour and icon, icons per row, its icons (drag one onto another group in the
 * preview to move it), sorting rules, its own look, delete.
 */
export function GroupSettings({ s, g, onStyle, onRemoved, hideMembers }: { s: Studio; g: Group; onStyle: () => void; onRemoved: () => void; hideMembers?: boolean }) {
  const [sorted, setSorted] = useState<number | null>(null);
  const [over, setOver] = useState(false);
  const fixed = isBuiltInGroup(g.id);
  const [ask, setAsk] = useState(false);
  const [gone, setGone] = useState<number | null>(null);
  const icon = fixed ? null : groupIconOf(g);
  const members = membersOf(s, g);
  const perRow = g.width ?? s.layout?.frames.find((f) => f.groupId === g.id)?.cells.w ?? s.opts.panelWidth;
  const drop = (before: string | null) => (e: React.DragEvent) => {
    e.preventDefault(); e.stopPropagation(); setOver(false);
    const id = e.dataTransfer.getData("text/item-id");
    if (id && id !== before && !fixed) s.assignItem(id, g.id, before);
  };
  return (
    <div className="insp-body" style={{ ["--c" as string]: g.color }}>
      {!fixed && (
        <div className="insp-sec">
          <h3>{t("Color")}</h3>
          <div className="insp-swatches">
            {SWATCHES.map((c) => <button key={c} className={`sw ${c === g.color ? "on" : ""}`} style={{ background: c }} aria-label={c} onClick={() => s.recolorGroup(g.id, c)} />)}
            <label className="sw any" title={t("Any color")}><input type="color" value={g.color} onChange={(e) => s.recolorGroup(g.id, e.target.value)} aria-label={`${t("Any color")}: ${g.name}`} /></label>
          </div>
        </div>
      )}
      {!fixed && (
        <div className="insp-sec">
          <h3>{t("Icon")}</h3>
          <p className="insp-sub">{t("Icon color")}</p>
          <div className="insp-swatches" role="group" aria-label={t("Icon color")} style={{ ["--c" as string]: g.iconColor ?? g.color }}>
            <button className={`sw same ${g.iconColor ? "" : "on"}`} style={{ background: g.color }} title={t("Same as the group")} aria-label={t("Same as the group")} onClick={() => s.setGroupIconColor(g.id, undefined)} />
            {SWATCHES.filter((c) => c !== g.color).map((c) => <button key={c} className={`sw ${c === g.iconColor ? "on" : ""}`} style={{ background: c }} aria-label={c} onClick={() => s.setGroupIconColor(g.id, c)} />)}
            <label className="sw any" title={t("Any color")}><input type="color" value={g.iconColor ?? g.color} onChange={(e) => s.setGroupIconColor(g.id, e.target.value)} aria-label={`${t("Icon color")}: ${g.name}`} /></label>
          </div>
          <div className="grp-icons" role="group" aria-label={t("Icon")} style={{ ["--c" as string]: g.iconColor ?? g.color }}>
            <button className={`gi ${icon === null ? "on" : ""}`} title={t("No icon")} aria-label={t("No icon")} onClick={() => s.setGroupIcon(g.id, "none")}><i className="gi-dot" /></button>
            {GROUP_ICON_IDS.map((id) => (
              <button key={id} className={`gi ${icon === id ? "on" : ""} ${suggestGroupIcon(g.name) === id ? "tip" : ""}`} aria-label={id} title={suggestGroupIcon(g.name) === id ? t("Suggested for this name") : undefined}
                onClick={() => s.setGroupIcon(g.id, suggestGroupIcon(g.name) === id ? undefined : id)}><GroupGlyph icon={id} size={17} /></button>
            ))}
          </div>
        </div>
      )}
      {!fixed && (
        <div className="insp-sec">
          <h3>{t("Icons per row")}</h3>
          <div className="seg wide" role="group" aria-label={t("Icons per row")}>
            {[1, 2, 3, 4, 5, 6].map((n) => <button key={n} className={perRow === n ? "on" : ""} aria-pressed={perRow === n} onClick={() => s.resizeGroup(g.id, n)}>{n}</button>)}
          </div>
        </div>
      )}
      {!hideMembers && <div className="insp-sec">
        <h3>{t("Icons in this group")} <small>{members.length}</small></h3>
        <div className={`insp-items ${over ? "over" : ""}`} onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)} onDrop={drop(null)}>
          {members.map((it) => (
            <span key={it.id} className="item" draggable title={it.name}
              onDragStart={(e) => { e.stopPropagation(); e.dataTransfer.setData("text/item-id", it.id); }}
              onDragOver={(e) => e.preventDefault()} onDrop={drop(it.id)}>{it.name}</span>
          ))}
          {!members.length && <span className="muted">{t("Drag icons here")}</span>}
        </div>
        <span className="hint">{t("Drag an icon onto another group in the preview to move it there.")}</span>
      </div>}
      {g.id === DUPES.id && (
        <div className="insp-sec">
          <span className="hint">{t("Copies of icons that are already on your desktop. The icon they repeat stays in its group.")}</span>
          {!ask ? <button className="btn small" disabled={!members.length} onClick={() => { setAsk(true); setGone(null); }}>{t("Move copies to the Recycle Bin")}</button> : (
            <div className="dup-ask">
              <span>{t("Move {n} copies to the Recycle Bin? You can put them back from there.", { n: members.length })}</span>
              <button className="btn small primary" onClick={() => { setAsk(false); void s.cleanDupes().then(setGone); }}>{t("Move")}</button>
              <button className="btn small" onClick={() => setAsk(false)}>{t("Cancel")}</button>
            </div>
          )}
          {gone !== null && <span className="hint">{t("{n} copies moved to the Recycle Bin", { n: gone })}</span>}
        </div>
      )}
      {!fixed && (
        <div className="insp-sec">
          <h3>{t("Sorting rules")}</h3>
          <input className="insp-input" key={g.id} defaultValue={(g.rules ?? []).join(", ")} placeholder={t("e.g. .psd, invoice, minecraft")} aria-label={t("Sorting rules")}
            onBlur={(e) => s.setGroupRules(g.id, e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") (e.target as HTMLInputElement).blur(); }} />
          <span className="hint">{t("New icons come here when their name has one of these words, or they are one of these file types.")}</span>
          {!!g.rules?.length && isSmart(g) && <Confirm ask={t("Move the icons that fit these words into their groups? They move on the desktop. Undo puts them back.")} yes={t("Move")} onYes={() => setSorted(s.sortByRules())}>
            {(open) => <button className="btn small" onClick={open}>{t("Sort icons already here")}</button>}
          </Confirm>}
          {sorted !== null && <span className="hint">{sorted ? t("{n} icons moved to their groups", { n: sorted }) : t("Every icon is already in its group")}</span>}
        </div>
      )}
      {!fixed && <button className="insp-row" onClick={onStyle}><span>{t("Its own look")}</span><em>{g.style && Object.keys(g.style).length ? t("On") : t("Same as all groups")} ›</em></button>}
      {!fixed && <Confirm ask={t("Delete “{name}”? Its icons stay on the desktop and go to Unsorted. Undo brings the group back.", { name: g.name })} yes={t("Delete")} onYes={() => { s.removeGroup(g.id); onRemoved(); }}>
        {(open) => <button className="insp-danger" onClick={open}>{t("Delete group (its icons stay on the desktop)")}</button>}
      </Confirm>}
    </div>
  );
}
