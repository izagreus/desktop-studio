// The icons of one group as a list: tick several and move them all, or take them out of the group, in one step.
// The keyboard and screen-reader friendly alternative to dragging. Nothing moves until a move is picked.
import { useState } from "react";
import { t } from "../../core/i18n";
import type { DesktopItem } from "../../core/types";
import { Button, SearchBox } from "../../shared/ui";
import { AppIcon } from "../../shared/ui/page";
import { Icon } from "../../ui/icons";
import "../pages.css";

export interface Target { id: string; name: string }

export function MemberList({ items, from, targets, picked, setPicked, onMove, onRemove }: {
  items: DesktopItem[];
  /** The group shown (null for Unsorted and Duplicates): not offered as a target. */
  from: string | null;
  targets: Target[];
  /** Ticked icons; ids no longer in the group are ignored. */
  picked: string[];
  setPicked: (ids: string[]) => void;
  onMove: (ids: string[], to: string) => void;
  /** Takes icons out of the group (they go to Unsorted); absent where that means nothing (Unsorted itself). */
  onRemove?: (ids: string[]) => void;
}) {
  // A long list can be filtered by name; Select all then ticks what is shown.
  const [q, setQ] = useState("");
  const needle = q.trim().toLocaleLowerCase();
  const shown = needle ? items.filter((i) => i.name.toLocaleLowerCase().includes(needle)) : items;
  const here = new Set(items.map((i) => i.id));
  const sel = picked.filter((id) => here.has(id));
  const on = new Set(sel);
  const to = targets.filter((o) => o.id !== from);
  const toggle = (id: string) => setPicked(on.has(id) ? sel.filter((x) => x !== id) : [...sel, id]);
  const all = shown.length > 0 && shown.every((i) => on.has(i.id));
  const moveTo = (ids: string[], dest: string) => { if (!dest || !ids.length) return; setPicked(sel.filter((x) => !ids.includes(x))); onMove(ids, dest); };

  return (
    <>
      {items.length > 8 && <SearchBox value={q} onChange={setQ} label={t("Find in this group")} data-test="member-search" />}
      {items.length > 1 && (
        <div className="gp-bulk" data-test="bulk-bar">
          <label className="gp-check-all">
            <input type="checkbox" className="gp-check" checked={all} ref={(el) => { if (el) el.indeterminate = shown.some((i) => on.has(i.id)) && !all; }}
              onChange={() => setPicked(all ? sel.filter((id) => !shown.some((i) => i.id === id)) : [...new Set([...sel, ...shown.map((i) => i.id)])])} aria-label={t("Select all")} />
            <span>{sel.length ? t("{n} icons selected", { n: sel.length }) : t("Select all")}</span>
          </label>
          {sel.length > 0 && <>
            <select className="ds-select" aria-label={t("Move selected icons to")} value="" data-test="bulk-moveto" onChange={(e) => moveTo(sel, e.target.value)}>
              <option value="">{t("Move selected to…")}</option>
              {to.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
            </select>
            {onRemove && <Button size="sm" kind="subtle" icon="close" data-test="bulk-remove" onClick={() => { setPicked([]); onRemove(sel); }}>{t("Remove from group")}</Button>}
            <Button size="sm" kind="subtle" onClick={() => setPicked([])}>{t("Clear selection")}</Button>
          </>}
        </div>
      )}
      <div className="ds-list">
        {needle && !shown.length && <p className="ds-t-desc">{t("No icon in this group has that name.")}</p>}
        {shown.map((it) => (
          <div key={it.id} className={`ds-list-row gp-row ${on.has(it.id) ? "is-picked" : ""}`} draggable
            onDragStart={(e) => { e.dataTransfer.setData("text/item-id", it.id); e.dataTransfer.effectAllowed = "move"; }}>
            <Icon name="grip" size={14} />
            <input type="checkbox" className="gp-check" checked={on.has(it.id)} onChange={() => toggle(it.id)} aria-label={t("Select {a}", { a: it.name })} />
            <AppIcon item={it} size={24} /><span className="name" dir="auto">{it.name}</span>
            <select className="ds-select dk-move" aria-label={t("Move {a} to", { a: it.name })} value="" onChange={(e) => moveTo([it.id], e.target.value)}>
              <option value="">{t("Move to…")}</option>
              {to.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
            </select>
          </div>
        ))}
      </div>
    </>
  );
}
