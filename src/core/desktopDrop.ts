// Icons dragged on the real desktop (in Explorer) onto a group's panel join that group, at the spot where they were
// dropped. Icons dropped anywhere else are left alone. Pure: the caller re-reads the desktop and applies the result.
import { pointToCell, type MonitorGrid } from "./grid";
import type { Cell, LayoutResult, Point } from "./types";

export interface DesktopDrop { id: string; groupId: string; beforeId: string | null }

const inside = (c: Cell, r: { x: number; y: number; w: number; h: number }) => c.col >= r.x && c.col < r.x + r.w && c.row >= r.y && c.row < r.y + r.h;

/**
 * What the drop means. `before` and `after` are the icons' places before and after the drag (view pixels).
 * An icon that moved and now sits in a group's panel goes to that group, before the icon that held that cell
 * (or the next one in reading order; at the end when there is none). Several icons dragged together keep their order.
 */
export function desktopDrops(before: Record<string, Point>, after: Record<string, Point>, layout: LayoutResult, grid: MonitorGrid): DesktopDrop[] {
  const moved = Object.keys(after).filter((id) => before[id] && (before[id].x !== after[id].x || before[id].y !== after[id].y));
  const cellOf = (id: string) => pointToCell(grid, after[id]);
  // Reading order of where they landed, so a dragged selection keeps its order inside the group.
  moved.sort((a, b) => cellOf(a).row - cellOf(b).row || cellOf(a).col - cellOf(b).col);
  const movedSet = new Set(moved);
  const out: DesktopDrop[] = [];
  for (const id of moved) {
    const c = cellOf(id);
    const frame = layout.frames.find((f) => inside(c, f.cells));
    if (!frame) continue;
    // The group's other icons in reading order, by the cells the layout gave them.
    const members = Object.entries(layout.placements)
      .filter(([m, p]) => !movedSet.has(m) && inside(p, frame.cells))
      .sort(([, a], [, b]) => a.row - b.row || a.col - b.col);
    const next = members.find(([, p]) => p.row > c.row || (p.row === c.row && p.col >= c.col));
    out.push({ id, groupId: frame.groupId, beforeId: next ? next[0] : null });
  }
  return out;
}
