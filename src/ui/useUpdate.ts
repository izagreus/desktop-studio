import { useCallback, useEffect, useRef, useState } from "react";
import { updateApi } from "../platform/api";

export type UpdateState = { phase: "idle" | "checking" | "latest" | "ready" | "installing" | "failed"; version?: string; note?: string };

/** Unless switched off, looks for a new version shortly after start and every 6 hours. Offline is normal, so background checks stay silent. */
export function useUpdate() {
  const [u, setU] = useState<UpdateState>({ phase: "idle" });
  const [available, setAvailable] = useState(false);
  const [auto, setAutoState] = useState(() => localStorage.getItem("desktop-studio.auto-update") !== "off");
  const setAuto = (on: boolean) => { localStorage.setItem("desktop-studio.auto-update", on ? "on" : "off"); setAutoState(on); };
  useEffect(() => { void updateApi.supported().then(setAvailable).catch(() => {}); }, []);
  const check = useCallback(async (asked: boolean) => {
    if (asked) setU((p) => (p.phase === "ready" ? p : { phase: "checking" }));
    try {
      const r = await updateApi.download();
      setU((p) => (p.phase === "installing" ? p : r.ready ? { phase: "ready", version: r.ready } : { phase: asked ? "latest" : "idle", version: r.current }));
    } catch (e) {
      if (asked) setU((p) => (p.phase === "ready" ? p : { phase: "failed", note: String(e) }));
    }
  }, []);
  useEffect(() => {
    if (!available || !auto) return;
    const first = setTimeout(() => void check(false), 20000);
    const t = setInterval(() => void check(false), 6 * 3600 * 1000);
    return () => { clearTimeout(first); clearInterval(t); };
  }, [available, auto, check]);
  /** One install at a time: a second press while the first runs does nothing (it would start a second installer). */
  const installing = useRef(false);
  const install = async () => {
    if (installing.current) return;
    installing.current = true;
    const version = u.version;
    setU({ phase: "installing", version });
    try { await updateApi.install(); } catch (e) { setU({ phase: "ready", version, note: String(e) }); } finally { installing.current = false; }
  };
  return { ...u, available, auto, setAuto, check: () => void check(true), install: () => void install() };
}
export type Updates = ReturnType<typeof useUpdate>;
