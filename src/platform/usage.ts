// How busy the PC is, and the open apps (Tauri). In the browser preview a made-up reading is shown instead.
const isTauri = () => typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
const call = async <T>(cmd: string, args?: Record<string, unknown>) => (await import("@tauri-apps/api/core")).invoke<T>(cmd, args);

export interface RunningApp { exe: string; exes: string[]; name: string; path: string; cpu: number; ram: number; windows: number; background: boolean }
export interface Usage {
  cpu: number; gpu: number | null; ram: number; ram_used_gb: number; ram_total_gb: number; disk: number | null;
  net_down: number | null; net_up: number | null; vram_gb: number | null; vram_total_gb?: number | null;
  gpu_temp: number | null; cpu_temp: number | null; disk_temp?: number | null;
  history: { cpu: number[]; gpu: number[]; ram: number[] };
  apps: RunningApp[]; paused: boolean; ready: boolean;
}

const wave = (n: number, base: number, k: number) => Array.from({ length: n }, (_, i) => Math.max(0, Math.min(100, base + Math.sin(i / k) * 12 + ((i * 7) % 5))));
export const SAMPLE_USAGE: Usage = {
  cpu: 23, gpu: 41, ram: 58, ram_used_gb: 18.6, ram_total_gb: 32, disk: 4, gpu_temp: 52, cpu_temp: null, disk_temp: 38, net_down: 820, net_up: 64, vram_gb: 3.4, vram_total_gb: 12,
  history: { cpu: wave(30, 22, 3), gpu: wave(30, 38, 4), ram: wave(30, 57, 9).map((v) => 55 + v / 30) },
  apps: [
    { exe: "chrome.exe", exes: ["chrome.exe"], name: "Google Chrome", path: "", cpu: 6.2, ram: 1840, windows: 2, background: false },
    { exe: "code.exe", exes: ["code.exe"], name: "Visual Studio Code", path: "", cpu: 2.1, ram: 960, windows: 1, background: false },
    { exe: "spotify.exe", exes: ["spotify.exe"], name: "Spotify", path: "", cpu: 0.8, ram: 310, windows: 0, background: true },
  ],
  paused: false, ready: true,
};

export const usage = {
  /** The latest reading (read every 2 s while asked for). */
  /** `everyMs`: how often the figures should be read while this one looks (default once a second). */
  now: (everyMs?: number): Promise<Usage> => (isTauri() ? call<Usage>("usage_now", { everyMs: everyMs ?? 1000 }) : Promise.resolve(SAMPLE_USAGE)),
  focus: (a: RunningApp) => call<boolean>("app_focus", { exes: a.exes }),
  /** Politely first; `force` ends it at once. Resolves to whether it is still running. */
  end: (a: RunningApp, force: boolean) => call<boolean>("end_task", { exes: a.exes, force }),
};

/** Network speed in bits, as internet plans and Task Manager give it: "56 Kbps" / "6.7 Mbps" / "240 Mbps". `kb` is KB/s. */
export const speedText = (kb: number) => {
  const kbit = (kb * 1024 * 8) / 1000;
  if (kbit < 1000) return `${Math.round(kbit)} Kbps`;
  const m = kbit / 1000;
  return `${m < 100 ? m.toFixed(1) : Math.round(m)} Mbps`;
};
/** "1.8 GB" / "310 MB". */
export const memText = (mb: number) => (mb >= 1024 ? `${(mb / 1024).toFixed(1)} GB` : `${Math.round(mb)} MB`);
