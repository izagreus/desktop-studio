// Per-app sound (Tauri): every app that plays sound, with its own volume and mute. In the browser preview a made-up list.
const isTauri = () => typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
const call = async <T>(cmd: string, args?: Record<string, unknown>) => (await import("@tauri-apps/api/core")).invoke<T>(cmd, args);

export interface MixApp { key: string; name: string; path: string; volume: number; muted: boolean; playing: boolean }

let sample: MixApp[] = [
  { key: "spotify.exe", name: "Spotify", path: "", volume: 0.8, muted: false, playing: true },
  { key: "discord.exe", name: "Discord", path: "", volume: 0.55, muted: false, playing: true },
  { key: "chrome.exe", name: "Google Chrome", path: "", volume: 1, muted: true, playing: false },
];

export const mixer = {
  apps: (): Promise<MixApp[]> => (isTauri() ? call<MixApp[]>("mixer_apps") : Promise.resolve(sample)),
  /** Only on the user's own move of a slider or press of a button. */
  set: (key: string, change: { volume?: number; mute?: boolean }) => {
    if (!isTauri()) { sample = sample.map((a) => (a.key === key ? { ...a, ...(change.volume != null ? { volume: change.volume } : {}), ...(change.mute != null ? { muted: change.mute } : {}) } : a)); return Promise.resolve(); }
    return call<void>("mixer_set", { key, volume: change.volume ?? null, mute: change.mute ?? null });
  },
};
