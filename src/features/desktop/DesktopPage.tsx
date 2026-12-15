// Desktop page: the interactive editor of the real desktop (groups, icons, widgets), with quick actions,
// zoom, selection (one or many icons, a group or a widget), context menus and a selection bar that jumps to the right page.
import { useEffect, useState } from "react";
import { useApp } from "../../app/context";
import { usePageState, usePageStateWriter } from "../../app/pageState";
import { t } from "../../core/i18n";
import { DUPES, UNSORTED } from "../../core/layout";
import type { LayoutOptions } from "../../core/types";
import { Button, IconButton } from "../../shared/ui";
import { Dialog, type MenuItem } from "../../shared/ui/overlays";
import { AppIcon, PageHead } from "../../shared/ui/page";
import { Canvas, type CanvasEditor } from "../../ui/Canvas";
import { ErrorBoundary } from "../../ui/ErrorBoundary";
import { membersOf } from "../../ui/GroupsPanel";
import { Icon } from "../../ui/icons";
import { widgetLabel } from "../../ui/WidgetsPanel";
import { clampZoom, toggleItem, type Sel } from "./selection";
import "./desktop.css";
import { openOwnLook } from "../appearance/openLook";

export const ARRANGE: { id: string; label: string; patch: Partial<LayoutOptions> }[] = [
  { id: "left", label: "Left", patch: { panelArrange: "stack", anchor: "left" } },
  { id: "right", label: "Right", patch: { panelArrange: "stack", anchor: "right" } },
  { id: "spread", label: "Spread", patch: { panelArrange: "spread" } },
  { id: "board", label: "Board", patch: { panelArrange: "board" } },
  { id: "center", label: "Center", patch: { panelArrange: "center" } },
  { id: "edges", label: "Edges", patch: { panelArrange: "edges" } },
];
export const arrangeId = (o: LayoutOptions) => { const a = o.panelArrange ?? "stack"; return a === "stack" ? (o.anchor === "right" ? "right" : "left") : a; };

export default function DesktopPage() {
  const { s, nav, ui } = useApp();
  const [zoom, setZoom] = usePageState("desktop", "zoom", 1);
  const [sel, setSel] = usePageState<Sel>("desktop", "sel", { kind: "none" });
  const [renaming, setRenaming] = useState<string | null>(null);
  const write = usePageStateWriter();
  const ws = s.workspace;
  const groups = [...(ws?.groups ?? [])].sort((a, b) => a.order - b.order);
  const items = s.state?.items ?? [];
  const groupOf = (id: string) => (ws ? groups.find((g) => g.id === ws.assignments[id]) ?? null : null);

  // A selection that no longer exists (group deleted, widget removed, file gone) is dropped.
  useEffect(() => {
    if (sel.kind === "group" && !groups.some((g) => g.id === sel.id) && sel.id !== UNSORTED.id && sel.id !== DUPES.id) setSel({ kind: "none" });
    if (sel.kind === "widget" && !s.widgets.some((w) => w.id === sel.id)) setSel({ kind: "none" });
    if (sel.kind === "items" && sel.ids.some((id) => !items.some((i) => i.id === id))) setSel({ kind: "items", ids: sel.ids.filter((id) => items.some((i) => i.id === id)) });
  });

  const openGallery = () => { write("widgets", "tab", "gallery"); write("widgets", "q", ""); nav.go("widgets", "widgets-gallery"); };
  const openGroup = (id: string) => { write("groups", "sel", id); write("groups", "q", ""); nav.go("groups"); };
  const openWidget = (id: string) => { write("widgets", "tab", "active"); write("widgets", "sel", id); nav.go("widgets"); };
  const newGroup = () => { const id = s.addGroup(); setSel({ kind: "group", id }); openGroup(id); };
  const moveItems = (ids: string[], to: string) => {
    ids.forEach((id) => s.assignItem(id, to, null));
    const g = groups.find((x) => x.id === to);
    ui.note(ids.length === 1 ? t("Moved to {g}. Ctrl+Z undoes it.", { g: g?.name ?? "" }) : t("{n} icons moved to {g}. Ctrl+Z undoes it.", { n: ids.length, g: g?.name ?? "" }));
  };
  const moveMenu = (ids: string[]): MenuItem[] => {
    const from = ids.length === 1 ? groupOf(ids[0])?.id : null;
    return [{ title: t("Move to group") }, ...groups.filter((g) => g.id !== from).map((g) => ({ label: g.name, icon: "group" as const, onSelect: () => moveItems(ids, g.id) })),
      "-", { label: t("New group with these icons"), icon: "plus", onSelect: () => { const id = s.addGroup(); moveItems(ids, id); openGroup(id); } }];
  };
  const arrangeMenu = (el: Element) => {
    const cur = arrangeId(s.opts);
    const moved = groups.filter((g) => g.pin || g.width).length;
    const loose = ws ? membersOf(s, UNSORTED).length : 0;
    ui.menuUnder(el, [
      { title: t("Layout") },
      ...ARRANGE.map((a) => ({ label: t(a.label), icon: cur === a.id ? "check" as const : undefined, disabled: s.busy || s.editing, onSelect: () => s.setArrange({ ...a.patch, panelSpacing: "compact" }) })),
      "-",
      { label: t("Put groups back in rows"), icon: "tidy", disabled: !moved || s.busy || s.editing, onSelect: () => ui.confirm({ title: t("Put groups back in rows"), body: t("Put {n} groups back in rows? Their icons move on the desktop. Undo puts them back.", { n: moved }), yes: t("Put back"), onYes: s.tidyUp }) },
      ...(loose ? [{ label: t("Sort into groups by type"), icon: "wand" as const, disabled: s.busy || s.editing, onSelect: () => ui.confirm({ title: t("Sort into groups by type"), body: t("Sort {n} icons into groups? They move on the desktop. Undo puts them back.", { n: loose }), yes: t("Sort"), onYes: () => s.sortLooseIcons() }) }] : []),
      { label: t("Spacing and more…"), icon: "sliders", onSelect: () => nav.go("appearance", "look-layout") },
    ], t("Layout"));
  };

  const onMenu: NonNullable<CanvasEditor["onMenu"]> = (e, target) => {
    if (target.kind === "item") {
      const ids = sel.kind === "items" && sel.ids.includes(target.id) ? sel.ids : [target.id];
      const g = groupOf(target.id);
      ui.menuAt(e, [...moveMenu(ids), "-", ...(g ? [{ label: t("Open group page"), icon: "arrow" as const, onSelect: () => openGroup(g.id) }] : []),
        ...(g ? [{ label: t("Select every icon in {g}", { g: g.name }), icon: "check" as const, onSelect: () => setSel({ kind: "items", ids: items.filter((i) => ws?.assignments[i.id] === g.id).map((i) => i.id) }) }] : [])], t("Icon"));
    } else if (target.kind === "group") {
      const g = groups.find((x) => x.id === target.id);
      if (!g) { if (target.id === UNSORTED.id || target.id === DUPES.id) ui.menuAt(e, [{ label: t("Open group page"), icon: "arrow", onSelect: () => openGroup(target.id) }], t("Group")); return; }
      setSel({ kind: "group", id: g.id });
      ui.menuAt(e, [{ title: g.name }, { label: t("Edit group"), icon: "sliders", onSelect: () => openGroup(g.id) }, { label: t("Rename"), icon: "pencil", onSelect: () => setRenaming(g.id) },
        { label: t("Its own look"), icon: "palette", onSelect: () => openOwnLook(write, nav.go, g.id) },
        { label: g.locked ? t("Unlock") : t("Lock in place"), icon: g.locked ? "check" : undefined, onSelect: () => s.setLocked("group", g.id, !g.locked) },
        "-", { label: t("Delete group (its icons stay on the desktop)"), icon: "trash", danger: true,
          onSelect: () => ui.confirm({ title: t("Delete group"), body: t("Delete “{name}”? Its icons stay on the desktop and go to Unsorted. Undo brings the group back.", { name: g.name }), yes: t("Delete"), danger: true, onYes: () => { s.removeGroup(g.id); setSel({ kind: "none" }); } }) }], t("Group"));
    } else if (target.kind === "widget") {
      setSel({ kind: "widget", id: target.id });
      const wl = !!ws?.widgets?.find((x) => x.id === target.id)?.locked;
      ui.menuAt(e, [{ label: t("Widget settings"), icon: "sliders", onSelect: () => openWidget(target.id) },
        { label: wl ? t("Unlock") : t("Lock in place"), icon: wl ? "check" : undefined, onSelect: () => s.setLocked("widget", target.id, !wl) }, "-",
        { label: t("Remove widget"), icon: "trash", danger: true, onSelect: () => { s.removeWidget(target.id); setSel({ kind: "none" }); ui.note(t("Widget removed. Ctrl+Z undoes it.")); } }], t("Widget"));
    } else {
      ui.menuAt(e, [{ label: t("Add widget"), icon: "widget", onSelect: openGallery }, { label: t("New group"), icon: "plus", onSelect: newGroup }, "-",
        { label: t("Zoom in"), icon: "zoomIn", onSelect: () => setZoom((z) => clampZoom(z * 1.25)) }, { label: t("Fit to window"), icon: "fit", onSelect: () => setZoom(1) }], t("Desktop"));
    }
  };

  // Zoom keys while this page shows: Ctrl+= / Ctrl+- / Ctrl+0. Delete removes the selected widget; Escape clears.
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement;
      if (["INPUT", "TEXTAREA", "SELECT"].includes(el.tagName) || document.querySelector(".ds-scrim, .ds-menu")) return;
      if (e.ctrlKey && (e.key === "=" || e.key === "+")) { e.preventDefault(); setZoom((z) => clampZoom(z * 1.25)); }
      else if (e.ctrlKey && e.key === "-") { e.preventDefault(); setZoom((z) => clampZoom(z / 1.25)); }
      else if (e.ctrlKey && e.key === "0") { e.preventDefault(); setZoom(1); }
      else if (e.key === "Escape" && sel.kind !== "none") { setSel({ kind: "none" }); }
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [sel.kind, setSel, setZoom]);

  const canvasSel = sel.kind === "group" ? sel.id : sel.kind === "widget" ? "w:" + sel.id : null;
  const onSelect = (id: string | null) => setSel(!id ? { kind: "none" } : id.startsWith("w:") ? { kind: "widget", id: id.slice(2) } : { kind: "group", id });
  const onItem = (id: string, add: boolean) => setSel((old) => toggleItem(old, id, add));
  const renameGroup = groups.find((g) => g.id === renaming);

  return (
    <div className="sh-page dk-page">
      <PageHead title={t("Desktop")} desc={t("This is your desktop. Click anything to select it, drag icons between groups, drag a group by its title bar.")}
        actions={<>
          <IconButton icon="zoomOut" label={`${t("Zoom out")} (Ctrl+-)`} disabled={zoom <= 1} onClick={() => setZoom((z) => clampZoom(z / 1.25))} />
          <button type="button" className="ds-btn subtle sm dk-zoom" data-tip={`${t("Reset zoom")} (Ctrl+0)`} aria-label={`${t("Zoom")}: ${Math.round(zoom * 100)}%. ${t("Reset zoom")}`} onClick={() => setZoom(1)}>{Math.round(zoom * 100)}%</button>
          <IconButton icon="zoomIn" label={`${t("Zoom in")} (Ctrl+=)`} disabled={zoom >= 3} onClick={() => setZoom((z) => clampZoom(z * 1.25))} />
          <Button kind="subtle" icon="fit" onClick={() => setZoom(1)}>{t("Fit to window")}</Button>
        </>} />
      <div className="dk-quick" role="toolbar" aria-label={t("Quick actions")}>
        <button type="button" className="dk-quick-btn" onClick={openGallery}><Icon name="widget" size={18} /><span>{t("Add widget")}</span></button>
        <button type="button" className="dk-quick-btn" onClick={newGroup}><Icon name="plus" size={18} /><span>{t("New group")}</span></button>
        <button type="button" className="dk-quick-btn" onClick={() => nav.go("island")}><Icon name="notch" size={18} /><span>{t("Notch & Island")}</span></button>
        <button type="button" className="dk-quick-btn" onClick={() => nav.go("appearance")}><Icon name="palette" size={18} /><span>{t("Change look")}</span></button>
        <button type="button" className="dk-quick-btn" onClick={() => nav.go("wallpapers")}><Icon name="image" size={18} /><span>{t("Wallpaper")}</span></button>
        <button type="button" className="dk-quick-btn" aria-haspopup="menu" onClick={(e) => arrangeMenu(e.currentTarget)}><Icon name="group" size={18} /><span>{t("Layout")}</span><Icon name="down" size={14} /></button>
      </div>
      <div className="dk-editor" role="application" aria-label={t("Your desktop. Drag icons between groups, drag a group by its title bar.")} aria-roledescription={t("Desktop editor")}>
        <ErrorBoundary name="studio:desktop-editor">
          <Canvas s={s} selected={canvasSel} onSelect={onSelect} editor={{ zoom, items: sel.kind === "items" ? sel.ids : [], onItem, onMenu }} />
        </ErrorBoundary>
        {selectionBar({ sel, setSel, groups, groupOf, moveItems, openGroup, openWidget, onRename: setRenaming })}
      </div>
      {renameGroup && <RenameDialog name={renameGroup.name} onCancel={() => setRenaming(null)} onSave={(n) => { s.renameGroup(renameGroup.id, n); setRenaming(null); }} />}
    </div>
  );

  /** Drawn by a plain call (not as a component), so it never remounts. */
  function selectionBar(p: { sel: Sel; setSel: (s: Sel) => void; groups: typeof groups; groupOf: typeof groupOf; moveItems: typeof moveItems; openGroup: (id: string) => void; openWidget: (id: string) => void; onRename: (id: string) => void }) {
    const x = p.sel;
    let kids: React.ReactNode;
    if (x.kind === "items" && x.ids.length) {
      const one = x.ids.length === 1 ? items.find((i) => i.id === x.ids[0]) : null;
      const g = p.groupOf(x.ids[0]);
      kids = <>
        {one ? <AppIcon item={one} size={24} /> : <Icon name="group" size={20} />}
        <span className="dk-sel-name" dir="auto">{one ? one.name : t("{n} icons selected", { n: x.ids.length })}</span>
        {one && <span className="ds-t-desc">{t("in {g}", { g: g ? g.name : t(UNSORTED.name) })}</span>}
        <span className="ds-grow" />
        <select className="ds-select" aria-label={t("Move to group")} value="" onChange={(e) => { if (e.target.value) p.moveItems(x.ids, e.target.value); }}>
          <option value="">{t("Move to…")}</option>
          {p.groups.filter((o) => !one || o.id !== g?.id).map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
        </select>
        {g && <Button kind="subtle" onClick={() => p.openGroup(g.id)}>{t("Open group page")}</Button>}
        <IconButton icon="close" label={t("Clear selection")} onClick={() => p.setSel({ kind: "none" })} />
      </>;
    } else if (x.kind === "group") {
      const g = p.groups.find((y) => y.id === x.id) ?? (x.id === UNSORTED.id ? UNSORTED : x.id === DUPES.id ? DUPES : null);
      if (g) {
        const fixed = g.id === UNSORTED.id || g.id === DUPES.id;
        kids = <>
          <span className="dk-dot" style={{ background: g.color }} />
          <span className="dk-sel-name" dir="auto">{fixed ? t(g.name) : g.name}</span>
          <span className="ds-t-desc">{t("{n} icons · group", { n: membersOf(s, g).length })}</span>
          <span className="ds-grow" />
          {!fixed && <Button kind="subtle" icon="pencil" onClick={() => p.onRename(g.id)}>{t("Rename")}</Button>}
          <Button kind="primary" icon="sliders" onClick={() => p.openGroup(g.id)}>{t("Edit group")}</Button>
        </>;
      }
    } else if (x.kind === "widget") {
      const w = s.widgets.find((y) => y.id === x.id);
      if (w) kids = <>
        <Icon name={w.kind} size={20} />
        <span className="dk-sel-name">{widgetLabel(w)}</span><span className="ds-t-desc">{t("Widget")}</span>
        <span className="ds-grow" />
        <Button kind="subtle" icon="trash" onClick={() => { s.removeWidget(w.id); p.setSel({ kind: "none" }); ui.note(t("Widget removed. Ctrl+Z undoes it.")); }}>{t("Remove")}</Button>
        <Button kind="primary" icon="sliders" onClick={() => p.openWidget(w.id)}>{t("Widget settings")}</Button>
      </>;
    }
    return (
      <div className="dk-selbar" role="region" aria-label={t("Selection")} aria-live="polite">
        {kids ?? <><Icon name="pointer" size={18} /><span className="ds-t-desc">{t("Nothing selected. Click a group, an icon or a widget to see what you can do with it. Ctrl+click picks several icons.")}</span></>}
      </div>
    );
  }
}

function RenameDialog({ name, onSave, onCancel }: { name: string; onSave: (n: string) => void; onCancel: () => void }) {
  const [v, setV] = useState(name);
  return (
    <Dialog title={t("Rename group")} icon="pencil" onCancel={onCancel}
      actions={<><Button kind="subtle" onClick={onCancel}>{t("Cancel")}</Button><Button kind="primary" disabled={!v.trim()} onClick={() => onSave(v.trim())}>{t("Save")}</Button></>}>
      <input className="ds-input" autoFocus dir="auto" maxLength={40} aria-label={t("Group name")} value={v} onChange={(e) => setV(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter" && v.trim()) onSave(v.trim()); }} />
    </Dialog>
  );
}
