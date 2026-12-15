// Groups: drag icons between groups, and change the look with the app's own presets (STYLE_PRESETS in src/core/style.ts).
import { el, T, onLang, calm } from "./kit.js";
import { makeIcon, makeGroup, place, size } from "./desk.js";
import { paintStill } from "./scenes.js";

const GROUPS = [
  { id: "games", name: ["Games", "الألعاب"], c: "#e5534b", icons: ["racing", "chess", "pinball", "space"] },
  { id: "apps", name: ["Applications", "التطبيقات"], c: "#1fa3c4", icons: ["web", "store", "maps", "msgs"] },
  { id: "work", name: ["Work", "العمل"], c: "#3d8bff", icons: ["mail", "cal", "meet", "chat"] },
  { id: "create", name: ["Creative tools", "أدوات إبداعية"], c: "#c45ce0", icons: ["draw", "photo", "vid", "music"] },
  { id: "tools", name: ["Utilities", "الأدوات المساعدة"], c: "#2bb673", icons: ["term", "calc", "backup"] },
  { id: "files", name: ["Folders", "المجلدات"], c: "#e2a52f", icons: ["projects", "photos", "budget"] },
];
const MAX = 9; // three rows of three: a group stays a tidy block in this demo

// [fill, tint, opacity, blur, brightness, contrast, roundness, palette?] as in the app.
const LOOKS = [
  ["glass", ["Glass", "زجاج"], "image", .16, .85, 18, .85, 1.05, .14],
  ["clear", ["Clear", "صافٍ"], "image", .08, .55, 4, .95, 1, .14],
  ["see", ["Transparent", "شفاف"], "image", .3, 0, 0, 1, 1, .14],
  ["frosted", ["Frosted", "مُثلَّج"], "image", .1, .95, 34, 1.08, .9, .22],
  ["dark", ["Dark", "داكن"], "solid", .18, .72, 0, .6, 1.1, .08],
  ["color", ["Color", "ملوّن"], "gradient", .55, .78, 0, .9, 1, .22],
  ["mono", ["Minimal", "بسيط"], "image", .06, .7, 26, .7, 1.12, .06, ["#8a94a8"]],
  ["pastel", ["Pastel", "باستيل"], "gradient", .32, .72, 20, 1.08, .94, .3, ["#ffb3ba", "#ffdfba", "#fff2a8", "#baffc9", "#bae1ff", "#d7baff"]],
  ["neon", ["Neon", "نيون"], "image", .42, .82, 12, .7, 1.3, .2, ["#00e5ff", "#ff2bd6", "#a6ff00", "#ffb000", "#7c4dff", "#ff3d57"]],
  ["sunset", ["Sunset", "غروب"], "gradient", .48, .8, 10, .88, 1.06, .18, ["#ff7e5f", "#feb47b", "#ff5e62", "#ffcc70", "#c471ed", "#f64f59"]],
];
const SWATCHES = ["#e5534b", "#f07a32", "#e2a52f", "#2bb673", "#1fa3c4", "#3d8bff", "#7c5cff", "#c45ce0", "#e45fb2", "#8a94a8"];

const LAYOUTS = {
  wide: { vw: 1280, vh: 800, cell: { w: 92, h: 104 }, ic: 48, lf: 12, pad: 9, head: 34, gf: 13.5, cols: [["games", "work"], ["apps", "create"], ["tools", "files"]], gap: 26, top: 44 },
  tall: { vw: 800, vh: 1120, cell: { w: 112, h: 124 }, ic: 58, lf: 14.5, pad: 10, head: 40, gf: 16, cols: [["games", "work", "tools"], ["apps", "create", "files"]], gap: 22, top: 36 },
};

const desk = document.getElementById("groups-desk");
const layer = desk.querySelector(".desk-layer");
const hint = desk.querySelector(".drag-hint");
const state = GROUPS.map((g) => ({ ...g, list: [...g.icons] }));
const G = new Map(), I = new Map();
for (const g of state) {
  const e = makeGroup(g.name, g.c); e.dataset.g = g.id; layer.append(e); G.set(g.id, e);
  for (const id of g.icons) { const ie = makeIcon(id); layer.append(ie); I.set(id, ie); }
}

let L = LAYOUTS.wide, s = 1, sel = "games";
const look = { fill: "image", tint: .16, op: .85, blur: 18, br: .85, ct: 1.05, round: .14 };
const where = new Map(); // group id -> {x, y, w, h} in virtual units

function relayout() {
  L = desk.clientWidth / desk.clientHeight < 1.2 ? LAYOUTS.tall : LAYOUTS.wide;
  s = desk.clientWidth / L.vw;
  desk.style.setProperty("--ic", `${(L.ic * s).toFixed(1)}px`);
  desk.style.setProperty("--lf", `${Math.max(8, L.lf * s).toFixed(1)}px`);
  desk.style.setProperty("--gf", `${Math.max(10, L.gf * s).toFixed(1)}px`);
  desk.style.setProperty("--hd", `${(L.head * s).toFixed(1)}px`);
  // A box hugs its icons: three or fewer in one row, four as two by two, more in rows of three.
  const colsOf = (n) => (n <= 3 ? Math.max(1, n) : n === 4 ? 2 : 3);
  const colW = L.cols.map((col) => Math.max(...col.map((id) => { const n = state.find((x) => x.id === id).list.length; return n ? colsOf(n) * L.cell.w + 2 * L.pad : 0; })));
  const total = colW.reduce((a, b) => a + b, 0) + L.gap * (colW.filter(Boolean).length - 1);
  let cx = (L.vw - total) / 2;
  const colX = colW.map((w) => { const x = cx; if (w) cx += w + L.gap; return x; });
  const hOf = (n) => (n ? L.head + Math.ceil(n / colsOf(n)) * L.cell.h + L.pad : 0);
  const colH = L.cols.map((col) => col.reduce((t, id) => { const h = hOf(state.find((x) => x.id === id).list.length); return h ? t + h + L.gap : t; }, -L.gap));
  const top = Math.max(L.top, (L.vh - Math.max(...colH)) / 2 - 10);
  where.clear();
  L.cols.forEach((col, ci) => {
    let y = top;
    for (const id of col) {
      const g = state.find((x) => x.id === id), e = G.get(id);
      const n = g.list.length;
      if (!n) { e.classList.add("empty"); e.style.opacity = "0"; e.style.pointerEvents = "none"; continue; } // an empty group is not drawn
      e.classList.remove("empty"); e.style.opacity = ""; e.style.pointerEvents = "";
      const cols = colsOf(n), rows = Math.ceil(n / cols);
      const w = cols * L.cell.w + 2 * L.pad, h = L.head + rows * L.cell.h + L.pad;
      const x = colX[ci];
      where.set(id, { x, y, w, h });
      size(e, w, h, s); place(e, x, y, s);
      e.style.setProperty("--round", `${Math.round(look.round * Math.min(w, h) / 2 * s)}px`);
      e.querySelector("em").textContent = String(n);
      g.list.forEach((iid, i) => {
        const ie = I.get(iid);
        size(ie, L.cell.w, L.cell.h, s);
        if (!ie.classList.contains("drag")) place(ie, x + L.pad + (i % cols) * L.cell.w, y + L.head + Math.floor(i / cols) * L.cell.h - 4, s);
      });
      y += h + L.gap;
    }
  });
  G.forEach((e, id) => e.classList.toggle("sel", id === sel));
}

const css = el("style");
css.textContent = `
#groups-desk .ico { transition: transform .55s cubic-bezier(.3,1.15,.45,1); }
#groups-desk .grp { transition: transform .5s var(--spring), width .45s var(--spring), height .45s var(--spring), opacity .3s, background-color .4s, border-radius .3s, -webkit-backdrop-filter .3s, backdrop-filter .3s; }
#groups-desk .grp { -webkit-backdrop-filter: blur(var(--blur)) brightness(var(--br)) contrast(var(--ct)) saturate(1.2); backdrop-filter: blur(var(--blur)) brightness(var(--br)) contrast(var(--ct)) saturate(1.2); }
#groups-desk.still .ico, #groups-desk.still .grp { transition: none !important; }`;
document.head.append(css);

function applyLook() {
  desk.style.setProperty("--op", look.op);
  desk.style.setProperty("--tint", look.tint);
  desk.style.setProperty("--blur", `${(look.blur * s).toFixed(1)}px`);
  desk.style.setProperty("--br", look.br);
  desk.style.setProperty("--ct", look.ct);
  G.forEach((e) => {
    for (const v of ["--op", "--tint", "--blur", "--br", "--ct"]) e.style.removeProperty(v);
    e.classList.toggle("gradient", look.fill === "gradient");
    e.classList.toggle("solid", look.fill === "solid");
  });
  state.forEach((g) => G.get(g.id).style.setProperty("--g", g.c));
  relayout();
  drawControls();
}

/* ---------- controls ---------- */
const looksBox = document.querySelector("[data-looks]");
let current = "glass";
const lookBtns = LOOKS.map(([id, name, fill, tint, , , , , , pal]) => {
  const b = el("button");
  b.type = "button"; b.setAttribute("role", "radio"); b.dataset.id = id;
  b.innerHTML = `<i></i><span></span>`;
  b.querySelector("i").style.setProperty("--pv", pal ? `linear-gradient(135deg, ${pal[0]}, ${pal[Math.min(2, pal.length - 1)]})` : fill === "solid" ? "#1b2030" : `rgba(120, 160, 255, ${.2 + tint})`);
  looksBox.append(b);
  return b;
});
looksBox.setAttribute("role", "radiogroup");
looksBox.addEventListener("click", (e) => {
  const b = e.target.closest("button"); if (!b) return;
  const [, , fill, tint, op, blur, br, ct, round, pal] = LOOKS.find((x) => x[0] === b.dataset.id);
  Object.assign(look, { fill, tint, op, blur, br, ct, round });
  state.forEach((g, i) => { g.c = pal ? pal[i % pal.length] : GROUPS[i].c; });
  current = b.dataset.id;
  applyLook();
});
const inputs = { op: document.querySelector('[data-set="op"]'), blur: document.querySelector('[data-set="blur"]'), round: document.querySelector('[data-set="round"]') };
const outs = { op: document.querySelector('[data-out="op"]'), blur: document.querySelector('[data-out="blur"]'), round: document.querySelector('[data-out="round"]') };
const pct = (inp) => inp.style.setProperty("--v", `${((inp.value - inp.min) / (inp.max - inp.min)) * 100}%`);
for (const [k, inp] of Object.entries(inputs)) {
  inp.addEventListener("input", () => {
    const v = +inp.value;
    if (k === "op") look.op = v / 100; else if (k === "blur") look.blur = v; else look.round = v / 100;
    current = null;
    applyLook();
  });
}
const swBox = document.querySelector("[data-swatches]");
swBox.setAttribute("role", "radiogroup"); swBox.setAttribute("aria-label", "Group color");
for (const c of SWATCHES) { const b = el("button"); b.type = "button"; b.setAttribute("role", "radio"); b.setAttribute("aria-label", c); b.style.setProperty("--c", c); b.dataset.c = c; swBox.append(b); }
swBox.addEventListener("click", (e) => {
  const b = e.target.closest("button"); if (!b) return;
  const g = state.find((x) => x.id === sel); g.c = b.dataset.c;
  G.get(sel).style.setProperty("--g", g.c);
  drawControls();
});
function drawControls() {
  lookBtns.forEach((b) => { b.setAttribute("aria-checked", String(b.dataset.id === current)); b.querySelector("span").textContent = T(...LOOKS.find((x) => x[0] === b.dataset.id)[1]); });
  inputs.op.value = Math.round(look.op * 100); inputs.blur.value = look.blur; inputs.round.value = Math.round(look.round * 100);
  outs.op.textContent = `${Math.round(look.op * 100)}%`; outs.blur.textContent = `${look.blur}`; outs.round.textContent = `${Math.round(look.round * 100)}`;
  Object.values(inputs).forEach(pct);
  const g = state.find((x) => x.id === sel);
  document.querySelector("[data-sel-name]").textContent = `· ${T(g.name[0], g.name[1])}`;
  swBox.querySelectorAll("button").forEach((b) => b.setAttribute("aria-checked", String(b.dataset.c.toLowerCase() === g.c.toLowerCase())));
}
onLang(drawControls);

/* ---------- selecting a group, dragging icons ---------- */
const groupAt = (px, py) => {
  for (const [id, r] of where) if (px >= r.x * s && px <= (r.x + r.w) * s && py >= r.y * s && py <= (r.y + r.h) * s) return id;
  return null;
};
let drag = null;
desk.addEventListener("pointerdown", (e) => {
  const ie = e.target.closest(".ico");
  const box = desk.getBoundingClientRect();
  if (!ie) {
    const id = groupAt(e.clientX - box.left, e.clientY - box.top);
    if (id) { sel = id; relayout(); drawControls(); }
    return;
  }
  e.preventDefault();
  const m = /translate3d\(([-\d.]+)px, ([-\d.]+)px/.exec(ie.style.transform) || [0, 0, 0];
  drag = { ie, id: ie.dataset.id, ox: e.clientX - box.left - +m[1], oy: e.clientY - box.top - +m[2], from: state.find((g) => g.list.includes(ie.dataset.id)).id, moved: false };
  ie.setPointerCapture(e.pointerId);
});
desk.addEventListener("pointermove", (e) => {
  if (!drag) return;
  const box = desk.getBoundingClientRect();
  const x = e.clientX - box.left - drag.ox, y = e.clientY - box.top - drag.oy;
  drag.moved = true;
  drag.ie.classList.add("drag");
  drag.ie.style.transform = `translate3d(${x}px, ${y}px, 0)`;
  const over = groupAt(e.clientX - box.left, e.clientY - box.top);
  G.forEach((g, id) => g.classList.toggle("over", id === over && id !== drag.from));
  hint.classList.add("gone");
});
const drop = (e) => {
  if (!drag) return;
  const box = desk.getBoundingClientRect();
  const to = drag.moved ? groupAt(e.clientX - box.left, e.clientY - box.top) : null;
  G.forEach((g) => g.classList.remove("over"));
  drag.ie.classList.remove("drag");
  const fromG = state.find((g) => g.id === drag.from);
  if (to && to !== drag.from) {
    const toG = state.find((g) => g.id === to);
    if (toG.list.length < MAX) {
      fromG.list.splice(fromG.list.indexOf(drag.id), 1);
      toG.list.push(drag.id);
      sel = to;
      if (!fromG.list.length) tell(T("An empty group is not shown on the desktop.", "لا تظهر المجموعة الفارغة على سطح المكتب."));
    } else tell(T("This group is full in the demo.", "هذه المجموعة ممتلئة في هذا العرض."));
  } else if (!drag.moved) { sel = drag.from; }
  drag = null;
  relayout(); drawControls();
};
desk.addEventListener("pointerup", drop);
desk.addEventListener("pointercancel", drop);

let noteEl = null;
function tell(text) {
  noteEl?.remove();
  noteEl = el("div", "ghost-note"); noteEl.textContent = text;
  noteEl.style.cssText = "left:50%;top:14px;transform:translateX(-50%)";
  desk.append(noteEl);
  const n = noteEl; setTimeout(() => { n.style.opacity = "0"; setTimeout(() => n.remove(), 400); }, 2600);
}

// A short nudge shows that icons can be dragged: one icon hops to the next group and back.
function nudge() {
  if (calm.matches || drag) return;
  const ie = I.get("calc");
  const m = /translate3d\(([-\d.]+)px, ([-\d.]+)px/.exec(ie.style.transform);
  if (!m) return;
  ie.animate([{ transform: ie.style.transform }, { transform: `translate3d(${+m[1]}px, ${+m[2] - 10 * s}px, 0)` }, { transform: ie.style.transform }], { duration: 700, easing: "cubic-bezier(.3,1.2,.45,1)" });
}

new ResizeObserver(() => { desk.classList.add("still"); applyLook(); requestAnimationFrame(() => requestAnimationFrame(() => desk.classList.remove("still"))); }).observe(desk);
desk.classList.add("still"); applyLook(); requestAnimationFrame(() => requestAnimationFrame(() => desk.classList.remove("still")));
paintStill(desk.querySelector(".desk-wall"), "dunes");
setTimeout(nudge, 1200);
