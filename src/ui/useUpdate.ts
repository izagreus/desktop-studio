import { useCallback, useEffect, useState } from "react";
import { updateApi } from "../platform/api";

export type UpdateState = { phase: "idle" | "checking" | "latest" | "ready" | "installing" | "failed"; version?: string; note?: string };

/** Looks for a new version shortly after start and every 6 hours. Offline is normal, so background checks stay silent. */
export function useUpdate() {
  const [u, setU] = useState<UpdateState>({ phase: "idle" });
  const [available, setAvailable] = useState(false);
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
    if (!available) return;
    const first = setTimeout(() => void check(false), 20000);
    const t = setInterval(() => void check(false), 6 * 3600 * 1000);
    return () => { clearTimeout(first); clearInterval(t); };
  }, [available, check]);
  const install = async () => {
    const version = u.version;
    setU({ phase: "installing", version });
    try { await updateApi.install(); } catch (e) { setU({ phase: "ready", version, note: String(e) }); }
  };
  return { ...u, available, check: () => void check(true), install: () => void install() };
}
export type Updates = ReturnType<typeof useUpdate>;
