// Small line icons for group names (24 px grid, drawn as strokes). A group without its own choice gets one
// suggested from its name, in any of the app's languages; "none" keeps the plain coloured dot.

export const GROUP_ICONS = {
  apps: "M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h6v6h-6z",
  system: "M3 4.5h18v11.5H3zM8 20h8M12 16v4",
  game: "M7 8h10a4 4 0 0 1 4 4v1a3 3 0 0 1-5.4 1.8L14.5 14h-5l-1.1 1.8A3 3 0 0 1 3 13v-1a4 4 0 0 1 4-4zM8 10.5v3M6.5 12h3M15.5 11.5h.01M17.5 13h.01",
  media: "M12 3a9 9 0 1 0 0 18c1.1 0 1.5-.8 1.5-1.6 0-1.2-1-1.6-1-2.7 0-1 .8-1.7 1.8-1.7H17a4 4 0 0 0 4-4C21 6.6 17 3 12 3zM7.5 11.5h.01M9.5 7.5h.01M14.5 7.5h.01",
  work: "M4 8h16v11H4zM9 8V5h6v3M4 13h16",
  code: "M9 7l-5 5 5 5M15 7l5 5-5 5",
  terminal: "M4 5h16v14H4zM8 10l3 2-3 2M13 15h3",
  globe: "M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM3 12h18M12 3c2.5 2.5 3.5 5.5 3.5 9s-1 6.5-3.5 9c-2.5-2.5-3.5-5.5-3.5-9s1-6.5 3.5-9z",
  chat: "M4 5h16v11H9l-5 4z",
  mail: "M3 6h18v12H3zM3 7l9 6 9-6",
  tools: "M15 4a5 5 0 0 0-4.6 6.9L4 17.3 6.7 20l6.4-6.4A5 5 0 0 0 20 9l-3 3-3-3z",
  file: "M6 3h8l4 4v14H6zM14 3v4h4M9 12h6M9 16h6",
  folder: "M3 6.5A1.5 1.5 0 0 1 4.5 5H9l2 2.5h8.5A1.5 1.5 0 0 1 21 9v9.5a1.5 1.5 0 0 1-1.5 1.5h-15A1.5 1.5 0 0 1 3 18.5z",
  music: "M9 18V5l11-2v13M9 18a3 3 0 1 1-6 0 3 3 0 0 1 6 0zM20 16a3 3 0 1 1-6 0 3 3 0 0 1 6 0z",
  video: "M3 6h13v12H3zM16 10l5-3v10l-5-3",
  photo: "M3 5h18v14H3zM8.5 10h.01M21 15l-5-5-9 9",
  design: "M4 20l4-1 11-11-3-3L5 16zM14 6l3 3",
  study: "M2 9l10-5 10 5-10 5zM6 11v5c3 2 9 2 12 0v-5",
  book: "M4 4h6a2 2 0 0 1 2 2v14a2 2 0 0 0-2-2H4zM20 4h-6a2 2 0 0 0-2 2v14a2 2 0 0 1 2-2h6z",
  chart: "M5 20V11M12 20V5M19 20v-6M3 20h18",
  cart: "M3 4h2l2.4 11h11l2-8H6M9 20h.01M18 20h.01",
  download: "M12 4v11M7 10l5 5 5-5M4 20h16",
  cloud: "M7 18h10a4 4 0 0 0 .5-8A6 6 0 0 0 6 11a3.5 3.5 0 0 0 1 7z",
  shield: "M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z",
  star: "M12 3l2.8 5.7 6.2.9-4.5 4.4 1 6.2L12 17.3 6.5 20.2l1-6.2L3 9.6l6.2-.9z",
  heart: "M12 20s-8-4.6-8-10.5A4.5 4.5 0 0 1 12 7a4.5 4.5 0 0 1 8 2.5C20 15.4 12 20 12 20z",
  home: "M3 11l9-7 9 7M5 10v10h14V10",
  bolt: "M13 3L5 13h6l-1 8 8-10h-6z",
} as const;

export type GroupIcon = keyof typeof GROUP_ICONS;
export const GROUP_ICON_IDS = Object.keys(GROUP_ICONS) as GroupIcon[];
export const isGroupIcon = (v: unknown): v is GroupIcon => typeof v === "string" && v in GROUP_ICONS;

/** Name words (English, Arabic, Chinese, French, Spanish) -> icon. Checked in order: the first hit wins. */
const WORDS: [GroupIcon, string[]][] = [
  ["system", ["system", "نظام", "系统", "systè", "sistema"]],
  ["game", ["game", "gaming", "ألعاب", "العاب", "لعب", "游戏", "jeu", "jeux", "juego"]],
  ["music", ["music", "song", "موسيق", "اغاني", "أغاني", "音乐", "musique", "música", "musica"]],
  ["video", ["video", "movie", "film", "فيديو", "افلام", "أفلام", "مونتاج", "视频", "vidéo", "película"]],
  ["photo", ["photo", "picture", "image", "صور", "图片", "照片", "foto", "imagen"]],
  ["media", ["media", "creat", "وسائط", "ميديا", "إبداع", "媒体", "创作", "médias", "multimedia"]],
  ["design", ["design", "art", "تصميم", "رسم", "设计", "diseño"]],
  ["work", ["work", "office", "business", "شغل", "عمل", "دوام", "工作", "办公", "travail", "trabajo", "bureau"]],
  ["code", ["dev", "code", "coding", "program", "برمجة", "تطوير", "开发", "编程", "desarrollo"]],
  ["globe", ["internet", "web", "browser", "انترنت", "إنترنت", "متصفح", "网络", "浏览", "réseau"]],
  ["chat", ["social", "chat", "message", "تواصل", "محادث", "رسائل", "社交", "聊天", "redes"]],
  ["mail", ["mail", "بريد", "ايميل", "邮件", "correo", "courriel"]],
  ["tools", ["util", "tool", "أدوات", "ادوات", "工具", "outil", "herramient", "utilidad"]],
  ["study", ["study", "school", "uni", "class", "دراس", "جامع", "مدرس", "学习", "学校", "école", "études", "estudi", "escuela"]],
  ["book", ["book", "read", "كتب", "قراء", "书", "livre", "libro"]],
  ["chart", ["financ", "money", "bank", "stock", "مال", "فلوس", "بنك", "财务", "银行", "finanz", "banque", "banco"]],
  ["cart", ["shop", "store", "تسوق", "متجر", "购物", "商店", "achat", "boutique", "compra", "tienda"]],
  ["download", ["download", "تنزيل", "تحميل", "下载", "téléch", "descarga"]],
  ["cloud", ["cloud", "سحاب", "云"]],
  ["shield", ["secur", "privacy", "امان", "أمان", "حماية", "安全", "sécur", "segur"]],
  ["star", ["fav", "مفضل", "收藏", "favori", "favorito"]],
  ["home", ["home", "personal", "family", "بيت", "منزل", "شخصي", "عائل", "家", "maison", "casa", "personnel"]],
  ["file", ["doc", "file", "مستند", "ملفات", "وثائق", "文档", "文件", "document"]],
  ["folder", ["folder", "مجلد", "文件夹", "dossier", "carpeta"]],
  ["apps", ["app", "apps", "applic", "program", "تطبيق", "برامج", "应用", "程序", "logiciel", "aplicac", "programa"]],
];
// "文件夹" (folder) holds "文件" (file): check folders before files for Chinese.
const ORDERED = [...WORDS.filter(([id]) => id === "folder"), ...WORDS.filter(([id]) => id !== "folder")];

/** The icon a group name suggests, or null. Whole-name words only for short Latin keys ("art" not in "start"). */
export function suggestGroupIcon(name: string): GroupIcon | null {
  const n = name.toLowerCase();
  for (const [id, words] of ORDERED) {
    for (const w of words) {
      if (/^[a-z]{1,3}$/.test(w) ? new RegExp(`(^|[^a-z])${w}($|[^a-z])`).test(n) : n.includes(w)) return id;
    }
  }
  return null;
}

/** What a group shows next to its name: its own choice, else the suggestion; null = the plain dot. */
export function groupIconOf(g: { name: string; icon?: string }): GroupIcon | null {
  if (g.icon === "none") return null;
  return isGroupIcon(g.icon) ? g.icon : suggestGroupIcon(g.name);
}
