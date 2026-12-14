/* DOM helpers shared by both prototypes: h(), i18n t(), toasts, menus, dialogs, tooltips, focus keeping. */
(function () {
  /* ---------- i18n ---------- */
  DS.AR = DS.AR || {};
  DS.lang = "en";
  DS.t = function (s, vars) {
    let out = DS.lang === "ar" && DS.AR[s] ? DS.AR[s] : s;
    if (vars) for (const k in vars) out = out.split("{" + k + "}").join(vars[k]);
    return out;
  };
  DS.setLang = function (lang) {
    DS.lang = lang === "ar" ? "ar" : "en";
    document.documentElement.lang = DS.lang;
    document.documentElement.dir = DS.lang === "ar" ? "rtl" : "ltr";
  };
  /** Bidi-safe app name (Latin names inside Arabic text). */
  DS.bdi = (s) => { const b = document.createElement("bdi"); b.textContent = s; return b; };
  const t = DS.t;

  /* ---------- element builder ---------- */
  DS.h = function h(tag, attrs, ...kids) {
    const el = document.createElement(tag);
    if (attrs) for (const k in attrs) {
      const v = attrs[k];
      if (v == null || v === false) continue;
      if (k === "class") el.className = v;
      // Custom properties (--k, --isl-w…) are ignored by Object.assign on style: set them with setProperty.
      else if (k === "style" && typeof v === "object") for (const [p, x] of Object.entries(v)) { if (x == null) continue; if (p.startsWith("--")) el.style.setProperty(p, String(x)); else el.style[p] = x; }
      else if (k.startsWith("on") && typeof v === "function") el.addEventListener(k.slice(2).toLowerCase(), v);
      else if (k === "html") el.innerHTML = v;
      else if (k in el && typeof v !== "string" && k !== "list") el[k] = v;
      else el.setAttribute(k, v === true ? "" : v);
    }
    for (const kid of kids.flat(Infinity)) {
      if (kid == null || kid === false) continue;
      el.append(kid instanceof Node ? kid : document.createTextNode(String(kid)));
    }
    return el;
  };
  const h = DS.h;
  DS.ico = (n, s) => DS.icon(n, s);

  /* ---------- small controls ---------- */
  DS.btn = (label, opts = {}) => h("button", { type: "button", class: "btn " + (opts.kind || ""), onclick: opts.onclick, disabled: opts.disabled, "aria-label": opts.aria, "data-tip": opts.tip, "data-fk": opts.fk, title: opts.title },
    opts.icon ? DS.icon(opts.icon, opts.iconSize || 18) : null, label ? h("span", null, label) : null);
  DS.iconBtn = (icon, label, onclick, opts = {}) => h("button", { type: "button", class: "icon-btn " + (opts.cls || ""), "aria-label": label, "data-tip": opts.tip === false ? null : (opts.tip || label), onclick, disabled: opts.disabled, "aria-pressed": opts.pressed == null ? null : String(!!opts.pressed), "data-fk": opts.fk }, DS.icon(icon, opts.size || 18));
  DS.switch = (checked, onchange, label, fk) => {
    const b = h("button", { type: "button", role: "switch", class: "switch", "aria-checked": String(!!checked), "aria-label": label, "data-fk": fk });
    b.addEventListener("click", () => { const v = b.getAttribute("aria-checked") !== "true"; b.setAttribute("aria-checked", String(v)); onchange(v); });
    return b;
  };
  /** Setting row: title, optional description, control on the end side. */
  DS.settingRow = (title, desc, control) => h("div", { class: "row-setting" }, h("div", { class: "txt" }, h("span", { class: "t-label" }, title), desc ? h("span", { class: "t-desc" }, desc) : null), control);
  /** Segmented control. options: [[value, label, icon?]] */
  DS.seg = (options, value, onchange, label, opts = {}) => {
    const wrap = h("div", { class: "seg" + (opts.block ? " block" : ""), role: "radiogroup", "aria-label": label });
    options.forEach(([v, l, ic]) => {
      const b = h("button", { type: "button", role: "radio", "aria-checked": String(v === value), "data-fk": opts.fk ? opts.fk + ":" + v : null }, ic ? DS.icon(ic, 16) : null, h("span", null, l));
      b.addEventListener("click", () => { wrap.querySelectorAll("button").forEach((x) => x.setAttribute("aria-checked", String(x === b))); onchange(v); });
      b.addEventListener("keydown", (e) => {
        const dir = (e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : 0) * (DS.lang === "ar" ? -1 : 1);
        if (!dir) return;
        const all = [...wrap.querySelectorAll("button")]; const n = all[(all.indexOf(b) + dir + all.length) % all.length];
        n.focus(); n.click(); e.preventDefault();
      });
      wrap.append(b);
    });
    return wrap;
  };
  /** Range slider. onInput gets live values (preview), onCommit the final one. */
  DS.range = (label, value, min, max, step, fmt, onInput, onCommit, fk) => {
    const out = h("output", null, fmt(value));
    const inp = h("input", { type: "range", min, max, step, value, "aria-label": label, "data-fk": fk });
    const paint = () => inp.style.setProperty("--p", ((inp.value - min) / (max - min)) * 100 + "%");
    paint();
    inp.addEventListener("input", () => { paint(); out.textContent = fmt(+inp.value); onInput(+inp.value); });
    inp.addEventListener("change", () => onCommit(+inp.value));
    return h("div", { class: "range" }, h("label", null, label), out, inp);
  };
  DS.select = (options, value, onchange, label, fk) => {
    const s = h("select", { class: "select", "aria-label": label, "data-fk": fk }, options.map(([v, l]) => h("option", { value: v, selected: v === value }, l)));
    s.addEventListener("change", () => onchange(s.value));
    return s;
  };
  DS.swatches = (colors, value, onchange, label) => {
    const wrap = h("div", { class: "swatches", role: "radiogroup", "aria-label": label });
    colors.forEach((c) => {
      const b = h("button", { type: "button", class: "swatch", role: "radio", "aria-checked": String(c.toLowerCase() === (value || "").toLowerCase()), "aria-label": c, style: { background: c } });
      b.addEventListener("click", () => onchange(c));
      wrap.append(b);
    });
    const custom = h("input", { type: "color", value: value || "#3d8bff", "aria-label": t("Custom colour"), "data-tip": t("Custom colour") });
    custom.addEventListener("change", () => onchange(custom.value));
    wrap.append(custom);
    return wrap;
  };
  DS.GROUP_COLORS = ["#5b8def", "#e0565b", "#3fb6c9", "#b06ae0", "#4cbf86", "#e3a13b", "#6f86a8", "#d9a441", "#ec6aa0", "#7d8590"];
  DS.GROUP_ICONS = ["monitor", "gamepad", "globe", "brush", "briefcase", "wrench", "app-window", "folder", "inbox", "music", "star", "flag", "camera", "cpu", "messages", "home"];

  /* ---------- toasts ---------- */
  let toastHost;
  DS.toast = function (msg, opts = {}) {
    if (!toastHost) { toastHost = h("div", { class: "toasts", role: "status", "aria-live": "polite" }); document.body.append(toastHost); }
    const el = h("div", { class: "toast " + (opts.kind || "") }, DS.icon(opts.kind === "error" ? "alert" : opts.kind === "info" ? "info" : "check", 18), h("span", { class: "msg" }, msg));
    if (opts.undo) el.append(DS.btn(t("Undo"), { kind: "subtle sm", onclick: () => { opts.undo(); close(); } }));
    el.append(DS.iconBtn("x", t("Dismiss"), () => close(), { cls: "sm", tip: false }));
    toastHost.append(el);
    while (toastHost.children.length > 3) toastHost.firstChild.remove();
    let tm = setTimeout(close, opts.ms || (opts.undo ? 6500 : 3800));
    el.addEventListener("mouseenter", () => clearTimeout(tm));
    el.addEventListener("mouseleave", () => { tm = setTimeout(close, 2500); });
    function close() { clearTimeout(tm); el.classList.add("out"); setTimeout(() => el.remove(), 200); }
    return close;
  };

  /* ---------- menus (context menus and drop-downs) ---------- */
  let openMenu = null;
  DS.closeMenu = () => { if (openMenu) { openMenu.el.remove(); openMenu.restore?.focus?.(); openMenu = null; } };
  /** items: {label, icon, onclick, danger, disabled, hint, sub:[items]} | "-" | {title} */
  DS.menu = function (items, x, y, opts = {}) {
    DS.closeMenu();
    const el = h("div", { class: "menu", role: "menu", "aria-label": opts.label || t("Menu") });
    const build = (list, host) => list.forEach((it) => {
      if (it === "-") return host.append(h("div", { class: "menu-sep", role: "separator" }));
      if (it.title) return host.append(h("div", { class: "menu-title" }, it.title));
      const b = h("button", { type: "button", role: "menuitem", class: "menu-item" + (it.danger ? " danger" : ""), disabled: it.disabled, "data-test": it.test },
        it.icon ? DS.icon(it.icon, 16) : h("span", { style: { width: "16px" } }), h("span", null, it.label), it.hint ? h("span", { class: "hint" }, it.hint) : null, it.sub ? DS.icon(DS.lang === "ar" ? "chevron-left" : "chevron-right", 14) : null);
      b.addEventListener("click", (e) => {
        e.stopPropagation();
        if (it.sub) { const r = b.getBoundingClientRect(); DS.menu(it.sub, DS.lang === "ar" ? r.left - 230 : r.right + 4, r.top - 6, { restore: opts.restore, label: it.label }); return; }
        DS.closeMenu(); it.onclick && it.onclick();
      });
      host.append(b);
    });
    build(items, el);
    document.body.append(el);
    const r = el.getBoundingClientRect();
    el.style.left = Math.max(8, Math.min(x, innerWidth - r.width - 8)) + "px";
    el.style.top = Math.max(8, Math.min(y, innerHeight - r.height - 8)) + "px";
    openMenu = { el, restore: opts.restore || document.activeElement };
    const first = el.querySelector(".menu-item:not(:disabled)");
    first && first.focus();
    el.addEventListener("keydown", (e) => {
      const all = [...el.querySelectorAll(".menu-item:not(:disabled)")];
      const i = all.indexOf(document.activeElement);
      if (e.key === "ArrowDown") { all[(i + 1) % all.length].focus(); e.preventDefault(); }
      if (e.key === "ArrowUp") { all[(i - 1 + all.length) % all.length].focus(); e.preventDefault(); }
      if (e.key === "Escape") { DS.closeMenu(); e.stopPropagation(); }
      if (e.key === "Tab") { DS.closeMenu(); }
    });
    return el;
  };
  document.addEventListener("pointerdown", (e) => { if (openMenu && !openMenu.el.contains(e.target)) DS.closeMenu(); }, true);
  window.addEventListener("blur", () => DS.closeMenu());

  /* ---------- dialogs ---------- */
  DS.dialog = function ({ title, body, bullets, icon = "info", danger = false, confirm = t("OK"), cancel = t("Cancel"), wide = false, content, test }) {
    return new Promise((resolve) => {
      const prev = document.activeElement;
      const scrim = h("div", { class: "dialog-scrim" });
      const done = (v) => { scrim.remove(); document.removeEventListener("keydown", key, true); prev && prev.focus && prev.focus(); resolve(v); };
      const ok = DS.btn(confirm, { kind: danger ? "danger-solid" : "primary", onclick: () => done(content?.value ? content.value() : true) });
      ok.setAttribute("data-test", test || "dialog-confirm");
      const box = h("div", { class: "dialog" + (wide ? " wide" : ""), role: danger ? "alertdialog" : "dialog", "aria-modal": "true", "aria-labelledby": "dlg-t" },
        h("div", { class: "dialog-head" }, h("div", { class: "ico" + (danger ? " danger" : "") }, DS.icon(icon, 20)),
          h("div", { style: { display: "grid", gap: "6px" } }, h("h2", { id: "dlg-t", class: "t-panel" }, title), body ? h("p", { class: "t-desc" }, body) : null)),
        bullets ? h("ul", null, bullets.map((b) => h("li", null, b))) : null,
        content ? content.el : null,
        h("div", { class: "dialog-actions" }, cancel ? DS.btn(cancel, { onclick: () => done(false) }) : null, ok));
      scrim.append(box);
      scrim.addEventListener("pointerdown", (e) => { if (e.target === scrim) done(false); });
      const key = (e) => {
        if (e.key === "Escape") { e.stopPropagation(); e.preventDefault(); done(false); }
        if (e.key === "Tab") { const f = [...box.querySelectorAll("button, input, select, textarea")].filter((x) => !x.disabled); const i = f.indexOf(document.activeElement); if (e.shiftKey && i <= 0) { f[f.length - 1].focus(); e.preventDefault(); } else if (!e.shiftKey && i === f.length - 1) { f[0].focus(); e.preventDefault(); } }
        if (e.key === "Enter" && content && document.activeElement?.tagName === "INPUT") { e.preventDefault(); ok.click(); }
      };
      document.addEventListener("keydown", key, true);
      document.body.append(scrim);
      (box.querySelector("input") || (danger ? box.querySelector(".dialog-actions .btn") : ok)).focus();
    });
  };
  /** Text prompt (rename, new group). Resolves with the text or false. */
  DS.prompt = function ({ title, body, label, value = "", confirm = t("Save"), icon = "pencil", validate }) {
    const inp = h("input", { class: "input", value, "aria-label": label, maxlength: 30, "data-test": "prompt-input" });
    const err = h("div", { class: "field-error", role: "alert" });
    const el = h("div", { class: "field" }, h("label", null, label), inp, err);
    let okRef;
    const content = { el, value: () => inp.value.trim() };
    const p = DS.dialog({ title, body, icon, confirm, content, test: "prompt-confirm" });
    setTimeout(() => { inp.select(); okRef = el.closest(".dialog")?.querySelector('[data-test="prompt-confirm"]'); check(); }, 0);
    function check() { const m = validate ? validate(inp.value.trim()) : (inp.value.trim() ? "" : t("Type a name")); err.textContent = m || ""; inp.classList.toggle("is-error", !!m && inp.value !== ""); if (okRef) okRef.disabled = !!m; }
    inp.addEventListener("input", check);
    return p;
  };

  /* ---------- tooltips for [data-tip] and truncated [data-trunc] ---------- */
  let tipEl = null, tipTimer = 0;
  const showTip = (target) => {
    const txt = target.getAttribute("data-tip");
    if (!txt) return;
    if (target.hasAttribute("data-trunc")) { const lab = target.querySelector(".lbl") || target; if (lab.scrollWidth <= lab.clientWidth + 1 && lab.scrollHeight <= lab.clientHeight + 1) return; }
    hideTip();
    tipEl = h("div", { class: "tooltip", role: "tooltip" }, txt);
    document.body.append(tipEl);
    const r = target.getBoundingClientRect(), tr = tipEl.getBoundingClientRect();
    let top = r.bottom + 8; if (top + tr.height > innerHeight - 4) top = r.top - tr.height - 8;
    tipEl.style.top = top + "px";
    tipEl.style.left = Math.max(6, Math.min(r.left + r.width / 2 - tr.width / 2, innerWidth - tr.width - 6)) + "px";
  };
  const hideTip = () => { clearTimeout(tipTimer); if (tipEl) { tipEl.remove(); tipEl = null; } };
  document.addEventListener("pointerover", (e) => { const tg = e.target.closest?.("[data-tip]"); if (!tg) return; clearTimeout(tipTimer); tipTimer = setTimeout(() => showTip(tg), 450); });
  document.addEventListener("pointerout", (e) => { if (e.target.closest?.("[data-tip]")) hideTip(); });
  document.addEventListener("focusin", (e) => { const tg = e.target.closest?.("[data-tip]"); if (tg && tg.matches(":focus-visible")) { clearTimeout(tipTimer); tipTimer = setTimeout(() => showTip(tg), 300); } });
  document.addEventListener("focusout", hideTip);
  document.addEventListener("pointerdown", hideTip, true);
  DS.hideTip = hideTip;

  /* ---------- re-render while keeping focus and scroll ---------- */
  /** Replace host's children with build(); restores focus by data-fk and the scroll position of [data-scroll] boxes. */
  DS.renderInto = function (host, build) {
    const act = document.activeElement;
    const fk = act && host.contains(act) ? act.getAttribute("data-fk") : null;
    const scrolls = {};
    host.querySelectorAll("[data-scroll]").forEach((s) => (scrolls[s.getAttribute("data-scroll")] = s.scrollTop));
    host.replaceChildren(...[].concat(build()));
    host.querySelectorAll("[data-scroll]").forEach((s) => { const k = s.getAttribute("data-scroll"); if (k in scrolls) s.scrollTop = scrolls[k]; });
    if (fk) { const n = host.querySelector(`[data-fk="${CSS.escape(fk)}"]`); n && n.focus({ preventScroll: true }); }
  };

  DS.fmtBytes = (b) => (b === 0 ? "—" : b < 1024 * 1024 ? Math.round(b / 1024) + " KB" : (b / 1024 / 1024).toFixed(1) + " MB");
  DS.fmtDate = (ms) => new Date(ms).toLocaleDateString(DS.lang === "ar" ? "ar-IQ-u-nu-latn" : "en-GB", { day: "numeric", month: "short", year: "numeric" });
})();
