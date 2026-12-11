// Weather for the widgets and the notch. A weather widget without a city gets the city this PC is in (the user only
// picks one to see another place). The notch shows the weather without a weather widget too: the first weather
// widget's city (or the one picked in the notch window), else this PC's city.
import { useEffect, useState, type Dispatch, type SetStateAction } from "react";
import { getLang } from "../../core/i18n";
import type { Workspace } from "../../core/types";
import type { Place, Widget } from "../../core/widgets";
import type { IslandMode } from "../../platform/island";
import { tools } from "../../platform/tools";
import { homePlace, useWeather } from "../../platform/weather";

export function useWeatherPlaces(widgets: Widget[], islandMode: IslandMode, setWorkspace: Dispatch<SetStateAction<Workspace | null>>, pick?: string) {
  const skies = widgets.filter((w) => w.kind === "weather" && w.place);
  const sky = pick === "home" ? undefined : skies.find((w) => w.id === pick) ?? skies[0];
  const [homeSky, setHomeSky] = useState<Place | null>(null);
  const notchNeedsPlace = islandMode !== "off" && !sky;
  useEffect(() => {
    if (!notchNeedsPlace || homeSky || !tools.available()) return;
    let stop = false;
    void homePlace(getLang()).then((p) => { if (!stop && p) setHomeSky(p); });
    return () => { stop = true; };
  }, [notchNeedsPlace, homeSky]);
  const notchPlace = sky?.place ?? (notchNeedsPlace ? homeSky : null);
  const weather = useWeather([...widgets.flatMap((w) => (w.kind === "weather" && w.place ? [w.place] : [])), ...(notchPlace ? [notchPlace] : [])]);
  const needPlace = widgets.some((w) => w.kind === "weather" && !w.place);
  useEffect(() => {
    if (!needPlace || !tools.available()) return;
    let stop = false;
    void homePlace(getLang()).then((place) => {
      if (stop || !place) return;
      // Not an Undo step: nothing the user did.
      setWorkspace((ws) => (ws ? { ...ws, widgets: (ws.widgets ?? []).map((w) => (w.kind === "weather" && !w.place ? { ...w, place } : w)) } : ws));
    });
    return () => { stop = true; };
  }, [needPlace, setWorkspace]);
  return { weather, sky: sky ?? skies[0], notchPlace };
}
