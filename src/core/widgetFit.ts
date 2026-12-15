// How much of a widget's height its content really needs (folder, mixer), so the glass under it ends there. DOM read
// only; the numbers come from the layout the browser already did.

/** Part of the box (0..1) the content fills. A folder's list scrolls inside: its full length counts. 1 = full or more. */
export function fitOf(face: HTMLElement): number {
  const full = face.clientHeight;
  if (!full) return 1;
  let need: number;
  const list = face.querySelector<HTMLElement>(".w-folder-list");
  // Not scrollHeight: it is never less than the list's own height, so a short list would always count as full.
  if (list) need = face.offsetHeight - list.clientHeight + contentOf(list);
  else {
    const kids = [...face.children].filter((k): k is HTMLElement => k instanceof HTMLElement && k.offsetHeight > 0);
    if (!kids.length) return 1;
    const cs = getComputedStyle(face);
    const top = Math.min(...kids.map((k) => k.offsetTop)), bottom = Math.max(...kids.map((k) => k.offsetTop + k.offsetHeight));
    need = bottom - top + parseFloat(cs.paddingTop) + parseFloat(cs.paddingBottom);
  }
  return clampFit(need / full);
}

/** How tall a list's rows are: the lowest bottom of what is laid out in it (absolute helpers left out). */
function contentOf(list: HTMLElement): number {
  let bottom = 0;
  for (const k of list.children) {
    if (!(k instanceof HTMLElement) || getComputedStyle(k).position === "absolute") continue;
    bottom = Math.max(bottom, k.offsetTop + k.offsetHeight);
  }
  return bottom;
}

/** Never below a fifth (a small glass still reads as a widget); near the full height counts as full. */
export function clampFit(r: number): number {
  if (!Number.isFinite(r) || r >= 0.97) return 1;
  return Math.max(0.2, Math.round(r * 1000) / 1000);
}
