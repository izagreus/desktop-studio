// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { Breadcrumbs, classifyGap, labelOf } from "./watchdog";

describe("classifyGap", () => {
  it("a tick on time or a little late is fine", () => {
    expect(classifyGap(500)).toEqual({ kind: "ok" });
    expect(classifyGap(2400)).toEqual({ kind: "ok" });
  });
  it("2 s or more late is a stall, measured from when the tick was due", () => {
    expect(classifyGap(2500)).toEqual({ kind: "stall", ms: 2000 });
    expect(classifyGap(9500)).toEqual({ kind: "stall", ms: 9000 });
  });
  it("a very long gap is the PC sleeping, not a hang", () => {
    expect(classifyGap(30 * 60_000)).toEqual({ kind: "slept" });
  });
});

describe("Breadcrumbs", () => {
  it("keeps the last ten actions, oldest first, with how long ago", () => {
    let t = 0;
    const b = new Breadcrumbs(10, () => t);
    for (let i = 1; i <= 12; i++) { t = i * 1000; b.push(`Button ${i}`); }
    t = 13_000;
    const d = b.describe();
    expect(d.startsWith("Button 3 (10.0 s ago)")).toBe(true);
    expect(d.endsWith("Button 12 (1.0 s ago)")).toBe(true);
    expect(d.split(" > ")).toHaveLength(10);
  });
  it("ignores empty labels and cuts long ones", () => {
    const b = new Breadcrumbs(10, () => 0);
    b.push("   ");
    b.push("x".repeat(100));
    expect(b.describe()).toBe(`${"x".repeat(40)} (0.0 s ago)`);
  });
});

describe("labelOf", () => {
  it("names the button by its label, not by what is inside", () => {
    document.body.innerHTML = `<button aria-label="Its own look"><svg><path id="p"/></svg></button><div id="plain">text</div><label><input id="c" type="checkbox"> Glass</label>`;
    expect(labelOf(document.getElementById("p"))).toBe("Its own look");
    expect(labelOf(document.getElementById("plain"))).toBe("");
    expect(labelOf(document.getElementById("c"))).toBe("Glass");
  });
});
