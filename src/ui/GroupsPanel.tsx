import { useEffect, useRef, useState } from "react";
import { t } from "../core/i18n";
import { UNSORTED } from "../core/layout";
import type { DesktopItem, Group } from "../core/types";
import { SWATCHES, type Studio } from "./useStudio";
import { GroupGlyph, Icon } from "./icons";
import { GROUP_ICON_IDS, groupIconOf, suggestGroupIcon } from "../core/groupIcons";
import { WidgetsPanel } from "./WidgetsPanel";

/**
 * Groups list: one quiet row per group (colour, name, count). Click a row to see its icons; drag icons between
 * groups, drag a row to reorder. Double-click a name to rename. Everything applies to the desktop on its own.
 */
export function GroupsPanel({ s, onStyle }: { s: Studio; onStyle: (id: string) => void }) {
  const [open, setOpen] = useState<string | null>(null);
  const [editing, setEditing] = useState<string | null>(null);
  const [palette, setPalette] = useState<string | null>(null);
  const [menu, setMenu] = useState<string | null>(null);
  const [over, setOver] = useState<string | null>(null);
  const [rulesFor, setRulesFor] = useState<string | null>(null);
  const [sorted, setSorted] = useState<number | null>(null);
  const list = useRef<HTMLUListElement>(null);
  // A click anywhere else closes the small menu and the colours.
  useEffect(() => {
    if (!menu && !palette) return;
    const off = (e: MouseEvent) => { if (!(e.target as Element).closest?.(".grp-menu, .grp-palette, .grp-more, .grp-dot")) { setMenu(null); setPalette(null); } };
    window.addEventListener("mousedown", off);
    return () => window.removeEventListener("mousedown", off);
  }, [menu, palette]);
  if (!s.workspace || !s.state) return <aside className="groups"><div className="groups-empty">{t("Reading your desktop…")}</div></aside>;
  const ws = s.workspace;
  const items = s.state.items;
  const groups = [...ws.groups].sort((a, b) => a.order - b.order);
  const known = new Set(groups.map((g) => g.id));
  const unsorted = items.filter((i) => !known.has(ws.assignments[i.id]));
  const membersOf = (g: Group): DesktopItem[] => {
    const list = items.filter((i) => ws.assignments[i.id] === g.id);
    const rank = new Map(g.itemOrder.map((id, k) => [id, k]));
    return list.sort((a, b) => (rank.get(a.id) ?? 1e9) - (rank.get(b.id) ?? 1e9) || a.name.localeCompare(b.name));
  };

  const drop = (groupId: string, beforeItem: string | null) => (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setOver(null);
    const itemId = e.dataTransfer.getData("text/item-id");
    const gid = e.dataTransfer.getData("text/group-id");
    if (itemId) { if (itemId !== beforeItem) s.assignItem(itemId, groupId, beforeItem); }
    else if (gid && gid !== groupId && groupId !== UNSORTED.id) s.moveGroup(gid, groupId);
  };

  const row = (g: Group, members: DesktopItem[], fixed = false) => {
    const isOpen = open === g.id;
    const icon = fixed ? null : groupIconOf(g);
    return (
      <li key={g.id} className={`grp ${isOpen ? "open" : ""} ${over === g.id ? "over" : ""}`} style={{ ["--c" as string]: g.color }}
        onDragOver={(e) => { e.preventDefault(); setOver(g.id); }} onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node)) setOver(null); }} onDrop={drop(g.id, null)}>
        <div className="grp-row" draggable={!fixed} onDragStart={(e) => e.dataTransfer.setData("text/group-id", g.id)}
          onClick={() => setOpen(isOpen ? null : g.id)}>
          <button className={`grp-dot ${icon ? "has-icon" : ""}`} aria-label={`${t("Color and icon")}: ${g.name}`} title={t("Color and icon")} disabled={fixed}
            onClick={(e) => { e.stopPropagation(); setPalette(palette === g.id ? null : g.id); setMenu(null); }}><GroupGlyph icon={icon} size={15} /></button>
          {editing === g.id ? (
            <input className="grp-name-input" autoFocus defaultValue={g.name} aria-label={t("Group name")} onClick={(e) => e.stopPropagation()}
              onBlur={(e) => { s.renameGroup(g.id, e.target.value); setEditing(null); }}
              onKeyDown={(e) => { if (e.key === "Enter") (e.target as HTMLInputElement).blur(); if (e.key === "Escape") setEditing(null); }} />
          ) : (
            <span className="grp-name" onDoubleClick={(e) => { e.stopPropagation(); if (!fixed) setEditing(g.id); }}>{fixed ? t(g.name) : g.name}</span>
          )}
          {!!g.rules?.length && <span className="grp-auto" title={g.rules.join(", ")} aria-label={t("Sorting rules")}>{t("auto")}</span>}
          <span className="grp-count">{members.length}</span>
          {!fixed && (
            <button className="grp-more" aria-label={`${t("More")}: ${g.name}`} onClick={(e) => { e.stopPropagation(); setMenu(menu === g.id ? null : g.id); setPalette(null); }}><Icon name="more" size={16} /></button>
          )}
        </div>
        {menu === g.id && (
          <div className="grp-menu" role="menu">
            <button role="menuitem" onClick={() => { setEditing(g.id); setMenu(null); }}>{t("Rename")}</button>
            <button role="menuitem" onClick={() => { setRulesFor(g.id); setSorted(null); setMenu(null); }}>{t("Sorting rules")}</button>
            <button role="menuitem" className="danger" onClick={() => { s.removeGroup(g.id); setMenu(null); }}>{t("Delete group")}</button>
          </div>
        )}
        {palette === g.id && (
          <div className="grp-palette">
            {SWATCHES.map((c) => (
              <button key={c} className={`sw ${c === g.color ? "on" : ""}`} style={{ background: c }} aria-label={c} onClick={() => { s.recolorGroup(g.id, c); setPalette(null); }} />
            ))}
            <label className="sw any" title={t("Any color")}>
              <input type="color" value={g.color} onChange={(e) => s.recolorGroup(g.id, e.target.value)} aria-label={`${t("Any color")}: ${g.name}`} />
            </label>
            <div className="grp-icons" role="group" aria-label={t("Icon")}>
              <button className={`gi ${icon === null ? "on" : ""}`} title={t("No icon")} aria-label={t("No icon")} onClick={() => s.setGroupIcon(g.id, "none")}><i className="gi-dot" /></button>
              {GROUP_ICON_IDS.map((id) => (
                <button key={id} className={`gi ${icon === id ? "on" : ""} ${suggestGroupIcon(g.name) === id ? "tip" : ""}`} aria-label={id} title={suggestGroupIcon(g.name) === id ? t("Suggested for this name") : undefined}
                  onClick={() => s.setGroupIcon(g.id, suggestGroupIcon(g.name) === id ? undefined : id)}><GroupGlyph icon={id} size={17} /></button>
              ))}
            </div>
          </div>
        )}
        {rulesFor === g.id && (
          <div className="grp-rules" onClick={(e) => e.stopPropagation()}>
            <label>
              <span>{t("New icons come here when their name has one of these words, or they are one of these file types.")}</span>
              <input autoFocus defaultValue={(g.rules ?? []).join(", ")} placeholder={t("e.g. .psd, invoice, minecraft")} aria-label={t("Sorting rules")}
                onBlur={(e) => s.setGroupRules(g.id, e.target.value)}
                onKeyDown={(e) => { if (e.key === "Enter") (e.target as HTMLInputElement).blur(); if (e.key === "Escape") setRulesFor(null); }} />
            </label>
            <div className="grp-rules-row">
              <button className="btn" disabled={!g.rules?.length} onClick={() => setSorted(s.sortByRules())}>{t("Sort icons already here")}</button>
              <button className="btn ghost" onClick={() => setRulesFor(null)}>{t("Done")}</button>
            </div>
            {sorted !== null && <p className="note">{sorted ? t("{n} icons moved to their groups", { n: sorted }) : t("Every icon is already in its group")}</p>}
          </div>
        )}
        {isOpen && (
          <div className="grp-items">
            {members.map((it) => (
              <span key={it.id} className="item" draggable title={it.name}
                onDragStart={(e) => { e.stopPropagation(); e.dataTransfer.setData("text/item-id", it.id); }}
                onDragOver={(e) => e.preventDefault()} onDrop={drop(g.id, it.id)}>
                {it.name}
              </span>
            ))}
            {!members.length && <span className="muted">{t("Drag icons here")}</span>}
          </div>
        )}
      </li>
    );
  };

  return (
    <aside className="groups">
      <div className="groups-head">
        <h2>{t("Groups")}</h2>
        <button className="icon-btn" title={t("New group")} aria-label={t("New group")} onClick={() => { const id = s.addGroup(); setEditing(id); setOpen(id); setTimeout(() => list.current?.querySelector(".grp-name-input")?.scrollIntoView({ block: "nearest" })); }}><Icon name="plus" /></button>
      </div>
      <ul className="grp-list" ref={list}>
        {groups.map((g) => row(g, membersOf(g)))}
        {unsorted.length > 0 && row(UNSORTED, unsorted, true)}
      </ul>
      <p className="groups-tip">{t("Click a group to see its icons and drag them between groups.")}</p>
      <WidgetsPanel s={s} onStyle={onStyle} />
    </aside>
  );
}
