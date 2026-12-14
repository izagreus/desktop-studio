import { describe, expect, it } from "vitest";
import { remember } from "./shellIcons";

describe("icon cache", () => {
  it("is bounded: the entry used longest ago goes first", () => {
    const store = new Map<string, string>(), seen = new Set<string>();
    for (const p of ["a", "b", "c"]) { remember(p, "url:" + p, store, seen, 3); seen.add(p); }
    // "a" used again: now the most recent.
    remember("a", "url:a", store, seen, 3);
    remember("d", "url:d", store, seen, 3);
    expect([...store.keys()]).toEqual(["c", "a", "d"]);
    expect(store.size).toBe(3); expect(seen.has("b")).toBe(false); // may be asked for again
  });
});
