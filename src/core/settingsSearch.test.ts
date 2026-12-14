import { describe, expect, it } from "vitest";
import { buildIndex, expand, searchIndex, type SearchEntry } from "./settingsSearch";

const E = (id: string, title: string, section: string, more: Partial<SearchEntry> = {}): SearchEntry => ({ id, page: "settings", section, sectionLabel: section, title, ...more });
const entries: SearchEntry[] = [
  E("autostart", "Start with Windows", "General", { terms: ["التشغيل مع ويندوز"] }),
  E("app-color", "App color", "App Appearance", { terms: ["dark", "light"] }),
  E("lang", "Language", "General"),
  E("search-keys", "Quick search shortcut", "Keyboard Shortcuts"),
  E("island-shape", "Notch or Island shape", "Notch & Island", { page: "island" }),
  E("island-key", "Hide Notch & Island shortcut", "Keyboard Shortcuts"),
  E("reset", "Reset to default settings", "Recovery"),
  E("wall", "Choose a wallpaper", "Wallpapers", { page: "wallpapers", terms: ["animated", "video"] }),
  E("ar-theme", "سمة التطبيق", "مظهر التطبيق"),
  E("ar-island", "شكل النتوء أو الجزيرة", "النتوء والجزيرة"),
];
const idx = buildIndex(entries);
const ids = (q: string) => searchIndex(idx, q).map((e) => e.id);

describe("settings search", () => {
  it("finds Start with Windows from synonyms", () => {
    for (const q of ["startup", "autostart", "boot", "launch", "login", "STARTUP"]) expect(ids(q)[0], q).toBe("autostart");
  });
  it("finds the theme from dark / light", () => {
    expect(ids("dark")).toContain("app-color");
    expect(ids("light")).toContain("app-color");
  });
  it("finds every island setting, not only the shortcut", () => {
    const hits = ids("island");
    expect(hits).toContain("island-shape");
    expect(hits).toContain("island-key");
  });
  it("needs every word of a multi-word query", () => {
    expect(ids("quick search")).toEqual(["search-keys"]);
    expect(ids("island shortcut")).toEqual(["island-key"]);
  });
  it("ranks a title start above a match elsewhere", () => {
    expect(ids("reset")[0]).toBe("reset");
    expect(ids("restore")).toContain("reset");
  });
  it("matches Arabic with any alef / ta marbuta form, diacritics, tatweel and the article", () => {
    expect(ids("الجزيرة")).toContain("ar-island");
    expect(ids("الجزيره")).toContain("ar-island");
    expect(ids("السِّمة")).toContain("ar-theme");
    expect(ids("ســمة")).toContain("ar-theme");
    expect(ids("بدء التشغيل")).toContain("autostart");
  });
  it("finds feature pages outside Settings", () => {
    expect(searchIndex(idx, "animated")[0].page).toBe("wallpapers");
  });
  it("returns nothing for an empty or unknown query", () => {
    expect(ids("")).toEqual([]);
    expect(ids("   ")).toEqual([]);
    expect(ids("zzzz")).toEqual([]);
  });
  it("expands only known words", () => {
    expect(expand("startup")).toContain("autostart");
    expect(expand("xyz")).toEqual(["xyz"]);
  });
});
