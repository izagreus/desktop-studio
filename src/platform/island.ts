// Bridge to the notch / floating island window (Tauri only; in the browser it shows sample data for previews).
import type { Weather } from "../core/widgets";

export type IslandMode = "off" | "notch" | "island";
export interface IslandLook { color: string; text: string; opacity: number }
export const ISLAND_LOOK: IslandLook = { color: "#0b0c0f", text: "#ffffff", opacity: 1 };
export interface IslandInfo { mode: "notch" | "island"; look: IslandLook; lang: "en" | "ar"; hour12: boolean; weather?: Weather; place?: string; fahrenheit?: boolean }
export interface Media { title: string; artist: string; playing: boolean }
export interface Art { title: string; artist: string; url: string }

const isTauri = () => typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
async function call<T>(cmd: string, args?: Record<string, unknown>) { return (await import("@tauri-apps/api/core")).invoke<T>(cmd, args); }
async function on<T>(name: string, cb: (v: T) => void) { return isTauri() ? (await import("@tauri-apps/api/event")).listen<T>(name, (e) => cb(e.payload)) : () => {}; }

const q = () => new URLSearchParams(location.search);
const sample = (): IslandInfo => ({ mode: q().get("mode") === "notch" ? "notch" : "island", look: ISLAND_LOOK, lang: q().get("lang") === "ar" ? "ar" : "en", hour12: true, place: "Baghdad",
  weather: { at: Date.now(), temp: 21.4, code: 2, day: true, days: [{ date: "", code: 2, max: 24, min: 12 }] } });

const sampleArt = (): Art => ({ title: "A fairly long song name that gets cut", artist: "Sample artist", url: "data:image/svg+xml," + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 320 180"><rect width="320" height="180" fill="#7c3aed"/><circle cx="160" cy="90" r="60" fill="#fbbf24"/></svg>') });

export const island = {
  set: (info: IslandInfo | null) => call<void>("island_set", { info }),
  info: () => (isTauri() ? call<IslandInfo | null>("island_info") : Promise.resolve(sample())),
  size: (w: number, h: number) => (isTauri() ? call<void>("island_size", { w, h }) : Promise.resolve()),
  media: () => (isTauri() ? call<Media | null>("media_now") : Promise.resolve(q().has("silent") ? null : { title: "A fairly long song name that gets cut", artist: "Sample artist", playing: true })),
  /** The cover Windows has for the song; null when the app playing it gives none. */
  art: () => (isTauri() ? call<Art | null>("media_art") : Promise.resolve(q().has("noart") || q().has("silent") ? null : sampleArt())),
  press: (key: "prev" | "toggle" | "next") => (isTauri() ? call<boolean>("media_press", { key }) : Promise.resolve(true)),
  /** Four bar heights (0 to 1, bass to treble) of what the PC is playing, about 30 times a second while on. */
  levels: (on: boolean) => (isTauri() ? call<void>("island_levels", { on }) : Promise.resolve()),
  onLevels: (cb: (v: number[]) => void) => on<number[]>("island-levels", cb),
  onInfo: (cb: (i: IslandInfo | null) => void) => on<IslandInfo | null>("island-info", cb),
  /** Windows could not create the island's window. */
  onError: (cb: (why: string) => void) => on<string>("island-error", cb),
  onHidden: (cb: (hidden: boolean) => void) => on<boolean>("island-hidden", cb),
};
