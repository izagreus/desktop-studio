// Repeated icons: reads each desktop file's key (copies share one; see dupes.rs), finds the copies and moves them to
// the Recycle Bin on the user's click. The keys are read off the main thread and cached there; they are asked again
// only when the set of files on the desktop changes.
import { useEffect, useMemo, useState } from "react";
import { findDupes } from "../../core/dupes";
import type { DesktopState } from "../../core/types";
import { tools } from "../../platform/tools";

export function useDupes(state: DesktopState | null, rescan: () => Promise<unknown>, onError: (m: string) => void) {
  const [keys, setKeys] = useState<Record<string, string>>({});
  const filePaths = useMemo(() => (state?.items ?? []).map((i) => i.parsingPath).filter((x) => !x.startsWith("::")).sort().join("\n"), [state]);
  useEffect(() => {
    if (!tools.available() || !filePaths) return;
    let stop = false;
    void tools.dupKeys(filePaths.split("\n")).then((k) => { if (!stop) setKeys(k); }).catch(() => {});
    return () => { stop = true; };
  }, [filePaths]);
  /** Copy id -> id of the icon it repeats. */
  const dupes = useMemo(() => (state ? findDupes(state.items, keys) : {}), [state, keys]);
  /** Moves every copy to the Recycle Bin (the icon it repeats stays), then reads the desktop again. */
  const cleanDupes = async () => {
    const paths = (state?.items ?? []).filter((i) => dupes[i.id]).map((i) => i.parsingPath);
    if (!paths.length) return 0;
    try { const n = await tools.recycleCopies(paths); await rescan(); return n; } catch (e) { onError(String(e)); return 0; }
  };
  return { dupes, cleanDupes };
}
