import { describe as group, expect, it, vi } from "vitest";
import { Logger, redact, type LogLine } from "./log";

function setup() {
  let t = 1_000_000;
  const sent: LogLine[][] = [];
  const l = new Logger(async (lines) => { sent.push(lines); }, () => t, 50);
  return { l, sent, tick: (ms: number) => { t += ms; } };
}

group("page logger", () => {
  it("hides user folder names", () => {
    expect(redact(String.raw`at C:\Users\Hassa\Desktop\x.ts`)).toBe(String.raw`at C:\Users\<user>\Desktop\x.ts`);
    expect(redact("file:///c:/users/bob/a.js")).toBe("file:///c:/users/<user>/a.js");
    expect(redact(String.raw`C:\Users\Public\x`)).toBe(String.raw`C:\Users\Public\x`);
  });

  it("folds repeats into a count instead of sending each one", async () => {
    vi.useFakeTimers();
    const { l, sent, tick } = setup();
    for (let i = 0; i < 100; i++) l.write("warn", "weather", "offline");
    await vi.runAllTimersAsync();
    expect(sent.flat()).toHaveLength(1);
    tick(61_000);
    l.write("warn", "weather", "offline");
    await vi.runAllTimersAsync();
    expect(sent.flat()[1].count).toBe(100); // this one plus the 99 folded before
    vi.useRealTimers();
  });

  it("caps how much one window can send in a minute", async () => {
    vi.useFakeTimers();
    const { l, sent } = setup();
    for (let i = 0; i < 200; i++) l.write("info", "x", `line ${i}`);
    for (let i = 0; i < 5; i++) await vi.runAllTimersAsync();
    expect(sent.flat().length).toBe(30);
    expect(sent.every((b) => b.length <= 20)).toBe(true);
    vi.useRealTimers();
  });

  it("never throws or loops when sending fails", async () => {
    vi.useFakeTimers();
    let calls = 0;
    const l = new Logger(async () => { calls++; throw new Error("ipc down"); }, Date.now, 10);
    l.write("error", "x", new Error("boom"));
    await vi.runAllTimersAsync();
    expect(calls).toBe(1);
    vi.useRealTimers();
  });
});
