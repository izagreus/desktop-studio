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

// White glyphs drawn on the coloured tiles (24 x 24).
export const GLYPH = {
  flag: "M6 3h2v18H6zM9 4h9l-2 4 2 4H9z",
  knight: "M8 20h10v-2H8zm1-3h8c0-3-1-5-3-7l1-4-3 2-4 3-2 4 2 1 2-2v3z",
  ball: "M12 4a8 8 0 1 0 0 16 8 8 0 0 0 0-16zm0 3a5 5 0 1 1 0 10 5 5 0 0 1 0-10z",
  rocket: "M12 2c3 2 5 6 4 11l2 3-3 1-1 3h-4l-1-3-3-1 2-3C7 8 9 4 12 2zm0 6a1.5 1.5 0 1 0 0 3 1.5 1.5 0 0 0 0-3z",
  puzzle: "M5 5h5a2 2 0 1 1 4 0h5v5a2 2 0 1 1 0 4v5h-5a2 2 0 1 0-4 0H5v-5a2 2 0 1 0 0-4z",
  cards: "M7 4h8l3 3v13H7zm3 6 2-2 2 2-2 4z",
  mail: "M3 6h18v12H3zm2 2v.5l7 4.5 7-4.5V8l-7 4.5z",
  cal: "M5 5h14v15H5zm0 4v1h14V9zM8 3h2v3H8zm6 0h2v3h-2zm-6 9h3v3H8z",
  video: "M3 7h12v10H3zm13 3 5-3v10l-5-3z",
  chart: "M5 19V9h3v10zm5.5 0V5h3v14zm5.5 0v-7h3v7z",
  chat: "M4 5h16v11H9l-5 4zm4 4v2h8V9z",
  note: "M6 3h9l4 4v14H6zm3 7v1.5h7V10zm0 4v1.5h7V14z",
  brush: "M19 3l2 2-9 9-2-2zM9 14l2 2c0 3-2 5-6 5 1-1 1-2 1-3 0-2 1-4 3-4z",
  photo: "M4 5h16v14H4zm2 11h12l-4-5-3 4-2-2zm3-8a1.5 1.5 0 1 0 0 3 1.5 1.5 0 0 0 0-3z",
  film: "M8 5v14l11-7z",
  music: "M9 17a3 3 0 1 1-2-2.8V5l11-2v11a3 3 0 1 1-2-2.8V7L9 8.2z",
  cube: "M12 2 21 7v10l-9 5-9-5V7zm0 2.3L5.5 8 12 11.6 18.5 8z",
  font: "M10.5 4h3L19 20h-3l-1.3-4H9.3L8 20H5zm-.4 9h3.8L12 7.4z",
  term: "M3 5h18v14H3zm3 4 3 3-3 3 1.5 1.5L12 12 7.5 7.5zm6 6v2h6v-2z",
  calc: "M6 3h12v18H6zm2 2v4h8V5zm0 6v2h2v-2zm3 0v2h2v-2zm3 0v2h2v-2zm-6 4v2h2v-2zm3 0v2h2v-2zm3 0v2h2v-2z",
  shield: "M12 2 20 5v6c0 5-3.5 9-8 11-4.5-2-8-6-8-11V5zm-1 13 6-6-1.4-1.4L11 12.2 8.4 9.6 7 11z",
  key: "M8 8a4 4 0 1 1 3.9 4.9L11 14H9v2H7v2H4v-3l4.1-4.1A4 4 0 0 1 8 8zm4-1.5a1.5 1.5 0 1 0 0 3 1.5 1.5 0 0 0 0-3z",
  globe: "M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zm-1 2.1V8H7.5A7 7 0 0 1 11 5.1zM13 5.1A7 7 0 0 1 16.5 8H13zM5.4 10H11v4H5.4a7 7 0 0 1 0-4zm7.6 0h5.6a7 7 0 0 1 0 4H13zm-5.5 6H11v2.9A7 7 0 0 1 7.5 16zm5.5 0h3.5a7 7 0 0 1-3.5 2.9z",
  bag: "M6 8h12l-1 13H7zm3 0a3 3 0 0 1 6 0h-2a1 1 0 0 0-2 0z",
  pin: "M12 2a7 7 0 0 1 7 7c0 5-7 13-7 13S5 14 5 9a7 7 0 0 1 7-7zm0 4a3 3 0 1 0 0 6 3 3 0 0 0 0-6z",
};

// Tiles coloured like the sample icons the app's own screenshots use.
export const APPS = {
  racing: { n: ["Racing", "سباق"], g: "flag", c: "#e5534b" },
  chess: { n: ["Chess", "شطرنج"], g: "knight", c: "#8a8f98" },
  pinball: { n: ["Pinball", "كرة الدبابيس"], g: "ball", c: "#e2a93d" },
  space: { n: ["Space race", "سباق الفضاء"], g: "rocket", c: "#7c5cff" },
  puzzle: { n: ["Puzzle box", "صندوق الألغاز"], g: "puzzle", c: "#2bb673" },
  cards: { n: ["Card table", "طاولة الورق"], g: "cards", c: "#d0455c" },
  mail: { n: ["Mail", "البريد"], g: "mail", c: "#3d8bff" },
  cal: { n: ["Calendar", "التقويم"], g: "cal", c: "#ef5d4f" },
  meet: { n: ["Meetings", "الاجتماعات"], g: "video", c: "#1fa3c4" },
  reports: { n: ["Reports", "التقارير"], g: "chart", c: "#2bb673" },
  chat: { n: ["Team chat", "محادثة الفريق"], g: "chat", c: "#7d6bf0" },
  notes: { n: ["Notes", "الملاحظات"], g: "note", c: "#f0b43c" },
  draw: { n: ["Drawing", "الرسم"], g: "brush", c: "#ff4d6d" },
  photo: { n: ["Photo edit", "تحرير الصور"], g: "photo", c: "#e45fb2" },
  vid: { n: ["Video edit", "تحرير الفيديو"], g: "film", c: "#8b5cf6" },
  music: { n: ["Music", "الموسيقى"], g: "music", c: "#24b39b" },
  model: { n: ["3D models", "مجسمات ثلاثية"], g: "cube", c: "#f07a32" },
  fonts: { n: ["Fonts", "الخطوط"], g: "font", c: "#5d6675" },
  term: { n: ["Terminal", "الطرفية"], g: "term", c: "#2b2f38" },
  calc: { n: ["Calculator", "الحاسبة"], g: "calc", c: "#4b5563" },
  backup: { n: ["Backup", "النسخ الاحتياطي"], g: "shield", c: "#2f80c8" },
  pass: { n: ["Passwords", "كلمات المرور"], g: "key", c: "#c08a2b" },
  web: { n: ["Browser", "المتصفح"], g: "globe", c: "#2a8cf0" },
  store: { n: ["Store", "المتجر"], g: "bag", c: "#3f6fd9" },
  maps: { n: ["Maps", "الخرائط"], g: "pin", c: "#2bb673" },
  msgs: { n: ["Messages", "الرسائل"], g: "chat", c: "#22a06b" },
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

const FOLDER_SVG = `<svg viewBox="0 0 48 48" aria-hidden="true"><path d="M4 11a3 3 0 0 1 3-3h11l4 4h19a3 3 0 0 1 3 3v3H4z" fill="#e2a52f"/><path d="M4 17h40v20a3 3 0 0 1-3 3H7a3 3 0 0 1-3-3z" fill="#f7c64f"/></svg>`;
const FILE_SVG = (c) => `<svg viewBox="0 0 48 48" aria-hidden="true"><path d="M11 4h18l9 9v29a2 2 0 0 1-2 2H11a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2z" fill="#f4f6fa"/><path d="M29 4v9h9z" fill="#cfd5df"/><path d="M15 22h18v2.5H15zm0 6h18v2.5H15zm0 6h12v2.5H15z" fill="${c}"/></svg>`;

/** The picture part of a desktop icon: a coloured tile with a glyph, a folder or a file page. */
export function iconArt(id) {
  const a = APPS[id];
  if (a) return `<span class="tile" style="--c:${a.c}">${svg(GLYPH[a.g])}</span>`;
  const f = FILES[id];
  return f.k === "folder" ? `<span class="doc">${FOLDER_SVG}</span>` : `<span class="doc">${FILE_SVG(f.c)}</span>`;
}
export const iconName = (id) => { const x = APPS[id] || FILES[id]; return isAr() ? x.n[1] : x.n[0]; };

/** A deterministic random number in 0..1 for seed k (the same scatter every time). */
export const rnd = (k) => { const v = Math.sin(k * 78.233 + 12.9898) * 43758.5453; return v - Math.floor(v); };

export const fmtTime = (d) => d.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });
export const fmtDay = (d) => d.toLocaleDateString(isAr() ? "ar-IQ-u-nu-latn" : "en-US", { weekday: "long", month: "long", day: "numeric" });
