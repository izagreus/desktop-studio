// The notch and the island, with the app's own sizes and curve (IslandView.tsx shapeOf, .isl styles). Everything here is
// simulated in the page: no microphone, camera or system access is ever asked for.
import { el, svg, T, onLang, fmtTime, fmtDay, watchSeen } from "./kit.js";
import { SUNNY, CLOUD, RAINY } from "./desk.js";
import { paintStill } from "./scenes.js";

const ICON = {
  prev: "M6 5h2v14H6zM19 5v14L9 12z", next: "M16 5h2v14h-2zM5 5v14l10-7z", play: "M7 4v16l13-8z", pause: "M6 4h4v16H6zM14 4h4v16h-4z",
  mic: "M12 3a3 3 0 0 0-3 3v6a3 3 0 0 0 6 0V6a3 3 0 0 0-3-3zM6 11a6 6 0 0 0 12 0h-2a4 4 0 0 1-8 0zM11 18h2v3h-2z",
  timer: "M9 1h6v2H9zm3 4a8 8 0 1 0 0 16 8 8 0 0 0 0-16zm1 8.4-3.3 2-1-1.7 2.3-1.4V8h2z",
  speaker: "M3.5 9.2v5.6h3.8l4.9 4.2V5L7.3 9.2zM15 8.5a5 5 0 0 1 0 7l-1.4-1.4a3 3 0 0 0 0-4.2zM17.8 5.7a9 9 0 0 1 0 12.6l-1.4-1.4a7 7 0 0 0 0-9.8z",
  note: "M9 18a3 3 0 1 1-2-2.8V5l11-2v11a3 3 0 1 1-2-2.8V7L9 8.2z", sky: "",
};
const SONGS = [
  { t: ["Low Tide", "المدّ المنخفض"], a: ["The Quiet Hours", "الساعات الهادئة"], len: 214, art: "conic-gradient(from 210deg at 35% 35%, #ff8a5c, #7a5cff, #22c7d6, #ff8a5c)" },
  { t: ["Paper Lanterns", "فوانيس ورقية"], a: ["Mira Lane", "ميرا لين"], len: 187, art: "radial-gradient(circle at 70% 30%, #ffd36e, #e8594f 45%, #2b1e4f)" },
];
const ACTS = [
  ["idle", ["Idle", "الوضع العادي"]], ["music", ["Music", "الموسيقى"]], ["volume", ["Volume", "الصوت"]],
  ["mic", ["Microphone in use", "الميكروفون قيد الاستخدام"]], ["timer", ["Timer", "المؤقت"]], ["weather", ["Weather", "الطقس"]],
];

const stage = document.getElementById("notch-stage");
const host = stage.querySelector("[data-host]");
const st = { shape: "notch", act: "music", open: false, song: 0, pos: 64, playing: true, vol: 0.62, timer: 300, timerOn: false };
const isl = el("div", "isl notch");
isl.tabIndex = 0; isl.setAttribute("role", "button");
host.append(isl);

const mmss = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;
const song = () => SONGS[st.song];
const wx = () => `<span class="sky">${CLOUD}<b>18°</b></span>`;
const art = () => `<i class="art" style="--art:${song().art}"></i>`;
const bars = () => `<span class="bars" aria-hidden="true"><i></i><i></i><i></i><i></i></span>`;

/** Width and height of the shape, as the app sizes it. */
function shape() {
  const music = st.act === "music", notch = st.shape === "notch";
  const extra = st.act === "volume" ? 44 : st.act === "timer" ? 52 : st.act === "mic" ? 40 : st.act === "weather" ? 58 : 0;
  if (notch) {
    if (st.open) return { w: 440, h: (music ? 128 + 26 : 70) + extra, top: 0 };
    const wide = music ? 70 : st.act === "volume" || st.act === "timer" ? 40 : st.act === "mic" ? 24 : 0;
    return { w: 290 + wide, h: 32, top: 0 };
  }
  if (st.open) return { w: 320, h: (music ? 74 + 108 + 26 : 74) + extra, top: 10 };
  const w = music ? 250 : st.act === "volume" || st.act === "timer" ? 170 : st.act === "mic" ? 156 : 138;
  return { w, h: 38, top: 10 };
}

function closedHTML() {
  const now = new Date(), t = `<b>${fmtTime(now)}</b>`;
  const notch = st.shape === "notch";
  switch (st.act) {
    case "music":
      return notch
        ? `<div class="bar"><span class="side">${art()}${t}</span><span class="song">${T(...song().t)}</span><span class="side">${bars()}</span></div>`
        : `<div class="bar">${art()}<span class="song">${T(...song().t)}</span>${bars()}</div>`;
    case "volume":
      return `<div class="bar">${notch ? `<span class="side">${t}</span>` : ""}<span class="side">${svg(ICON.speaker)}<b data-vp>${Math.round(st.vol * 100)}%</b></span></div>`;
    case "mic":
      return `<div class="bar">${notch ? `<span class="side">${t}</span>` : t}<span class="side" title="${T("Microphone in use", "الميكروفون قيد الاستخدام")}"><span style="color:#ff9f0a">${svg(ICON.mic)}</span><i class="dot"></i></span></div>`;
    case "timer":
      return `<div class="bar">${notch ? `<span class="side">${t}</span>` : ""}<span class="side"><span style="color:#ffb340">${svg(ICON.timer)}</span><b data-tm>${mmss(st.timer)}</b></span></div>`;
    default:
      return `<div class="bar">${notch ? `<span class="side">${t}</span><span class="side">${wx()}</span>` : `${t}${wx()}`}</div>`;
  }
}
function openHTML() {
  const now = new Date();
  const head = `<div class="row1"><div><b>${fmtTime(now)}</b><small>${fmtDay(now)}</small></div><div class="r">${wx()}<small>${T("Baghdad", "بغداد")}</small></div></div>`;
  let body = "";
  if (st.act === "music") {
    body = `<div class="media">${art()}<div style="min-width:0"><strong>${T(...song().t)}</strong><small>${T(...song().a)}</small></div>
      <div class="btns"><button type="button" data-k="prev" aria-label="${T("Previous", "السابق")}">${svg(ICON.prev)}</button><button type="button" data-k="play" aria-label="${st.playing ? T("Pause", "إيقاف مؤقت") : T("Play", "تشغيل")}">${svg(st.playing ? ICON.pause : ICON.play)}</button><button type="button" data-k="next" aria-label="${T("Next", "التالي")}">${svg(ICON.next)}</button></div></div>
      <div class="seek"><bdi data-pos>${mmss(st.pos)}</bdi><div class="track" data-track="seek" role="slider" tabindex="0" aria-label="${T("Song position", "موضع الأغنية")}" style="--p:${(st.pos / song().len) * 100}%"><i class="fill"></i><i class="knob"></i></div><bdi>${mmss(song().len)}</bdi></div>`;
  } else if (st.act === "volume") {
    body = `<div class="vol"><span>${svg(ICON.speaker)}</span><div class="track" data-track="vol" role="slider" tabindex="0" aria-label="${T("Volume", "مستوى الصوت")}" style="--p:${st.vol * 100}%"><i class="fill"></i><i class="knob"></i></div><bdi data-vp>${Math.round(st.vol * 100)}</bdi></div>`;
  } else if (st.act === "mic") {
    body = `<div class="vol"><span style="color:#ff9f0a">${svg(ICON.mic)}</span><span>${T("Meetings is using your microphone", "يستخدم تطبيق الاجتماعات الميكروفون")}</span><i class="dot" style="margin-inline-start:auto"></i></div>`;
  } else if (st.act === "timer") {
    body = `<div class="tmr"><span class="big" data-tm>${mmss(st.timer)}</span><span style="display:flex;gap:6px"><button type="button" class="pill-btn" data-k="timer">${st.timerOn ? T("Pause", "إيقاف مؤقت") : T("Start", "ابدأ")}</button><button type="button" class="pill-btn" data-k="reset">${T("Reset", "إعادة")}</button></span></div>`;
  } else if (st.act === "weather") {
    const d = [[T("Thu", "الخميس"), SUNNY, "21° 8°"], [T("Fri", "الجمعة"), CLOUD, "19° 10°"], [T("Sat", "السبت"), RAINY, "16° 9°"]];
    body = `<div class="wx-days">${d.map(([n, i, r]) => `<span>${n}${i}<bdi>${r}</bdi></span>`).join("")}</div>`;
  }
  return `<div class="pane" dir="${document.documentElement.dir}">${head}${body}</div>`;
}

function draw() {
  const { w, h, top } = shape();
  isl.className = `isl ${st.shape}${st.open ? " open" : ""}${st.playing ? "" : " paused"}`;
  isl.style.setProperty("--w", `${w}px`); isl.style.setProperty("--h", `${h}px`); isl.style.setProperty("--top", `${top}px`);
  isl.setAttribute("aria-expanded", String(st.open));
  isl.setAttribute("aria-label", st.shape === "notch" ? T("Notch demo", "عرض النتوء") : T("Island demo", "عرض الجزيرة"));
  isl.innerHTML = `<div class="isl-in">${st.open ? openHTML() : closedHTML()}</div>`;
}

/* ---------- open and close ---------- */
let closeT = 0;
const setOpen = (o) => { clearTimeout(closeT); if (st.open === o) return; st.open = o; draw(); };
const fine = matchMedia("(hover: hover) and (pointer: fine)");
isl.addEventListener("pointerenter", () => { if (fine.matches) setOpen(true); });
isl.addEventListener("pointerleave", () => { if (fine.matches && !dragging) closeT = setTimeout(() => setOpen(false), 350); });
isl.addEventListener("click", (e) => {
  const b = e.target.closest("button[data-k]");
  if (b) { act(b.dataset.k); return; }
  if (e.target.closest(".track")) return;
  if (!fine.matches) setOpen(!st.open);
});
isl.addEventListener("keydown", (e) => {
  if ((e.key === "Enter" || e.key === " ") && e.target === isl) { e.preventDefault(); setOpen(!st.open); }
  if (e.key === "Escape") setOpen(false);
  const tr = e.target.closest?.(".track");
  if (tr && (e.key === "ArrowLeft" || e.key === "ArrowRight")) {
    e.preventDefault(); const d = e.key === "ArrowRight" ? 1 : -1;
    if (tr.dataset.track === "seek") st.pos = Math.max(0, Math.min(song().len, st.pos + d * 5)); else st.vol = Math.max(0, Math.min(1, st.vol + d * .05));
    paintTrack(tr);
  }
});
document.addEventListener("pointerdown", (e) => { if (!fine.matches && st.open && !isl.contains(e.target) && !e.target.closest("[data-acts],[data-shape]")) setOpen(false); });

function act(k) {
  if (k === "play") st.playing = !st.playing;
  if (k === "next" || k === "prev") { if (k === "prev" && st.pos > 5) st.pos = 0; else { st.song = (st.song + 1) % SONGS.length; st.pos = 0; } }
  if (k === "timer") st.timerOn = !st.timerOn;
  if (k === "reset") { st.timer = 300; st.timerOn = false; }
  draw();
}

/* ---------- seek and volume: dragged like the app's sliders ---------- */
let dragging = null;
function paintTrack(tr) {
  if (tr.dataset.track === "seek") { tr.style.setProperty("--p", `${(st.pos / song().len) * 100}%`); const p = isl.querySelector("[data-pos]"); if (p) p.textContent = mmss(st.pos); tr.setAttribute("aria-valuenow", String(Math.round(st.pos))); }
  else { tr.style.setProperty("--p", `${st.vol * 100}%`); isl.querySelectorAll("[data-vp]").forEach((x) => { x.textContent = String(Math.round(st.vol * 100)); }); tr.setAttribute("aria-valuenow", String(Math.round(st.vol * 100))); }
}
const setFrom = (tr, x) => {
  const r = tr.getBoundingClientRect(); const k = Math.max(0, Math.min(1, (x - r.left) / r.width));
  if (tr.dataset.track === "seek") st.pos = k * song().len; else st.vol = k;
  paintTrack(tr);
};
isl.addEventListener("pointerdown", (e) => {
  const tr = e.target.closest(".track"); if (!tr) return;
  dragging = tr; tr.classList.add("drag"); tr.setPointerCapture(e.pointerId); setFrom(tr, e.clientX);
});
isl.addEventListener("pointermove", (e) => { if (dragging) setFrom(dragging, e.clientX); });
const end = () => { if (dragging) { dragging.classList.remove("drag"); dragging = null; } };
isl.addEventListener("pointerup", end); isl.addEventListener("pointercancel", end);

/* ---------- controls under the stage ---------- */
const acts = document.querySelector("[data-acts]");
const drawActs = () => {
  acts.innerHTML = ACTS.map(([id, n]) => `<button class="chip" type="button" role="radio" aria-checked="${id === st.act}" data-v="${id}">${T(...n)}</button>`).join("");
};
acts.addEventListener("click", (e) => {
  const b = e.target.closest("button"); if (!b) return;
  st.act = b.dataset.v; st.open = st.act !== "idle" || st.open; drawActs(); draw();
  clearTimeout(closeT);
  if (fine.matches) closeT = setTimeout(() => { if (!isl.matches(":hover")) setOpen(false); }, 3200); // shown open for a moment, then it rests
});
const shapeSeg = document.querySelector("[data-shape]");
shapeSeg.addEventListener("click", (e) => {
  const b = e.target.closest("button"); if (!b) return;
  st.shape = b.dataset.v;
  shapeSeg.querySelectorAll("button").forEach((x) => x.setAttribute("aria-checked", String(x === b)));
  draw();
});

/* ---------- time passes only while the section is on screen ---------- */
let seen = false;
watchSeen(stage, (v) => { seen = v; });
setInterval(() => {
  if (!seen || document.hidden) return;
  let changed = false;
  if (st.playing && !dragging) { st.pos += 1; if (st.pos >= song().len) { st.song = (st.song + 1) % SONGS.length; st.pos = 0; changed = true; } const tr = isl.querySelector('[data-track="seek"]'); if (tr && !changed) paintTrack(tr); }
  if (st.timerOn) { st.timer = Math.max(0, st.timer - 1); if (!st.timer) { st.timerOn = false; changed = true; } isl.querySelectorAll("[data-tm]").forEach((x) => { x.textContent = mmss(st.timer); }); }
  if (changed) draw();
}, 1000);
setInterval(() => { if (seen && !st.open) draw(); }, 30000); // the clock

onLang(() => { drawActs(); draw(); });
drawActs(); draw();
paintStill(stage.querySelector(".notch-wall"), "calm");
