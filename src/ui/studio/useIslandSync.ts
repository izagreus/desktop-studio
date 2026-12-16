// Keeps the notch / floating island window in step with the app: its mode, look, language, clock, weather and the
// glass behind it. Sent only when something it shows changes.
import { useEffect, type Dispatch, type SetStateAction } from "react";
import { monitorGrid } from "../../core/grid";
import { getLang, t } from "../../core/i18n";
import type { DesktopState, Monitor } from "../../core/types";
import type { Wallpaper } from "../../core/wallpapers";
import { weatherKey, type Place } from "../../core/widgets";
import type { WallInfo } from "../../platform/api";
import { desktopLayer } from "../../platform/desktopLayer";
import { island, type IslandLook, type IslandMode, type IslandTop } from "../../platform/island";
import type { useWeather } from "../../platform/weather";
import { originalWallpaper } from "../glassService";

export interface IslandInputs {
  mode: IslandMode; look: IslandLook; top: IslandTop; setTop: Dispatch<SetStateAction<IslandTop>>;
  state: DesktopState | null;
  /** The screen the island sits on, and the screen the layer (and a picked wallpaper) is on. */
  screen: Monitor | undefined; layerScreenId: string | undefined;
  widgetsOn: boolean; wallpaper: Wallpaper | null; weActive: boolean; wallInfo: WallInfo | null;
  hour12: boolean; tz?: string; place: Place | null; weather: ReturnType<typeof useWeather>; fahrenheit?: boolean;
  onError: (m: string) => void;
}

export function useIslandSync(i: IslandInputs) {
  // The picked wallpaper is drawn only on the layer's screen.
  const ownWall = i.widgetsOn && i.screen && i.screen.id === i.layerScreenId ? i.wallpaper : null;
  // A moving wallpaper (a moving scene or a video) can't be copied into the notch as one still picture: it would show
  // one fixed colour while the wallpaper moves. The notch is then plain see-through glass over the live wallpaper, as
  // over Wallpaper Engine.
  const moving = !!ownWall && ((ownWall.type === "scene" && ownWall.moving) || (ownWall.type === "file" && ownWall.video));
  const backdrop = i.mode === "off" || !i.look.glass || !i.state || !i.screen || (i.weActive && !ownWall) || moving ? null
    : { monitor: i.screen.bounds, wallpaper: originalWallpaper(i.wallInfo, monitorGrid(i.state, i.screen)), custom: ownWall };
  const info = i.mode === "off" ? null : {
    above: i.top.on, skip: i.top.skip, autoHide: i.top.on && !!i.top.hide, ...(i.top.deskHide ? { deskHide: i.top.deskHide } : {}), backdrop,
    mode: i.mode, look: i.look, lang: getLang(), hour12: i.hour12, ...(i.tz ? { tz: i.tz } : {}), screen: i.screen?.bounds,
    ...(i.place ? { weather: i.weather[weatherKey(i.place)], place: i.place.name, fahrenheit: i.fahrenheit } : {}),
  };
  const key = JSON.stringify(info);
  const { setTop, onError } = i;
  useEffect(() => {
    const off = island.onError((e) => onError(t("The island could not be shown: {e}", { e: String(e) })));
    const skip = island.onSkip((list) => setTop((o) => ({ ...o, skip: list })));
    return () => { void off.then((f) => f()); void skip.then((f) => f()); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => {
    if (desktopLayer.available()) void island.set(info).catch((e) => onError(t("The island could not be shown: {e}", { e: String(e) })));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  // What the notch is told: the Studio's preview draws it from the same object, so both show the same thing.
  return info;
}
