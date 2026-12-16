import { describe, expect, it } from "vitest";
import { resolveLang, systemLang, t } from "./i18n";
import { TEXTS } from "./locales";

// Texts shown through a variable (t(label)) rather than t("..."), so the scan below can't see them.
const DYNAMIC = ["Left", "Right", "Spread", "Board", "Center", "Edges", "Columns of groups on the left", "Columns of groups on the right",
  "Spread across the whole screen", "Rows along the top, centred", "Gathered in the middle", "Both sides, middle left clear", "Tight", "Normal", "Airy",
  "Clock", "Calendar", "Weather", "Small", "Medium", "Large", "Wallpaper", "Solid", "Gradient", "Square", "Soft", "Round", "Glass", "Clear",
  "Frosted", "Dark", "Color", "Digital", "Analog", "Minimal", "Flip", "Words", "Moving", "Photos", "Aurora", "Silk", "Dunes", "Space", "Ocean", "Calm",
  "Unsorted", "System", "Games", "Media & Creative", "Work & Dev", "Internet & Social", "Utilities", "Documents", "Folders", "Applications",
  "Partly cloudy", "Cloudy", "Fog", "Rain", "Snow", "Thunderstorm", "Off", "Notch", "Island",
  "Blue", "Purple", "Pink", "Orange", "Green", "Teal"];

declare global { interface ImportMeta { glob(pattern: string[], o: { query: string; import: string; eager: true }): Record<string, string> } }
// Every source file as text (Vite reads them when the test is built).
const SOURCES = import.meta.glob(["../**/*.ts", "../**/*.tsx", "!../**/*.test.*", "!./locales.ts"], { query: "?raw", import: "default", eager: true });

function usedKeys(out = new Set<string>()) {
  for (const [file, text] of Object.entries(SOURCES)) {
    for (const m of text.matchAll(/\b(?:t|tr)\(\s*"((?:[^"\\]|\\.)*)"/g)) out.add(JSON.parse(`"${m[1]}"`));
    // The new pages keep labels in data (sections, feature entries, widget descriptions), translated when shown.
    if (/^\.\.\/(features|app)\//.test(file))
      for (const m of text.matchAll(/\b(?:title|desc|label|section):\s*"((?:[^"\\]|\\.)*)"/g)) if (/[A-Za-z]/.test(m[1])) out.add(JSON.parse(`"${m[1]}"`));
  }
  return out;
}

describe("languages", () => {
  it("every text the app shows has Arabic, Chinese, French and Spanish", () => {
    expect(Object.keys(SOURCES).length).toBeGreaterThan(20);
    const keys = [...usedKeys(), ...DYNAMIC];
    const missing = keys.filter((k) => !TEXTS[k] || TEXTS[k].some((x) => !x.trim()));
    expect(missing).toEqual([]);
  });
  it("keeps the {placeholders} of every text", () => {
    for (const [en, row] of Object.entries(TEXTS)) {
      const want = (en.match(/\{\w+\}/g) ?? []).sort().join();
      for (const x of row) expect((x.match(/\{\w+\}/g) ?? []).sort().join(), `${en} → ${x}`).toBe(want);
    }
  });
  it("fills in values and falls back to English", () => {
    expect(t("{n} icons out of place", { n: 3 }, "fr")).toBe("3 icônes mal placées");
    expect(t("Not a known text", undefined, "ar")).toBe("Not a known text");
  });
  it("follows the Windows language when set to auto", () => {
    expect(systemLang(["ar-IQ", "en-US"])).toBe("ar");
    expect(systemLang(["de-DE", "zh-CN"])).toBe("zh");
    expect(systemLang(["de-DE"])).toBe("en");
    expect(resolveLang("es")).toBe("es");
  });
});

describe("group names", () => {
  it("follow a language change only while the user has not renamed them", async () => {
    const { relabelDefaultGroups } = await import("./categorize");
    const ws = { assignments: {}, groups: [
      { id: "games", name: "Games", color: "#f00", order: 0, itemOrder: [] },
      { id: "work", name: "My stuff", color: "#00f", order: 1, itemOrder: [] },
      { id: "group-1", name: "Folders", color: "#0f0", order: 2, itemOrder: [] }, // the user's own group, named like a suggested one
      { id: "media", name: "Games", color: "#0f0", order: 3, itemOrder: [] }, // renamed to another suggested group's name
      { id: "group-2", name: "New group", color: "#0f0", order: 4, itemOrder: [] },
    ] } as any;
    const ar = relabelDefaultGroups(ws, "ar");
    expect(ar.groups.map((g: any) => g.name)).toEqual(["الألعاب", "My stuff", "Folders", "Games", "مجموعة جديدة"]);
    expect(relabelDefaultGroups(ar, "fr").groups[0].name).toBe("Jeux");
    expect(relabelDefaultGroups(ws, "en")).toBe(ws);
  });
});
