// Look actions: the shared look, one group's or widget's own look, and the suggested looks. They never move icons.
import type { Dispatch, SetStateAction } from "react";
import { normalizeStyle, type GroupStyle, type LookPreset, type PanelStyle } from "../../core/style";
import type { Group, Workspace } from "../../core/types";
import { widgetKey } from "../../platform/desktopLayer";

export interface LookDeps {
  setWorkspace: Dispatch<SetStateAction<Workspace | null>>;
  /** Remembers the current setup as one Undo step (same key a moment apart: one step). */
  mark: (key?: string) => void;
}

export function useLookActions({ setWorkspace, mark }: LookDeps) {
  const setStyle = (patch: Partial<PanelStyle>) => { mark("style:" + Object.keys(patch).sort().join()); restyle(patch); };
  const restyle = (patch: Partial<PanelStyle>) => setWorkspace((ws) => (ws ? { ...ws, style: normalizeStyle({ ...normalizeStyle(ws.style), ...patch }) } : ws));
  /** Change the style of one group or widget ("w:<id>"). */
  const editStyle = (id: string, fn: (s: GroupStyle | undefined) => GroupStyle | undefined, key = "style:" + id) => { mark(key); setWorkspace((ws) => (ws ? {
    ...ws,
    groups: ws.groups.map((g) => (g.id === id ? { ...g, style: fn(g.style) } : g)),
    ...(ws.widgets ? { widgets: ws.widgets.map((w) => (widgetKey(w.id) === id ? { ...w, style: fn(w.style) } : w)) } : {}),
  } : ws)); };
  const setGroupStyle = (id: string, patch: GroupStyle) => editStyle(id, (st) => ({ ...(st ?? {}), ...patch }), `style:${id}:${Object.keys(patch).sort().join()}`);
  /** A suggested look in one step (one Undo). For All groups it also clears the groups' own look values, so every
   *  group shows it, and a palette recolours the groups in order; for one group it sets only that group. */
  const applyPreset = (p: LookPreset, groupId?: string) => {
    if (groupId) return editStyle(groupId, (st) => ({ ...(st ?? {}), ...p.style }), "");
    const keys = Object.keys(p.style);
    const clean = <T extends { style?: GroupStyle }>(x: T): T => {
      if (!x.style) return x;
      const rest = Object.fromEntries(Object.entries(x.style).filter(([k]) => !keys.includes(k))) as GroupStyle;
      return { ...x, style: Object.keys(rest).length ? rest : undefined };
    };
    mark();
    setWorkspace((ws) => {
      if (!ws) return ws;
      const order = [...ws.groups].sort((a, b) => a.order - b.order).map((g) => g.id);
      // A palette keeps the groups' own colours aside the first time; a look without one gives them back.
      const before = ws.colorsBefore ?? Object.fromEntries(ws.groups.map((g) => [g.id, g.color]));
      const color = (g: Group) => (p.palette ? p.palette[order.indexOf(g.id) % p.palette.length] : ws.colorsBefore?.[g.id] ?? g.color);
      const { colorsBefore: _old, ...rest } = ws;
      return {
        ...rest,
        ...(p.palette ? { colorsBefore: before } : {}),
        style: normalizeStyle({ ...normalizeStyle(ws.style), ...p.style }),
        groups: ws.groups.map((g) => clean({ ...g, color: color(g) })),
        ...(ws.widgets ? { widgets: ws.widgets.map(clean) } : {}),
      };
    });
  };
  const resetGroupStyle = (groupId: string, keys?: (keyof PanelStyle)[]) =>
    editStyle(groupId, (st) => {
      if (!keys) return undefined;
      const next = { ...(st ?? {}) } as Record<string, unknown>;
      for (const k of keys) delete next[k];
      return next as GroupStyle;
    });
  return { setStyle, setGroupStyle, applyPreset, resetGroupStyle };
}
