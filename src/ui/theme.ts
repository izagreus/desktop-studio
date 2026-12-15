/** App color themes: each one is a hue that tints the whole window. (The black theme is gone: it clashed with dark mode;
 *  a saved "black" is no longer a theme, so it opens in blue.) */
export const THEMES = [
  { id: "blue", label: "Blue", hue: 218 },
  { id: "purple", label: "Purple", hue: 262 },
  { id: "pink", label: "Pink", hue: 328 },
  { id: "orange", label: "Orange", hue: 24 },
  { id: "green", label: "Green", hue: 152 },
  { id: "teal", label: "Teal", hue: 186 },
] as const;

export type ThemeId = (typeof THEMES)[number]["id"];

const KEY = "desktop-studio.theme";
export const isTheme = (v: unknown): v is ThemeId => THEMES.some((t) => t.id === v);
export const storedTheme = (): ThemeId => { try { const v = localStorage.getItem(KEY); return isTheme(v) ? v : "blue"; } catch { return "blue"; } };

/** Colors the app with this theme and remembers it, so the next start opens in the same color. */
export function applyTheme(id: ThemeId) {
  const hue = (THEMES.find((t) => t.id === id) ?? THEMES[0]).hue;
  if (typeof document === "undefined") return;
  const root = document.documentElement.style;
  root.setProperty("--h", String(hue));
  root.setProperty("--h2", String((hue + 30) % 360)); // the second, softer glow
  try { localStorage.setItem(KEY, id); } catch { /* private mode: the color still applies now */ }
}
