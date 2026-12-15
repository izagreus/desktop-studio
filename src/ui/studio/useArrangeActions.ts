// Arrangement actions: how groups are laid out (columns, icons per row), and moving or resizing one group.
import type { Dispatch, MutableRefObject, SetStateAction } from "react";
import type { Group, LayoutOptions, LayoutResult } from "../../core/types";

export interface ArrangeDeps {
  layout: LayoutResult | null;
  updateGroups: (fn: (g: Group[]) => Group[], key?: string) => void;
  setOpts: Dispatch<SetStateAction<LayoutOptions>>;
  /** Next apply without the debounce. */
  immediate: MutableRefObject<boolean>;
  changed: (key?: string | false) => void;
}

export function useArrangeActions({ layout, updateGroups, setOpts, immediate, changed }: ArrangeDeps) {
  const setArrange = (patch: Partial<LayoutOptions>) => {
    updateGroups((gs) => gs.map(({ pin: _p, ...g }) => (g.locked && _p ? { ...g, pin: _p } : g))); // follow the new arrangement (locked ones stay)
    setOpts((o) => ({ ...o, ...patch, kind: "panels" }));
    immediate.current = true; // a button click, not a slider drag: no debounce
    changed(false);
  };
  /** Icons per row for every group: widths set by resizing one group are dropped so all groups match. */
  const setIconsPerRow = (n: number) => {
    const w = Math.max(2, Math.min(8, Math.round(n)));
    updateGroups((gs) => gs.map(({ pin: _p, width: _w, ...g }) => g), "perrow");
    setOpts((o) => ({ ...o, panelWidth: w, kind: "panels" }));
    changed(false);
  };
  /** Moving one group keeps the others where they are. */
  const freezeOthers = (gs: Group[], id: string) =>
    gs.map((g) => {
      if (g.id === id || g.pin) return g;
      const f = layout?.frames.find((x) => x.groupId === g.id);
      return f ? { ...g, pin: { col: f.cells.x, row: f.cells.y - 1 } } : g;
    });
  const pinGroup = (id: string, pin: { col: number; row: number }) => { updateGroups((gs) => freezeOthers(gs, id).map((g) => (g.id === id ? { ...g, pin } : g))); changed(false); };
  const resizeGroup = (id: string, width: number) => { updateGroups((gs) => gs.map((g) => (g.id === id ? { ...g, width } : g)), "width:" + id); changed(false); };
  const tidyUp = () => { updateGroups((gs) => gs.map(({ pin: _p, width: _w, ...g }) => g)); changed(false); };
  return { setArrange, setIconsPerRow, pinGroup, resizeGroup, tidyUp };
}
