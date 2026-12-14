import { describe, expect, it } from "vitest";
import { KINDS } from "../../ui/WidgetsPanel";
import { CAT_OF, CATS } from "./widgetCats";

describe("Gallery categories", () => {
  it("every widget in the Gallery has a category that is offered", () => {
    const offered = new Set(CATS.map(([id]) => id));
    for (const k of KINDS) expect(offered.has(CAT_OF[k.id])).toBe(true);
  });
  it("every category but All has at least one widget", () => {
    for (const [id] of CATS) if (id !== "all") expect(KINDS.some((k) => CAT_OF[k.id] === id)).toBe(true);
  });
});
