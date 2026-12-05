import { AdapterError, type DesktopAdapter } from "./adapter";
import { inferGridOrigin, snapPoint } from "./grid";
import { monitorSignature } from "./identity";
import { planFromSnapshot } from "./plan";
import { snapshotFromState, type SnapshotStore } from "./snapshots";
import type { DesktopState, Move, Plan, Point } from "./types";

export type ApplyStatus = "applied" | "blocked" | "stale" | "rolled-back" | "rollback-failed";

export interface ApplyResult {
  status: ApplyStatus;
  beforeSnapshotId?: string;
  applied: number;
  failures: { id: string; expected: Point; actual: Point | null }[];
  log: string[];
}

export interface ApplyOptions {
  batchSize?: number;
  /** Retries after a "disconnected" error (Explorer restart). */
  retries?: number;
  /** Blockers that the caller has explicitly accepted (e.g. "no-moves" for an undo). */
  ignore?: Plan["blockers"][number]["code"][];
}

async function withRetry<T>(fn: () => Promise<T>, retries: number, log: string[]): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    try {
      return await fn();
    } catch (e) {
      if (e instanceof AdapterError && e.code === "disconnected" && attempt < retries) {
        log.push("Desktop connection lost (Explorer restart?) — reconnecting and retrying.");
        continue;
      }
      throw e;
    }
  }
}

function expectedPosition(state: DesktopState, to: Point): Point {
  return state.view.snapToGrid ? snapPoint(inferGridOrigin(state), state.view.spacing, to) : to;
}

function verify(state: DesktopState, moves: { id: string; to: Point }[]) {
  const byId = new Map(state.items.map((i) => [i.id, i]));
  const failures: ApplyResult["failures"] = [];
  for (const m of moves) {
    const it = byId.get(m.id);
    const exp = expectedPosition(state, m.to);
    if (!it || it.position.x !== exp.x || it.position.y !== exp.y) failures.push({ id: m.id, expected: exp, actual: it ? it.position : null });
  }
  return failures;
}

type Step = { id: string; to: Point };

/**
 * Order moves so no icon is ever sent to a spot another icon holds at that moment. Explorer on Windows 10 (with
 * "Align icons to grid") does not stack two icons: it bumps the moved one to the next free spot, so a plain
 * batch scrambled the desktop there. Icons whose target is free go first; a ring of icons that wait on each other
 * is broken by parking one of them on a free spot first (that icon then appears twice). An icon the plan does not
 * move that sits on a target is left alone; that one move goes last and may be bumped.
 */
export function orderMoves(state: DesktopState, moves: Step[]): Step[] {
  const origin = inferGridOrigin(state);
  const { spacing } = state.view;
  const at = (p: Point) => (state.view.snapToGrid ? snapPoint(origin, spacing, p) : p);
  const key = (p: Point) => { const q = at(p); return `${q.x},${q.y}`; };
  const occ = new Map<string, string>(); // spot -> id of the icon there now
  const pos = new Map<string, Point>();
  for (const it of state.items) { occ.set(key(it.position), it.id); pos.set(it.id, it.position); }
  const targets = new Set(moves.map((m) => key(m.to)));
  const moving = new Set(moves.map((m) => m.id));
  const go = (out: Step[], id: string, to: Point) => {
    const from = pos.get(id);
    if (from && occ.get(key(from)) === id) occ.delete(key(from));
    occ.set(key(to), id);
    pos.set(id, to);
    out.push({ id, to });
  };
  // Free spots for parking: grid points on the screens, from the bottom-right corner, never a target.
  let parking: Point[] | null = null;
  const park = (): Point | null => {
    parking ??= state.monitors.flatMap((m) => {
      const out: Point[] = [];
      const x0 = m.work.x - state.view.origin.x, y0 = m.work.y - state.view.origin.y;
      const c0 = Math.ceil((x0 - origin.x) / spacing.x), c1 = Math.floor((x0 + m.work.w - origin.x) / spacing.x) - 1;
      const r0 = Math.ceil((y0 - origin.y) / spacing.y), r1 = Math.floor((y0 + m.work.h - origin.y) / spacing.y) - 1;
      for (let c = c1; c >= c0; c--) for (let r = r1; r >= r0; r--) out.push({ x: origin.x + c * spacing.x, y: origin.y + r * spacing.y });
      return out;
    });
    return parking.find((p) => !occ.has(key(p)) && !targets.has(key(p))) ?? null;
  };
  const out: Step[] = [];
  let pending = [...moves];
  while (pending.length) {
    const ready = pending.filter((m) => { const who = occ.get(key(m.to)); return !who || who === m.id; });
    if (ready.length) {
      for (const m of ready) {
        const who = occ.get(key(m.to));
        if (!who || who === m.id) go(out, m.id, m.to);
      }
      const done = new Set(out.map((x) => x.id));
      pending = pending.filter((m) => !(done.has(m.id) && pos.get(m.id) === m.to));
      continue;
    }
    // Everything left waits on another icon. One that waits on an icon the plan moves: park that icon.
    const ring = pending.find((m) => moving.has(occ.get(key(m.to))!));
    const spot = ring && park();
    if (ring && spot) { go(out, occ.get(key(ring.to))!, spot); continue; }
    // Held by icons the plan does not move (or no free spot at all): send the rest as they are.
    for (const m of pending) go(out, m.id, m.to);
    break;
  }
  return out;
}

/** Batches in order, never the same icon twice in one call (Explorer gets one position per icon per call). */
function batchesOf(steps: Step[], size: number): Step[][] {
  const out: Step[][] = [];
  let cur: Step[] = [];
  for (const st of steps) {
    if (cur.length >= size || cur.some((c) => c.id === st.id)) { out.push(cur); cur = []; }
    cur.push(st);
  }
  if (cur.length) out.push(cur);
  return out;
}

/** Write the moves in a safe order, then up to two repair passes for icons that still did not land. */
async function place(adapter: DesktopAdapter, start: DesktopState, moves: Step[], batchSize: number, retries: number, log: string[]) {
  let state = start;
  let todo = moves;
  let failures: ApplyResult["failures"] = [];
  for (let pass = 0; pass < 3 && todo.length; pass++) {
    let written = 0;
    for (const b of batchesOf(orderMoves(state, todo), batchSize)) {
      try { await withRetry(() => adapter.setPositions(b), retries, log); } catch (e) { throw new Error(`Write failed after ${written} move(s): ${(e as Error).message}`); }
      written += b.length;
    }
    try { state = await withRetry(() => adapter.read(), retries, log); } catch (e) { throw new Error(`Could not read the desktop to verify ${written} move(s): ${(e as Error).message}`); }
    failures = verify(state, moves);
    if (failures.length && pass < 2) log.push(`${failures.length} icon(s) did not land yet; placing them again.`);
    const missed = new Set(failures.map((f) => f.id));
    todo = moves.filter((m) => missed.has(m.id));
  }
  return failures;
}

/**
 * Transactional apply: fresh read -> staleness check -> "before" snapshot -> batched writes -> verify.
 * Any write error or verification mismatch rolls every touched item back to the snapshot.
 */
export async function applyPlan(adapter: DesktopAdapter, plan: Plan, store: SnapshotStore, opts: ApplyOptions = {}): Promise<ApplyResult> {
  const { batchSize = 16, retries = 2, ignore = [] } = opts;
  const log: string[] = [];
  const blockers = plan.blockers.filter((b) => !ignore.includes(b.code));
  if (blockers.length) return { status: "blocked", applied: 0, failures: [], log: blockers.map((b) => b.message) };

  const fresh = await withRetry(() => adapter.read(), retries, log);
  if (fresh.view.autoArrange) return { status: "blocked", applied: 0, failures: [], log: ["Auto arrange turned on since the plan was made."] };
  if (monitorSignature(fresh.monitors) !== plan.monitorSignature)
    return { status: "stale", applied: 0, failures: [], log: ["Monitors changed since the plan was made. Re-scan and preview again."] };
  const byId = new Map(fresh.items.map((i) => [i.id, i]));
  const live: Move[] = [];
  for (const m of plan.moves) {
    const it = byId.get(m.id);
    if (!it) { log.push(`Skipped ${m.id}: no longer on the desktop.`); continue; }
    if (it.position.x !== m.from.x || it.position.y !== m.from.y)
      return { status: "stale", applied: 0, failures: [], log: [`“${it.name}” moved since the plan was made. Re-scan and preview again.`] };
    live.push(m);
  }

  const before = snapshotFromState(fresh, `Before apply ${new Date().toLocaleString()}`, "before-apply");
  await store.save(before);
  log.push(`Saved rollback snapshot ${before.id}.`);

  // A write error or a failed verification read (Explorer gone, RPC error) means we cannot prove the moves
  // landed, so the desktop goes back to the snapshot.
  let writeError: unknown = null;
  let failures: ApplyResult["failures"] = [];
  const applied = live.length;
  try {
    failures = await place(adapter, fresh, live.map((m) => ({ id: m.id, to: m.to })), batchSize, retries, log);
  } catch (e) {
    writeError = e;
    log.push((e as Error).message);
  }
  // A few icons that cannot land (an icon the layout does not manage sits on their spot) do not undo the rest.
  const few = Math.max(1, Math.floor(live.length * 0.1));
  if (!writeError && failures.length <= few) {
    log.push(failures.length ? `Applied ${applied - failures.length} move(s); ${failures.length} icon(s) could not land.` : `Applied and verified ${applied} move(s).`);
    return { status: "applied", beforeSnapshotId: before.id, applied: applied - failures.length, failures, log };
  }
  if (failures.length) log.push(`${failures.length} item(s) did not land where planned. Rolling back.`);

  // Rollback: put every item we may have touched back to the snapshot position (in the same safe order).
  const back = live.map((m) => ({ id: m.id, to: before.positions[m.id] }));
  try {
    const now = await withRetry(() => adapter.read(), retries, log);
    const left = await place(adapter, now, back, batchSize, retries, log);
    if (left.length) {
      log.push(`Rollback incomplete for ${left.length} item(s). Snapshot ${before.id} is kept for a manual restore.`);
      return { status: "rollback-failed", beforeSnapshotId: before.id, applied, failures: left, log };
    }
    log.push("Rolled back to the snapshot.");
    return { status: "rolled-back", beforeSnapshotId: before.id, applied, failures, log };
  } catch (e) {
    log.push(`Rollback failed: ${(e as Error).message}. Snapshot ${before.id} is kept for a manual restore.`);
    return { status: "rollback-failed", beforeSnapshotId: before.id, applied, failures, log };
  }
}

/** Undo history: each successful apply pushes its "before" snapshot; undo restores it (and is itself undoable). */
export class History {
  private undoStack: string[] = [];
  private redoStack: string[] = [];
  constructor(private adapter: DesktopAdapter, private store: SnapshotStore) {}
  get canUndo() { return this.undoStack.length > 0; }
  get canRedo() { return this.redoStack.length > 0; }

  async apply(plan: Plan, opts?: ApplyOptions): Promise<ApplyResult> {
    const r = await applyPlan(this.adapter, plan, this.store, opts);
    if (r.status === "applied" && r.beforeSnapshotId) { this.undoStack.push(r.beforeSnapshotId); this.redoStack = []; }
    return r;
  }

  private async restore(snapshotId: string, opts?: ApplyOptions) {
    const snap = await this.store.get(snapshotId);
    if (!snap) throw new Error(`Snapshot ${snapshotId} not found.`);
    const state = await this.adapter.read();
    return applyPlan(this.adapter, planFromSnapshot(state, snap, this.adapter.capabilities()), this.store, { ...opts, ignore: ["no-moves"] });
  }

  /** Pop from one stack, restore, and push onto the other. Any failure or exception leaves `from` untouched. */
  private async step(from: string[], to: string[], opts?: ApplyOptions): Promise<ApplyResult | null> {
    const id = from[from.length - 1];
    if (!id) return null;
    const r = await this.restore(id, opts); // may throw: entry is still on `from`
    if (r.status === "applied" && r.beforeSnapshotId) {
      from.pop();
      to.push(r.beforeSnapshotId);
    }
    return r;
  }

  undo(opts?: ApplyOptions) { return this.step(this.undoStack, this.redoStack, opts); }
  redo(opts?: ApplyOptions) { return this.step(this.redoStack, this.undoStack, opts); }
}
