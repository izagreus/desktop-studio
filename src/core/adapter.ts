import { inferGridOrigin, snapPoint } from "./grid";
import type { AdapterCapabilities } from "./plan";
import type { DesktopState, Point } from "./types";

export type AdapterErrorCode = "disconnected" | "read-only" | "not-available" | "write-failed";

export class AdapterError extends Error {
  constructor(public code: AdapterErrorCode, message: string) {
    super(message);
    this.name = "AdapterError";
  }
}

/** Boundary to the desktop. The real Explorer adapter (Rust) implements the same contract. */
export interface DesktopAdapter {
  capabilities(): AdapterCapabilities;
  read(): Promise<DesktopState>;
  /** Positions are view client pixels. Must be all-or-error per call; the engine verifies afterwards. */
  setPositions(moves: { id: string; to: Point }[]): Promise<void>;
}

export interface MockFaults {
  /** One-shot: throw write-failed after this many successful single moves, then behave normally. */
  failAfterMoves?: number;
  /** Silently ignore moves for these ids (like Explorer rejecting a point). */
  ignoreIds?: string[];
  /** Next N calls throw "disconnected" (Explorer restart); the adapter recovers afterwards. */
  disconnectNext?: number;
  /** Make rollback fail too, to test the worst case. */
  failAllWrites?: boolean;
  /** The next N reads after a successful write throw a non-retryable error (verification read fails). */
  failReadsAfterWrite?: number;
  /** Like Explorer on Windows 10 with "Align icons to grid": an icon sent to a spot another icon holds lands on the
   *  nearest free spot below it (then to the right) instead. */
  bumpOnCollision?: boolean;
}

/**
 * In-memory desktop that behaves like Explorer where it matters for safety:
 * auto-arrange ignores positions, snap-to-grid rounds them, restarts drop the connection.
 */
export class MockDesktopAdapter implements DesktopAdapter {
  private state: DesktopState;
  private moved = 0;
  public writeLog: { id: string; to: Point }[][] = [];
  constructor(initial: DesktopState, public faults: MockFaults = {}, private writable = true) {
    this.state = structuredClone({ ...initial, source: "mock" });
  }
  capabilities(): AdapterCapabilities {
    return { canWrite: this.writable, label: "Mock desktop" };
  }
  private checkConnection() {
    if (this.faults.disconnectNext && this.faults.disconnectNext > 0) {
      this.faults.disconnectNext--;
      throw new AdapterError("disconnected", "The desktop view went away (Explorer restarted).");
    }
  }
  private wroteSinceRead = false;
  async read(): Promise<DesktopState> {
    this.checkConnection();
    if (this.wroteSinceRead && this.faults.failReadsAfterWrite) {
      this.faults.failReadsAfterWrite--;
      this.wroteSinceRead = false;
      throw new AdapterError("not-available", "Simulated read failure after write.");
    }
    this.wroteSinceRead = false;
    return structuredClone({ ...this.state, capturedAt: new Date().toISOString() });
  }
  async setPositions(moves: { id: string; to: Point }[]): Promise<void> {
    this.checkConnection();
    if (!this.writable) throw new AdapterError("read-only", "Adapter is read-only.");
    if (this.faults.failAllWrites) throw new AdapterError("write-failed", "Simulated write failure.");
    this.writeLog.push(structuredClone(moves));
    this.wroteSinceRead = true;
    if (this.state.view.autoArrange) return; // Explorer silently ignores positions under auto-arrange.
    const origin = inferGridOrigin(this.state);
    for (const m of moves) {
      if (this.faults.failAfterMoves !== undefined && this.moved >= this.faults.failAfterMoves) {
        this.faults.failAfterMoves = undefined;
        throw new AdapterError("write-failed", `Simulated failure after ${this.moved} moves.`);
      }
      const it = this.state.items.find((i) => i.id === m.id);
      if (!it) throw new AdapterError("write-failed", `Item ${m.id} is gone.`);
      if (this.faults.ignoreIds?.includes(m.id)) continue;
      let to = this.state.view.snapToGrid ? snapPoint(origin, this.state.view.spacing, m.to) : { ...m.to };
      if (this.faults.bumpOnCollision) {
        const { x: sx, y: sy } = this.state.view.spacing;
        const held = (p: Point) => this.state.items.some((o) => o !== it && o.position.x === p.x && o.position.y === p.y);
        const start = to;
        for (let k = 1; held(to) && k < 400; k++) to = { x: start.x + sx * Math.floor(k / 20), y: start.y + sy * (k % 20) };
      }
      it.position = to;
      this.moved++;
    }
  }
  // Test helpers -----------------------------------------------------------
  peek(): DesktopState {
    return structuredClone(this.state);
  }
  removeItem(id: string) {
    this.state.items = this.state.items.filter((i) => i.id !== id);
  }
  moveExternally(id: string, to: Point) {
    const it = this.state.items.find((i) => i.id === id);
    if (it) it.position = { ...to };
  }
  setAutoArrange(on: boolean) {
    this.state.view.autoArrange = on;
  }
}

/** Fixture adapter: read-only view of a static state (browser dev mode, tests). */
export class FixtureAdapter implements DesktopAdapter {
  constructor(private state: DesktopState, private label = "Sample desktop") {}
  capabilities(): AdapterCapabilities {
    return { canWrite: false, label: this.label };
  }
  async read() {
    return structuredClone(this.state);
  }
  async setPositions(): Promise<void> {
    throw new AdapterError("read-only", `${this.label} is read-only.`);
  }
}
