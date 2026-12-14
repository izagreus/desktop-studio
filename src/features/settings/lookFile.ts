// Look files: save how the desktop looks to a file, and load one back (never which icon is in which group).
import { t } from "../../core/i18n";
import { parseLook } from "../../core/look";
import { tools } from "../../platform/tools";
import type { Studio } from "../../ui/useStudio";

/** Saves the look; in a plain browser it is downloaded instead. Returns a short note, or null when nothing was saved. */
export async function saveLook(s: Studio): Promise<string | null> {
  const text = s.lookText();
  if (!text) return null;
  if (!tools.available()) {
    const url = URL.createObjectURL(new Blob([text], { type: "application/json" }));
    Object.assign(document.createElement("a"), { href: url, download: "Desktop Studio look.json" }).click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    return t("Look saved");
  }
  try { await tools.saveLook(text); return t("Look saved in Documents, Desktop Studio folder"); } catch (e) { s.setError(t("The look could not be saved: {e}", { e: String(e) })); return null; }
}

export async function loadLookFile(s: Studio, f: File): Promise<string | null> {
  const look = f.size < 2_000_000 ? parseLook(await f.text()) : null;
  if (!look) { s.setError(t("This is not a Desktop Studio look file.")); return null; }
  s.loadLook(look);
  return t("Look loaded");
}
