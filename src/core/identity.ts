import type { DesktopItem, ItemKind, ItemSource, Monitor } from "./types";

// Raw item as reported by an adapter (Rust Explorer adapter, probe JSON or fixtures).
export interface RawItem {
  name: string;
  parsingPath: string;
  attributes: number;
  position: { x: number; y: number };
  target?: string | null;
}

const SFGAO_LINK = 0x00010000;
const SFGAO_HIDDEN = 0x00080000;
const SFGAO_FOLDER = 0x20000000;
const SFGAO_FILESYSTEM = 0x40000000;

/** Windows paths are case-insensitive; normalize separators and case for identity. */
export function identityKey(parsingPath: string): string {
  return parsingPath.trim().replace(/\//g, "\\").replace(/\\+$/, "").toLowerCase();
}

export function extensionOf(path: string): string | null {
  if (path.startsWith("::")) return null;
  const base = path.split("\\").pop() ?? "";
  const dot = base.lastIndexOf(".");
  return dot > 0 ? base.slice(dot + 1).toLowerCase() : null;
}

export function classify(raw: RawItem): { kind: ItemKind; source: ItemSource; ext: string | null; hidden: boolean } {
  const p = raw.parsingPath;
  const ext = extensionOf(p);
  const hidden = (raw.attributes & SFGAO_HIDDEN) !== 0;
  const lower = p.toLowerCase();
  const source: ItemSource = p.startsWith("::")
    ? "virtual"
    : /\\users\\public\\desktop\\/.test(lower)
      ? "public"
      : /\\desktop\\/.test(lower)
        ? "user"
        : "other";
  let kind: ItemKind;
  if (source === "virtual" || (!(raw.attributes & SFGAO_FILESYSTEM) && !ext)) kind = "system";
  else if (ext === "url") kind = "internetShortcut";
  else if (raw.attributes & SFGAO_LINK || ext === "lnk") kind = "shortcut";
  else if (raw.attributes & SFGAO_FOLDER) kind = source === "other" ? "system" : "folder";
  else if (ext === "exe" || ext === "appref-ms") kind = "application";
  else kind = "file";
  return { kind, source, ext, hidden };
}

/**
 * Build domain items with unique ids. Duplicate parsing paths (should not happen in Explorer) get a
 * "#n" suffix and a warning; duplicate display names (user vs public desktop) are reported, not merged.
 */
export function buildItems(raws: RawItem[]): { items: DesktopItem[]; warnings: string[] } {
  const seen = new Map<string, number>();
  const names = new Map<string, number>();
  const warnings: string[] = [];
  const items = raws.map((raw) => {
    let id = identityKey(raw.parsingPath);
    const n = seen.get(id) ?? 0;
    seen.set(id, n + 1);
    if (n > 0) {
      warnings.push(`Duplicate identity "${raw.parsingPath}" — disambiguated as #${n + 1}.`);
      id = `${id}#${n + 1}`;
    }
    const nameKey = raw.name.toLowerCase();
    names.set(nameKey, (names.get(nameKey) ?? 0) + 1);
    return { id, name: raw.name, parsingPath: raw.parsingPath, position: { ...raw.position }, target: raw.target ?? null, ...classify(raw) };
  });
  for (const [name, count] of names) {
    if (count > 1) warnings.push(`${count} items share the display name "${name}" (e.g. user and public desktop).`);
  }
  return { items, warnings };
}

/** Signature used to detect monitor/resolution/DPI changes between snapshot and restore. */
export function monitorSignature(monitors: Monitor[]): string {
  return [...monitors]
    .sort((a, b) => a.bounds.x - b.bounds.x || a.bounds.y - b.bounds.y)
    .map((m) => `${m.bounds.x},${m.bounds.y},${m.bounds.w}x${m.bounds.h}@${m.dpi}`)
    .join("|");
}
