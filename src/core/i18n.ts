// The app's language. Texts are written in English in the code and looked up here; a missing translation shows English.
import { TEXTS } from "./locales";

export const LANGS = [
  { id: "en", name: "English" },
  { id: "ar", name: "العربية" },
  { id: "zh", name: "中文" },
  { id: "fr", name: "Français" },
  { id: "es", name: "Español" },
] as const;
export type Lang = (typeof LANGS)[number]["id"];
/** "auto" follows the Windows display language. */
export type LangPref = Lang | "auto";

const COLUMN: Record<Exclude<Lang, "en">, number> = { ar: 0, zh: 1, fr: 2, es: 3 };
const KEY = "desktop-studio.lang";

export const isLang = (v: unknown): v is Lang => LANGS.some((l) => l.id === v);

/** The first of the system's languages that we have. */
export function systemLang(list: readonly string[] = typeof navigator === "undefined" ? [] : navigator.languages ?? [navigator.language]): Lang {
  for (const tag of list) {
    const base = tag.toLowerCase().split("-")[0];
    if (isLang(base)) return base;
  }
  return "en";
}

export const resolveLang = (p: LangPref | undefined | null): Lang => (p && p !== "auto" && isLang(p) ? p : systemLang());

let current: Lang = (() => {
  try { return resolveLang(localStorage.getItem(KEY) as LangPref | null); } catch { return systemLang(); }
})();

export const getLang = () => current;
export const isRtl = (l: Lang = current) => l === "ar";

/** Remembered here as well, so the very first screen after a restart is already in the right language. */
export function setLang(p: LangPref, remember = true) {
  current = resolveLang(p);
  if (remember) try { localStorage.setItem(KEY, p); } catch { /* storage off: this session only */ }
  if (typeof document !== "undefined") {
    document.documentElement.lang = current;
    document.documentElement.dir = isRtl() ? "rtl" : "ltr";
  }
}

export function storedLangPref(): LangPref {
  try { const v = localStorage.getItem(KEY); return v === "auto" || isLang(v) ? v : "auto"; } catch { return "auto"; }
}

/** t("{n} icons out of place", { n: 3 }) */
export function t(en: string, vars?: Record<string, string | number>, lang: Lang = current): string {
  const row = lang === "en" ? undefined : TEXTS[en];
  let s = (row && row[COLUMN[lang as Exclude<Lang, "en">]]) || en;
  if (vars) for (const [k, v] of Object.entries(vars)) s = s.split(`{${k}}`).join(String(v));
  return s;
}
