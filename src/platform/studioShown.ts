// Whether the studio window is on screen. Rust keeps the answer (it hides and shows the window) and says when it
// changes. While hidden, the studio stops drawing its pages: the Desktop page's live widgets, folder lists and usage
// readings would otherwise keep running behind a window nobody sees.
import { useEffect, useState } from "react";
import { isTauri } from "./island";

export function useStudioShown(): boolean {
  const [shown, setShown] = useState(true);
  useEffect(() => {
    if (!isTauri()) return;
    let gone = false, off: (() => void) | undefined;
    void (async () => {
      const [{ invoke }, { listen }] = await Promise.all([import("@tauri-apps/api/core"), import("@tauri-apps/api/event")]);
      const un = await listen<boolean>("studio-shown", (e) => setShown(e.payload));
      if (gone) un(); else off = un;
      const now = await invoke<boolean>("studio_shown").catch(() => true);
      if (!gone) setShown(now);
    })().catch(() => {});
    return () => { gone = true; off?.(); };
  }, []);
  return shown;
}
