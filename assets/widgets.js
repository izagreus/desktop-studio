// Widgets: the app's eight kinds on one desktop, in the app's cell sizes (WIDGET_SIZES in src/core/widgets.ts).
// Pick one to change its face, size, color and transparency. Readings are samples, marked as such on the page.
import { el, svg, T, onLang, isAr, fmtTime, watchSeen, calm, APPS, GLYPH } from "./kit.js";
import { SUNNY, CLOUD, RAINY, monthDays } from "./desk.js";
import { paintStill } from "./scenes.js";

const SIZES = {
  clock: { s: [2, 2], m: [3, 2], l: [4, 3] }, calendar: { s: [2, 2], m: [3, 3], l: [4, 4] }, weather: { s: [2, 2], m: [3, 2], l: [4, 3] },
  folder: { s: [3, 1], m: [4, 1], l: [5, 1] }, note: { s: [2, 2], m: [3, 3], l: [4, 4] }, usage: { s: [2, 2], m: [3, 3], l: [4, 4] },
  specs: { s: [3, 2], m: [4, 3], l: [5, 4] }, mixer: { s: [3, 2], m: [3, 3], l: [4, 4] },
};
const NAMES = {
  clock: ["Clock", "الساعة"], weather: ["Weather", "الطقس"], calendar: ["Calendar", "التقويم"], usage: ["PC usage", "استهلاك الجهاز"],
  specs: ["PC specifications", "مواصفات الجهاز"], mixer: ["Sound mixer", "خالط الصوت"], folder: ["Folder", "المجلد"], note: ["Notes", "الملاحظات"],
};
const FACES = [["digital", ["Digital", "رقمية"]], ["analog", ["Analog", "عقارب"]], ["minimal", ["Minimal", "بسيطة"]], ["flip", ["Flip", "قلّابة"]], ["words", ["Words", "كلمات"]]];
const COLORS = ["#3d8bff", "#7c5cff", "#c45ce0", "#e5534b", "#f07a32", "#e2a52f", "#2bb673", "#1fa3c4", "#8a94a8"];

// at: the top-left cell on the wide 12-column desktop. Like a real desktop, some wallpaper is left free.
// The folder widget is the app's bar: its list drops over what is below it.
const W = [
  { k: "clock", size: "l", c: "#3d8bff", clear: 15, face: "digital", at: [1, 1] },
  { k: "folder", size: "s", c: "#e2a52f", clear: 15, at: [5, 1], open: true },
  { k: "usage", size: "m", c: "#2bb673", clear: 15, at: [8, 1] },
  { k: "note", size: "s", c: "#f0c34a", clear: 0, at: [11, 1] },
  { k: "weather", size: "m", c: "#1fa3c4", clear: 15, at: [1, 4] },
  { k: "calendar", size: "m", c: "#c45ce0", clear: 15, at: [4, 4] },
  { k: "mixer", size: "m", c: "#7c5cff", clear: 15, at: [7, 4] },
  { k: "specs", size: "s", c: "#8a94a8", clear: 15, at: [10, 4] },
];
const COLS = 12;
const span = (w) => SIZES[w.k][w.size];
const hits = (a, b) => a[0] < b[0] + b[2] && b[0] < a[0] + a[2] && a[1] < b[1] + b[3] && b[1] < a[1] + a[3];
/** Keeps a widget where it is when it fits there; otherwise the nearest free cells, as the app finds room. */
function settle(w) {
  const [cw, ch] = span(w);
  const others = W.filter((x) => x !== w).map((x) => [...x.at, ...span(x)]);
  const fits = (c, r) => c >= 1 && r >= 1 && c + cw - 1 <= COLS && !others.some((o) => hits([c, r, cw, ch], o));
  if (fits(...w.at)) return;
  for (const [dc, dr] of [[-1, 0], [-2, 0], [0, -1], [-1, -1], [-3, 0], [-4, 0]]) if (fits(w.at[0] + dc, w.at[1] + dr)) { w.at = [w.at[0] + dc, w.at[1] + dr]; return; }
  for (let r = 1; r < 20; r++) for (let c = 1; c <= COLS - cw + 1; c++) if (fits(c, r)) { w.at = [c, r]; return; }
}

const scene = document.getElementById("wscene");
const grid = scene.querySelector("[data-wgrid]");
let sel = W[0];
const mix = [
  { a: "web", n: ["Browser", "المتصفح"], v: 64, out: ["Speakers", "مكبرات الصوت"] },
  { a: "music", n: ["Music", "الموسيقى"], v: 80, out: ["Headphones", "سماعات الرأس"] },
  { a: "racing", n: ["Racing", "سباق"], v: 45, out: ["Speakers", "مكبرات الصوت"] },
  { a: "chat", n: ["Team chat", "محادثة الفريق"], v: 70, out: ["Headphones", "سماعات الرأس"] },
];
const todo = [{ t: ["Renew the domain", "تجديد النطاق"], d: true }, { t: ["Send the invoice", "إرسال الفاتورة"], d: false }, { t: ["Back up photos", "نسخ الصور احتياطيًا"], d: false }];
const usage = { cpu: 27, gpu: 46, ram: 58, hist: Array.from({ length: 32 }, (_, i) => 22 + 14 * Math.sin(i / 3) + 6 * Math.sin(i * 1.7)) };

/* ---------- faces ---------- */
const AR_H = ["الثانية عشرة", "الواحدة", "الثانية", "الثالثة", "الرابعة", "الخامسة", "السادسة", "السابعة", "الثامنة", "التاسعة", "العاشرة", "الحادية عشرة"];
const EN_H = ["twelve", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten", "eleven"];
function words(d) {
  const m5 = Math.round(d.getMinutes() / 5) * 5, h = d.getHours() + (m5 > 30 || (m5 === 60) ? 1 : 0), H = h % 12;
  if (isAr()) {
    const ar = { 0: "", 5: "وخمس دقائق", 10: "وعشر دقائق", 15: "والربع", 20: "والثلث", 25: "والنصف إلا خمسًا", 30: "والنصف", 35: "والنصف وخمس", 40: "إلا ثلثًا", 45: "إلا ربعًا", 50: "إلا عشر دقائق", 55: "إلا خمس دقائق", 60: "" }[m5];
    return `الساعة ${AR_H[H]} <em>${ar}</em>`;
  }
  const en = { 0: "o’clock", 5: "five past", 10: "ten past", 15: "quarter past", 20: "twenty past", 25: "twenty-five past", 30: "half past", 35: "twenty-five to", 40: "twenty to", 45: "quarter to", 50: "ten to", 55: "five to", 60: "o’clock" }[m5];
  return m5 % 60 === 0 ? `${EN_H[H]} <em>o’clock</em>` : `<em>${en}</em> ${EN_H[H]}`;
}
function clockFace(w) {
  const d = new Date(), t = fmtTime(d), [hh, mm] = t.split(":");
  const day = d.toLocaleDateString(isAr() ? "ar-IQ-u-nu-latn" : "en-US", { weekday: "long", month: "long", day: "numeric" });
  switch (w.face) {
    case "analog": {
      const a = (deg, len, wd, col) => `<line x1="50" y1="50" x2="${50 + len * Math.sin(deg * Math.PI / 180)}" y2="${50 - len * Math.cos(deg * Math.PI / 180)}" stroke="${col}" stroke-width="${wd}" stroke-linecap="round"/>`;
      const ticks = Array.from({ length: 12 }, (_, i) => { const r = i * 30 * Math.PI / 180; return `<line x1="${50 + 40 * Math.sin(r)}" y1="${50 - 40 * Math.cos(r)}" x2="${50 + 44 * Math.sin(r)}" y2="${50 - 44 * Math.cos(r)}" stroke="#fff" stroke-opacity=".6" stroke-width="${i % 3 ? 1.2 : 2.4}"/>`; }).join("");
      return `<div class="clk"><svg class="an" viewBox="0 0 100 100"><circle cx="50" cy="50" r="47" fill="rgba(0,0,0,.18)" stroke="rgba(255,255,255,.25)"/>${ticks}${a((d.getHours() % 12) * 30 + d.getMinutes() / 2, 24, 4, "#fff")}${a(d.getMinutes() * 6, 34, 2.6, "#fff")}${a(d.getSeconds() * 6, 38, 1.2, "#ffb340")}<circle cx="50" cy="50" r="2.6" fill="#ffb340"/></svg></div>`;
    }
    case "minimal": return `<div class="clk"><div class="mn"><b>${t}</b></div></div>`;
    case "flip": return `<div class="clk"><div class="fl" dir="ltr"><span>${hh}</span><span>${mm}</span></div></div>`;
    case "words": return `<div class="clk"><div class="wo">${words(d)}</div></div>`;
    default: return `<div class="clk"><div class="dg"><b>${t}</b><small>${day}</small></div></div>`;
  }
}
function face(w) {
  const name = T(...NAMES[w.k]);
  switch (w.k) {
    case "clock": return clockFace(w);
    case "weather": {
      const days = [[T("Thu", "الخميس"), SUNNY, "21°", "8°"], [T("Fri", "الجمعة"), CLOUD, "19°", "10°"], [T("Sat", "السبت"), RAINY, "16°", "9°"], [T("Sun", "الأحد"), SUNNY, "20°", "9°"]];
      const n = w.size === "s" ? 0 : w.size === "m" ? 3 : 4;
      return `<div class="wx-now">${CLOUD}<div><b>18°</b><small>${T("Baghdad", "بغداد")}<br>${T("Partly cloudy", "غائم جزئيًا")}</small></div></div>
        ${n ? `<div class="wx-days">${days.slice(0, n).map(([d, i, hi, lo]) => `<span>${d}${i}<bdi>${hi} <em>${lo}</em></bdi></span>`).join("")}</div>` : ""}`;
    }
    case "calendar": {
      const now = new Date(), { cells, today } = monthDays(now);
      const head = (isAr() ? ["ح", "ن", "ث", "ر", "خ", "ج", "س"] : ["S", "M", "T", "W", "T", "F", "S"]).map((x) => `<span class="h">${x}</span>`).join("");
      const hijri = new Intl.DateTimeFormat(isAr() ? "ar-SA-u-ca-islamic-umalqura-nu-latn" : "en-US-u-ca-islamic-umalqura", { day: "numeric", month: "long", year: "numeric" }).format(now);
      return `<h4>${now.toLocaleDateString(isAr() ? "ar-IQ-u-nu-latn" : "en-US", { month: "long", year: "numeric" })}</h4>
        <div class="cal-g" dir="ltr">${head}${cells.map((d) => `<span class="${d === today ? "on" : ""}">${d ?? ""}</span>`).join("")}</div>
        ${w.size !== "s" ? `<div class="cal-hj">${hijri}</div>` : ""}`;
    }
    case "usage": {
      const max = 70, pts = usage.hist.map((v, i) => `${(i / (usage.hist.length - 1)) * 100},${40 - (v / max) * 38}`).join(" ");
      const row = (n, v, c, extra = "") => `<div class="u-row"><span>${n}${extra}</span><b>${v}%</b><i style="--v:${v}%;--c:${c}"></i></div>`;
      return `${w.size !== "s" ? `<svg class="graph" viewBox="0 0 100 40" preserveAspectRatio="none"><polyline points="${pts}" stroke="#3ecf8e" fill="none" stroke-width="1.6" vector-effect="non-scaling-stroke"/></svg>` : ""}
        ${row("CPU", usage.cpu, "#3ecf8e", "<small>61°</small>")}${row("GPU", usage.gpu, "#a78bfa", "<small>52°</small>")}${w.size !== "s" ? row("RAM", usage.ram, "#3ecf8e", "<small>18.6 / 32 GB</small>") : ""}`;
    }
    case "specs": return `<h4>${name}</h4><dl>
      <div><dt>${T("Processor", "المعالج")}</dt><dd>${T("8 cores · 16 threads", "8 أنوية · 16 مسارًا")}</dd></div>
      <div><dt>${T("Graphics", "بطاقة الرسوميات")}</dt><dd>8 GB</dd></div>
      <div><dt>${T("Memory", "الذاكرة")}</dt><dd>32 GB</dd></div>
      ${w.size !== "s" ? `<div><dt>${T("Screen", "الشاشة")}</dt><dd><bdi>2560 × 1440 · 144 Hz</bdi></dd></div>` : ""}</dl>`;
    case "mixer": {
      const n = w.size === "s" ? 2 : w.size === "m" ? 3 : 4;
      return `<h4>${name}</h4><div class="mx">${mix.slice(0, n).map((m, i) => `<div class="mx-row"><span class="tile" style="--c:${APPS[m.a].c}">${svg(GLYPH[APPS[m.a].g])}</span><span class="nm">${T(...m.n)} <span class="mx-out">· ${T(...m.out)}</span></span><input type="range" min="0" max="100" value="${m.v}" data-mix="${i}" aria-label="${T(...m.n)}" style="--v:${m.v}%"><bdi class="pc">${m.v}</bdi></div>`).join("")}</div>`;
    }
    case "folder": {
      const files = [["budget", "Budget.xlsx", "18 KB"], ["guide", "Guide.pdf", "1.2 MB"], ["photos", T("Photos", "الصور"), ""], ["ideas", "Ideas.txt", "2 KB"], ["projects", T("Projects", "المشاريع"), ""], ["guide", "Invoice 0142.pdf", "96 KB"]];
      const n = w.size === "s" ? 4 : w.size === "m" ? 6 : 6;
      const ic = (k) => (k === "photos" || k === "projects") ? `<svg viewBox="0 0 48 48"><path d="M4 11a3 3 0 0 1 3-3h11l4 4h19a3 3 0 0 1 3 3v3H4z" fill="#e2a52f"/><path d="M4 17h40v20a3 3 0 0 1-3 3H7a3 3 0 0 1-3-3z" fill="#f7c64f"/></svg>` : `<svg viewBox="0 0 48 48"><path d="M11 4h18l9 9v29a2 2 0 0 1-2 2H11a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2z" fill="#f4f6fa"/><path d="M29 4v9h9z" fill="#cfd5df"/></svg>`;
      return `<button type="button" class="fd-bar" data-fold aria-expanded="${!!w.open}"><svg viewBox="0 0 48 48"><path d="M4 11a3 3 0 0 1 3-3h11l4 4h19a3 3 0 0 1 3 3v3H4z" fill="#e2a52f"/><path d="M4 17h40v20a3 3 0 0 1-3 3H7a3 3 0 0 1-3-3z" fill="#f7c64f"/></svg>${T("Downloads", "التنزيلات")}<i class="chev"></i></button>
        <div class="fd-list"${w.open ? "" : " hidden"}>${files.slice(0, n).map(([k, nm, sz]) => `<div>${ic(k)}<span>${nm}</span><em>${sz}</em></div>`).join("")}</div>`;
    }
    case "note": return `<div class="nt"><h4>${T("To do", "مهام")}</h4><ul>${todo.slice(0, w.size === "s" ? 3 : 3).map((x, i) => `<li class="${x.d ? "done" : ""}" data-todo="${i}"><i></i><span>${T(...x.t)}</span></li>`).join("")}</ul></div>`;
  }
  return "";
}

/* ---------- drawing ---------- */
const nodes = new Map();
function drawOne(w) {
  let n = nodes.get(w);
  if (!n) { n = el("div", "wd"); n.tabIndex = 0; n.setAttribute("role", "button"); grid.append(n); nodes.set(w, n); }
  const narrow = grid.clientWidth < 700;
  n.hidden = narrow && w.k === "specs"; // a phone shows seven: the desktop stays readable
  const [cw, ch] = span(w);
  n.style.gridColumn = narrow ? `span ${Math.min(cw, 6)}` : `${w.at[0]} / span ${cw}`;
  n.style.gridRow = narrow ? `span ${ch + (w.k === "calendar" || w.k === "weather" ? 1 : 0)}` : `${w.at[1]} / span ${ch}`;
  n.style.setProperty("--wc", w.c);
  n.style.setProperty("--wa", String((0.86 * (1 - w.clear / 100)).toFixed(2)));
  n.className = `wd ${w.k}${w.k === "note" ? " note-w" : ""}${w === sel ? " sel" : ""}`;
  if (w.k === "note") n.style.background = `color-mix(in srgb, ${w.c} 40%, #fffbe6)`;
  n.setAttribute("aria-label", T(...NAMES[w.k]));
  n.setAttribute("aria-pressed", String(w === sel));
  n.innerHTML = `<div class="in">${face(w)}</div>`;
}
const drawAll = () => { W.forEach(drawOne); drawInspector(); };

/* ---------- inspector ---------- */
const insp = document.querySelector("[data-insp]");
const facesRow = insp.querySelector("[data-insp-faces]");
const segBtns = (box, items, cur, key) => { box.innerHTML = items.map(([id, n]) => `<button type="button" role="radio" aria-checked="${id === cur}" data-${key}="${id}">${typeof n === "string" ? n : T(...n)}</button>`).join(""); };
function drawInspector() {
  insp.querySelector("[data-insp-name]").textContent = T(...NAMES[sel.k]);
  facesRow.hidden = sel.k !== "clock";
  if (sel.k === "clock") segBtns(insp.querySelector("[data-faces]"), FACES, sel.face, "face");
  segBtns(insp.querySelector("[data-sizes]"), [["s", "S"], ["m", "M"], ["l", "L"]], sel.size, "size");
  const cb = insp.querySelector("[data-wcolors]");
  cb.setAttribute("role", "radiogroup");
  cb.innerHTML = COLORS.map((c) => `<button type="button" role="radio" aria-label="${c}" aria-checked="${c === sel.c}" style="--c:${c}" data-c="${c}"></button>`).join("");
  const cl = insp.querySelector("[data-wclear]");
  cl.value = String(sel.clear); cl.style.setProperty("--v", `${(sel.clear / 90) * 100}%`);
  cl.disabled = sel.k === "note";
}
insp.addEventListener("click", (e) => {
  const b = e.target.closest("button"); if (!b) return;
  if (b.dataset.face) sel.face = b.dataset.face;
  if (b.dataset.size) { sel.size = b.dataset.size; settle(sel); }
  if (b.dataset.c) sel.c = b.dataset.c;
  drawOne(sel); drawInspector();
});
insp.querySelector("[data-wclear]").addEventListener("input", (e) => { sel.clear = +e.target.value; e.target.style.setProperty("--v", `${(sel.clear / 90) * 100}%`); drawOne(sel); });

grid.addEventListener("click", (e) => {
  const fold = e.target.closest("[data-fold]");
  if (fold) { const w = [...nodes].find(([, v]) => v.contains(fold))[0]; w.open = !w.open; const old = sel; sel = w; drawOne(old); drawOne(w); drawInspector(); return; }
  const li = e.target.closest("[data-todo]");
  if (li) { const x = todo[+li.dataset.todo]; x.d = !x.d; li.classList.toggle("done", x.d); return; }
  if (e.target.closest("input")) return;
  const n = e.target.closest(".wd"); if (!n) return;
  const w = [...nodes].find(([, v]) => v === n)[0];
  if (w !== sel) { const old = sel; sel = w; drawOne(old); drawOne(w); drawInspector(); }
});
grid.addEventListener("keydown", (e) => { if ((e.key === "Enter" || e.key === " ") && e.target.classList.contains("wd")) { e.preventDefault(); e.target.click(); } });
grid.addEventListener("input", (e) => {
  const i = e.target.dataset.mix; if (i == null) return;
  mix[+i].v = +e.target.value; e.target.style.setProperty("--v", `${e.target.value}%`);
  e.target.parentElement.querySelector(".pc").textContent = e.target.value;
});

/* ---------- live bits, only while seen ---------- */
let seen = false;
watchSeen(scene, (v) => { seen = v; });
setInterval(() => {
  if (!seen || document.hidden) return;
  const clock = W[0];
  if (clock.face === "analog" || new Date().getSeconds() === 0) drawOne(clock);
}, 1000);
if (!calm.matches) setInterval(() => {
  if (!seen || document.hidden) return;
  const j = (v, a) => Math.max(3, Math.min(96, Math.round(v + (Math.random() - .5) * a)));
  usage.cpu = j(usage.cpu, 10); usage.gpu = j(usage.gpu, 12); usage.ram = j(usage.ram, 2);
  usage.hist.push(usage.cpu); usage.hist.shift();
  drawOne(W.find((w) => w.k === "usage"));
}, 2000);

let lastNarrow = null;
new ResizeObserver(() => { const n = grid.clientWidth < 700; if (n !== lastNarrow) { lastNarrow = n; W.find((w) => w.k === "folder").open = !n; W.forEach(drawOne); } }).observe(grid);
onLang(drawAll);
drawAll();
paintStill(scene.querySelector(".desk-wall"), "silk");
