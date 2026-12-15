// Repeated icons: reads each desktop file's key (copies share one; see dupes.rs), finds the copies and moves them to
// the Recycle Bin on the user's click. The keys are read off the main thread and cached there; they are asked again
// only when the set of files on the desktop changes.
import { useEffect, useMemo, useState } from "react";
import { baseName, findDupes } from "../../core/dupes";
import type { DesktopState } from "../../core/types";
import { tools } from "../../platform/tools";

export function useDupes(state: DesktopState | null, rescan: () => Promise<unknown>, onError: (m: string) => void) {
  /** The keys, and the list of files they were read for. */
  const [got, setGot] = useState<{ of: string; keys: Record<string, string> }>({ of: "", keys: {} });
  const filePaths = useMemo(() => (state?.items ?? []).map((i) => i.parsingPath).filter((x) => !x.startsWith("::")).sort().join("\n"), [state]);
  useEffect(() => {
    if (!tools.available() || !filePaths) return;
    let stop = false;
    void tools.dupKeys(filePaths.split("\n"))
      .then((k) => { if (!stop) setGot({ of: filePaths, keys: k }); })
      .catch(() => { if (!stop) setGot((g) => ({ of: filePaths, keys: g.keys })); }); // never wait for good
    return () => { stop = true; };
  }, [filePaths]);
  /** A new file whose name matches another icon's (so it may be a copy) is waiting for its key. Until it comes, no icon
   *  is moved: otherwise the copy first went to the group of its type and only later on to Duplicates. */
  const pending = useMemo(() => {
    if (!state || !tools.available() || got.of === filePaths) return false;
    const known = new Set(got.of.split("\n"));
    const count = new Map<string, number>();
    for (const i of state.items) count.set(baseName(i.name), (count.get(baseName(i.name)) ?? 0) + 1);
    return state.items.some((i) => !i.parsingPath.startsWith("::") && !known.has(i.parsingPath) && (count.get(baseName(i.name)) ?? 0) > 1);
  }, [state, got, filePaths]);
  /** Copy id -> id of the icon it repeats. */
  const dupes = useMemo(() => (state ? findDupes(state.items, got.keys) : {}), [state, got]);
  /** Moves every copy to the Recycle Bin (the icon it repeats stays), then reads the desktop again. */
  const cleanDupes = async () => {
    const paths = (state?.items ?? []).filter((i) => dupes[i.id]).map((i) => i.parsingPath);
    if (!paths.length) return 0;
    try { const n = await tools.recycleCopies(paths); await rescan(); return n; } catch (e) { onError(String(e)); return 0; }
  };
  return { dupes, cleanDupes, dupesPending: pending };
}
