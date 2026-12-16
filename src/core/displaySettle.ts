// Waiting for the desktop to settle after a display change.
//
// Right after a scale, resolution, taskbar or monitor change (or an Explorer restart / resume from sleep), Explorer
// re-lays the icons over a second or so, and the monitor list, the work area and GetSpacing do not all change at the
// same moment. A reading taken in between is a mix of old and new: laying out and arranging from it moved icons to
// the wrong place, and saving it would keep that mix. So while the display changes the app keeps showing the last good
// layout, makes no repairs and saves nothing; it reads again until two readings in a row agree and the icons sit on
// Explorer's grid, then works from that reading once. Bounded: after `maxReads` it stops waiting and uses the last
// reading, but marks it unsettled so nothing is arranged automatically from it.
import { displaySignature, positionsKey } from "./displayConfig";
import type { DesktopState } from "./types";

export interface SettleOptions {
  /** Readings in a row that must agree. */
  stable: number;
  /** Most readings before giving up. */
  maxReads: number;
  /** Wait between readings, ms (grows a little each time). */
  interval: number;
}

export const SETTLE: SettleOptions = { stable: 2, maxReads: 10, interval: 700 };

export type SettleResult =
  | { kind: "wait"; delay: number }
  | { kind: "settled"; state: DesktopState; reads: number }
  | { kind: "gave-up"; state: DesktopState; reads: number };

/** The off-grid warning scan.ts adds while Explorer is still moving icons. */
const offGrid = (s: DesktopState) => s.warnings.some((w) => w.startsWith("Some icons are off Explorer's grid"));

export class DisplaySettler {
  private reads = 0;
  private fails = 0;
  private lastKey = "";
  private same = 0;
  constructor(private o: SettleOptions = SETTLE) {}
  /** Feed the next reading; says whether to read again (and when) or that the desktop has settled. */
  feed(s: DesktopState): SettleResult {
    this.reads++;
    const key = `${displaySignature(s)}#${positionsKey(s)}`;
    this.same = key === this.lastKey ? this.same + 1 : 1;
    this.lastKey = key;
    if (this.same >= this.o.stable && !offGrid(s)) return { kind: "settled", state: s, reads: this.reads };
    if (this.reads >= this.o.maxReads) return { kind: "gave-up", state: s, reads: this.reads };
    return { kind: "wait", delay: Math.round(this.o.interval * (1 + this.reads * 0.15)) };
  }
  /** A read failed (Explorer restarting): starts the agreement over; gives up after 2 x maxReads failures. */
  failed(): { kind: "wait"; delay: number } | null {
    this.fails++;
    this.same = 0;
    this.lastKey = "";
    return this.fails > this.o.maxReads * 2 ? null : { kind: "wait", delay: this.o.interval * 2 };
  }
}

/** Whether a new reading is a display change compared with the last good one (not just icons moving). */
export const isDisplayChange = (prev: Pick<DesktopState, "monitors" | "view">, next: Pick<DesktopState, "monitors" | "view">) => displaySignature(prev) !== displaySignature(next);
