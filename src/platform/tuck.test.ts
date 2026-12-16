import { describe, expect, it } from "vitest";
import { DESK_HIDE, DESK_HIDE_LABEL, tuckDelay } from "./island";

describe("notch tuck-away", () => {
  it("over an app: after a few seconds only when 'Tuck away over apps' is on", () => {
    expect(tuckDelay({ busy: false, over: true, autoHide: true })).toBe(4000);
    expect(tuckDelay({ busy: false, over: true, autoHide: false, deskHide: 30 })).toBe(0);
  });
  it("on the desktop: after the picked delay, never when it is off", () => {
    expect(tuckDelay({ busy: false, over: false, deskHide: 30 })).toBe(30000);
    expect(tuckDelay({ busy: false, over: false, deskHide: 300 })).toBe(300000);
    expect(tuckDelay({ busy: false, over: false, autoHide: true })).toBe(0);
  });
  it("never while it is open, ringing, timing or showing news", () => {
    expect(tuckDelay({ busy: true, over: true, autoHide: true })).toBe(0);
    expect(tuckDelay({ busy: true, over: false, deskHide: 10 })).toBe(0);
  });
  it("every offered delay has a label", () => {
    for (const n of DESK_HIDE) expect(DESK_HIDE_LABEL[n]).toBeTruthy();
  });
});
