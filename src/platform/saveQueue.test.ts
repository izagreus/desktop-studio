import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SaveQueue } from "./saveQueue";

type Ws = { v: number; widget?: { x: number; y: number; size: string } };

function setup(opts: { fail?: () => boolean; slow?: number } = {}) {
  const writes: { p: Ws; seq: number }[] = [];
  const errors: unknown[] = [];
  const q = new SaveQueue<Ws>(
    (p, seq) => new Promise((ok, no) => setTimeout(() => { if (opts.fail?.()) no(new Error("disk full")); else { writes.push({ p, seq }); ok(); } }, opts.slow ?? 5)),
    (e) => errors.push(e),
    { delay: 400, maxWait: 2000, retry: [3000, 15000] },
    () => Date.now(),
  );
  return { q, writes, errors };
}

beforeEach(() => { vi.useFakeTimers(); vi.setSystemTime(1_700_000_000_000); });
afterEach(() => vi.useRealTimers());

describe("settings saving", () => {
  it("coalesces rapid changes into one write of the newest state", async () => {
    const { q, writes } = setup();
    for (let v = 1; v <= 100; v++) { q.schedule({ v }); await vi.advanceTimersByTimeAsync(10); }
    await vi.advanceTimersByTimeAsync(1000);
    expect(writes.map((w) => w.p.v).at(-1)).toBe(100);
    expect(writes.length).toBeLessThanOrEqual(1); // 100 changes 10 ms apart = 1 s of changes, under maxWait
  });

  it("still saves every 2 s during a long drag or resize", async () => {
    const { q, writes } = setup();
    for (let i = 0; i < 300; i++) { q.schedule({ v: i, widget: { x: i, y: i % 7, size: i % 2 ? "m" : "l" } }); await vi.advanceTimersByTimeAsync(33); } // ~10 s at 30 fps
    await vi.advanceTimersByTimeAsync(1000);
    expect(writes.length).toBeGreaterThanOrEqual(4);
    expect(writes.length).toBeLessThanOrEqual(7);
    expect(writes.at(-1)!.p.v).toBe(299);
    expect(writes.at(-1)!.p.widget).toEqual({ x: 299, y: 299 % 7, size: "m" });
  });

  it("writes a critical change at once", async () => {
    const { q, writes } = setup();
    q.schedule({ v: 1 }, true);
    await vi.advanceTimersByTimeAsync(10);
    expect(writes.map((w) => w.p.v)).toEqual([1]);
  });

  it("never runs two writes at once, and sequence numbers only grow", async () => {
    const { q, writes } = setup({ slow: 500 });
    let inFlight = 0, most = 0;
    const raw = (q as unknown as { write: (p: Ws, s: number) => Promise<void> }).write;
    (q as unknown as { write: (p: Ws, s: number) => Promise<void> }).write = async (p, s) => { inFlight++; most = Math.max(most, inFlight); try { await raw(p, s); } finally { inFlight--; } };
    for (let v = 1; v <= 20; v++) { q.schedule({ v }, v % 5 === 0); await vi.advanceTimersByTimeAsync(120); }
    await vi.advanceTimersByTimeAsync(5000);
    expect(most).toBe(1);
    const seqs = writes.map((w) => w.seq);
    expect([...seqs].sort((a, b) => a - b)).toEqual(seqs);
    expect(writes.at(-1)!.p.v).toBe(20);
  });

  it("keeps the newest state through a failed write and retries", async () => {
    let failing = true;
    const { q, writes, errors } = setup({ fail: () => failing });
    q.schedule({ v: 1 }, true);
    await vi.advanceTimersByTimeAsync(10);
    expect(errors).toHaveLength(1);
    q.schedule({ v: 2 }); // a newer change while the disk is failing
    failing = false;
    await vi.advanceTimersByTimeAsync(4000);
    expect(writes.map((w) => w.p.v)).toEqual([2]);
    expect(errors).toHaveLength(1);
  });

  it("stops retrying after a few tries, and tries again on the next change", async () => {
    let failing = true;
    const { q, writes, errors } = setup({ fail: () => failing });
    q.schedule({ v: 1 }, true);
    await vi.advanceTimersByTimeAsync(120_000);
    expect(errors).toHaveLength(1); // told once, not on every retry
    expect(vi.getTimerCount()).toBe(0); // no endless loop
    failing = false;
    q.schedule({ v: 2 });
    await vi.advanceTimersByTimeAsync(1000);
    expect(writes.map((w) => w.p.v)).toEqual([2]);
  });

  it("flush writes what is waiting before the app quits", async () => {
    const { q, writes } = setup({ slow: 50 });
    q.schedule({ v: 1 });
    const done = q.flush();
    await vi.advanceTimersByTimeAsync(100);
    await done;
    expect(writes.map((w) => w.p.v)).toEqual([1]);
    expect(q.busy).toBe(false);
  });

  it("flush during a write also writes the change made meanwhile", async () => {
    const { q, writes } = setup({ slow: 300 });
    q.schedule({ v: 1 }, true);
    await vi.advanceTimersByTimeAsync(50);
    q.schedule({ v: 2 });
    const done = q.flush();
    await vi.advanceTimersByTimeAsync(1000);
    await done;
    expect(writes.map((w) => w.p.v)).toEqual([1, 2]);
  });
});

describe("save state for the \"All changes saved\" indicator", () => {
  it("goes saving → saved, and reports a failure until a later write succeeds", async () => {
    let fail = false;
    const { q } = setup({ fail: () => fail });
    const seen: string[] = [];
    q.subscribe((s) => seen.push(s));
    expect(q.state).toBe("saved");
    q.schedule({ v: 1 });
    expect(q.state).toBe("saving");
    await vi.advanceTimersByTimeAsync(1000);
    expect(q.state).toBe("saved");
    fail = true;
    q.schedule({ v: 2 });
    await vi.advanceTimersByTimeAsync(1000);
    expect(q.state).toBe("failed");
    fail = false;
    await vi.advanceTimersByTimeAsync(3500); // the retry
    expect(q.state).toBe("saved");
    expect(seen).toEqual(["saving", "saved", "saving", "failed", "saved"]);
  });
  it("stays saving while a newer change waits behind a running write", async () => {
    const { q } = setup({ slow: 300 });
    q.schedule({ v: 1 }, true);
    await vi.advanceTimersByTimeAsync(100);
    q.schedule({ v: 2 });
    await vi.advanceTimersByTimeAsync(250); // the first write ends, the second still waits
    expect(q.state).toBe("saving");
    await vi.advanceTimersByTimeAsync(2000);
    expect(q.state).toBe("saved");
  });
});
