/* Prototype B: navigation first. A collapsible left navigation leads to one full page per area.
   The Desktop page is an interactive editor with quick actions; detailed editing happens on each area's page. */
(function () {
  const h = DS.h, t = DS.t;
  const LS = "ds-proto-b";
  DS.setLang(localStorage.getItem(LS + ":lang") || "en");
  const store = DS.createStore({ key: LS, initial: DS.initialState });
  const A = DS.createActions(store);
  const ui = { page: "desktop", sel: { type: "none" }, live: "idle", zoom: 1, navCollapsed: localStorage.getItem(LS + ":nav") === "min", tips: localStorage.getItem(LS + ":tips") !== "off",
    gsel: "games", gq: "", wtab: "gallery", wsel: null, islTab: "style", lookTab: "themes", saving: false, scroll: {} };
  const ctx = {
    ui,
    rerender: () => renderPage(),
    onWidgetAdded: (id) => { ui.wtab = "active"; ui.wsel = id; renderPage(); },
    onRemoved: () => { ui.wsel = null; renderPage(); },
    onLive: () => { renderPage(); ed.render(); },
    setLang: (l) => setLang(l),
  };
  const F = DS.createForms(store, A, ctx);
  const PAGES = [
    ["desktop", "Desktop", "monitor"], ["groups", "Groups", "layout-grid"], ["widgets", "Widgets", "widget"], ["island", "Notch & Island", "island"],
    ["wallpapers", "Wallpapers", "image"], ["appearance", "Appearance", "palette"], ["profiles", "Profiles", "users"],
  ];

  /* ---------- skeleton ---------- */
  const root = document.getElementById("app");
  const top = h("header", { class: "b-top" });
  const navEl = h("nav", { class: "b-nav", "aria-label": t("Main navigation") });
  const main = h("main", { class: "b-main", "data-test": "page" });
  root.append(top, h("div", { class: "b-body" }, navEl, main));

  // One desktop editor, kept alive and moved into the Desktop page when it shows.
  const edHost = h("div", { class: "b-editor", "data-test": "canvas" });
  const edStatus = h("div", { class: "b-ed-status" });
  const ed = DS.DesktopEditor(edHost, {
    store, actions: A, ui, statusHost: edStatus, tips: () => ui.tips, pad: 12,
    onSelect: () => { if (ui.page === "desktop") renderSelBar(); },
    onEditIsland: () => go("island"), onWallpaper: () => go("wallpapers"),
    onOwnLook: (id) => { openGroup(id); setTimeout(() => document.querySelector("[data-sec='look']")?.scrollIntoView({ block: "start" }), 50); },
    onInvalidDrop: () => { DS.toast(t("Not moved. Drop the app on a group."), { kind: "info" }); DS.reportInvalid && DS.reportInvalid("drop"); },
  });
  const selBar = h("div", { class: "b-selbar", role: "region", "aria-label": t("Selection") });

  /* ---------- top bar ---------- */
  function renderTop() {
    DS.renderInto(top, () => [
      DS.iconBtn("panel-left", ui.navCollapsed ? t("Expand navigation") : t("Collapse navigation"), () => { ui.navCollapsed = !ui.navCollapsed; localStorage.setItem(LS + ":nav", ui.navCollapsed ? "min" : "full"); renderNav(); renderTop(); setTimeout(() => ed.render(), 230); }, { fk: "navtoggle", pressed: !ui.navCollapsed }),
      DS.brand(), h("span", { class: "b-sep" }), DS.profileButton(store, A, () => go("profiles")),
      h("span", { class: "b-sep" }), DS.undoRedo(store), DS.saveStatus(ui), h("span", { class: "grow" }),
      DS.btn(ui.tips ? t("Tips on") : t("Tips off"), { kind: "subtle", icon: "info", fk: "tips", onclick: () => { ui.tips = !ui.tips; localStorage.setItem(LS + ":tips", ui.tips ? "on" : "off"); renderTop(); renderPage(); } }),
      DS.iconBtn("help", t("Take the tour"), () => tour.start(), { fk: "help" }), DS.langButton(setLang), DS.winControls(),
    ]);
  }

  /* ---------- navigation ---------- */
  function navItem([id, n, ic], extra) {
    const b = h("button", { type: "button", class: "b-nav-item", "aria-current": ui.page === id ? "page" : null, "data-test": "nav-" + id, "data-fk": "nav-" + id, "data-tip": ui.navCollapsed ? t(n) : null, "aria-label": ui.navCollapsed ? t(n) : null },
      DS.icon(ic, 20), h("span", { class: "b-nav-label" }, t(n)), extra || null);
    b.addEventListener("click", () => go(id));
    b.addEventListener("keydown", (e) => {
      const all = [...navEl.querySelectorAll(".b-nav-item")], i = all.indexOf(b);
      const j = e.key === "ArrowDown" ? i + 1 : e.key === "ArrowUp" ? i - 1 : e.key === "Home" ? 0 : e.key === "End" ? all.length - 1 : -2;
      if (j === -2) return; e.preventDefault(); all[(j + all.length) % all.length].focus();
    });
    return b;
  }
  function renderNav() {
    const st = store.state;
    navEl.classList.toggle("is-min", ui.navCollapsed);
    root.classList.toggle("nav-min", ui.navCollapsed);
    DS.renderInto(navEl, () => [
      h("div", { class: "b-nav-list" }, PAGES.map((p) => navItem(p, p[0] === "widgets" ? h("span", { class: "b-nav-count" }, st.widgets.length) : p[0] === "groups" ? h("span", { class: "b-nav-count" }, st.groups.length) : null))),
      h("div", { class: "b-nav-foot" }, navItem(["settings", "Settings", "settings"])),
    ]);
  }
  /** "Add widget" from anywhere: the Gallery, with its search and category filter cleared. */
  function openGallery() { ui.wtab = "gallery"; ui.wq = ""; ui.wcat = "all"; go("widgets"); }
  /** Opens a group from another page: clears a search that would hide it. */
  function openGroup(id) { ui.gsel = id; if (ui.gq && !groupMatches(store.state, store.state.groups.find((g) => g.id === id), ui.gq)) ui.gq = ""; go("groups"); }
  const groupMatches = (st, x, q) => { q = DS.fold(q || ""); return !q || !x || DS.fold(t(x.name)).includes(q) || x.items.some((id) => DS.fold(st.apps[id].name).includes(q)); };
  /** Settings search results that live on a feature page. */
  DS.go = (page, id) => {
    if (id === "widgets:gallery") return openGallery();
    if (id === "look:groups") ui.lookTab = "groups"; else if (id === "look:themes") ui.lookTab = "themes";
    if (id === "island:behavior") ui.islTab = "behavior";
    go(page);
    requestAnimationFrame(() => { const el = id === "island:shape" ? main.querySelector(".b-isl-mode") : id === "island:behavior" ? main.querySelector(".b-isl-settings") : main.querySelector(".b-page > :nth-child(2)");
      if (el) { el.scrollIntoView({ block: "start" }); el.classList.add("is-flash"); setTimeout(() => el.classList.remove("is-flash"), 1600); (el.querySelector("button, input, select") || el).focus({ preventScroll: true }); } });
  };
  let lastNav = "";
  function go(page) {
    if (ui.page !== page) ui.scroll[ui.page] = main.scrollTop;
    ui.page = page;
    renderNav(); renderPage();
    requestAnimationFrame(() => { main.scrollTop = ui.scroll[page] || 0; });
    if (lastNav !== page) { lastNav = page; DS.reportNav && DS.reportNav(page); }
    main.querySelector("h1")?.focus({ preventScroll: true });
  }

  /* ---------- page frame ---------- */
  const pageHead = (title, desc, actions) => h("div", { class: "b-head" }, h("div", { class: "b-head-txt" }, h("h1", { class: "t-page", tabindex: "-1" }, title), desc ? h("p", { class: "t-desc" }, desc) : null), actions ? h("div", { class: "b-head-actions" }, actions) : null);
  const card = (...kids) => h("div", { class: "b-card" }, ...kids);
  const pages = {};

  /* Desktop */
  pages.desktop = () => {
    const st = store.state;
    const quick = [
      ["add-widget", "Add widget", "widget", openGallery], ["new-group", "New group", "folder-plus", newGroup],
      ["island", "Notch & Island", "island", () => go("island")], ["look", "Change look", "palette", () => go("appearance")], ["wall", "Wallpaper", "image", () => go("wallpapers")], ["arrange", "Layout preset", "layout-grid", (e) => arrangeMenu(e.currentTarget)],
    ];
    return [
      pageHead(t("Desktop"), t("This is your desktop. Click anything to select it, drag apps between groups, drag a group by its title bar."),
        [DS.iconBtn("zoom-out", t("Zoom out"), () => { ui.zoom = Math.max(0.5, ui.zoom / 1.25); renderPage(); }), h("span", { class: "t-meta b-zoom", "aria-live": "polite" }, Math.round(ui.zoom * 100) + "%"), DS.iconBtn("zoom-in", t("Zoom in"), () => { ui.zoom = Math.min(3, ui.zoom * 1.25); renderPage(); }), DS.btn(t("Fit"), { kind: "subtle", icon: "fit", onclick: () => { ui.zoom = 1; renderPage(); } })]),
      h("div", { class: "b-quick", role: "toolbar", "aria-label": t("Quick actions") }, quick.map(([id, n, ic, fn]) => h("button", { type: "button", class: "b-quick-btn", "data-test": "quick-" + id, onclick: fn }, DS.icon(ic, 18), h("span", null, t(n))))),
      h("div", { class: "b-editor-wrap" }, edHost, selBar),
      ui.tips ? edStatus : null,
    ];
  };
  function arrangeMenu(btn) {
    const r = btn.getBoundingClientRect(), st = store.state;
    DS.menu([{ title: t("Put every group back in rows") }, ...[["board", "Board"], ["left", "Left"], ["right", "Right"], ["spread", "Spread"], ["center", "Center"], ["edges", "Edges"]].map(([id, n]) => ({ label: t(n), icon: st.layout.preset === id ? "check" : "layout-grid", onclick: () => store.commit("layout.preset", t("Layout: {x}", { x: t(n) }), (s) => DS.arrange(s, id)) })),
      "-", { label: t("Spacing and more…"), icon: "sliders", onclick: () => { ui.lookTab = "layout"; go("appearance"); } }], r.left, r.bottom + 4, { restore: btn });
  }
  function renderSelBar() {
    const st = store.state, s = ui.sel;
    let kids;
    if (s.type === "icons" && st.apps[s.ids[0]]) {
      const g = DS.groupOf(st, s.ids[0]), one = s.ids.length === 1 ? st.apps[s.ids[0]] : null;
      const mv = h("select", { class: "select", "aria-label": t("Move to group"), "data-test": "selbar-moveto" }, h("option", { value: "" }, t("Move to…")), st.groups.filter((x) => x.id !== g?.id).map((o) => h("option", { value: o.id }, t(o.name))));
      mv.addEventListener("change", () => { if (mv.value) { const to = mv.value; A.moveApps(s.ids, to); ui.sel = { type: "icons", ids: s.ids, group: to }; ed.render(); renderSelBar(); } });
      kids = [one ? DS.appIcon(one.icon, 26) : DS.icon("layers", 20), h("span", { class: "b-sel-name" }, one ? one.name : t("{n} apps selected", { n: s.ids.length })), h("span", { class: "t-desc" }, t("in {g}", { g: g ? t(g.name) : "—" })), h("span", { class: "grow" }), mv,
        DS.btn(t("Open group page"), { kind: "subtle", onclick: () => openGroup(g.id) })];
    } else if (s.type === "group" && DS.findGroup(st, s.id)) {
      const g = DS.findGroup(st, s.id);
      kids = [h("span", { class: "dot", style: { background: g.color } }), h("span", { class: "b-sel-name" }, t(g.name)), h("span", { class: "t-desc" }, t("{n} apps", { n: g.items.length }) + (g.style ? " · " + t("own look") : "")), h("span", { class: "grow" }),
        DS.btn(t("Rename"), { kind: "subtle", icon: "pencil", onclick: async () => { const n = await DS.prompt({ title: t("Rename group"), label: t("Group name"), value: t(g.name) }); if (n) A.renameGroup(g.id, n); } }),
        DS.btn(t("Edit group"), { kind: "primary", icon: "sliders", onclick: () => openGroup(g.id) })];
    } else if (s.type === "widget" && DS.findWidget(st, s.id)) {
      const w = DS.findWidget(st, s.id), type = DS.widgetType(w.kind);
      kids = [DS.icon(DS.WIDGET_ICON[w.kind], 20), h("span", { class: "b-sel-name" }, t(type.name)), h("span", { class: "t-desc" }, t("Widget") + " · " + w.size.toUpperCase()), h("span", { class: "grow" }),
        DS.btn(t("Remove"), { kind: "subtle", icon: "trash", onclick: () => { A.removeWidget(w.id); ed.select({ type: "none" }); } }),
        DS.btn(t("Widget settings"), { kind: "primary", icon: "sliders", onclick: () => { ui.wtab = "active"; ui.wsel = w.id; go("widgets"); } })];
    } else if (s.type === "island") {
      kids = [DS.icon("island", 20), h("span", { class: "b-sel-name" }, t("Notch & Island")), h("span", { class: "t-desc" }, t({ off: "Off", notch: "Notch", island: "Island" }[st.island.mode])), h("span", { class: "grow" }),
        DS.btn(t("Edit Notch & Island"), { kind: "primary", icon: "sliders", onclick: () => go("island") })];
    } else {
      kids = [DS.icon("pointer", 18), h("span", { class: "t-desc" }, t("Nothing selected. Click a group, an app, a widget or the notch to see what you can do with it."))];
    }
    DS.renderInto(selBar, () => kids);
  }

  /* Groups */
  pages.groups = () => {
    const st = store.state;
    const q = ui.gq.trim();
    const shown = st.groups.filter((x) => groupMatches(st, x, q));
    // The selection follows the search: keep it while it still matches, else pick the first match; none = no detail.
    if (!shown.some((x) => x.id === ui.gsel)) ui.gsel = shown[0]?.id ?? (q ? null : st.groups[0]?.id);
    const g = DS.findGroup(st, ui.gsel);
    const search = h("div", { class: "search" }, DS.icon("search", 16), h("input", { class: "input", type: "search", placeholder: t("Search groups and apps"), value: ui.gq, "aria-label": t("Search groups and apps"), "data-fk": "gq", "data-test": "groups-search" }));
    search.querySelector("input").addEventListener("input", (e) => { ui.gq = e.target.value; renderPage(); });
    search.querySelector("input").addEventListener("keydown", (e) => { if (e.key === "Escape" && ui.gq) { e.preventDefault(); e.stopPropagation(); ui.gq = ""; renderPage(); } });
    const list = h("div", { class: "b-glist", role: "listbox", "aria-label": t("Groups") }, shown.map((x) => {
      const row = h("button", { type: "button", role: "option", class: "b-gitem", "aria-selected": String(x.id === ui.gsel), "data-test": "glist-" + x.id, "data-fk": "glist-" + x.id, "data-group": x.id },
        h("span", { class: "b-gitem-ico", style: { background: DS.rgba(x.color, 0.22), color: x.color } }, DS.icon(x.icon, 16)),
        h("span", { class: "b-gitem-txt" }, h("span", { class: "b-gitem-name" }, t(x.name)), h("span", { class: "b-gitem-prev" }, x.items.slice(0, 5).map((id) => DS.appIcon(st.apps[id].icon, 16)), x.items.length > 5 ? h("span", { class: "t-meta" }, "+" + (x.items.length - 5)) : null)),
        h("span", { class: "b-gitem-meta" }, x.style ? h("span", { class: "badge", "data-tip": t("This group has its own look") }, DS.icon("palette", 12)) : null, h("span", { class: "badge" + (x.auto && x.rules.length ? " accent" : "") }, x.auto && x.rules.length ? t("Auto") : t("Manual")), h("span", { class: "t-meta" }, x.items.length)));
      row.addEventListener("click", () => { ui.gsel = x.id; renderPage(); });
      // list drag and drop target
      row.addEventListener("dragover", (e) => { if (dragIds) { e.preventDefault(); row.classList.add("is-drop-ok"); } });
      row.addEventListener("dragleave", () => row.classList.remove("is-drop-ok"));
      row.addEventListener("drop", (e) => { e.preventDefault(); row.classList.remove("is-drop-ok"); if (dragIds && x.id !== ui.gsel) { const ids = dragIds; dragIds = null; A.moveApps(ids, x.id); } });
      return row;
    }));
    // app search across groups
    const hits = q ? Object.values(st.apps).filter((a) => DS.fold(a.name).includes(DS.fold(q))) : [];
    const hitBox = hits.length ? card(h("h3", { class: "t-section" }, t("Apps matching “{q}”", { q: ui.gq })), h("div", { class: "list" }, hits.map((a) => {
      const gg = DS.groupOf(st, a.id);
      const mv = h("select", { class: "select sm-select", "aria-label": t("Move {a} to", { a: a.name }), "data-test": "hit-moveto-" + a.id }, h("option", { value: "" }, t("Move to…")), st.groups.filter((o) => o.id !== gg?.id).map((o) => h("option", { value: o.id }, t(o.name))));
      mv.addEventListener("change", () => mv.value && A.moveApps([a.id], mv.value));
      return h("div", { class: "list-row" }, DS.appIcon(a.icon, 28), h("span", { class: "name" }, a.name), h("span", { class: "t-meta" }, gg ? t(gg.name) : ""), mv);
    }))) : null;

    let detail = q && !shown.length && !hits.length
      ? h("div", { class: "empty" }, DS.icon("search", 28), h("span", null, t("No group or app matches “{q}”.", { q })), DS.btn(t("Clear search"), { kind: "subtle", onclick: () => { ui.gq = ""; renderPage(); } }))
      : h("div", { class: "empty" }, t("No group selected."));
    if (g) {
      const items = F.groupItems(g);
      items.querySelectorAll(".list-row[data-app]").forEach((r) => {
        r.draggable = true;
        r.classList.add("is-draggable");
        r.addEventListener("dragstart", (e) => { const id = r.getAttribute("data-app"); const pick = ui.listPick?.[g.id] || []; dragIds = pick.includes(id) ? pick : [id]; e.dataTransfer.setData("text/plain", dragIds.join(",")); e.dataTransfer.effectAllowed = "move"; document.body.classList.add("is-list-dragging"); });
        r.addEventListener("dragend", () => { dragIds = null; document.body.classList.remove("is-list-dragging"); });
        r.prepend(h("span", { class: "row-grip", "aria-hidden": "true" }, DS.icon("grip", 14)));
      });
      detail = h("div", { class: "b-gdetail" },
        h("div", { class: "b-gdetail-head" }, h("span", { class: "b-gitem-ico lg", style: { background: DS.rgba(g.color, 0.22), color: g.color } }, DS.icon(g.icon, 20)), h("h2", { class: "t-panel grow" }, t(g.name)),
          DS.btn(t("Show on desktop"), { kind: "subtle", icon: "monitor", onclick: () => { ui.sel = { type: "group", id: g.id }; go("desktop"); ed.render(); renderSelBar(); } })),
        h("div", { class: "b-mode " + (g.auto && g.rules.length ? "auto" : "manual") }, DS.icon(g.auto && g.rules.length ? "wand" : "hand", 18),
          h("span", null, g.auto && g.rules.length ? t("Automatic: new apps that match this group’s rules come here. Apps you place by hand stay where you put them.") : t("Manual: apps only come here when you move them."))),
        h("p", { class: "t-desc" }, t("Tip: drag a row onto a group on the left to move it.")),
        items, h("div", { "data-sec": "look" }, F.groupLook(g)), F.groupRules(g), F.groupLayout(g), F.groupGeneral(g), F.groupDanger(g));
    }
    return [pageHead(t("Groups"), t("Each group is a panel on your desktop. Search, rename, choose apps and how they are sorted."), [DS.btn(t("New group"), { kind: "primary", icon: "folder-plus", onclick: newGroup })]),
      h("div", { class: "b-groups" }, h("div", { class: "b-groups-side" }, search, list), h("div", { class: "b-groups-main" }, hitBox, detail))];
  };
  let dragIds = null;

  /* Widgets */
  pages.widgets = () => {
    const st = store.state;
    const tabs = DS.seg([["gallery", t("Gallery")], ["active", t("On your desktop") + ` (${st.widgets.length})`]], ui.wtab, (v) => { ui.wtab = v; renderPage(); }, t("Widgets view"), { fk: "wtab" });
    let body;
    if (ui.wtab === "gallery") body = F.widgetGallery();
    else {
      if (!DS.findWidget(st, ui.wsel)) ui.wsel = st.widgets[0]?.id || null;
      const w = DS.findWidget(st, ui.wsel);
      body = st.widgets.length ? h("div", { class: "b-wactive" },
        h("div", { class: "b-wlist", role: "listbox", "aria-label": t("Widgets on your desktop") }, st.widgets.map((x) => {
          const b = h("button", { type: "button", role: "option", class: "b-gitem", "aria-selected": String(x.id === ui.wsel), "data-test": "wlist-" + x.kind, "data-fk": "wlist-" + x.id }, h("span", { class: "b-gitem-ico" }, DS.icon(DS.WIDGET_ICON[x.kind], 16)), h("span", { class: "b-gitem-txt" }, h("span", { class: "b-gitem-name" }, t(DS.widgetType(x.kind).name)), h("span", { class: "t-meta" }, { s: t("Small"), m: t("Medium"), l: t("Large") }[x.size])));
          b.addEventListener("click", () => { ui.wsel = x.id; renderPage(); });
          return b;
        })),
        w ? h("div", { class: "b-wdetail" }, h("div", { class: "b-wdetail-prev" }, F.widgetPreview(w.kind, w.size, 0.8)), h("div", { class: "b-wsettings" }, ...F.widgetSettings(w).map((el) => el))) : null)
        : h("div", { class: "empty" }, DS.icon("widget", 28), h("span", null, t("No widgets on your desktop yet.")), DS.btn(t("Open the gallery"), { kind: "primary", onclick: () => { ui.wtab = "gallery"; renderPage(); } }));
      // live preview of the real widget (with its settings)
      if (w) { const prev = body.querySelector(".b-wdetail-prev"); const box = prev.querySelector(".wg-prev-box"); box.replaceChildren(DS.widgetFace(w, 0.8, { update: (p, l) => A.updateWidget(w.id, p, l) })); box.style.pointerEvents = "auto"; }
    }
    return [pageHead(t("Widgets"), t("Add widgets to your desktop, then change or remove them here. Drag them on the Desktop page to move them."), tabs), body];
  };

  /* Notch & Island */
  pages.island = () => [
    pageHead(t("Notch & Island"), t("A bar at the top of your screen for the time, music, and alerts like the microphone or Caps Lock.")),
    h("div", { class: "b-isl" },
      h("div", { class: "b-isl-prev" }, F.islandPreview({ large: true }), h("div", { class: "b-isl-live" }, h("h3", { class: "t-section" }, t("Simulate a live activity")), F.liveStates())),
      h("div", { class: "b-isl-mode" }, h("h3", { class: "t-section" }, t("Shape")), DS.islandModePicker(store.state.island.mode, (m) => A.setIsland({ mode: m }))),
      h("div", { class: "b-isl-settings" },
        h("div", { class: "b-vtabs", role: "tablist", "aria-label": t("Notch & Island sections"), "aria-orientation": "vertical" }, F.ISLAND_TABS.filter(([id]) => id !== "style").map(([id, n, ic]) => h("button", { type: "button", role: "tab", class: "b-vtab", "aria-selected": String(ui.islTab === id || (ui.islTab === "style" && id === "appearance")), "data-test": "itab-" + id, "data-fk": "itab-" + id, onclick: () => { ui.islTab = id; renderPage(); } }, DS.icon(ic, 16), t(n)))),
        h("div", { class: "b-vtab-body" }, F.islandSection(ui.islTab === "style" ? "appearance" : ui.islTab)))),
  ];

  /* Wallpapers */
  pages.wallpapers = () => [pageHead(t("Wallpapers"), t("Pictures and moving wallpapers. In this prototype Windows is never changed.")), ...F.wallpapers()];

  /* Appearance */
  pages.appearance = () => {
    const st = store.state;
    const tabs = DS.seg([["themes", t("Themes")], ["groups", t("Per-group looks")], ["fine", t("Fine-tune")], ["layout", t("Layout and spacing")]], ui.lookTab, (v) => { ui.lookTab = v; renderPage(); }, t("Appearance sections"), { fk: "looktab" });
    let body;
    if (ui.lookTab === "themes") body = [F.lookPresets()];
    else if (ui.lookTab === "groups") body = [h("section", { class: "section" }, h("h3", { class: "t-section" }, t("Look of each group")), h("p", { class: "t-desc" }, t("Every group follows the look for all groups, unless you give it its own look here.")),
      h("div", { class: "list b-perg" }, st.groups.map((g, i) => {
        const css = DS.panelCss(DS.effectiveLook(st, g, i));
        const sel = DS.select([["", t("Same as all groups")], ...DS.LOOKS.map((L) => [L.id, t("Own: {x}", { x: t(L.name) })])], g.style?.preset || "", (v) => A.setGroupStyle(g.id, v ? { preset: v } : null, v ? t("{g}: own look {x}", { g: t(g.name), x: t(DS.lookById(v).name) }) : t("{g} follows the look for all groups again", { g: t(g.name) })), t("Look of {g}", { g: t(g.name) }), "perg-" + g.id);
        sel.setAttribute("data-test", "perg-" + g.id);
        return h("div", { class: "list-row" }, h("span", { class: "b-swatch", style: { background: css.background, borderRadius: "6px", border: css.border } }), h("span", { class: "name" }, t(g.name)), g.style ? h("span", { class: "badge accent" }, t("Own look")) : h("span", { class: "badge" }, t("All groups")), sel);
      })))];
    else if (ui.lookTab === "fine") body = [F.lookFine(), F.typography()];
    else body = [F.layoutPresets(), F.spacing()];
    return [pageHead(t("Appearance"), t("The look of your groups and widgets. “For all groups” changes every group; a group with its own look keeps it."), tabs),
      h("div", { class: "b-look" }, h("div", { class: "b-look-main" }, ...body), h("aside", { class: "b-look-prev", "aria-label": t("Live preview") }, h("h3", { class: "t-section" }, t("Live preview")), miniHost))];
  };
  const miniHost = h("div", { class: "b-mini" });
  const miniUi = { sel: { type: "none" }, live: "idle", zoom: 1 };
  DS.DesktopEditor(miniHost, { store, actions: A, ui: miniUi, pad: 0, mini: true, tips: () => false });

  /* Profiles + Settings */
  pages.profiles = () => [pageHead(t("Profiles"), t("Saved set-ups you can switch between, like Gaming and Work.")), ...F.profiles()];
  pages.settings = () => [pageHead(t("Settings")), h("div", { class: "b-settings" }, DS.settingsView(F, ui, renderPage))];

  function renderPage() {
    const st = store.state;
    if (ui.sel.type === "group" && !DS.findGroup(st, ui.sel.id)) ui.sel = { type: "none" };
    if (ui.sel.type === "widget" && !DS.findWidget(st, ui.sel.id)) ui.sel = { type: "none" };
    main.className = "b-main page-" + ui.page;
    DS.renderInto(main, () => h("div", { class: "b-page" }, ...[].concat((pages[ui.page] || pages.desktop)())));
    if (ui.page === "desktop") { renderSelBar(); ed.render(); }
  }
  async function newGroup() {
    const name = await DS.prompt({ title: t("New group"), body: t("It appears on your desktop. Then add apps to it."), label: t("Group name"), confirm: t("Create group"), icon: "folder-plus" });
    if (name) { const id = A.newGroup({ name }); ui.gsel = id; if (ui.page !== "desktop") go("groups"); else { ui.sel = { type: "group", id }; ed.render(); renderSelBar(); } }
  }

  /* ---------- glue ---------- */
  let saveTm;
  store.on((kind) => {
    if (kind === "preview") return;
    ui.saving = true; clearTimeout(saveTm); saveTm = setTimeout(() => { ui.saving = false; renderTop(); }, 450);
    renderTop(); renderNav(); renderPage();
  });
  function setLang(l) { localStorage.setItem(LS + ":lang", l); DS.setLang(l); renderTop(); renderNav(); renderPage(); ed.render(); }
  DS.globalKeys(store, {
    esc: () => { if (ui.page === "desktop" && ui.sel.type !== "none") { ed.select({ type: "none" }); renderSelBar(); } },
    del: (e) => {
      if (ui.page !== "desktop" || !(e.target.closest(".dc-stage") || e.target === document.body)) return;
      if (ui.sel.type === "widget") { A.removeWidget(ui.sel.id); ed.select({ type: "none" }); }
      else if (ui.sel.type === "group") A.deleteGroup(ui.sel.id);
      else if (ui.sel.type === "icons") { A.removeFromGroup(ui.sel.ids); ed.select({ type: "none" }); }
    },
  });
  const tour = DS.createTour({
    key: LS, onQuickSetup: () => go("appearance"),
    steps: [
      { sel: "[data-test='nav-groups']", title: "Move an app", body: "On Groups, pick a group and use “Move to” next to an app. On Desktop you can also drag it." },
      { sel: "[data-test='nav-groups']", title: "Create a group", body: "Groups › New group makes an empty group. Then move apps into it." },
      { sel: "[data-test='nav-widgets']", title: "Add a widget", body: "Widgets has a gallery with previews. Click Add on the one you want." },
      { sel: "[data-test='nav-island']", title: "Customise the Island", body: "Choose Notch (on the top edge) or Island (floating), and what it shows." },
    ],
  });
  DS.bridge({ proto: "B", store, getNav: () => ui.page, onConfig: (m) => {
    if (m.tips != null) { ui.tips = !!m.tips; localStorage.setItem(LS + ":tips", ui.tips ? "on" : "off"); }
    if (m.lang) setLang(m.lang);
    if (m.reset) { ui.sel = { type: "none" }; ui.gsel = "games"; ui.gq = ""; ui.wtab = "gallery"; ui.wsel = null; ui.lookTab = "themes"; ui.islTab = "style"; ui.live = "idle"; ui.zoom = 1; ui.scroll = {}; ui.page = "desktop"; }
    renderTop(); renderNav(); go(ui.page);
  } });

  renderTop(); renderNav(); go("desktop");
  if (window.parent === window && new URLSearchParams(location.search).get("onboarding") !== "off") setTimeout(() => tour.welcome(), 400);
  window.DS_APP = { store, ui, ed, A, go };
})();
