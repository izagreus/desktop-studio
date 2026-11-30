import { useState } from "react";
import { UNSORTED } from "../core/layout";
import type { DesktopItem, Group } from "../core/types";
import { SWATCHES, type Studio } from "./useStudio";

export function GroupsPanel({ s, selected, onSelect }: { s: Studio; selected: string | null; onSelect: (id: string) => void }) {
  const [editing, setEditing] = useState<string | null>(null);
  const [palette, setPalette] = useState<string | null>(null);
  const [over, setOver] = useState<string | null>(null);
  if (!s.workspace || !s.current) return null;
  const ws = s.workspace;
  const items = s.current.items;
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
    if (itemId) s.assignItem(itemId, groupId, beforeItem);
    else if (gid && gid !== groupId && groupId !== UNSORTED.id) s.moveGroup(gid, groupId);
  };

  const card = (g: Group, members: DesktopItem[], fixed = false) => (
    <section key={g.id} className={`group-card ${over === g.id ? "drop-over" : ""}`} style={{ ["--c" as string]: g.color }}
      onDragOver={(e) => { e.preventDefault(); setOver(g.id); }} onDragLeave={() => setOver(null)} onDrop={drop(g.id, null)}>
      <header draggable={!fixed} onDragStart={(e) => e.dataTransfer.setData("text/group-id", g.id)}>
        {!fixed && <span className="grip" aria-hidden>⋮⋮</span>}
        <button className="dot" aria-label={`Color of ${g.name}`} disabled={fixed} onClick={() => setPalette(palette === g.id ? null : g.id)} />
        {editing === g.id ? (
          <input autoFocus defaultValue={g.name} aria-label="Group name"
            onBlur={(e) => { s.renameGroup(g.id, e.target.value); setEditing(null); }}
            onKeyDown={(e) => { if (e.key === "Enter") (e.target as HTMLInputElement).blur(); if (e.key === "Escape") setEditing(null); }} />
        ) : (
          <h3 onDoubleClick={() => !fixed && setEditing(g.id)} title={fixed ? "" : "Double-click to rename"}>{g.name}</h3>
        )}
        <span className="count">{members.length}</span>
        {!fixed && <button className="icon-btn" title="Rename" onClick={() => setEditing(g.id)}>✎</button>}
        {!fixed && <button className="icon-btn" title="Remove group (items become Unsorted)" onClick={() => s.removeGroup(g.id)}>✕</button>}
      </header>
      {palette === g.id && (
        <div className="swatches">
          {SWATCHES.map((c) => (
            <button key={c} className={`swatch ${c === g.color ? "on" : ""}`} style={{ background: c }} aria-label={c} onClick={() => { s.recolorGroup(g.id, c); setPalette(null); }} />
          ))}
          <label className="swatch custom-color" title="Any color">
            <input type="color" value={g.color} onChange={(e) => s.recolorGroup(g.id, e.target.value)} aria-label={`Any color for ${g.name}`} />
          </label>
        </div>
      )}
      <div className="chips">
        {members.map((it) => (
          <button key={it.id} className={`chip ${selected === it.id ? "selected" : ""}`} draggable
            onDragStart={(e) => { e.stopPropagation(); e.dataTransfer.setData("text/item-id", it.id); }}
            onDragOver={(e) => e.preventDefault()} onDrop={drop(g.id, it.id)}
            onClick={() => onSelect(it.id)} title={it.parsingPath}>
            {it.name}
          </button>
        ))}
        {!members.length && <span className="hint">Drop items here</span>}
      </div>
    </section>
  );

  return (
    <aside className="groups">
      <div className="panel-head">
        <h2>Groups</h2>
        <div className="row">
          <button className="btn subtle" onClick={s.resetSuggestions} title="Re-run automatic categorization">Re-suggest</button>
          <button className="btn" onClick={() => setEditing(s.addGroup())}>+ Group</button>
        </div>
      </div>
      <p className="hint">Drag items between groups, drag a group header to reorder. Double-click a name to rename.</p>
      <div className="group-list">
        {groups.map((g) => card(g, membersOf(g)))}
        {unsorted.length > 0 && card(UNSORTED, unsorted, true)}
      </div>
    </aside>
  );
}
