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

  let writeError: unknown = null;
  let applied = 0;
  try {
    for (let i = 0; i < live.length; i += batchSize) {
      const batch = live.slice(i, i + batchSize).map((m) => ({ id: m.id, to: m.to }));
      await withRetry(() => adapter.setPositions(batch), retries, log);
      applied += batch.length;
    }
  } catch (e) {
    writeError = e;
    log.push(`Write failed after ${applied} move(s): ${(e as Error).message}`);
  }

  // Verification read can fail too (Explorer gone, RPC error). Treat that like a write failure:
  // we cannot prove the moves landed, so roll back to the snapshot.
  let failures: ApplyResult["failures"] = [];
  if (!writeError) {
    try {
      failures = verify(await withRetry(() => adapter.read(), retries, log), live);
    } catch (e) {
      writeError = e;
      log.push(`Could not read the desktop to verify ${applied} move(s): ${(e as Error).message}`);
    }
  }
  if (!writeError && !failures.length) {
    log.push(`Applied and verified ${applied} move(s).`);
    return { status: "applied", beforeSnapshotId: before.id, applied, failures, log };
  }
  if (failures.length) log.push(`${failures.length} item(s) did not land where planned. Rolling back.`);

  // Rollback: put every item we may have touched back to the snapshot position.
  const back = live.map((m) => ({ id: m.id, to: before.positions[m.id] }));
  try {
    for (let i = 0; i < back.length; i += batchSize) await withRetry(() => adapter.setPositions(back.slice(i, i + batchSize)), retries, log);
    const left = verify(await withRetry(() => adapter.read(), retries, log), back);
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
