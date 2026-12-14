// Every window (?view=) and every studio page imports the CSS its own class names need, directly. CSS that only
// arrives through some other import (a page opened earlier, a helper imported from WidgetFace) disappears silently
// when that import moves: the pin windows lost all their styles that way once.
import { describe, expect, it } from "vitest";

const SRC = import.meta.glob(["./ui/*.tsx", "./app/*.tsx", "./features/*/*.tsx", "!./**/*.test.tsx"], { query: "?raw", import: "default", eager: true });
// Vitest blanks CSS even with ?raw, so the files are read from disk (the glob only lists them).
const fs = (globalThis as unknown as { process: { getBuiltinModule(m: "node:fs"): { readFileSync(p: URL, e: "utf8"): string } } }).process.getBuiltinModule("node:fs");
const CSS: Record<string, string> = Object.fromEntries(Object.keys(import.meta.glob(["./**/*.css"], { query: "?raw", import: "default", eager: true })).map((k) => [k, fs.readFileSync(new URL(k, import.meta.url), "utf8")]));

const file = (p: string) => { const s = SRC[p]; if (s === undefined) throw new Error(`no ${p}`); return s; };
/** Classes defined in a CSS file. */
const defined = (css: string) => new Set([...css.matchAll(/\.(-?[a-zA-Z_][\w-]*)/g)].map((m) => m[1]));
/** CSS files a module imports itself, resolved to the keys of CSS. */
function ownCss(p: string) {
  const dir = p.slice(0, p.lastIndexOf("/"));
  return [...file(p).matchAll(/^import "(\.{1,2}\/[^"]+\.css)";/gm)].map((m) => {
    const parts = `${dir}/${m[1]}`.split("/"), out: string[] = [];
    for (const x of parts) { if (x === "..") out.pop(); else if (x !== ".") out.push(x); }
    return `./${out.join("/")}`;
  });
}
/** Static class names in className="…" and the fixed part of className={`…`}. */
function used(src: string) {
  const out = new Set<string>();
  for (const m of src.matchAll(/className="([^"]+)"/g)) m[1].split(/\s+/).forEach((c) => c && out.add(c));
  for (const m of src.matchAll(/className=\{`([^`]*)`\}/g)) m[1].replace(/\S*\$\{[^}]*\}\S*/g, " ").split(/\s+/).forEach((c) => c && out.add(c)); // "is-${x}" is not checked
  return out;
}
const known = (paths: string[]) => paths.reduce((s, p) => { const c = CSS[p]; if (c === undefined) throw new Error(`no ${p}`); defined(c).forEach((x) => s.add(x)); return s; }, new Set<string>());

// Loaded by main.tsx for every window; the studio shell adds its own for every page.
const GLOBAL = ["./ui/styles.css"];
const SHELL = [...GLOBAL, "./shared/styles/tokens.css", "./shared/styles/components.css", "./app/shell.css"];

const VIEWS = { layer: "./ui/DesktopViews.tsx", island: "./ui/IslandView.tsx", search: "./ui/SearchView.tsx", note: "./ui/NoteView.tsx", pin: "./ui/PinView.tsx" };
const PAGES = Object.keys(SRC).filter((p) => /^\.\/features\/[^/]+\/[A-Z]\w*Page\.tsx$/.test(p));

describe("each window and page imports its own CSS", () => {
  it.each(Object.entries(VIEWS))("?view=%s", (_, p) => {
    expect(ownCss(p).length, `${p} imports no CSS of its own`).toBeGreaterThan(0);
    const have = known([...GLOBAL, ...ownCss(p)]);
    expect([...used(file(p))].filter((c) => !have.has(c))).toEqual([]);
  });
  it("found the eight pages", () => expect(PAGES).toHaveLength(8));
  it.each(PAGES)("%s", (p) => {
    const have = known([...SHELL, ...ownCss(p)]);
    expect([...used(file(p))].filter((c) => !have.has(c))).toEqual([]);
  });
});
