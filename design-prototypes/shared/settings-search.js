/* Settings search for the prototype. Same rules as src/core/settingsSearch.ts in the app:
   folded text (case, accents, Arabic alef / ta marbuta / ya forms, diacritics, tatweel), synonym sets,
   every query word must match, ranked title-first. The index is built once per language, not per keystroke. */
(function () {
  const fold = (s) => String(s).normalize("NFKD").replace(/[̀-ًͯ-ٰٟـ]/g, "")
    .replace(/[أإآٱ]/g, "ا").replace(/ى/g, "ي").replace(/ة/g, "ه").toLocaleLowerCase().trim();
  const SYN = [
    ["startup", "start", "autostart", "boot", "launch", "login", "logon", "sign in", "windows start"],
    ["dark", "light", "theme", "appearance", "colour", "color", "app color"],
    ["tray", "minimize", "minimise", "background", "notification area", "close"],
    ["wallpaper", "background", "animated", "video", "picture", "moving", "scene", "wallpaper engine"],
    ["widget", "widgets", "mixer", "weather", "notes", "note", "clock", "calendar", "specs", "usage"],
    ["notch", "island", "music", "timer", "media", "dynamic island"],
    ["reset", "restore", "defaults", "default", "recovery", "undo", "original", "start over"],
    ["shortcut", "shortcuts", "hotkey", "hotkeys", "keyboard", "keys"],
    ["language", "lang", "arabic", "english", "translation"],
    ["update", "updates", "version", "upgrade"],
    ["export", "import", "save", "load", "file", "backup"],
    ["report", "problem", "diagnostics", "log", "bug", "feedback"],
    ["تشغيل", "بدء", "بدء التشغيل", "الاقلاع", "ويندوز"],
    ["داكن", "فاتح", "سمه", "المظهر", "مظهر", "لون"],
    ["خلفيه", "خلفيات", "متحركه", "صوره"],
    ["ويدجت", "مكون", "الطقس", "ملاحظه", "ملاحظات", "الساعه", "التقويم", "الصوت"],
    ["النتوء", "الجزيره", "نتوء", "جزيره", "موسيقي", "مؤقت"],
    ["اعاده", "استعاده", "افتراضي", "الافتراضيه", "استرداد", "الاصلي"],
  ].map((s) => s.map(fold));
  const byWord = new Map();
  SYN.forEach((set, i) => set.forEach((w) => byWord.set(w, [...(byWord.get(w) || []), i])));
  // Arabic: "السمة" also matches "سمة" (the definite article is dropped as a second form).
  const bare = (w) => (w.length > 3 && w.startsWith("ال") ? w.slice(2) : w);
  const expand = (w) => { const b = bare(w); return [...new Set([w, b, ...[w, b].flatMap((x) => (byWord.get(x) || []).flatMap((i) => SYN[i]))])]; };

  DS.fold = fold;
  DS.searchIndex = (entries) => entries.map((e) => ({ e, title: fold(e.title), text: fold([e.title, e.sectionLabel, e.desc || "", ...(e.terms || [])].join(" | ")) }));
  DS.searchRun = (index, q) => {
    const words = fold(q).split(/\s+/).filter(Boolean);
    if (!words.length) return [];
    const out = [];
    for (const p of index) {
      let score = 0, ok = true;
      for (const w of words) {
        let best = Infinity;
        expand(w).forEach((f, i) => {
          const syn = i ? 3 : 0, at = p.title.indexOf(f);
          if (at === 0) best = Math.min(best, syn);
          else if (at > 0) best = Math.min(best, syn + ((" " + p.title).includes(" " + f) ? 1 : 7)); // "board" inside "Keyboard" ranks low
          else if (p.text.includes(f)) best = Math.min(best, syn + ((" " + p.text).includes(" " + f) ? 6 : 7));
        });
        if (best === Infinity) { ok = false; break; }
        score += best;
      }
      if (ok) out.push({ e: p.e, score: score * 1000 + p.title.length });
    }
    return out.sort((a, b) => a.score - b.score).map((x) => x.e);
  };
  /** "1 result" / "{n} results" (Arabic has its own forms). */
  DS.resultsText = (n) => (n === 1 ? DS.t("1 result") : n === 2 && DS.lang === "ar" ? "نتيجتان" : DS.t("{n} results", { n }));
})();
