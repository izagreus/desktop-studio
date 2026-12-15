/**
 * Hang watchdog for one window. A timer that should fire every half second notices when the page stopped answering
 * (its thread was busy) and logs how long, with the last few things the user clicked, so a freeze someone reports can
 * be traced afterwards. A page frozen for good can only report once it comes back; the Rust side watches the main
 * thread separately. Nothing leaves the PC: lines go to the local log file.
 */
import { log } from "./log";

const TICK_MS = 500;
export const STALL_MS = 2000;
/** Longer than this the PC most likely slept; not a hang. */
const SLEPT_MS = 10 * 60_000;

/** The last few clicks and changes in this window, as short labels (never typed text or field values). */
export class Breadcrumbs {
  private items: { at: number; what: string }[] = [];
  constructor(private max = 10, private now: () => number = Date.now) {}
  push(what: string) {
    const w = what.replace(/\s+/g, " ").trim().slice(0, 40);
    if (!w) return;
    this.items.push({ at: this.now(), what: w });
    if (this.items.length > this.max) this.items.shift();
  }
  /** "Groups (4.1 s ago) > Its own look (1.2 s ago)", oldest first. */
  describe(at = this.now()) {
    return this.items.map((i) => `${i.what} (${((at - i.at) / 1000).toFixed(1)} s ago)`).join(" > ");
  }
}

/** What a gap between two ticks means: nothing, a hang (and how long), or a sleep. */
export function classifyGap(gapMs: number, tickMs = TICK_MS, stallMs = STALL_MS): { kind: "ok" } | { kind: "stall"; ms: number } | { kind: "slept" } {
  const late = gapMs - tickMs;
  if (late < stallMs) return { kind: "ok" };
  if (gapMs > SLEPT_MS) return { kind: "slept" };
  return { kind: "stall", ms: Math.round(late) };
}

/** A short label for what was clicked: its accessible name, title or text. */
export function labelOf(el: Element | null): string {
  const hit = el?.closest("button, a, [role=button], [role=tab], [role=menuitem], [role=switch], label, select, input[type=range], input[type=checkbox], input[type=color]");
  // A switch or slider inside a label is named by the label's text.
  const t = hit instanceof HTMLInputElement ? hit.closest("label") ?? hit : hit;
  if (!t) return "";
  const name = t.getAttribute("aria-label") || t.getAttribute("title") || (t instanceof HTMLInputElement ? t.type : "") || t.textContent || "";
  return name.replace(/\s+/g, " ").trim().slice(0, 40);
}

let started = false;

/** Starts the watchdog for this window (once). Timers of a hidden window are slowed by the browser, so only a visible
 *  window is measured. */
export function startWatchdog(view: string) {
  if (started || typeof window === "undefined") return;
  started = true;
  const crumbs = new Breadcrumbs();
  const note = (e: Event) => crumbs.push(labelOf(e.target instanceof Element ? e.target : null));
  document.addEventListener("click", note, true);
  document.addEventListener("change", note, true);
  let last = performance.now();
  const visible = () => document.visibilityState === "visible";
  document.addEventListener("visibilitychange", () => { last = performance.now(); });
  setInterval(() => {
    const now = performance.now(), gap = now - last;
    last = now;
    if (!visible()) return;
    const c = classifyGap(gap);
    if (c.kind !== "stall") return;
    const before = crumbs.describe();
    log.warn(`${view}:hang`, `This window did not answer for ${c.ms} ms.${before ? ` Last actions: ${before}` : ""}`);
    void log.flush();
  }, TICK_MS);
}
