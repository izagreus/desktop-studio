// Prayer times worked out on the PC from the city's position and the date (the usual astronomical method, as in
// PrayTimes.org). No internet, no account. Times are for the PC's own time zone, so the city should be in it.

export type PrayerMethod = "mwl" | "isna" | "egypt" | "makkah" | "karachi" | "tehran" | "jafari";
export type PrayerName = "fajr" | "sunrise" | "dhuhr" | "asr" | "maghrib" | "isha";

/** fajr / isha: sun angle below the horizon, or isha as minutes after maghrib. maghrib: angle (else at sunset). */
const METHODS: Record<PrayerMethod, { fajr: number; isha: number | { minutes: number }; maghrib?: number }> = {
  mwl: { fajr: 18, isha: 17 },
  isna: { fajr: 15, isha: 15 },
  egypt: { fajr: 19.5, isha: 17.5 },
  makkah: { fajr: 18.5, isha: { minutes: 90 } },
  karachi: { fajr: 18, isha: 18 },
  tehran: { fajr: 17.7, isha: 14, maghrib: 4.5 },
  jafari: { fajr: 16, isha: 14, maghrib: 4 },
};
export const PRAYER_METHODS: { id: PrayerMethod; label: string }[] = [
  { id: "mwl", label: "Muslim World League" },
  { id: "jafari", label: "Shia Ithna-Ashari (Jafari)" },
  { id: "makkah", label: "Umm al-Qura, Makkah" },
  { id: "egypt", label: "Egyptian General Authority" },
  { id: "karachi", label: "University of Karachi" },
  { id: "isna", label: "North America (ISNA)" },
  { id: "tehran", label: "University of Tehran" },
];
export const isPrayerMethod = (v: unknown): v is PrayerMethod => typeof v === "string" && v in METHODS;

const rad = (d: number) => (d * Math.PI) / 180, deg = (r: number) => (r * 180) / Math.PI;
const fix = (a: number, b: number) => { const r = a - b * Math.floor(a / b); return r < 0 ? r + b : r; };
const sin = (d: number) => Math.sin(rad(d)), cos = (d: number) => Math.cos(rad(d)), tan = (d: number) => Math.tan(rad(d));
const asin = (x: number) => deg(Math.asin(x)), acos = (x: number) => deg(Math.acos(x)), atan2 = (y: number, x: number) => deg(Math.atan2(y, x));

/** Sun's declination and the equation of time for a Julian date. */
function sun(jd: number) {
  const d = jd - 2451545.0;
  const g = fix(357.529 + 0.98560028 * d, 360), q = fix(280.459 + 0.98564736 * d, 360);
  const l = fix(q + 1.915 * sin(g) + 0.02 * sin(2 * g), 360), e = 23.439 - 0.00000036 * d;
  const ra = fix(atan2(cos(e) * sin(l), cos(l)) / 15, 24);
  return { decl: asin(sin(e) * sin(l)), eqt: q / 15 - ra };
}

function julian(y: number, m: number, d: number) {
  if (m <= 2) { y -= 1; m += 12; }
  const a = Math.floor(y / 100), b = 2 - a + Math.floor(a / 4);
  return Math.floor(365.25 * (y + 4716)) + Math.floor(30.6001 * (m + 1)) + d + b - 1524.5;
}

/**
 * The day's times as minutes after local midnight. A time that does not happen there (far north in summer) is left out.
 */
export function prayerTimes(date: Date, lat: number, lon: number, method: PrayerMethod = "mwl"): Partial<Record<PrayerName, number>> {
  const m = METHODS[method] ?? METHODS.mwl;
  const jd = julian(date.getFullYear(), date.getMonth() + 1, date.getDate()) - lon / (15 * 24);
  const noon = (h: number) => fix(12 - sun(jd + h / 24).eqt, 24);
  const angleTime = (angle: number, h: number, before: boolean) => {
    const { decl } = sun(jd + h / 24);
    const t = acos((-sin(angle) - sin(decl) * sin(lat)) / (cos(decl) * cos(lat))) / 15;
    return noon(h) + (before ? -t : t);
  };
  const asrTime = (h: number) => {
    const { decl } = sun(jd + h / 24);
    const angle = -deg(Math.atan(1 / (1 + tan(Math.abs(lat - decl))))); // shadow = object length + noon shadow
    return angleTime(angle, h, false);
  };
  // First guesses, then one more pass with the sun where it is at those times.
  let t = { fajr: 5, sunrise: 6, dhuhr: 12, asr: 13, sunset: 18, maghrib: 18, isha: 18 };
  for (let i = 0; i < 2; i++) {
    t = {
      fajr: angleTime(m.fajr, t.fajr, true), sunrise: angleTime(0.833, t.sunrise, true), dhuhr: noon(t.dhuhr),
      asr: asrTime(t.asr), sunset: angleTime(0.833, t.sunset, false),
      maghrib: m.maghrib ? angleTime(m.maghrib, t.maghrib, false) : angleTime(0.833, t.maghrib, false),
      isha: typeof m.isha === "number" ? angleTime(m.isha, t.isha, false) : t.isha,
    };
  }
  if (typeof m.isha !== "number") t.isha = t.maghrib + m.isha.minutes / 60;
  const zone = -date.getTimezoneOffset() / 60, shift = zone - lon / 15;
  const out: Partial<Record<PrayerName, number>> = {};
  for (const k of ["fajr", "sunrise", "dhuhr", "asr", "maghrib", "isha"] as PrayerName[]) {
    const h = t[k] + shift;
    if (Number.isFinite(h)) out[k] = Math.round(fix(h, 24) * 60);
  }
  return out;
}

export const PRAYERS: PrayerName[] = ["fajr", "dhuhr", "asr", "maghrib", "isha"];

/** The next of the five prayers from now (tomorrow's fajr after isha), and the one whose time began less than `recent` minutes ago. */
export function nextPrayer(now: Date, lat: number, lon: number, method: PrayerMethod, recent = 15) {
  const mins = now.getHours() * 60 + now.getMinutes() + now.getSeconds() / 60;
  const today = prayerTimes(now, lat, lon, method);
  const list = PRAYERS.flatMap((p) => (today[p] === undefined ? [] : [{ name: p, at: today[p]! }]));
  const next = list.find((p) => p.at > mins) ?? (() => {
    const tomorrow = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1, 12);
    const f = prayerTimes(tomorrow, lat, lon, method).fajr;
    return f === undefined ? null : { name: "fajr" as PrayerName, at: f + 24 * 60 };
  })();
  const now_ = [...list].reverse().find((p) => p.at <= mins && mins - p.at < recent) ?? null;
  return { today: list, next: next && { ...next, inMinutes: Math.ceil(next.at - mins) }, now: now_ };
}

export const hhmm = (minutes: number, hour12: boolean) => {
  const m = ((Math.round(minutes) % 1440) + 1440) % 1440, h = Math.floor(m / 60), mm = String(m % 60).padStart(2, "0");
  return hour12 ? `${h % 12 || 12}:${mm}` : `${String(h).padStart(2, "0")}:${mm}`;
};
