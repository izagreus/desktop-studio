/* Window chrome shared by both prototypes: brand, profile switcher, undo/redo, save status, language,
   Windows caption buttons, the Settings view (with search) and the global keyboard shortcuts. */
(function () {
  const h = DS.h, t = DS.t;
  DS.brand = () => h("div", { class: "brand" }, h("span", { class: "brand-mark", "aria-hidden": "true" }, h("i"), h("i"), h("i"), h("i")), h("span", { class: "brand-name" }, "Desktop Studio"));
  DS.winControls = () => h("div", { class: "win-controls", "aria-hidden": "true" },
    h("button", { type: "button", tabindex: "-1", title: t("Minimize") }, DS.icon("win-min", 14)), h("button", { type: "button", tabindex: "-1", title: t("Maximize") }, DS.icon("win-max", 12)), h("button", { type: "button", tabindex: "-1", class: "close", title: t("Close") }, DS.icon("win-close", 14)));

  DS.undoRedo = (store) => h("div", { class: "undo-redo" },
    DS.iconBtn("undo", t("Undo"), () => store.undo(), { disabled: !store.canUndo, tip: store.canUndo ? t("Undo: {x}", { x: store.undoLabel }) + "  (Ctrl+Z)" : t("Nothing to undo"), fk: "undo" }),
    DS.iconBtn("redo", t("Redo"), () => store.redo(), { disabled: !store.canRedo, tip: store.canRedo ? t("Redo: {x}", { x: store.redoLabel }) + "  (Ctrl+Shift+Z)" : t("Nothing to redo"), fk: "redo" }));

  /** "Saved" indicator. Every change is saved at once in the app; here it flashes "Saving…" briefly. */
  DS.saveStatus = (ui) => h("span", { class: "save-status" + (ui.saving ? " is-saving" : ""), role: "status", "aria-live": "polite" }, DS.icon(ui.saving ? "refresh" : "check", 14), ui.saving ? t("Saving…") : t("All changes saved"));

  DS.profileButton = (store, A, onManage) => {
    const st = store.state, cur = st.profiles.list.find((p) => p.id === st.profiles.active);
    const b = h("button", { type: "button", class: "btn subtle profile-btn", "aria-haspopup": "menu", "data-test": "profile-switcher", "data-fk": "profile-btn", "data-tip": t("Profile: a saved set-up of groups, widgets, look and wallpaper") }, DS.icon("users", 16), h("span", null, t(cur?.name || "Main")), DS.icon("chevron-down", 14));
    b.addEventListener("click", () => {
      const r = b.getBoundingClientRect();
      DS.menu([{ title: t("Profiles") }, ...st.profiles.list.map((p) => ({ label: t(p.name), icon: p.id === st.profiles.active ? "check" : null, onclick: () => A.switchProfile(p.id) })), "-", { label: t("Manage profiles…"), icon: "users", onclick: onManage }], r.left, r.bottom + 4, { restore: b });
    });
    return b;
  };
  DS.langButton = (onChange) => {
    const b = h("button", { type: "button", class: "btn subtle lang-btn", "aria-label": t("Language"), "data-tip": t("Language"), "data-fk": "lang" }, DS.icon("globe", 16), h("span", null, DS.lang === "ar" ? "العربية" : "English"));
    b.addEventListener("click", () => { const r = b.getBoundingClientRect(); DS.menu([{ label: "English", icon: DS.lang === "en" ? "check" : null, onclick: () => onChange("en") }, { label: "العربية", icon: DS.lang === "ar" ? "check" : null, onclick: () => onChange("ar") }], r.left, r.bottom + 4, { restore: b }); });
    return b;
  };

  /** Settings: search box, category list, one section at a time. Destructive actions live in Recovery.
   *  The search index is built once per language (not per keystroke); results can point to feature pages. */
  let idx = null, idxLang = null;
  const PAGE_ENTRIES = [
    ["island", "island:shape", "Notch or Island shape", "Notch & Island", "Off, Notch or Island at the top of the screen", ["music", "timer", "media", "volume", "caps lock", "microphone", "camera"]],
    ["island", "island:behavior", "Notch & Island behavior", "Notch & Island", "Open on hover, hide automatically, hide in games", []],
    ["wallpapers", "wall:choose", "Choose a wallpaper", "Wallpapers", "Pictures and moving wallpapers", ["animated", "video", "wallpaper engine"]],
    ["widgets", "widgets:gallery", "Add a widget", "Widgets", "Clock, calendar, weather, notes, folder, mixer, specs", ["gallery"]],
    ["appearance", "look:themes", "Desktop themes", "Appearance", "The look of your groups and widgets", ["glass", "frosted", "dark", "neon"]],
    ["appearance", "look:groups", "Per-group looks", "Appearance", "Give one group its own look", []],
    ["profiles", "profiles:list", "Profiles", "Profiles", "Saved set-ups like Gaming and Work", ["switch"]],
  ];
  function buildIndex(F) {
    const rows = (lang) => {
      const was = DS.lang; DS.lang = lang;
      try { return F.SETTINGS.flatMap(([id, n]) => { const box = h("div", null, ...F.settingsSection(id)); return [...box.querySelectorAll(".row-setting")].map((r, i) => ({ id: id + ":" + i, cat: id, row: i, title: r.querySelector(".t-label")?.textContent || "", desc: r.querySelector(".txt .t-desc")?.textContent || "", opts: [...r.querySelectorAll(".seg button, option")].map((b) => b.textContent), sectionLabel: t(n) })); }); }
      finally { DS.lang = was; }
    };
    const here = rows(DS.lang), en = DS.lang === "en" ? here : rows("en");
    const entries = here.map((x, i) => ({ ...x, page: "settings", terms: [...x.opts, en[i].title, en[i].desc, en[i].sectionLabel, ...en[i].opts] }));
    // Each Settings section is a result too (About, Diagnostics…), even with no switch in it.
    F.SETTINGS.forEach(([id, n]) => entries.push({ id: id + ":-", cat: id, row: -1, page: "settings", title: t(n), sectionLabel: t("Settings"), terms: [n] }));
    for (const [page, id, title, sec, desc, terms] of PAGE_ENTRIES) entries.push({ id, page, title: t(title), sectionLabel: t(sec), desc: t(desc), terms: [title, sec, desc, ...terms] });
    return DS.searchIndex(entries);
  }
  /** Opens a result: its page and section, scrolls to the exact row, flashes it and moves focus to its control. */
  function openHit(e, ui, rerender) {
    ui.setq = "";
    if (e.page !== "settings") { DS.go && DS.go(e.page, e.id); return; }
    ui.setcat = e.cat; rerender();
    requestAnimationFrame(() => {
      const row = e.row < 0 ? document.querySelector(".set-body h2") : document.querySelectorAll(".set-rows .row-setting")[e.row];
      if (!row) return;
      row.scrollIntoView({ block: "center", behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
      row.classList.add("is-flash"); setTimeout(() => row.classList.remove("is-flash"), 1600);
      (row.querySelector("button, input, select") || row).focus({ preventScroll: true });
    });
  }
  DS.settingsView = function (F, ui, rerender) {
    if (!idx || idxLang !== DS.lang) { idx = buildIndex(F); idxLang = DS.lang; }
    const q = (ui.setq || "").trim();
    const cat = ui.setcat || "general";
    const input = h("input", { class: "input", type: "search", placeholder: t("Search settings"), value: ui.setq || "", "aria-label": t("Search settings"), "data-fk": "setq", "data-test": "settings-search", role: "combobox", "aria-controls": "set-results", "aria-expanded": String(!!q), autocomplete: "off" });
    const search = h("div", { class: "search" }, DS.icon("search", 16), input);
    const hits = q ? DS.searchRun(idx, q) : [];
    ui.setActive = Math.min(ui.setActive || 0, Math.max(0, hits.length - 1));
    input.addEventListener("input", (e) => { ui.setq = e.target.value; ui.setActive = 0; rerender(); });
    input.addEventListener("keydown", (e) => {
      if (e.key === "Escape" && ui.setq) { e.preventDefault(); e.stopPropagation(); ui.setq = ""; rerender(); }
      else if ((e.key === "ArrowDown" || e.key === "ArrowUp") && hits.length) { e.preventDefault(); ui.setActive = (ui.setActive + (e.key === "ArrowDown" ? 1 : hits.length - 1)) % hits.length; rerender(); }
      else if (e.key === "Enter" && hits[ui.setActive]) { e.preventDefault(); openHit(hits[ui.setActive], ui, rerender); }
    });
    const nav = h("nav", { class: "set-nav", "aria-label": t("Settings categories") }, F.SETTINGS.map(([id, n, ic]) => h("button", { type: "button", class: "set-cat" + (id === "recovery" ? " danger-cat" : ""), "aria-current": !q && id === cat ? "page" : null, "data-fk": "setcat-" + id, onclick: () => { ui.setq = ""; ui.setcat = id; rerender(); } }, DS.icon(ic, 16), h("span", null, t(n)))));
    let body;
    if (q) {
      body = hits.length ? h("div", { class: "set-results" }, h("p", { class: "t-desc", role: "status" }, DS.resultsText(hits.length)),
        h("div", { id: "set-results", role: "listbox", "aria-label": t("Search settings") }, hits.map((x, i) => h("button", { type: "button", role: "option", id: "set-hit-" + i, "aria-selected": String(i === ui.setActive), class: "list-row set-hit" + (i === ui.setActive ? " is-active" : ""), onclick: () => openHit(x, ui, rerender) },
          DS.icon(x.page === "settings" ? F.SETTINGS.find((s) => s[0] === x.cat)[2] : "arrow-right", 16), h("span", { class: "set-hit-txt" }, h("span", { class: "name" }, x.title), x.desc ? h("span", { class: "t-desc" }, x.desc) : null), h("span", { class: "t-meta" }, x.sectionLabel)))))
        : h("div", { class: "empty" }, DS.icon("search", 28), h("span", null, t("No setting matches “{q}”.", { q })), h("span", { class: "t-desc" }, t("Try another word, for example “startup”, “theme” or “island”.")), DS.btn(t("Clear search"), { kind: "subtle", onclick: () => { ui.setq = ""; rerender(); } }));
      if (hits.length) input.setAttribute("aria-activedescendant", "set-hit-" + ui.setActive);
    } else {
      const n = F.SETTINGS.find((s) => s[0] === cat);
      body = h("div", { class: "set-body" }, h("h2", { class: "t-panel" }, t(n[1])), h("div", { class: "set-rows" }, F.settingsSection(cat)));
    }
    const view = h("div", { class: "settings" }, h("div", { class: "set-side" }, search, nav), h("div", { class: "set-main", "data-scroll": "settings-" + cat }, body));
    if (q || ui.setFocus) requestAnimationFrame(() => { const i = document.querySelector("[data-test='settings-search']"); if (i && document.activeElement !== i) { i.focus(); i.setSelectionRange(i.value.length, i.value.length); } });
    return view;
  };

  /** Ctrl+Z / Ctrl+Shift+Z / Ctrl+Y; Esc and Delete are passed to the prototype. */
  DS.globalKeys = function (store, handlers) {
    document.addEventListener("keydown", (e) => {
      const tag = (e.target.tagName || "").toLowerCase();
      const typing = tag === "input" || tag === "textarea" || tag === "select";
      if (document.querySelector(".dialog-scrim")) return;
      if ((e.ctrlKey || e.metaKey) && !typing && e.key.toLowerCase() === "z") { e.preventDefault(); e.shiftKey ? store.redo() : store.undo(); return; }
      if ((e.ctrlKey || e.metaKey) && !typing && e.key.toLowerCase() === "y") { e.preventDefault(); store.redo(); return; }
      if (e.key === "Escape" && handlers.esc && !document.querySelector(".menu")) handlers.esc(e);
      if ((e.key === "Delete") && !typing && handlers.del) handlers.del(e);
      if (!typing && handlers.other) handlers.other(e);
    });
  };
})();
