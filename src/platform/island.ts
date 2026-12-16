// Bridge to the notch / floating island window (Tauri only; in the browser it shows sample data for previews).
import type { Rect } from "../core/types";
import type { Wallpaper } from "../core/wallpapers";
import type { Weather } from "../core/widgets";
import type { Lang } from "../core/i18n";

export type IslandMode = "off" | "notch" | "island";
/** What the island shows besides time, weather and music. Each one can be switched off. */
export interface IslandShow { battery: boolean; privacy: boolean; timer: boolean; /** a moment in the closed notch when the keyboard language or Caps Lock changes */ keys?: boolean; /** a moment in the closed notch when the volume changes (keyboard keys, taskbar) */ volumePop?: boolean; /** the charge stays in the closed notch / island, not only when low or plugged in */ batteryAlways?: boolean }
export const ISLAND_SHOW: IslandShow = { battery: true, privacy: true, timer: true, keys: true, volumePop: true };
/** glass: the wallpaper shows through blurred; opacity is then the strength of the colour over it. */
export interface IslandLook { color: string; text: string; opacity: number; glass?: boolean; /** no background at all, only the text (solid while over an app) */ clear?: boolean; /** colour from the wallpaper instead of `color` */ fromWall?: boolean; /** the weather widget whose city the notch shows ("home": where this PC is; unset: the first) */ weatherFrom?: string; /** the clock widget whose time (city and 12/24 h) the notch shows ("home": this PC's time; unset: the first) */ clockFrom?: string; show?: IslandShow; /** the screen it sits on (unset: Windows' main screen) */ screen?: import("../core/displays").DisplayRef }
export const ISLAND_LOOK: IslandLook = { color: "#0b0c0f", text: "#ffffff", opacity: 1 };
export const showOf = (l: IslandLook): IslandShow => ({ ...ISLAND_SHOW, ...l.show });
export const GLASS_TINT = 0.35;
/** What is behind the window, for the glass. Null when another app (Wallpaper Engine) draws it: that can't be blurred. */
export interface Backdrop { monitor: Rect; wallpaper: { path: string | null; mode: number; color: string }; custom: Wallpaper | null }
/** on: the notch stays above open apps, except exclusive full screen and the apps in skip (program file names, lower case). */
export interface IslandTop { on: boolean; skip: string[]; /** tuck the notch away over apps when not in use */ hide?: boolean;
  /** tuck it away on the empty desktop too, after this many seconds unused; unset = never */ deskHide?: number }
/** Delays offered for tucking the notch away on the desktop, in seconds. */
export const DESK_HIDE = [10, 30, 60, 300] as const;
/** How long the notch waits before tucking away (ms), 0 = it stays: over apps after a few seconds when "Tuck away over
 *  apps" is on, on the desktop after the delay picked for "Tuck away on the desktop". Never while busy (open, ringing,
 *  timing, showing news). */
export function tuckDelay(o: { busy: boolean; over: boolean; autoHide?: boolean; deskHide?: number }): number {
  if (o.busy) return 0;
  if (o.over) return o.autoHide ? 4000 : 0;
  return (o.deskHide ?? 0) * 1000;
}
export const DESK_HIDE_LABEL: Record<(typeof DESK_HIDE)[number], string> = { 10: "10 seconds", 30: "30 seconds", 60: "1 minute", 300: "5 minutes" };
export interface IslandInfo { above?: boolean; skip?: string[]; /** tuck away over apps after a few idle seconds */ autoHide?: boolean; /** tuck away on the desktop after this many idle seconds */ deskHide?: number; /** the screen it sits on now (physical px) */ screen?: { x: number; y: number; w: number; h: number }; backdrop?: Backdrop | null; mode: "notch" | "island"; look: IslandLook; lang: Lang; hour12: boolean; /** IANA time zone of the picked clock; unset: this PC's */ tz?: string; weather?: Weather; place?: string; fahrenheit?: boolean }
/** From Windows: battery (null without one), apps using the microphone / camera now, the microphone's mute. */
export interface IslandVolume { level: number; muted: boolean }
export interface IslandStatus { battery: { percent: number; charging: boolean; plugged: boolean } | null; mic: string[]; camera: string[]; micMuted: boolean | null }
/** `position` / `duration`: seconds, 0 when the app does not say; `seekable`: the app lets the position change. */
export interface Media { title: string; artist: string; playing: boolean; position: number; duration: number; seekable: boolean }
export interface Art { title: string; artist: string; url: string }

export const isTauri = () => typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
async function call<T>(cmd: string, args?: Record<string, unknown>) { return (await import("@tauri-apps/api/core")).invoke<T>(cmd, args); }
async function on<T>(name: string, cb: (v: T) => void) { return isTauri() ? (await import("@tauri-apps/api/event")).listen<T>(name, (e) => cb(e.payload)) : () => {}; }

const q = () => new URLSearchParams(location.search);
const sample = (): IslandInfo => ({ mode: q().get("mode") === "notch" ? "notch" : "island", look: { ...(q().has("glass") ? { ...ISLAND_LOOK, glass: true, opacity: GLASS_TINT } : ISLAND_LOOK), ...(q().has("batalways") ? { show: { ...ISLAND_SHOW, batteryAlways: true } } : {}) }, lang: q().get("lang") === "ar" ? "ar" : "en", hour12: true, place: "Baghdad",
  backdrop: q().has("blind") ? null : { monitor: { x: 0, y: 0, w: innerWidth * devicePixelRatio, h: innerHeight * devicePixelRatio }, wallpaper: { path: null, mode: 4, color: "#101418" }, custom: { type: "scene", id: q().get("scene") ?? "dunes", moving: false, height: 1080 } },
  weather: { at: Date.now(), temp: 21.4, code: 2, day: true, days: [{ date: "", code: 2, max: 24, min: 12 }] } });

const sampleArt = (): Art => ({ title: "A fairly long song name that gets cut", artist: "Sample artist", url: "data:image/svg+xml," + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 320 180"><rect width="320" height="180" fill="#7c3aed"/><circle cx="160" cy="90" r="60" fill="#fbbf24"/></svg>') });

/** win: the input thread of the window in use (a switch of windows is not a language change). */
export type Keys = { lang: string; caps: boolean; win?: number };
export const island = {
  set: (info: IslandInfo | null) => call<void>("island_set", { info }),
  info: () => (isTauri() ? call<IslandInfo | null>("island_info") : Promise.resolve(sample())),
  size: (w: number, h: number) => (isTauri() ? call<void>("island_size", { w, h }) : Promise.resolve()),
  media: () => (isTauri() ? call<Media | null>("media_now") : Promise.resolve(q().has("silent") ? null : { title: "A fairly long song name that gets cut", artist: "Sample artist", playing: true, position: 72, duration: 214, seekable: true })),
  /** The cover Windows has for the song; null when the app playing it gives none. */
  art: () => (isTauri() ? call<Art | null>("media_art") : Promise.resolve(q().has("noart") || q().has("silent") ? null : sampleArt())),
  /** Moves the song to this point (seconds). Only when the user drags or clicks the seek bar. */
  seek: (secs: number) => (isTauri() ? call<boolean>("media_seek", { secs }) : Promise.resolve(true)),
  press: (key: "prev" | "toggle" | "next") => (isTauri() ? call<boolean>("media_press", { key }) : Promise.resolve(true)),
  /** Four bar heights (0 to 1, bass to treble) of what the PC is playing, about 30 times a second while on. */
  levels: (on: boolean) => (isTauri() ? call<void>("island_levels", { on }) : Promise.resolve()),
  onLevels: (cb: (v: number[]) => void) => on<number[]>("island-levels", cb),
  onInfo: (cb: (i: IslandInfo | null) => void) => on<IslandInfo | null>("island-info", cb),
  /** Windows could not create the island's window. */
  onError: (cb: (why: string) => void) => on<string>("island-error", cb),
  onHidden: (cb: (hidden: boolean) => void) => on<boolean>("island-hidden", cb),
  /** An app window is in front, under the notch (only while it is above open apps). */
  onOver: (cb: (over: boolean) => void) => on<boolean>("island-over", cb),
  /** The mouse is outside the open notch (the watcher saw it; the page can miss "mouse left"). */
  onLeave: (cb: () => void) => on<null>("island-leave", () => cb()),
  /** Ctrl+Alt+I changed the apps the notch stays out of. */
  onSkip: (cb: (skip: string[]) => void) => on<string[]>("island-skip", cb),
  status: (battery: boolean, privacy: boolean) => (isTauri() ? call<IslandStatus>("island_status", { battery, privacy })
    : Promise.resolve<IslandStatus>({ battery: q().has("nobattery") ? null : { percent: 64, charging: q().has("plug"), plugged: q().has("plug") }, mic: q().has("mic") ? ["Discord"] : [], camera: q().has("cam") ? ["Teams"] : [], micMuted: false })),
  /** The PC sound volume 0..1 and mute; null without a sound device. */
  volume: () => (isTauri() ? call<IslandVolume | null>("volume_get") : Promise.resolve<IslandVolume | null>({ level: Number(q().get("vol") ?? 0.45), muted: false })),
  setVolume: (level: number | null, mute: boolean | null = null) => (isTauri() ? call<void>("volume_set", { level, mute }) : Promise.resolve()),
  /** The keyboard language of the window in use (two-letter code) and Caps Lock. */
  keys: () => (isTauri() ? call<Keys>("island_keys") : Promise.resolve<Keys>({ lang: q().get("kbd") ?? "en", caps: q().has("caps") })),
  /** Rust tells "island-keys" as soon as the language or Caps Lock changes (and once when switched on). */
  keysWatch: (on: boolean, volume = false) => (isTauri() ? call<void>("island_keys_watch", { on, volume }) : Promise.resolve()),
  /** The volume changed (only while keysWatch runs with volume on). */
  onVolume: (cb: (v: IslandVolume) => void) => on<IslandVolume>("island-volume", cb),
  onKeys: (cb: (k: Keys) => void) => on<Keys>("island-keys", cb),
  micMute: (mute: boolean) => (isTauri() ? call<boolean>("mic_mute", { mute }) : Promise.resolve(mute)),
};
