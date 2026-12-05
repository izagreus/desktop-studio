// Weather from Open-Meteo.com (free for non-commercial use, no key, data CC BY 4.0). Only contacted while the user has a
// weather widget; only the city search text and the rounded coordinates are sent. The home city comes from GeoJS (homePlace).
import { useEffect, useState } from "react";
import { parseWeather, weatherKey, type Place, type Weather } from "../core/widgets";

const REFRESH = 30 * 60000, RETRY = 5 * 60000;

async function getJson(url: string) {
  const r = await fetch(url, { signal: AbortSignal.timeout(15000) });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  return r.json();
}

/** Each result also carries its time zone (tz), for a clock set to that city. */
export async function searchPlaces(name: string, lang: string): Promise<(Place & { detail: string; tz?: string })[]> {
  const j = await getJson(`https://geocoding-api.open-meteo.com/v1/search?count=6&language=${lang}&name=${encodeURIComponent(name.trim())}`);
  return (j.results ?? []).map((p: any) => ({ name: p.name, lat: +p.latitude.toFixed(2), lon: +p.longitude.toFixed(2), detail: [p.admin1, p.country].filter(Boolean).join(", "), tz: typeof p.timezone === "string" ? p.timezone : undefined }));
}

const HOME = "desktop-studio.home";
const HOME_AGE = 3 * 24 * 3600000; // looked up again after a few days (people travel)

/** The place this PC is in, so a new weather widget shows the local weather without asking. Found once from the
 *  internet address (GeoJS: city level, no key, nothing else is sent), named in the app's language, and remembered.
 *  Null when offline; the widget then asks for a city as before. */
export async function homePlace(lang: string): Promise<Place | null> {
  try {
    const c = JSON.parse(localStorage.getItem(HOME) ?? "null");
    if (c?.place && c.lang === lang && Date.now() - c.at < HOME_AGE) return c.place;
  } catch { /* ignore */ }
  try {
    const j = await getJson("https://get.geojs.io/v1/ip/geo.json");
    const lat = Number(j.latitude), lon = Number(j.longitude);
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null;
    let name: string = j.city || j.region || j.country || "";
    // The same city from the weather service's own list, for its name in the app's language.
    if (name) {
      const near = (await searchPlaces(name, lang).catch(() => [])).map((p) => ({ p, d: Math.hypot(p.lat - lat, (p.lon - lon) * Math.cos((lat * Math.PI) / 180)) }))
        .sort((a, b) => a.d - b.d)[0];
      if (near && near.d < 0.6) name = near.p.name; // about 60 km
    }
    const place = { name: name || "📍", lat: +lat.toFixed(2), lon: +lon.toFixed(2) };
    try { localStorage.setItem(HOME, JSON.stringify({ place, lang, at: Date.now() })); } catch { /* ignore */ }
    return place;
  } catch {
    return null;
  }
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
