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

  /** Settings: search box, category list, one section at a time. Destructive actions live in Recovery. */
  DS.settingsView = function (F, ui, rerender) {
    const q = (ui.setq || "").trim().toLowerCase();
    const cat = ui.setcat || "general";
    const search = h("div", { class: "search" }, DS.icon("search", 16), h("input", { class: "input", type: "search", placeholder: t("Search settings"), value: ui.setq || "", "aria-label": t("Search settings"), "data-fk": "setq", "data-test": "settings-search" }));
    search.querySelector("input").addEventListener("input", (e) => { ui.setq = e.target.value; rerender(); });
    const nav = h("nav", { class: "set-nav", "aria-label": t("Settings categories") }, F.SETTINGS.map(([id, n, ic]) => h("button", { type: "button", class: "set-cat" + (id === "recovery" ? " danger-cat" : ""), "aria-current": !q && id === cat ? "page" : null, "data-fk": "setcat-" + id, onclick: () => { ui.setq = ""; ui.setcat = id; rerender(); } }, DS.icon(ic, 16), h("span", null, t(n)))));
    let body;
    if (q) {
      const hits = F.settingsIndex().filter((x) => (x.label + " " + t(x.section)).toLowerCase().includes(q));
      body = hits.length ? h("div", { class: "set-results" }, h("p", { class: "t-desc" }, t("{n} results", { n: hits.length })), hits.map((x) => h("button", { type: "button", class: "list-row set-hit", onclick: () => { ui.setq = ""; ui.setcat = x.id; rerender(); } }, DS.icon(F.SETTINGS.find((s) => s[0] === x.id)[2], 16), h("span", { class: "name" }, x.label), h("span", { class: "t-meta" }, t(x.section)))))
        : h("div", { class: "empty" }, DS.icon("search", 28), h("span", null, t("No setting matches “{q}”.", { q: ui.setq })));
    } else {
      const n = F.SETTINGS.find((s) => s[0] === cat);
      body = h("div", { class: "set-body" }, h("h2", { class: "t-panel" }, t(n[1])), h("div", { class: "set-rows" }, F.settingsSection(cat)));
    }
    return h("div", { class: "settings" }, h("div", { class: "set-side" }, search, nav), h("div", { class: "set-main", "data-scroll": "settings-" + cat }, body));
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
