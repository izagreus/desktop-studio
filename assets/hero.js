// The signature demo: a messy desktop, then Arrange Desktop as the app does it (0.1.36): groups on the left, widgets
// on the right at the sizes they had, the middle left clear, and the notch at the top. Every icon is its own element
// moved by a transform, so the motion is the real arrangement, not a picture swap.
import { el, T, calm, rnd, fmtTime, fmtDay, onLang, whenSeen, isAr } from "./kit.js";
import { makeIcon, makeGroup, place, size, boxOf, SUN, monthDays } from "./desk.js";
import { paintStill } from "./scenes.js";

const GROUPS = [
  { id: "games", name: ["Games", "الألعاب"], c: "#e5534b", icons: ["racing", "chess", "pinball", "space", "puzzle", "cards"] },
  { id: "work", name: ["Work", "العمل"], c: "#3d8bff", icons: ["mail", "cal", "meet", "reports", "chat", "notes"] },
  { id: "files", name: ["Folders", "المجلدات"], c: "#e2a52f", icons: ["projects", "photos", "budget", "guide", "ideas"] },
  { id: "create", name: ["Creative", "الإبداع"], c: "#c45ce0", icons: ["draw", "photo", "vid", "music", "model", "fonts"] },
  { id: "tools", name: ["Utilities", "الأدوات المساعدة"], c: "#2bb673", icons: ["term", "calc", "backup", "pass"], wide: true },
  { id: "apps", name: ["Applications", "التطبيقات"], c: "#1fa3c4", icons: ["web", "store", "maps", "msgs"], wide: true },
];

// Two compositions: a 16:9 screen, and a tall one for phones (fewer icons, widgets under the groups).
const LAYOUTS = {
  wide: {
    vw: 1600, vh: 900, cell: { w: 84, h: 96 }, ic: 44, lf: 11.5, pad: 8, head: 30, gf: 12.5,
    groups: { games: [28, 58, 3], work: [28, 306, 3], files: [28, 554, 3], create: [316, 58, 3], tools: [316, 306, 2], apps: [316, 554, 2] },
    widgets: { clock: [1252, 58, 320, 176], weather: [1252, 254, 320, 128], usage: [1252, 402, 320, 200], cal: [1252, 622, 320, 200] },
    messy: { clock: [690, 300], weather: [1010, 96], usage: [470, 560], cal: [1150, 520] },
    notch: true,
  },
  tall: {
    vw: 800, vh: 1000, cell: { w: 104, h: 118 }, ic: 56, lf: 14, pad: 10, head: 38, gf: 15,
    groups: { games: [44, 70, 3], work: [420, 70, 3], create: [44, 384, 3], files: [420, 384, 3] },
    widgets: { clock: [44, 700, 336, 200], weather: [420, 700, 336, 200] },
    messy: { clock: [300, 380], weather: [380, 120] },
    notch: true,
  },
};

const desk = document.getElementById("hero-desk");
const layer = desk.querySelector(".desk-layer");
const wall = desk.querySelector(".desk-wall");
const cta = desk.querySelector("[data-arrange]");
const seg = document.querySelector("[data-ba]");

const icons = []; // { id, gi, i, e }
const groups = []; // { def, e }
for (const [gi, g] of GROUPS.entries()) {
  const ge = makeGroup(g.name, g.c); ge.dataset.g = g.id; layer.append(ge); groups.push({ def: g, e: ge });
  g.icons.forEach((id, i) => { const e = makeIcon(id); layer.append(e); icons.push({ id, gi, i, g: g.id, e }); });
}

// Widgets, at the sizes they keep in both states.
const W = {};
const mk = (k, html, cls = "") => { const b = el("div", `wbox ${cls}`); b.innerHTML = html; layer.append(b); W[k] = b; return b; };
mk("clock", `<div class="hw"><b data-t></b><em data-d></em></div>`).style.setProperty("--wc", "#5b8cff");
mk("weather", `<div class="hw wx">${SUN}<div><b>18°</b><small data-wx></small></div></div>`).style.setProperty("--wc", "#3d8bff");
mk("usage", `<div class="hw">${[["CPU", 27, "#3ecf8e"], ["GPU", 46, "#a78bfa"], ["RAM", 58, "#3ecf8e"], ["Disk", 12, "#f0b43c"]].map(([n, v, c]) => `<div class="u"><span>${n}</span><i style="--v:${v}%;--c:${c}"></i><span>${v}%</span></div>`).join("")}</div>`).style.setProperty("--wc", "#2bb673");
mk("cal", `<div class="hw cal"><h4 data-m></h4><div class="days" data-days></div></div>`).style.setProperty("--wc", "#8b5cf6");
const notch = el("div", "mini-notch", `<b data-nt></b><span>☁ 18°</span>`); desk.append(notch);

const fillWidgets = () => {
  const now = new Date();
  desk.querySelectorAll("[data-t]").forEach((b) => { b.textContent = fmtTime(now); });
  desk.querySelector("[data-tray-date]").textContent = now.toLocaleDateString("en-GB");
  desk.querySelector("[data-nt]").textContent = fmtTime(now);
  desk.querySelector("[data-d]").textContent = fmtDay(now);
  desk.querySelector("[data-wx]").innerHTML = T("Baghdad<br>Partly cloudy", "بغداد<br>غائم جزئيًا");
  desk.querySelector("[data-m]").textContent = now.toLocaleDateString(isAr() ? "ar-IQ-u-nu-latn" : "en-US", { month: "long", year: "numeric" });
  const { cells, today } = monthDays(now);
  desk.querySelector("[data-days]").innerHTML = cells.map((d) => `<span class="${d === today ? "on" : ""}">${d ?? ""}</span>`).join("");
};
fillWidgets(); onLang(fillWidgets);
let visible = true;
if ("IntersectionObserver" in window) new IntersectionObserver(([entry]) => { visible = entry.isIntersecting; }).observe(desk);
setInterval(() => { if (visible && !document.hidden) fillWidgets(); }, 20000);

let L = null, s = 1, tidy = false;
const pick = () => (desk.clientWidth / desk.clientHeight < 1.2 ? LAYOUTS.tall : LAYOUTS.wide);

// Where each icon sits on the messy desktop: Windows fills columns from the left, then everything else lands wherever
// it was dropped. Cells under the messy widgets stay free.
function messyCells(L) {
  const cols = Math.floor((L.vw - 20) / L.cell.w), rows = Math.floor((L.vh - 70) / L.cell.h);
  const taken = new Set();
  const blocked = (c, r) => Object.entries(L.messy).some(([k, [x, y]]) => {
    const [, , w, h] = L.widgets[k];
    const cx = 10 + c * L.cell.w, cy = 8 + r * L.cell.h;
    return cx + L.cell.w > x - 6 && cx < x + w + 6 && cy + L.cell.h > y - 6 && cy < y + h + 6;
  }) || (L.notch && r === 0 && Math.abs(10 + c * L.cell.w + L.cell.w / 2 - L.vw / 2) < 140);
  const out = [];
  const used = icons.filter((x) => L.groups[x.g]);
  used.forEach((ic, k) => {
    let c, r, tries = 0;
    if (k < Math.min(rows * 2 - 1, 11)) { c = Math.floor(k / rows); r = k % rows; if (blocked(c, r)) { c = 2; r = k % rows; } }
    else do { c = Math.floor(rnd(k * 3 + tries) * cols); r = Math.floor(rnd(k * 7 + tries + 50) * rows); tries++; } while ((taken.has(`${c},${r}`) || blocked(c, r)) && tries < 200);
    taken.add(`${c},${r}`);
    out.push([ic, 10 + c * L.cell.w, 8 + r * L.cell.h]);
  });
  return out;
}

function draw(animate) {
  if (!L) return;
  desk.classList.toggle("tidy", tidy);
  cta.classList.toggle("gone", tidy);
  seg.querySelectorAll("button").forEach((b) => b.setAttribute("aria-checked", String((b.dataset.v === "after") === tidy)));
  const m = messyCells(L), mpos = new Map(m.map(([ic, x, y]) => [ic, [x, y]]));
  // Groups: shown only when tidy, and only those this composition uses (no empty group is ever drawn).
  groups.forEach(({ def, e }, gi) => {
    const at = L.groups[def.id];
    e.style.display = at ? "" : "none";
    if (!at) return;
    const b = boxOf(def.icons.length, at[2], L.cell, L.pad, L.head);
    size(e, b.w, b.h, s); place(e, at[0], at[1], s);
    e.style.opacity = tidy ? "1" : "0";
    e.style.scale = tidy ? "1" : ".94";
    e.style.transitionDelay = animate && tidy ? `${gi * 45}ms` : "0ms";
    e.querySelector("em").textContent = String(def.icons.length);
  });
  for (const ic of icons) {
    const at = L.groups[ic.g];
    ic.e.style.display = at ? "" : "none";
    if (!at) continue;
    let x, y;
    if (tidy) { const c = at[2]; x = at[0] + L.pad + (ic.i % c) * L.cell.w; y = at[1] + L.head + Math.floor(ic.i / c) * L.cell.h - 4; }
    else [x, y] = mpos.get(ic);
    place(ic.e, x, y, s);
    const order = GROUPS.findIndex((g) => g.id === ic.g);
    ic.e.style.transitionDelay = animate && tidy ? `${120 + order * 70 + ic.i * 28}ms` : "0ms";
  }
  for (const [k, b] of Object.entries(W)) {
    const at = L.widgets[k];
    b.style.display = at ? "" : "none";
    if (!at) continue;
    const [x, y] = tidy ? at : L.messy[k];
    size(b, at[2], at[3], s); place(b, x, y, s); // the same size before and after: Arrange never resizes a widget
    b.style.transitionDelay = animate && tidy ? `${380 + Object.keys(W).indexOf(k) * 60}ms` : "0ms";
  }
  notch.style.transitionDelay = animate && tidy ? "900ms" : "0ms";
}

function layout() {
  const nl = pick();
  L = nl; s = desk.clientWidth / L.vw;
  desk.classList.toggle("tall", L === LAYOUTS.tall);
  desk.style.setProperty("--ic", `${(L.ic * s).toFixed(1)}px`);
  desk.style.setProperty("--lf", `${Math.max(8, L.lf * s).toFixed(1)}px`);
  desk.style.setProperty("--gf", `${Math.max(9, L.gf * s).toFixed(1)}px`);
  desk.style.setProperty("--hd", `${(L.head * s).toFixed(1)}px`);
  icons.forEach((ic) => size(ic.e, L.cell.w, L.cell.h, s));
  desk.classList.add("still");
  draw(false);
  requestAnimationFrame(() => requestAnimationFrame(() => desk.classList.remove("still")));
}

// Transitions are set here so the CSS stays simple: icons spring, groups pop, widgets glide.
const css = el("style");
css.textContent = `
#hero-desk .ico { transition: transform .95s cubic-bezier(.3,1.12,.45,1); }
#hero-desk .grp { transition: opacity .45s var(--ease), scale .6s var(--spring), transform .6s var(--ease); }
#hero-desk .wbox { transition: transform 1s cubic-bezier(.25,1.05,.4,1); }
#hero-desk:not(.tidy) .ico, #hero-desk:not(.tidy) .wbox, #hero-desk:not(.tidy) .grp { transition-duration: .55s; transition-timing-function: var(--ease); }
#hero-desk.still .ico, #hero-desk.still .grp, #hero-desk.still .wbox, #hero-desk.still .mini-notch { transition: none !important; }`;
document.head.append(css);

let touched = false;
let moving = 0;
export function arrange(to = true) {
  tidy = to;
  desk.classList.add("moving"); clearTimeout(moving); moving = setTimeout(() => desk.classList.remove("moving"), 2100);
  draw(!calm.matches);
}
cta.addEventListener("click", () => { touched = true; arrange(true); });
seg.addEventListener("click", (e) => { const b = e.target.closest("button"); if (!b) return; touched = true; arrange(b.dataset.v === "after"); });
document.querySelector("[data-replay]").addEventListener("click", () => {
  touched = true;
  tidy = false; desk.classList.add("still"); draw(false);
  requestAnimationFrame(() => requestAnimationFrame(() => { desk.classList.remove("still"); setTimeout(() => arrange(true), 350); }));
});
// "See it in action": bring the desktop into view, then play the arrangement from the messy state.
document.querySelector("[data-show]").addEventListener("click", () => {
  touched = true;
  desk.scrollIntoView({ behavior: calm.matches ? "auto" : "smooth", block: "center" });
  tidy = false; desk.classList.add("still"); draw(false);
  setTimeout(() => { desk.classList.remove("still"); arrange(true); }, calm.matches ? 50 : 700);
});

new ResizeObserver(() => layout()).observe(desk);
layout();
paintStill(wall, "aurora");
addEventListener("resize", () => { clearTimeout(desk._p); desk._p = setTimeout(() => paintStill(wall, "aurora"), 400); });

// Played once by itself, so the story is clear within the first seconds; after that it waits for the visitor.
whenSeen(desk, () => setTimeout(() => { if (!touched) arrange(true); }, calm.matches ? 0 : 1400), "0px 0px -25% 0px");
