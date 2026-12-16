// Drawing a desktop the way the app does: icons on a cell grid, group boxes that hug their icons, widgets in cells.
import { el, iconArt, iconName, onLang, T } from "./kit.js";

/** A desktop icon element (positioned with a transform by its owner). */
export function makeIcon(id) {
  const e = el("div", "ico");
  e.dataset.id = id;
  e.innerHTML = `${iconArt(id)}<small></small>`;
  const label = () => { const name = iconName(id); e.title = name; e.querySelector("small").textContent = name; };
  label(); onLang(label);
  return e;
}

/** A group box with its name tag inside the top, like the app's folder look. */
export function makeGroup(name, color) {
  const g = el("div", "grp");
  g.style.setProperty("--g", color);
  g.innerHTML = `<span><i></i><b></b><em></em></span>`;
  const label = () => { g.querySelector("b").textContent = T(name[0], name[1]); };
  label(); onLang(label);
  return g;
}

/** Sizes of everything at one scale: virtual units (from the layout) times s. */
export const place = (node, x, y, s) => { node.style.transform = `translate3d(${(x * s).toFixed(1)}px, ${(y * s).toFixed(1)}px, 0)`; };
export const size = (node, w, h, s) => { node.style.width = `${(w * s).toFixed(1)}px`; node.style.height = `${(h * s).toFixed(1)}px`; };

/** Box of a group of n icons in `cols` columns. */
export function boxOf(n, cols, cell, pad, head) {
  const c = Math.min(cols, Math.max(1, n)), r = Math.ceil(Math.max(1, n) / c);
  return { w: c * cell.w + pad * 2, h: head + r * cell.h + pad, cols: c };
}

export const SUN = `<svg class="sun" viewBox="0 0 48 48" aria-hidden="true"><circle cx="20" cy="20" r="8" fill="#ffc83d"/><g stroke="#ffc83d" stroke-width="2.5" stroke-linecap="round"><path d="M20 5v4M20 31v4M5 20h4M31 20h4M9.4 9.4l2.8 2.8M27.8 27.8l2.8 2.8M9.4 30.6l2.8-2.8M27.8 12.2l2.8-2.8"/></g><path d="M18 40a8 8 0 0 1 1.5-15.8A10 10 0 0 1 38 28a6 6 0 0 1-1 12z" fill="#f3f6fb"/></svg>`;
export const CLOUD = `<svg viewBox="0 0 48 48" aria-hidden="true"><path d="M14 38a9 9 0 0 1 1.6-17.8A12 12 0 0 1 38 24a7 7 0 0 1-1 14z" fill="#e6ebf3"/></svg>`;
export const SUNNY = `<svg viewBox="0 0 48 48" aria-hidden="true"><circle cx="24" cy="24" r="9" fill="#ffc83d"/><g stroke="#ffc83d" stroke-width="3" stroke-linecap="round"><path d="M24 6v5M24 37v5M6 24h5M37 24h5M11.3 11.3l3.5 3.5M33.2 33.2l3.5 3.5M11.3 36.7l3.5-3.5M33.2 14.8l3.5-3.5"/></g></svg>`;
export const RAINY = `<svg viewBox="0 0 48 48" aria-hidden="true"><path d="M14 32a9 9 0 0 1 1.6-17.8A12 12 0 0 1 38 18a7 7 0 0 1-1 14z" fill="#cfd6e2"/><g stroke="#6aa8ff" stroke-width="2.5" stroke-linecap="round"><path d="M17 37l-2 5M25 37l-2 5M33 37l-2 5"/></g></svg>`;

/** A small month grid for the calendar widget faces: the current month, today marked. */
export function monthDays(now = new Date()) {
  const y = now.getFullYear(), m = now.getMonth();
  const first = new Date(y, m, 1).getDay(), days = new Date(y, m + 1, 0).getDate();
  const cells = [];
  for (let i = 0; i < first; i++) cells.push(null);
  for (let d = 1; d <= days; d++) cells.push(d);
  return { cells, today: now.getDate() };
}
