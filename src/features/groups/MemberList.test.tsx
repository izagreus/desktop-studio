// @vitest-environment jsdom
// Groups page: tick icons, then move them all or take them out of the group in one step. Ticking alone moves nothing.
import { act } from "react";
import { createRoot } from "react-dom/client";
import { useState } from "react";
import { describe, expect, it, vi } from "vitest";
import type { DesktopItem } from "../../core/types";
import { MemberList, type Target } from "./MemberList";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const item = (id: string, name: string) => ({ id, name, path: `C:\\Users\\me\\Desktop\\${name}.lnk`, position: { x: 0, y: 0 } }) as unknown as DesktopItem;
const ITEMS = [item("a", "Chrome"), item("b", "Edge"), item("c", "Firefox")];
const TARGETS: Target[] = [{ id: "web", name: "Web" }, { id: "games", name: "Games" }, { id: "work", name: "Work" }];

function setup(opts: { removable?: boolean; items?: DesktopItem[] } = {}) {
  const onMove = vi.fn(), onRemove = vi.fn();
  function Host() {
    const [picked, setPicked] = useState<string[]>([]);
    return <MemberList items={opts.items ?? ITEMS} from="web" targets={TARGETS} picked={picked} setPicked={setPicked} onMove={onMove} onRemove={opts.removable === false ? undefined : onRemove} />;
  }
  const el = document.createElement("div");
  document.body.append(el);
  const root = createRoot(el);
  act(() => root.render(<Host />));
  const box = (name: string) => el.querySelector<HTMLInputElement>(`input[aria-label="Select ${name}"]`)!;
  const tick = (name: string) => act(() => box(name).click());
  const choose = (sel: HTMLSelectElement, value: string) => act(() => {
    // React listens to the native "change" event; the value setter has to be the prototype's for it to notice.
    Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value")!.set!.call(sel, value);
    sel.dispatchEvent(new Event("change", { bubbles: true }));
  });
  const bulkTo = () => el.querySelector<HTMLSelectElement>('[data-test="bulk-moveto"]');
  return { el, onMove, onRemove, box, tick, choose, bulkTo, done: () => { root.unmount(); el.remove(); } };
}

describe("Groups: icons list with ticks", () => {
  it("shows a tick box on every row, and the bulk actions only once something is ticked", () => {
    const r = setup();
    expect(r.el.querySelectorAll(".gp-row input[type=checkbox]")).toHaveLength(3);
    expect(r.bulkTo()).toBeNull();
    r.tick("Chrome");
    expect(r.bulkTo()).not.toBeNull();
    expect(r.el.textContent).toContain("1 icons selected");
    expect(r.onMove).not.toHaveBeenCalled();
    r.done();
  });
  it("moves every ticked icon in one call, and not to the group it is in", () => {
    const r = setup();
    r.tick("Chrome"); r.tick("Firefox");
    const options = [...r.bulkTo()!.options].map((o) => o.value);
    expect(options).toEqual(["", "games", "work"]);
    r.choose(r.bulkTo()!, "games");
    expect(r.onMove).toHaveBeenCalledTimes(1);
    expect(r.onMove).toHaveBeenCalledWith(["a", "c"], "games");
    expect(r.box("Chrome").checked).toBe(false); // the ticks are cleared after the move
    r.done();
  });
  it("takes the ticked icons out of the group", () => {
    const r = setup();
    r.tick("Edge");
    act(() => r.el.querySelector<HTMLButtonElement>('[data-test="bulk-remove"]')!.click());
    expect(r.onRemove).toHaveBeenCalledWith(["b"]);
    expect(r.onMove).not.toHaveBeenCalled();
    r.done();
  });
  it("select all ticks every icon, and again clears them", () => {
    const r = setup();
    const all = () => r.el.querySelector<HTMLInputElement>('input[aria-label="Select all"]')!;
    act(() => all().click());
    expect(["Chrome", "Edge", "Firefox"].every((n) => r.box(n).checked)).toBe(true);
    act(() => all().click());
    expect(["Chrome", "Edge", "Firefox"].some((n) => r.box(n).checked)).toBe(false);
    r.done();
  });
  it("a row's own Move to moves only that icon and keeps the other ticks", () => {
    const r = setup();
    r.tick("Chrome"); r.tick("Edge");
    r.choose(r.el.querySelector<HTMLSelectElement>('select[aria-label="Move Edge to"]')!, "work");
    expect(r.onMove).toHaveBeenCalledWith(["b"], "work");
    expect(r.box("Chrome").checked).toBe(true);
    r.done();
  });
  it("offers no Remove where it means nothing (Unsorted)", () => {
    const r = setup({ removable: false });
    r.tick("Chrome");
    expect(r.el.querySelector('[data-test="bulk-remove"]')).toBeNull();
    r.done();
  });
  it("a long list can be filtered, and Select all ticks only what is shown", () => {
    const many = ["Chrome", "Edge", "Firefox", "Steam", "Discord", "Spotify", "Word", "Excel", "Chromium"].map((n, i) => item(String(i), n));
    const r = setup({ items: many });
    const find = r.el.querySelector<HTMLInputElement>("[data-test=member-search]")!;
    act(() => { Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(find, "chrom"); find.dispatchEvent(new Event("input", { bubbles: true })); });
    expect([...r.el.querySelectorAll(".gp-row .name")].map((x) => x.textContent)).toEqual(["Chrome", "Chromium"]);
    act(() => r.el.querySelector<HTMLInputElement>("input[aria-label=\"Select all\"]")!.click());
    r.choose(r.bulkTo()!, "games");
    expect(r.onMove).toHaveBeenCalledWith(["0", "8"], "games");
    r.done();
  });
  it("short lists have no search box", () => {
    const r = setup();
    expect(r.el.querySelector("[data-test=member-search]")).toBeNull();
    r.done();
  });
});
