/**
 * Settings saving without hammering the disk: changes that come in bursts (a slider, a widget being dragged or
 * resized) are coalesced into one write; at most one write runs at a time; the newest state always wins.
 *
 *  - normal change: written `delay` ms after the last change, but never later than `maxWait` ms after the first
 *    unsaved one (a 30-second drag still saves every 2 s, so a crash loses at most that much);
 *  - critical change (`schedule(p, true)`: a switch such as permission to arrange, pause, features): written now;
 *  - `flush()`: writes whatever is waiting and resolves when it is on disk (quit, update);
 *  - every write carries a growing sequence number: the Rust side refuses one older than the last it wrote, so a
 *    slow write can never put older settings over newer ones;
 *  - a failed write keeps the newest state and tries again (3 s, 15 s, 60 s), then waits for the next change.
 */
/** What the user can be told: something is waiting or being written, all is on disk, or the last write failed. */
export type SaveState = "saving" | "saved" | "failed";
export interface SaveQueueOptions { delay: number; maxWait: number; retry: number[] }
const DEFAULTS: SaveQueueOptions = { delay: 400, maxWait: 2000, retry: [3000, 15000, 60000] };

export class SaveQueue<T> {
  private pending: T | null = null;
  private firstPendingAt = 0;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private running: Promise<void> | null = null;
  private seq: number;
  private failures = 0;
  private opts: SaveQueueOptions;

  constructor(
    private write: (payload: T, seq: number) => Promise<void>,
    private onError: (e: unknown) => void,
    opts: Partial<SaveQueueOptions> = {},
    private now: () => number = Date.now,
  ) {
    this.opts = { ...DEFAULTS, ...opts };
    // Starts from the clock, so it keeps growing even if this window reloads while the app runs.
    this.seq = this.now() * 1000;
  }

  /** True while something is waiting or being written. */
  get busy() { return this.pending !== null || this.running !== null; }

  private listeners = new Set<(s: SaveState) => void>();
  private last: SaveState = "saved";
  /** "saved" until the first change; a failed write stays "failed" until a later write succeeds. */
  get state(): SaveState { return this.last; }
  /** Called when the state changes (no polling). Returns the unsubscribe function. */
  subscribe(f: (s: SaveState) => void) { this.listeners.add(f); return () => void this.listeners.delete(f); }
  private tell(s: SaveState) { if (s === this.last) return; this.last = s; this.listeners.forEach((f) => f(s)); }

  schedule(payload: T, critical = false) {
    const t = this.now();
    if (this.pending === null) this.firstPendingAt = t;
    this.pending = payload;
    this.failures = 0;
    this.tell("saving");
    if (critical) { this.start(); return; }
    const wait = Math.max(0, Math.min(this.opts.delay, this.opts.maxWait - (t - this.firstPendingAt)));
    this.arm(wait);
  }

  /** Writes what is waiting now; resolves once nothing is waiting or being written (or the write failed). */
  async flush(): Promise<void> {
    for (let i = 0; i < 3 && this.busy; i++) {
      this.start();
      if (this.running) await this.running;
      if (this.failures) return;
    }
  }

  private arm(ms: number) {
    if (this.timer) clearTimeout(this.timer);
    this.timer = setTimeout(() => { this.timer = null; this.start(); }, ms);
  }

  private start() {
    if (this.timer) { clearTimeout(this.timer); this.timer = null; }
    if (this.running || this.pending === null) return; // the running write calls start() again when it ends
    const payload = this.pending;
    this.pending = null;
    const seq = ++this.seq;
    this.running = this.write(payload, seq).then(
      () => { this.failures = 0; if (this.pending === null) this.tell("saved"); },
      (e) => {
        this.failures++;
        this.tell("failed");
        if (this.pending === null) { this.pending = payload; this.firstPendingAt = this.now(); } // nothing newer: keep this one
        if (this.failures === 1) this.onError(e); // once per streak, not on every retry
        const wait = this.opts.retry[this.failures - 1];
        if (wait !== undefined) this.arm(wait);
      },
    ).finally(() => {
      this.running = null;
      if (this.pending !== null && !this.timer && this.failures === 0) this.start();
    });
  }
}
