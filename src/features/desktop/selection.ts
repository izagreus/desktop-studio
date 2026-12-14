// What is selected on the Desktop page, and zoom limits. Pure.
export type Sel = { kind: "none" } | { kind: "group"; id: string } | { kind: "widget"; id: string } | { kind: "items"; ids: string[] };

export const ZOOM_MIN = 1;
export const ZOOM_MAX = 3;
/** Zoom stays between fit (1) and 3x, rounded so repeated steps land back on 100%. */
export const clampZoom = (z: number) => Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, Math.round(z * 100) / 100));

/** Ctrl/Shift-click: add or remove one icon; a plain click selects only it. */
export function toggleItem(old: Sel, id: string, additive: boolean): Sel {
  if (!additive) return { kind: "items", ids: [id] };
  const ids = old.kind === "items" ? (old.ids.includes(id) ? old.ids.filter((x) => x !== id) : [...old.ids, id]) : [id];
  return ids.length ? { kind: "items", ids } : { kind: "none" };
}
