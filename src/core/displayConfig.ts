// A display configuration: which screens, where, how big, at what scale, and the icon grid Explorer uses on them.
// Two readings with the same signature lay out the same way, so a layout remembered for a signature can be put back
// exactly (see layoutMemory.ts).
import type { DesktopState, Monitor } from "./types";

const rect = (r: { x: number; y: number; w: number; h: number }) => `${r.x},${r.y},${r.w}x${r.h}`;

function monitorPart(m: Monitor): string {
  const orient = m.bounds.h > m.bounds.w ? "P" : "L";
  return `${m.id}${m.primary ? "*" : ""}:${rect(m.bounds)}:${rect(m.work)}@${m.dpi}${orient}`;
}

/**
 * Stable signature of the display configuration: every monitor's identity (Windows' display name), bounds, work area
 * (taskbar), dpi, orientation and the primary flag, in a fixed order, plus Explorer's grid (spacing and icon size).
 * Icon positions are not part of it.
 */
export function displaySignature(state: Pick<DesktopState, "monitors" | "view">): string {
  const mons = [...state.monitors].sort((a, b) => a.id.localeCompare(b.id) || a.bounds.x - b.bounds.x || a.bounds.y - b.bounds.y).map(monitorPart);
  return `${mons.join("|")}#${state.view.spacing.x}x${state.view.spacing.y}i${state.view.iconSize}`;
}

/** Same screens and grid, positions aside. */
export const sameDisplay = (a: Pick<DesktopState, "monitors" | "view">, b: Pick<DesktopState, "monitors" | "view">) => displaySignature(a) === displaySignature(b);

/** Short label for the main screen of a configuration: "3840×2160 · 150 %" (+ "· 2 screens"). */
export function displayLabel(state: Pick<DesktopState, "monitors">): string {
  const m = state.monitors.find((x) => x.primary) ?? state.monitors[0];
  if (!m) return "";
  const pct = Math.round((m.dpi / 96) * 100);
  return `${m.bounds.w}×${m.bounds.h} · ${pct} %${state.monitors.length > 1 ? ` · ${state.monitors.length}` : ""}`;
}

/** Positions part of a reading, to tell whether two readings in a row agree (Explorer finished re-laying icons). */
export function positionsKey(state: Pick<DesktopState, "items">): string {
  return state.items.map((i) => `${i.id}@${i.position.x},${i.position.y}`).sort().join("|");
}
