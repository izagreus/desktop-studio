// Wallpapers: the app's built-in scenes, drawn live by the same shaders, with a small desktop whose groups take the
// scene's colors, as "colors from the wallpaper" does in the app. The scene moves only while it is on screen.
import { el, T, onLang, calm, watchSeen } from "./kit.js";
import { makeIcon, makeGroup, place, size } from "./desk.js";
import { sceneProgram, sceneFallback, SCENE_COLORS, STILL_T } from "./scenes.js";

const LIST = [
  ["aurora", ["Aurora", "شفق"]], ["dunes", ["Dunes", "كثبان"]], ["city", ["City night", "مدينة ليلًا"]], ["rain", ["Rain", "مطر"]],
  ["blackhole", ["Black hole", "ثقب أسود"]], ["ocean", ["Ocean", "محيط"]], ["silk", ["Silk", "حرير"]], ["embers", ["Embers", "جمر"]],
  ["space", ["Space", "فضاء"]], ["calm", ["Calm", "هدوء"]],
];
const stage = document.getElementById("walls-stage");
const canvas = stage.querySelector(".walls-canvas");
const mini = stage.querySelector("[data-mini]");
const picker = document.querySelector("[data-scenes]");
const movingBox = document.querySelector("[data-moving]");
let cur = "aurora", draw = null, seen = false, moving = false;
movingBox.checked = moving;
const progs = {};

/* ---------- the small desktop on top ---------- */
const MG = [
  { name: ["Games", "الألعاب"], icons: ["racing", "chess", "space"], at: [24, 24] },
  { name: ["Work", "العمل"], icons: ["mail", "cal", "notes"], at: [24, 160] },
  { name: ["Creative", "الإبداع"], icons: ["draw", "photo", "music"], at: [256, 24] },
];
const groups = MG.map((g) => { const e = makeGroup(g.name, "#fff"); mini.append(e); const icons = g.icons.map((id) => { const i = makeIcon(id); mini.append(i); return i; }); return { ...g, e, icons }; });
const clock = el("div", "wbox", `<div class="hw"><b data-t></b><em data-d></em></div>`); mini.append(clock);
mini.classList.add("desk"); mini.style.background = "transparent"; mini.style.boxShadow = "none"; mini.style.overflow = "visible";
function layoutMini() {
  const s = mini.clientWidth / 640;
  mini.style.setProperty("--ic", `${(36 * s).toFixed(1)}px`); mini.style.setProperty("--lf", `${Math.max(8, 10.5 * s).toFixed(1)}px`);
  mini.style.setProperty("--gf", `${Math.max(9, 11.5 * s).toFixed(1)}px`); mini.style.setProperty("--hd", `${(26 * s).toFixed(1)}px`);
  groups.forEach((g) => {
    size(g.e, 3 * 70 + 12, 26 + 84 + 8, s); place(g.e, g.at[0], g.at[1], s);
    g.e.style.setProperty("--round", `${(14 * s).toFixed(1)}px`);
    g.icons.forEach((ie, i) => { size(ie, 70, 84, s); place(ie, g.at[0] + 6 + i * 70, g.at[1] + 24, s); });
  });
  size(clock, 128, 118, s); place(clock, 494, 24, s);
  const now = new Date();
  clock.querySelector("[data-t]").textContent = now.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });
  clock.querySelector("[data-d]").textContent = now.toLocaleDateString(document.documentElement.lang === "ar" ? "ar-IQ-u-nu-latn" : "en-US", { weekday: "long" });
  clock.querySelector(".hw b").style.fontSize = `${30 * s}px`; clock.querySelector(".hw em").style.fontSize = `${11 * s}px`;
}
function tintMini() {
  const c = SCENE_COLORS[cur];
  groups.forEach((g, i) => g.e.style.setProperty("--g", c[i % c.length]));
  clock.style.setProperty("--wc", c[3]);
}

/* ---------- the scene ---------- */
let w = 0, h = 0;
function fit() {
  const r = stage.getBoundingClientRect();
  // A scene is soft by nature: like the app's Auto quality, draw fewer pixels and let the browser scale them up.
  const k = Math.min(1, 880 / r.width);
  w = Math.max(320, Math.round(r.width * k)); h = Math.max(200, Math.round(r.height * k));
  if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
}
function use(id) {
  initialized = true;
  cur = id;
  if (!progs.none && !progs[id]) progs[id] = sceneProgram(canvas, id);
  if (!progs[id]) { progs.none = true; draw = null; stage.classList.add("no-gl"); stage.style.backgroundImage = sceneFallback(id); }
  else { draw = progs[id]; stage.classList.remove("no-gl"); }
  tintMini();
  picker.querySelectorAll("button").forEach((b) => b.setAttribute("aria-checked", String(b.dataset.id === id)));
  frame();
}
let initialized = false, scrolling = false, resume;
let last = 0, clockT = STILL_T, raf = 0;
function frame() { if (draw) { fit(); draw(clockT); } }
function loop(now) {
  raf = 0;
  if (scrolling || !(moving && seen && !document.hidden) || !draw) return;
  if (now - last >= 1000 / 24) { clockT += (now - (last || now)) / 1000; last = now; draw(clockT); }
  raf = requestAnimationFrame(loop);
}
const run = () => { if (!raf && !scrolling && moving && seen && !document.hidden) { last = 0; raf = requestAnimationFrame(loop); } };

function startScene() {
  if (!seen || document.hidden || scrolling) return;
  if (!initialized) use(cur);
  run();
}
watchSeen(stage, (v) => { seen = v; if (v) startScene(); });
addEventListener("scroll", () => {
  if (!seen && !scrolling) return;
  scrolling = true;
  clearTimeout(resume);
  resume = setTimeout(() => { scrolling = false; startScene(); }, 180);
}, { passive: true });

document.addEventListener("visibilitychange", startScene);
movingBox.addEventListener("change", () => { moving = movingBox.checked; startScene(); });
addEventListener("resize", () => { layoutMini(); frame(); });

/* ---------- the picker, with stills of every scene ---------- */
function drawPicker() {
  picker.innerHTML = LIST.map(([id, n]) => `<button type="button" role="radio" aria-checked="${id === cur}" data-id="${id}"><i></i><span>${T(...n)}</span></button>`).join("");
  picker.querySelectorAll("button").forEach((b) => {
    const i = b.querySelector("i");
    i.style.backgroundImage = sceneFallback(b.dataset.id);
  });
}
picker.addEventListener("click", (e) => {
  const b = e.target.closest("button"); if (!b || b.dataset.id === cur) return;
  canvas.classList.add("fade");
  setTimeout(() => { use(b.dataset.id); canvas.classList.remove("fade"); }, calm.matches ? 0 : 260);
});
onLang(() => { drawPicker(); layoutMini(); });

drawPicker();
new ResizeObserver(layoutMini).observe(mini);
layoutMini();
stage.style.backgroundImage = sceneFallback(cur);
