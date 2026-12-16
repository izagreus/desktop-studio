// Groups page: a searchable list of groups on the side, the chosen group's icons and settings on the other.
// The list and the detail stay in sync with the search; icons move with "Move to" or by dragging a row onto a group.
import { useEffect, useMemo, useState } from "react";
import { useApp } from "../../app/context";
import { usePageState, usePageStateWriter } from "../../app/pageState";
import { t } from "../../core/i18n";
import { builtInGroup, DUPES, isBuiltInGroup, TEMP, UNSORTED } from "../../core/layout";
import { fold } from "../../core/search";
import { groupIconOf } from "../../core/groupIcons";
import type { DesktopItem, Group } from "../../core/types";
import { Badge, Button, EmptyState, Loading, SearchBox, SettingRow, Switch } from "../../shared/ui";
import { CATEGORIES } from "../../core/categorize";
import { getLang } from "../../core/i18n";
import { isDefaultGroup, isSmart, receives } from "../../core/smart";
import { AppIcon, PageHead, useJumpTarget } from "../../shared/ui/page";
import { GroupSettings, looseOf, membersOf } from "../../ui/GroupsPanel";
import { GroupGlyph, Icon } from "../../ui/icons";
import { keepSelection, matchGroups } from "./groupSearch";
import { openOwnLook } from "../appearance/openLook";
import { MemberList } from "./MemberList";
import { GroupLive } from "./GroupPreview";
import "../pages.css";

/** "Auto-sort new icons" for one group, with a line saying what it receives. A custom group can pick the kinds of icons
 *  it receives (folded away: most only need the switch). Only new icons are sorted; nothing on the desktop moves. */
function SmartRow({ g, onChange }: { g: Group; onChange: (on: boolean, kinds?: string[]) => void }) {
  const on = isSmart(g);
  const { kinds, words } = receives(g);
  const sep = getLang() === "ar" ? "، " : ", ";
  const what = [...kinds.map((k) => t(k)), ...words.map((w) => `“${w}”`)].join(sep);
  const desc = !on ? t("Off: no new icons come here. Its icons and sorting rules stay.")
    : what ? t("New icons of this kind come here: {what}. Icons already on the desktop stay where they are.", { what })
    : t("Choose what it receives below. Until then new icons go to Unsorted.");
  const picked = new Set(kinds.length ? (g.categories ?? []) : []);
  const pick = (id: string) => { const next = new Set(picked); if (next.has(id)) next.delete(id); else next.add(id); onChange(true, [...next]); };
  return (
    <section className="ds-section" data-section="smart">
      <SettingRow title={t("Auto-sort new icons")} desc={desc} anchor="group-smart">
        <Switch on={on} onChange={(v) => onChange(v)} label={t("Auto-sort new icons")} />
      </SettingRow>
      {on && !isDefaultGroup(g.id) && (
        <details className="gp-kinds" open={!kinds.length && !words.length}>
          <summary className="ds-t-meta">{t("Kinds of icons it receives")}</summary>
          <div className="gp-kinds-list" role="group" aria-label={t("Kinds of icons it receives")}>
            {CATEGORIES.map((c) => <button key={c.id} type="button" className="ds-chip" aria-pressed={picked.has(c.id)} onClick={() => pick(c.id)}>{t(c.name)}</button>)}
          </div>
        </details>
      )}
    </section>
  );
}

export default function GroupsPage() {
  const { s, nav, ui } = useApp();
  const [q, setQ] = usePageState("groups", "q", "");
  const [sel, setSel] = usePageState<string | null>("groups", "sel", null);
  const [dropOn, setDropOn] = useState<string | null>(null);
  const [picked, setPicked] = usePageState<string[]>("groups", "picked", []);
  const write = usePageStateWriter();
  useJumpTarget(!!s.workspace);
  const ws = s.workspace;

  const all: Group[] = useMemo(() => {
    if (!ws) return [];
    const list = [...ws.groups].sort((a, b) => a.order - b.order);
    const extra = [TEMP, DUPES, UNSORTED].filter((g) => membersOf(s, g).length > 0).map((g) => ({ ...g, name: t(g.name) }));
    return [...list, ...extra];
  }, [ws, s]);
  const members = (g: Group): DesktopItem[] => membersOf(s, builtInGroup(g.id) ?? g);
  const shown = matchGroups(all, q, (g) => members(g).map((i) => i.name));
  const current = keepSelection(shown, sel, q, all);
  useEffect(() => { if (current !== sel) setSel(current); }, [current, sel, setSel]);
  useEffect(() => setPicked([]), [current, setPicked]); // ticks belong to the group they were made in
  const g = all.find((x) => x.id === current) ?? null;

  const words = fold(q).split(/\s+/).filter(Boolean);
  const hits = words.length ? (s.state?.items ?? []).filter((it) => !it.hidden && words.every((w) => fold(it.name).includes(w))).slice(0, 40) : [];
  const realGroups = all.filter((x) => !isBuiltInGroup(x.id));
  const groupNameOf = (id: string) => { const gid = ws?.assignments[id]; return realGroups.find((x) => x.id === gid)?.name ?? t(UNSORTED.name); };
  const move = (ids: string[], to: string) => {
    ids.forEach((id) => s.assignItem(id, to, null));
    ui.note(t("Moved to {g}. Ctrl+Z undoes it.", { g: realGroups.find((x) => x.id === to)?.name ?? "" }));
  };
  const moveSelect = (it: DesktopItem, from: string | null) => (
    <select className="ds-select dk-move" aria-label={t("Move {a} to", { a: it.name })} value="" onChange={(e) => { if (e.target.value) move([it.id], e.target.value); }}>
      <option value="">{t("Move to…")}</option>
      {realGroups.filter((o) => o.id !== from).map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
    </select>
  );
  /** Out of the group: the icons go to Unsorted (as when a group is deleted). One Undo step. */
  const remove = (ids: string[], from: string) => {
    ids.forEach((id) => s.assignItem(id, UNSORTED.id, null));
    ui.note(t("Took {n} icons out of {g}. Ctrl+Z undoes it.", { n: ids.length, g: from }));
  };
  const newGroup = () => { const id = s.addGroup(); setQ(""); setSel(id); };

  if (!ws) return <div className="sh-page"><PageHead title={t("Groups")} /><Loading label={t("Reading your desktop…")} /></div>;
  const fixed = g ? isBuiltInGroup(g.id) : false;
  const gm = g ? members(g) : [];
  const loose = g?.id === UNSORTED.id ? looseOf(s).length : 0;

  return (
    <div className="sh-page">
      <PageHead title={t("Groups")} desc={t("Each group is a panel on your desktop. Search, rename, choose its icons and how new ones are sorted.")}
        actions={<Button kind="primary" icon="plus" onClick={newGroup}>{t("New group")}</Button>} />
      <div className="sh-split">
        <div className="sh-side" data-section="groups-list">
          <SearchBox value={q} onChange={setQ} label={t("Search groups and icons")} data-test="groups-search" />
          <div className="ds-list" role="listbox" aria-label={t("Groups")}>
            {shown.map((x) => {
              const m = members(x), auto = isSmart(x), own = !!x.style && Object.keys(x.style).length > 0;
              const isFixed = isBuiltInGroup(x.id);
              return (
                <button key={x.id} type="button" role="option" aria-selected={x.id === current} className={`sh-item ${dropOn === x.id ? "is-drop" : ""}`} style={{ ["--c" as string]: x.color }}
                  onClick={() => setSel(x.id)}
                  onDragOver={isFixed ? undefined : (e) => { if (e.dataTransfer.types.includes("text/item-id")) { e.preventDefault(); setDropOn(x.id); } }}
                  onDragLeave={() => setDropOn((d) => (d === x.id ? null : d))}
                  onDrop={isFixed ? undefined : (e) => { e.preventDefault(); setDropOn(null); const id = e.dataTransfer.getData("text/item-id"); if (id) move([id], x.id); }}>
                  <span className="sh-item-ico" style={!isFixed && x.iconColor ? { color: x.iconColor } : undefined}>{isFixed ? <Icon name={x.id === DUPES.id ? "copy" : x.id === TEMP.id ? "clock" : "folder"} size={16} /> : groupIconOf(x) ? <GroupGlyph icon={groupIconOf(x)} size={16} /> : <Icon name="group" size={16} />}</span>
                  <span className="sh-item-txt">
                    <span className="sh-item-name" dir="auto">{x.name}</span>
                    <span className="sh-item-prev">{m.slice(0, 5).map((it) => <AppIcon key={it.id} item={it} size={16} />)}{m.length > 5 && <span className="ds-t-meta">+{m.length - 5}</span>}</span>
                  </span>
                  <span className="sh-item-meta">
                    {own && <span className="ds-badge" data-tip={t("This group has its own look")}><Icon name="palette" size={12} /></span>}
                    {!isFixed && <Badge kind={auto ? "accent" : undefined}>{auto ? t("Smart") : t("Manual")}</Badge>}
                    <span className="ds-t-meta">{m.length}</span>
                  </span>
                </button>
              );
            })}
          </div>
        </div>
        <div className="gp-main">
          {hits.length > 0 && (
            <div className="ds-card">
              <h3 className="ds-t-section">{t("Icons matching “{q}”", { q: q.trim() })}</h3>
              <div className="ds-list">
                {hits.map((it) => (
                  <div key={it.id} className="ds-list-row"><AppIcon item={it} size={24} /><span className="name" dir="auto">{it.name}</span><span className="ds-t-meta" dir="auto">{groupNameOf(it.id)}</span>{moveSelect(it, ws.assignments[it.id] ?? null)}</div>
                ))}
              </div>
            </div>
          )}
          {!g ? (q.trim() && !hits.length
            ? <EmptyState icon="search" title={t("No group or icon matches “{q}”.", { q: q.trim() })}><Button kind="subtle" onClick={() => setQ("")}>{t("Clear search")}</Button></EmptyState>
            : !all.length ? <EmptyState icon="group" title={t("No groups yet.")}><Button kind="primary" icon="plus" onClick={newGroup}>{t("New group")}</Button></EmptyState> : null)
          : (
            <div className="sh-detail" style={{ ["--c" as string]: g.color }}>
              <div className="sh-detail-head">
                <span className="sh-item-ico" style={!fixed && g.iconColor ? { color: g.iconColor } : undefined}>{fixed ? <Icon name={g.id === DUPES.id ? "copy" : g.id === TEMP.id ? "clock" : "folder"} size={20} /> : <GroupGlyph icon={groupIconOf(g)} size={20} />}</span>
                {fixed ? <h2 className="ds-t-panel ds-grow">{g.name}</h2> : <input className="sh-name-input" key={g.id} dir="auto" defaultValue={g.name} aria-label={t("Group name")} maxLength={40}
                  onBlur={(e) => { const v = e.target.value.trim(); if (v && v !== g.name) s.renameGroup(g.id, v); else e.target.value = g.name; }} onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); if (e.key === "Escape") { e.currentTarget.value = g.name; e.currentTarget.blur(); } }} />}
                <Button kind="subtle" icon="monitor" onClick={() => { write("desktop", "sel", { kind: "group", id: g.id }); nav.go("desktop"); }}>{t("Show on desktop")}</Button>
              </div>
              <div className="sh-work"><div className="sh-work-in">
              {!fixed && <GroupLive g={g} members={gm} />}
              <div className="sh-edit">
              {!fixed && <SmartRow g={g} onChange={(on, kinds) => s.setGroupSmart(g.id, on, kinds)} />}
              <section className="ds-section">
                <div className="ds-section-head"><h3 className="ds-t-section">{t("Icons in this group")} <span className="ds-t-meta">{gm.length}</span></h3></div>
                {gm.length ? <MemberList items={gm} from={fixed ? null : g.id} targets={realGroups} picked={picked} setPicked={setPicked} onMove={move}
                  onRemove={g.id === UNSORTED.id || g.id === TEMP.id ? undefined : (ids) => remove(ids, g.name)} /> : <p className="ds-t-desc">{t("No icons yet. Move icons here with “Move to”, or drag them onto this group on the Desktop page.")}</p>}
                <p className="ds-t-meta">{t("Tip: drag a row onto a group in the list to move it there.")}</p>
              </section>
              {g.id === UNSORTED.id && loose > 0 && (
                <section className="ds-section" data-section="sort-loose">
                  <p className="ds-t-desc">{t("{n} icons without a group go into groups like Games, Work and Media. Your groups stay.", { n: loose })}</p>
                  <Button kind="primary" icon="wand" disabled={s.busy || s.editing} onClick={() => ui.confirm({ title: t("Sort into groups by type"), body: t("Sort {n} icons into groups? They move on the desktop. Undo puts them back.", { n: loose }), yes: t("Sort"), onYes: () => s.sortLooseIcons() })}>{t("Sort into groups by type")}</Button>
                </section>
              )}
              <div className="sh-legacy">
                <GroupSettings s={s} g={g} hideMembers onStyle={() => openOwnLook(write, nav.go, g.id)} onRemoved={() => setSel(null)} />
              </div>
              </div>
              </div></div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
