// Page wiring: language, release data, downloads with the support dialog, header, and loading each demo as it nears.
import { root, isAr, T, calm, whenSeen } from "./kit.js";

const STORE = "https://apps.microsoft.com/detail/9P6R2FS53653";
const RELEASES = "https://github.com/izagreus/desktop-studio/releases";

// Release data is written into the page by tools/site-release.mjs, so opening the page asks no other site.
let REL = null;
try { REL = JSON.parse(document.getElementById("release").textContent); } catch {}
const exeUrl = () => (REL && REL.exe && /^https:\/\/github\.com\/izagreus\/desktop-studio\/releases\/download\/v[\d.]+\/[\w.%-]+_x64-setup\.exe$/.test(REL.exe.url) ? REL.exe.url : null);

/* ---------- download counter: GitHub's public numbers, never made up ---------- */
let shown = 0;
const setDownloads = (n) => {
  if (!(n > 0)) return;
  const box = document.querySelector("[data-dlc]");
  box.hidden = false; shown = n;
  box.querySelector("[data-dl-n]").textContent = n.toLocaleString("en-US");
};
const liveCount = () => fetch("https://api.github.com/repos/izagreus/desktop-studio/releases?per_page=100")
  .then((r) => (r.ok ? r.json() : null))
  .then((list) => { if (Array.isArray(list)) setDownloads(list.flatMap((r) => r.assets).filter((a) => /-setup\.exe$/.test(a.name)).reduce((t, a) => t + a.download_count, 0)); })
  .catch(() => {});
whenSeen(document.getElementById("download"), liveCount, "400px");

/* ---------- version line and what's new ---------- */
const fmtDate = (d) => new Date(d + "T12:00:00Z").toLocaleDateString(isAr() ? "ar-IQ-u-nu-latn" : "en-GB", { year: "numeric", month: "long", day: "numeric", timeZone: "UTC" });
const drawRelease = () => {
  const list = document.querySelector("[data-news-list]"), pill = document.querySelector("[data-news-ver]");
  list.textContent = "";
  if (!REL || !REL.version) {
    document.querySelectorAll("[data-ver-line]").forEach((l) => { l.hidden = true; }); pill.hidden = true;
    const li = document.createElement("li"); li.textContent = T("Details of every release are on GitHub.", "تفاصيل كل إصدار موجودة على GitHub."); list.append(li);
    return;
  }
  document.querySelectorAll("[data-ver]").forEach((b) => { b.textContent = REL.version; });
  document.querySelectorAll("[data-size]").forEach((b) => { b.textContent = REL.exe ? `${(REL.exe.size / 1048576).toFixed(1)} MB` : ""; });
  document.querySelectorAll("[data-ver-line]").forEach((l) => { l.hidden = !exeUrl(); });
  if (!shown) setDownloads(REL.downloads);
  pill.hidden = false; pill.textContent = T("Version ", "الإصدار ") + REL.version;
  document.querySelector("[data-news-date]").textContent = REL.date ? fmtDate(REL.date) : "";
  if (REL.notes) document.querySelector("[data-news-link]").href = REL.notes;
  const h = REL.highlights && REL.highlights.version === REL.version ? REL.highlights[isAr() ? "ar" : "en"] : null;
  for (const s of h || []) { const li = document.createElement("li"); li.textContent = s; list.append(li); }
};

/* ---------- copy the Qi number ---------- */
const dlg = document.getElementById("dlg"), go = document.getElementById("go");
const QI = document.getElementById("qi").textContent.replace(/\D/g, "");
document.getElementById("dlg-num").textContent = QI;
const copyIcon = '<svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><path fill="currentColor" d="M8 3h9a2 2 0 0 1 2 2v11h-2V5H8zM5 7h9a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V9a2 2 0 0 1 2-2zm0 2v10h9V9z"/></svg>';
const resetCopy = (b) => { clearTimeout(b._t); b.classList.remove("ok"); b.innerHTML = copyIcon + `<span>${T("Copy account number", "نسخ رقم الحساب")}</span>`; };
const writeClip = (text) => {
  if (navigator.clipboard && window.isSecureContext) return navigator.clipboard.writeText(text);
  return new Promise((ok, no) => {
    const t = document.createElement("textarea"); t.value = text; t.setAttribute("readonly", ""); t.style.cssText = "position:fixed;opacity:0";
    (dlg.open ? dlg : document.body).append(t); t.select(); const done = document.execCommand("copy"); t.remove(); done ? ok() : no();
  });
};
document.querySelectorAll("[data-copy]").forEach((b) => {
  resetCopy(b);
  b.setAttribute("aria-live", "polite");
  b.onclick = () => writeClip(QI).then(() => {
    b.classList.add("ok"); b.innerHTML = `<span>${T("Number copied ✓", "تم نسخ الرقم ✓")}</span>`;
    b._t = setTimeout(() => resetCopy(b), 2200);
  }).catch(() => {});
});

/* ---------- the support dialog before every download ---------- */
let choice = "exe", opener = null;
const drawGo = () => {
  const exe = exeUrl();
  const dest = choice === "store" ? "store" : exe ? "exe" : "github";
  go.dataset.dest = dest;
  if (dest === "store") { go.href = STORE; go.target = "_blank"; go.rel = "noopener"; go.textContent = T("Continue to Microsoft Store", "المتابعة إلى Microsoft Store"); }
  else if (dest === "exe") { go.href = exe; go.removeAttribute("target"); go.removeAttribute("rel"); go.textContent = T("Continue to the Windows download", "متابعة تنزيل نسخة Windows"); }
  else { go.href = RELEASES; go.target = "_blank"; go.rel = "noopener"; go.textContent = T("View downloads on GitHub", "عرض التنزيلات على GitHub"); }
};
document.querySelectorAll("[data-get]").forEach((a) => {
  a.addEventListener("click", (ev) => {
    if (typeof dlg.showModal !== "function") return; // very old browsers: the link goes straight there
    ev.preventDefault();
    choice = a.dataset.get; opener = a;
    drawGo();
    dlg.querySelectorAll("[data-copy]").forEach(resetCopy);
    dlg.showModal();
    go.focus();
  });
});
go.addEventListener("click", () => { setTimeout(() => dlg.close("go"), 0); });
dlg.querySelector("[data-close]").onclick = () => dlg.close();
dlg.addEventListener("click", (e) => { if (e.target === dlg) dlg.close(); });
dlg.addEventListener("close", () => { if (opener) opener.focus(); });

/* ---------- language ---------- */
const setLang = (l, tell = true) => {
  root.lang = l; root.dir = l === "ar" ? "rtl" : "ltr";
  const b = document.getElementById("lang");
  b.textContent = l === "ar" ? "English" : "العربية"; b.lang = l === "ar" ? "en" : "ar";
  document.title = l === "ar" ? "Desktop Studio — سطح مكتبك، مرتّبٌ أخيرًا" : "Desktop Studio — Your desktop, finally in order";
  dlg.querySelector("[data-close]").setAttribute("aria-label", T("Close", "إغلاق"));
  document.querySelectorAll("[data-copy]").forEach((x) => { if (!x.classList.contains("ok")) resetCopy(x); });
  drawRelease(); drawGo();
  if (tell) dispatchEvent(new Event("langchange"));
};
document.getElementById("lang").onclick = () => { const l = isAr() ? "en" : "ar"; try { localStorage.setItem("lang", l); } catch {} setLang(l); };
setLang(root.lang === "en" ? "en" : "ar", false);

/* ---------- header ---------- */
const head = document.getElementById("top");
const onScroll = () => head.classList.toggle("stuck", scrollY > 8);
addEventListener("scroll", onScroll, { passive: true }); onScroll();

/* ---------- reveal headings as they arrive (only when motion is welcome) ---------- */
if (!calm.matches && "IntersectionObserver" in window) {
  root.classList.add("anim");
  const io = new IntersectionObserver((es) => es.forEach((e) => { if (e.isIntersecting) { e.target.classList.add("in"); io.unobserve(e.target); } }), { rootMargin: "0px 0px -10% 0px" });
  document.querySelectorAll(".sec-head, .center-head, .walls-copy, .trust-grid > *, .faq-grid > *, .dl-in > *").forEach((n) => { n.classList.add("rv"); io.observe(n); });
  // Headings arrive word by word (whole words, so Arabic letters stay joined); what follows them comes after.
  const words = (box) => {
    const h = box.querySelector("h1, h2");
    if (!h) return;
    let most = 0;
    h.querySelectorAll(".ar, .en").forEach((lang) => {
      let i = 0;
      const walk = (node) => [...node.childNodes].forEach((c) => {
        if (c.nodeType === 3) {
          const frag = document.createDocumentFragment();
          c.textContent.split(/(\s+)/).forEach((p) => {
            if (!p) return;
            if (/^\s+$/.test(p)) { frag.append(p); return; }
            const s = document.createElement("span"); s.className = "w"; s.style.setProperty("--i", String(i++)); s.textContent = p; frag.append(s);
          });
          c.replaceWith(frag);
        } else if (c.nodeType === 1 && c.tagName !== "BR") walk(c);
      });
      walk(lang);
      most = Math.max(most, i);
    });
    box.classList.add("words");
    box.style.setProperty("--after", `${Math.min(most, 8) * 55 + 220}ms`);
    let k = 0;
    box.querySelectorAll("p, .ctas, .cta, ul, dl").forEach((el) => {
      if (!(h.compareDocumentPosition(el) & Node.DOCUMENT_POSITION_FOLLOWING) || el.parentElement.closest(".then")) return;
      el.classList.add("then"); el.style.setProperty("--k", String(k++));
    });
  };
  document.querySelectorAll(".rv").forEach(words);
  // The hero plays as the page opens.
  const hero = document.querySelector(".hero-copy");
  hero.classList.add("rv"); words(hero);
  requestAnimationFrame(() => requestAnimationFrame(() => hero.classList.add("in")));
}

/* ---------- demos: the hero at once, the others as they come near ---------- */
import("./hero.js");
const lazy = { groups: "./groups.js", notch: "./notch.js", widgets: "./widgets.js", walls: "./walls.js" };
for (const [id, src] of Object.entries(lazy)) whenSeen(document.getElementById(id), () => import(src), "600px");
