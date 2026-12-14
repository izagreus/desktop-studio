// How the studio window itself looks: dark / light / follow Windows, and motion. UI-only preferences, kept in
// localStorage (never in the desktop layout file), so they cannot affect icons, groups or profiles.
import { useCallback, useEffect, useState } from "react";

export type AppMode = "system" | "dark" | "light";
const MODE_KEY = "desktop-studio.app-mode";
const MOTION_KEY = "desktop-studio.motion";
const STARTUP_KEY = "desktop-studio.startup-note";

const read = (k: string) => { try { return localStorage.getItem(k); } catch { return null; } };
const write = (k: string, v: string) => { try { localStorage.setItem(k, v); } catch { /* private mode: this session only */ } };
const listeners = new Set<() => void>();
const changed = () => listeners.forEach((f) => f());

export const storedMode = (): AppMode => { const v = read(MODE_KEY); return v === "dark" || v === "light" ? v : "system"; };
export function setAppMode(m: AppMode) { write(MODE_KEY, m); changed(); }
export const storedMotion = () => read(MOTION_KEY) !== "off";
export function setMotion(on: boolean) { write(MOTION_KEY, on ? "on" : "off"); changed(); }

/** The resolved look for the shell (data-mode / data-motion), updated live when Windows switches light/dark. */
export function useAppLook() {
  const [, bump] = useState(0);
  const [sysLight, setSysLight] = useState(() => typeof matchMedia !== "undefined" && matchMedia("(prefers-color-scheme: light)").matches);
  const [startupHidden, setStartupHidden] = useState(() => read(STARTUP_KEY) === "off");
  useEffect(() => {
    const f = () => bump((n) => n + 1);
    listeners.add(f);
    const mq = typeof matchMedia !== "undefined" ? matchMedia("(prefers-color-scheme: light)") : null;
    const sys = () => setSysLight(!!mq?.matches);
    mq?.addEventListener("change", sys);
    return () => { listeners.delete(f); mq?.removeEventListener("change", sys); };
  }, []);
  const pref = storedMode();
  const hideStartup = useCallback(() => { write(STARTUP_KEY, "off"); setStartupHidden(true); }, []);
  return { pref, mode: pref === "system" ? (sysLight ? "light" : "dark") : pref, motion: storedMotion(), startupHidden, hideStartup };
}
