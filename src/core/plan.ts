import { gridFit, resolveGrid } from "./coords";
import { cellToPoint, inferGridOrigin, type MonitorGrid } from "./grid";
import { monitorSignature } from "./identity";
import type { DesktopState, LayoutResult, Move, Plan, Point, Snapshot } from "./types";

export interface AdapterCapabilities { canWrite: boolean; label: string }

function same(a: Point, b: Point) {
  return a.x === b.x && a.y === b.y;
}

function blockersFor(state: DesktopState, caps: AdapterCapabilities, moves: Move[]): Plan["blockers"] {
  const b: Plan["blockers"] = [];
  if (state.view.autoArrange)
    b.push({ code: "auto-arrange-on", message: "Auto arrange is on, so Explorer ignores icon positions. Turn it off in the desktop's View menu first." });
  if (!caps.canWrite)
    b.push({ code: "adapter-read-only", message: `${caps.label} is read-only in this build. You can preview and simulate, but not apply.` });
  if (!moves.length) b.push({ code: "no-moves", message: "Everything is already in place." });
  return b;
}

/** Layout result -> concrete moves for the items the layout placed. Overflow items are left alone. */
export function planFromLayout(state: DesktopState, grid: MonitorGrid, layout: LayoutResult, caps: AdapterCapabilities): Plan {
  const byId = new Map(state.items.map((i) => [i.id, i]));
  const moves: Move[] = [];
  const unchanged: string[] = [];
  const missing: string[] = [];
  for (const [id, cell] of Object.entries(layout.placements)) {
    const it = byId.get(id);
    if (!it) { missing.push(id); continue; }
    const to = cellToPoint(grid, cell);
    if (same(to, it.position)) unchanged.push(id);
    else moves.push({ id, from: { ...it.position }, to });
  }
  // Items the layout does not manage must not sit on a target cell.
  const targets = new Set(moves.map((m) => `${m.to.x},${m.to.y}`));
  const managed = new Set(Object.keys(layout.placements));
  const warnings = [...layout.warnings];
  for (const it of state.items) {
    if (!managed.has(it.id) && targets.has(`${it.position.x},${it.position.y}`))
      warnings.push(`“${it.name}” is not part of the layout and occupies a target cell; Explorer may nudge one of them.`);
  }
  return {
    createdAt: new Date().toISOString(),
    monitorSignature: monitorSignature(state.monitors),
    moves, unchanged, missing,
    blockers: blockersFor(state, caps, moves),
    warnings,
  };
}

/**
 * Plan that puts items back where a snapshot recorded them. Items gone from the desktop are listed as
 * missing (never recreated). If spacing or monitors changed, positions are mapped by grid cell.
 */
/**
 * The grid a snapshot's positions really sit on. Snapshots taken by older versions after a scale change recorded
 * GetSpacing as reported (expressed for the system dpi, see coords.ts) with an origin inferred from it; both are
 * re-derived from the recorded positions when they don't fit. Snapshots whose grid fits are used as saved.
 */
export function snapshotGrid(snap: Pick<Snapshot, "spacing" | "gridOrigin" | "positions">): { spacing: Point; origin: Point } {
  const pts = Object.values(snap.positions);
  const g = resolveGrid(pts.map((position) => ({ position })), snap.spacing, undefined, 0);
  if (g.spacing.x === snap.spacing.x && g.spacing.y === snap.spacing.y) return { spacing: { ...snap.spacing }, origin: { ...snap.gridOrigin } };
  return { spacing: g.spacing, origin: { x: gridFit(pts.map((p) => p.x), g.spacing.x).offset, y: gridFit(pts.map((p) => p.y), g.spacing.y).offset } };
}

export function planFromSnapshot(state: DesktopState, snap: Snapshot, caps: AdapterCapabilities): Plan {
  const warnings: string[] = [];
  const sig = monitorSignature(state.monitors);
  const origin = inferGridOrigin(state);
  const sg = snapshotGrid(snap);
  const byCell = sg.spacing.x !== state.view.spacing.x || sg.spacing.y !== state.view.spacing.y;
  if (sig !== snap.monitorSignature) warnings.push("Monitors, resolution or scaling changed since this snapshot. Positions may land differently.");
  if (byCell) warnings.push("Icon spacing changed since this snapshot; restoring by grid cell instead of pixels.");
  const byId = new Map(state.items.map((i) => [i.id, i]));
  const moves: Move[] = [];
  const unchanged: string[] = [];
  const missing: string[] = [];
  for (const [id, p] of Object.entries(snap.positions)) {
    const it = byId.get(id);
    if (!it) { missing.push(id); continue; }
    const to = byCell
      ? {
          x: origin.x + Math.round((p.x - sg.origin.x) / sg.spacing.x) * state.view.spacing.x,
          y: origin.y + Math.round((p.y - sg.origin.y) / sg.spacing.y) * state.view.spacing.y,
        }
      : { ...p };
    if (same(to, it.position)) unchanged.push(id);
    else moves.push({ id, from: { ...it.position }, to });
  }
  if (missing.length) warnings.push(`${missing.length} item(s) from the snapshot are no longer on the desktop and will be skipped.`);
  const newcomers = state.items.filter((i) => !(i.id in snap.positions));
  if (newcomers.length) warnings.push(`${newcomers.length} item(s) are newer than the snapshot and stay where they are.`);
  return { createdAt: new Date().toISOString(), monitorSignature: sig, moves, unchanged, missing, blockers: blockersFor(state, caps, moves), warnings };
}
