// Optional read-only check against a real desktop scan.
//   powershell -STA -File tools/probe-desktop.ps1 -OutFile <path>
//   $env:DS_PROBE="<path>"; npx vitest run tools
// Skipped when DS_PROBE is not set. Never writes anything.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { suggestWorkspace } from "../src/core/categorize";
import { inferGridOrigin, monitorGrid, pointToCell } from "../src/core/grid";
import { cellCollisions, computeLayout, DEFAULT_LAYOUT } from "../src/core/layout";
import { planFromLayout } from "../src/core/plan";
import { stateFromScan } from "../src/core/scan";

const path = process.env.DS_PROBE;

describe.skipIf(!path)("real desktop probe (read-only)", () => {
  const raw = path ? readFileSync(path, "utf8").replace(/^﻿/, "") : "{}";
  const state = path ? stateFromScan(JSON.parse(raw), "explorer") : (null as never);

  it("every current position sits exactly on the inferred Explorer grid", () => {
    const o = inferGridOrigin(state);
    const off = state.items.filter((i) => (i.position.x - o.x) % state.view.spacing.x !== 0 || (i.position.y - o.y) % state.view.spacing.y !== 0);
    console.log(`items=${state.items.length} origin=${o.x},${o.y} spacing=${state.view.spacing.x}x${state.view.spacing.y} offGrid=${off.length} autoArrange=${state.view.autoArrange} snap=${state.view.snapToGrid}`);
    expect(off).toEqual([]);
  });

  it("current icons fall inside the computed monitor grid", () => {
    for (const m of state.monitors) {
      const g = monitorGrid(state, m);
      console.log(`${m.id}: grid ${g.cols}x${g.rows}`);
    }
    const g = monitorGrid(state, state.monitors.find((m) => m.primary)!);
    for (const it of state.items) {
      const c = pointToCell(g, it.position);
      expect(c.col).toBeLessThan(g.cols);
      expect(c.row).toBeLessThan(g.rows);
    }
  });

  it("all three layouts fit without collisions; plan is blocked as read-only", () => {
    const ws = suggestWorkspace(state.items);
    const counts = ws.groups.map((g) => `${g.name}:${Object.values(ws.assignments).filter((a) => a === g.id).length}`);
    console.log(`groups ${counts.join(", ")}`);
    const mon = state.monitors.find((m) => m.primary)!;
    const g = monitorGrid(state, mon);
    for (const kind of ["columns", "zones", "dock"] as const) {
      const lay = computeLayout(state.items, ws, g, { ...DEFAULT_LAYOUT, kind, monitorId: mon.id });
      expect(lay.overflow).toEqual([]);
      expect(cellCollisions(lay.placements)).toEqual([]);
      const plan = planFromLayout(state, g, lay, { canWrite: false, label: "Explorer desktop" });
      expect(plan.blockers.map((b) => b.code)).toContain("adapter-read-only");
      console.log(`${kind}: ${plan.moves.length} moves, ${plan.unchanged.length} unchanged, ${plan.warnings.length} warnings`);
    }
  });
});
