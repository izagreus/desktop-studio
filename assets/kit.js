// Shared pieces of the demos: language, sample apps (generic names and drawn glyphs, no real brands), small helpers.

export const root = document.documentElement;
export const isAr = () => root.lang === "ar";
/** English or Arabic text, whichever the page is showing. */
export const T = (en, ar) => (isAr() ? ar : en);
export const calm = matchMedia("(prefers-reduced-motion: reduce)");
export const onLang = (fn) => addEventListener("langchange", fn);

export const el = (tag, cls, html) => { const e = document.createElement(tag); if (cls) e.className = cls; if (html != null) e.innerHTML = html; return e; };
export const svg = (d, cls = "") => `<svg class="${cls}" viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="${d}"/></svg>`;

/** Runs `fn` once `node` first comes into view (or straight away without IntersectionObserver). */
export function whenSeen(node, fn, margin = "0px 0px -15% 0px") {
  if (!("IntersectionObserver" in window)) return fn();
  const io = new IntersectionObserver((es) => { if (es.some((e) => e.isIntersecting)) { io.disconnect(); fn(); } }, { rootMargin: margin });
  io.observe(node);
}
/** Calls fn(true/false) as `node` enters or leaves the view. */
export function watchSeen(node, fn) {
  if (!("IntersectionObserver" in window)) return fn(true);
  new IntersectionObserver(([e]) => fn(e.isIntersecting), { rootMargin: "80px" }).observe(node);
}

const APPS = {
  "racing": "CS2",
  "chess": "Hollow Knight",
  "pinball": "Geometry Dash",
  "space": "Portal 2",
  "puzzle": "GRIS",
  "cards": "Blasphemous",
  "mail": "Telegram",
  "cal": "GitHub",
  "meet": "AnyDesk",
  "reports": "Postman",
  "chat": "Discord",
  "notes": "Gemini",
  "draw": "VectorCraft",
  "photo": "OBS Studio",
  "vid": "Resolve",
  "music": "Audacity",
  "model": "Blender",
  "fonts": "VLC",
  "term": "Git Extensions",
  "calc": "CPU-Z",
  "backup": "Recuva",
  "pass": "Bitwarden",
  "web": "Chrome",
  "store": "Steam",
  "maps": "Edge",
  "msgs": "Signal"
};
// Files and folders: drawn as a page or a folder, like Explorer.
export const FILES = {
  projects: { n: ["Projects", "المشاريع"], k: "folder" },
  photos: { n: ["Photos", "الصور"], k: "folder" },
  recipes: { n: ["Recipes", "الوصفات"], k: "folder" },
  budget: { n: ["Budget.xlsx", "Budget.xlsx"], k: "file", c: "#2bb673" },
  guide: { n: ["Guide.pdf", "Guide.pdf"], k: "file", c: "#e5534b" },
  ideas: { n: ["Ideas.txt", "Ideas.txt"], k: "file", c: "#8a94a8" },
};

const FOLDER_ICON = `<img class="doc" src="assets/icons/folder.png" alt="" draggable="false">`;
const FILE_SVG = (c) => `<svg viewBox="0 0 48 48" aria-hidden="true"><path d="M11 4h18l9 9v29a2 2 0 0 1-2 2H11a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2z" fill="#f4f6fa"/><path d="M29 4v9h9z" fill="#cfd5df"/><path d="M15 22h18v2.5H15zm0 6h18v2.5H15zm0 6h12v2.5H15z" fill="${c}"/></svg>`;

/** The picture part of a desktop icon: a coloured tile with a glyph, a folder or a file page. */
export function iconArt(id) {
  if (APPS[id]) return `<img class="tile" src="assets/icons/${id}.png" width="64" height="64" alt="" draggable="false">`;
  const f = FILES[id];
  return f.k === "folder" ? FOLDER_ICON : `<span class="doc">${FILE_SVG(f.c)}</span>`;
}
export const iconName = id => APPS[id] || T(...FILES[id].n);

/** A deterministic random number in 0..1 for seed k (the same scatter every time). */
export const rnd = (k) => { const v = Math.sin(k * 78.233 + 12.9898) * 43758.5453; return v - Math.floor(v); };

export const fmtTime = (d) => d.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });
export const fmtDay = (d) => d.toLocaleDateString(isAr() ? "ar-IQ-u-nu-latn" : "en-US", { weekday: "long", month: "long", day: "numeric" });
