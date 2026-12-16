// Group actions: name, colour, icon, sorting rules, order, which icons are in which group. Each is one Undo step
// (`mark`); the ones that change where icons go also ask for the desktop to be arranged again (`changed`).
import type { Dispatch, SetStateAction } from "react";
import { applyRules, parseRules, sortLoose, suggestWorkspace } from "../../core/categorize";
import { t } from "../../core/i18n";
import { allPlacedGroups, splitPlacedGroups } from "../../core/layout";
import { deleteGroup, markManual, setSmart } from "../../core/smart";
import { newId } from "../../core/snapshots";
import type { DesktopState, Group, Workspace } from "../../core/types";

export const SWATCHES = ["#3d8bff", "#2bb673", "#e5534b", "#c678dd", "#d19a66", "#e2b93d", "#56b6c2", "#8a8f98"];

export interface GroupDeps {
  state: DesktopState | null;
  workspace: Workspace | null;
  setWorkspace: Dispatch<SetStateAction<Workspace | null>>;
  /** Remembers the current setup as one Undo step (same key a moment apart: one step). */
  mark: (key?: string) => void;
  /** A change that moves icons: arrange again. false = the Undo step was already taken. */
  changed: (key?: string | false) => void;
}

export function useGroupActions({ state, workspace, setWorkspace, mark, changed }: GroupDeps) {
  const updateGroups = (fn: (g: Group[]) => Group[], key = "") => { mark(key); editGroups(fn); };
  const editGroups = (fn: (g: Group[]) => Group[]) => setWorkspace((ws) => (ws ? { ...ws, groups: fn(ws.groups.map((g) => ({ ...g }))) } : ws));
  /** Like updateGroups, with the app's own groups (Unsorted, Duplicates, Temporary files) in the list too: moving and
   *  resizing work on them as on any group. */
  const updatePlaces = (fn: (g: Group[]) => Group[], key = "") => { mark(key); setWorkspace((ws) => (ws ? splitPlacedGroups(ws, fn(allPlacedGroups(ws))) : ws)); };
  const setGroupIcon = (id: string, icon: string | undefined) => updateGroups((gs) => gs.map((g) => (g.id === id ? { ...g, icon } : g)), "icon:" + id);
  /** The icon's own colour; undefined = the group's colour again. */
  const setGroupIconColor = (id: string, color: string | undefined) => updateGroups((gs) => gs.map((g) => {
    if (g.id !== id) return g;
    const next: Group = { ...g, iconColor: color };
    if (!color) delete next.iconColor;
    return next;
  }), "icon-color:" + id);
  const setGroupRules = (id: string, text: string) => updateGroups((gs) => gs.map((g) => {
    if (g.id !== id) return g;
    const rules = parseRules(text);
    const next: Group = { ...g, rules };
    if (!rules.length) delete next.rules;
    return next;
  }));
  /** Moves icons already on the desktop that a rule fits; returns how many. */
  const sortByRules = (): number => {
    if (!workspace || !state) return 0;
    const r = applyRules(workspace, state.items);
    if (r.moved) { mark(); setWorkspace(r.workspace); }
    return r.moved;
  };
  const renameGroup = (id: string, name: string) => updateGroups((gs) => gs.map((g) => (g.id === id ? { ...g, name: name.trim() || g.name } : g)));
  // A colour picked by hand stays, even when a look later gives the other groups their old colours back.
  const recolorGroup = (id: string, color: string) => { mark("color:" + id); setWorkspace((ws) => {
    if (!ws) return ws;
    const { [id]: _mine, ...before } = ws.colorsBefore ?? {};
    return { ...ws, groups: ws.groups.map((g) => (g.id === id ? { ...g, color } : g)), ...(ws.colorsBefore ? { colorsBefore: before } : {}) };
  }); };
  const addGroup = () => {
    const id = newId("group");
    // A new group is manual: it gets only what the user puts in it until "Auto-sort new icons" is switched on.
    updateGroups((gs) => [...gs, { id, name: t("New group"), color: SWATCHES[gs.length % SWATCHES.length], order: gs.length, itemOrder: [], auto: false }]);
    return id;
  };
  const removeGroup = (id: string) => {
    mark();
    setWorkspace((ws) => (ws ? deleteGroup(ws, id) : ws));
    changed(false);
  };
  const moveGroup = (id: string, beforeId: string | null) => {
    updateGroups((gs) => {
      const sorted = [...gs].sort((a, b) => a.order - b.order);
      const g = sorted.find((x) => x.id === id)!;
      const rest = sorted.filter((x) => x.id !== id);
      const at = beforeId ? rest.findIndex((x) => x.id === beforeId) : rest.length;
      rest.splice(at < 0 ? rest.length : at, 0, g);
      return rest.map((x, i) => ({ ...x, order: i }));
    });
    changed(false);
  };
  const assignItem = (itemId: string, groupId: string, beforeItemId: string | null = null) => {
    mark();
    setWorkspace((ws) => {
      if (!ws || !state) return ws;
      const groups = ws.groups.map((g) => {
        const order = g.itemOrder.filter((x) => x !== itemId);
        if (g.id !== groupId) return { ...g, itemOrder: order };
        const members = state.items.filter((i) => i.id !== itemId && ws.assignments[i.id] === g.id).map((i) => i.id);
        const base = [...order, ...members.filter((m) => !order.includes(m))];
        const at = beforeItemId ? base.indexOf(beforeItemId) : base.length;
        base.splice(at < 0 ? base.length : at, 0, itemId);
        return { ...g, itemOrder: base };
      });
      return markManual({ ...ws, groups, assignments: { ...ws.assignments, [itemId]: groupId } }, [itemId]);
    });
    changed(false);
  };
  /** Icons with no group (Other) go into groups by their type; a deleted kind's group comes back. Other groups stay. */
  const sortLooseIcons = (): number => {
    if (!workspace || !state) return 0;
    const ids = new Set(workspace.groups.map((g) => g.id));
    const loose = state.items.filter((i) => !ids.has(workspace.assignments[i.id]) && !workspace.manual?.[i.id]);
    const r = sortLoose(workspace, loose);
    if (!r.moved) return 0;
    mark();
    setWorkspace(r.workspace);
    changed(false);
    return r.moved;
  };
  /** "Auto-sort new icons" on or off (and, when given, the kinds it receives). Moves no icon: only new ones are sorted. */
  const setGroupSmart = (id: string, on: boolean, categories?: string[]) => { mark("smart:" + id); setWorkspace((ws) => (ws ? setSmart(ws, id, on, categories) : ws)); };
  const resetGroups = () => {
    if (!state) return;
    mark();
    setWorkspace((ws) => ({ ...suggestWorkspace(state.items), style: ws?.style, widgets: ws?.widgets }));
    changed(false);
  };
  return { updateGroups, updatePlaces, setGroupIcon, setGroupIconColor, setGroupRules, setGroupSmart, sortByRules, renameGroup, recolorGroup, addGroup, removeGroup, moveGroup, assignItem, sortLooseIcons, resetGroups };
}
