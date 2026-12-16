import { describe, expect, it } from "vitest";
import { applyRules, groupByRules, parseRules } from "./categorize";
import { classifyNew } from "./smart";
import type { DesktopItem, Workspace } from "./types";

const it_ = (id: string, name: string, ext: string | null, kind: DesktopItem["kind"] = "file"): DesktopItem => ({ id, name, parsingPath: "C:/d/" + id, kind, ext, source: "user", hidden: false, position: { x: 0, y: 0 } });

const ws = (): Workspace => ({
  groups: [
    { id: "design", name: "Design", color: "#f0f", order: 1, itemOrder: [], rules: [".psd", "mockup"] },
    { id: "money", name: "Money", color: "#0f0", order: 0, itemOrder: [], rules: ["invoice", "فاتورة"] },
    { id: "docs", name: "Docs", color: "#00f", order: 2, itemOrder: [] },
  ],
  assignments: { a: "docs" },
});

describe("sorting rules", () => {
  it("cleans what the user typed", () => {
    expect(parseRules(" .PSD, Invoice ,, invoice\nfoo، bar; . ")).toEqual([".psd", "invoice", "foo", "bar"]);
  });
  it("matches file types and words, first group in shown order wins", () => {
    expect(groupByRules(ws().groups, it_("1", "logo", "psd"))).toBe("design");
    expect(groupByRules(ws().groups, it_("2", "Invoice mockup", "pdf"))).toBe("money");
    expect(groupByRules(ws().groups, it_("3", "فاتورة كانون", "pdf"))).toBe("money");
    expect(groupByRules(ws().groups, it_("4", "notes", "txt"))).toBeNull();
    expect(groupByRules(ws().groups, it_("5", "psd tips", "txt"))).toBeNull();
  });
  it("sends new icons by rule before the built-in guess; with no group for the guess, to Unsorted", () => {
    const out = classifyNew(ws(), [it_("a", "invoice old", "pdf"), it_("b", "Banner", "psd"), it_("c", "report", "pdf")]).workspace;
    expect(out.assignments).toMatchObject({ a: "docs", b: "design", c: "__unsorted" });
    expect(out.groups.map((g) => g.id).sort()).toEqual(["design", "docs", "money"]); // no group is made
  });
  it("sort now moves only icons a rule fits, and says how many", () => {
    const r = applyRules(ws(), [it_("a", "invoice old", "pdf"), it_("z", "x", "txt")]);
    expect(r.moved).toBe(1);
    expect(r.workspace.assignments).toEqual({ a: "money" });
    expect(applyRules(r.workspace, [it_("a", "invoice old", "pdf")]).moved).toBe(0);
  });
});
