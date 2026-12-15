// Sample readings for the Notch & Island preview: the real notch component draws them, with the notch's own settings
// (the same info object the notch window gets). Every command here does nothing: the preview never plays, seeks,
// changes the volume, mutes the microphone or resizes a window, and it starts no watcher on the PC.
import { t } from "../../core/i18n";
import { showOf, type IslandInfo, type IslandStatus, type Media } from "../../platform/island";
import type { IslandApi, IslandPreview } from "../../ui/IslandView";
import type { Demo } from "./demos";

const none = () => Promise.resolve(() => {});
const done = <T,>(v: T) => () => Promise.resolve(v);

/** The info the preview draws: the notch's own, plus what the example needs to be visible (a weather sample when no
 *  place is set, the microphone dots or the timer switched on for their examples). Never the PC's glass backdrop:
 *  that is cut for the real window's spot on the screen. */
export function previewInfo(info: IslandInfo, demo: Demo): IslandInfo {
  const show = showOf(info.look);
  const want = demo === "mic" || demo === "camera" ? { privacy: true } : demo === "timer" ? { timer: true } : {};
  const sample = demo === "weather" && !info.weather
    ? { weather: { at: Date.now(), temp: 21, code: 2, day: true, days: [{ date: "", code: 2, max: 24, min: 12 }] }, place: t("Example") }
    : {};
  return { ...info, ...sample, backdrop: null, look: { ...info.look, show: { ...show, ...want } } };
}

export function previewState(demo: Demo): IslandPreview {
  switch (demo) {
    case "media": return { open: true };
    case "volume": return { open: false, pop: { kind: "vol", level: 0.6, muted: false } };
    case "lang": return { open: false, pop: { kind: "lang", lang: "EN" } };
    case "caps": return { open: false, pop: { kind: "caps", on: true } };
    case "timer": return { open: false, timerEnd: Date.now() + 5 * 60_000 };
    default: return { open: false };
  }
}

export function previewApi(info: IslandInfo, demo: Demo): IslandApi {
  const song: Media | null = demo === "music" || demo === "media"
    ? { title: t("A song that is playing shows here"), artist: "", playing: true, position: 83, duration: 214, seekable: true }
    : null;
  const status: IslandStatus = { battery: null, mic: demo === "mic" ? [t("Example")] : [], camera: demo === "camera" ? [t("Example")] : [], micMuted: null };
  return {
    set: () => Promise.resolve(),
    info: done(previewInfo(info, demo)),
    size: () => Promise.resolve(),
    media: done(song),
    art: done(null),
    seek: () => Promise.resolve(false),
    press: () => Promise.resolve(false),
    levels: () => Promise.resolve(),
    onLevels: none,
    onInfo: none,
    onError: none,
    onHidden: none,
    onOver: none,
    onLeave: none,
    onSkip: none,
    status: done(status),
    volume: done(demo === "media" ? { level: 0.6, muted: false } : null),
    setVolume: () => Promise.resolve(),
    keys: done({ lang: "", caps: false }),
    keysWatch: () => Promise.resolve(),
    onVolume: none,
    onKeys: none,
    micMute: () => Promise.resolve(false),
  } as IslandApi;
}
