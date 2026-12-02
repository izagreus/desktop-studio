// Weather from Open-Meteo.com (free for non-commercial use, no key, data CC BY 4.0). Only contacted while the user has a
// weather widget with a city; only the typed search text and the city's rounded coordinates are sent.
import { useEffect, useState } from "react";
import { parseWeather, weatherKey, type Place, type Weather } from "../core/widgets";

const REFRESH = 30 * 60000, RETRY = 5 * 60000;

async function getJson(url: string) {
  const r = await fetch(url, { signal: AbortSignal.timeout(15000) });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  return r.json();
}

export async function searchPlaces(name: string, lang: "en" | "ar"): Promise<(Place & { detail: string })[]> {
  const j = await getJson(`https://geocoding-api.open-meteo.com/v1/search?count=6&language=${lang}&name=${encodeURIComponent(name.trim())}`);
  return (j.results ?? []).map((p: any) => ({ name: p.name, lat: +p.latitude.toFixed(2), lon: +p.longitude.toFixed(2), detail: [p.admin1, p.country].filter(Boolean).join(", ") }));
}

async function fetchWeather(p: Place): Promise<Weather> {
  const j = await getJson(`https://api.open-meteo.com/v1/forecast?latitude=${p.lat.toFixed(2)}&longitude=${p.lon.toFixed(2)}&current=temperature_2m,weather_code,is_day&daily=weather_code,temperature_2m_max,temperature_2m_min&forecast_days=4&timezone=auto`);
  return parseWeather(j, Date.now());
}

const CACHE = "desktop-studio.weather";

/** Weather for each place, refreshed every half hour. The last answer stays on screen while offline. */
export function useWeather(places: Place[]): Record<string, Weather> {
  const [data, setData] = useState<Record<string, Weather>>(() => { try { return JSON.parse(localStorage.getItem(CACHE) ?? "{}"); } catch { return {}; } });
  const keys = [...new Set(places.map(weatherKey))].sort().join("|");
  useEffect(() => {
    if (!keys) return;
    let stop = false;
    const tried = new Map<string, number>();
    const tick = () => {
      for (const key of keys.split("|")) {
        let have: Record<string, Weather> = {};
        try { have = JSON.parse(localStorage.getItem(CACHE) ?? "{}"); } catch { /* ignore */ }
        if (Date.now() - (have[key]?.at ?? 0) < REFRESH || Date.now() - (tried.get(key) ?? 0) < RETRY) continue;
        tried.set(key, Date.now());
        const [lat, lon] = key.split(",").map(Number);
        fetchWeather({ name: "", lat, lon }).then((w) => {
          if (stop) return;
          setData((d) => {
            const next = { ...d, [key]: w };
            try { localStorage.setItem(CACHE, JSON.stringify(Object.fromEntries(Object.entries(next).filter(([k]) => keys.split("|").includes(k))))); } catch { /* ignore */ }
            return next;
          });
        }).catch(() => { /* offline: tried again in a few minutes */ });
      }
    };
    tick();
    const t = setInterval(tick, 60000);
    return () => { stop = true; clearInterval(t); };
  }, [keys]);
  return data;
}
