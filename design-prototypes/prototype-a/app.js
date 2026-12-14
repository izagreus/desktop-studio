/* Prototype A: canvas first. The desktop is the main surface; a contextual inspector on the right changes
   with the selection. A labelled toolbar above the canvas holds the five main entry points. */
(function () {
  const h = DS.h, t = DS.t;
  const LS = "ds-proto-a";
  DS.setLang(localStorage.getItem(LS + ":lang") || "en");
  const store = DS.createStore({ key: LS, initial: DS.initialState });
  const A = DS.createActions(store);
  const ui = { sel: { type: "none" }, live: "idle", zoom: 1, view: null, overlay: null, tips: localStorage.getItem(LS + ":tips") !== "off", scroll: {}, saving: false, islTab: "style", hintSeen: false };
  const ctx = {
    ui,
    rerender: () => renderInspector(),
    onWidgetAdded: (id) => { ui.view = null; ui.sel = { type: "widget", id }; ed.render(); renderAll(); },
    onRemoved: () => { ui.sel = { type: "none" }; renderAll(); },
    onLive: () => { ed.render(); renderInspector(); renderOverlay(); },
    setLang: (l) => setLang(l),
  };
  const F = DS.createForms(store, A, ctx);

  /* ---------- skeleton ---------- */
  const root = document.getElementById("app");
  const top = h("header", { class: "a-top" });
  const toolbar = h("div", { class: "a-toolbar", role: "toolbar", "aria-label": t("Main actions") });
  const canvasHost = h("div", { class: "a-canvas", "data-test": "canvas" });
  const foot = h("div", { class: "a-foot" });
  const footStatus = h("div", { class: "a-foot-status" });
  const inspector = h("aside", { class: "a-insp", "aria-label": t("Inspector") });
  const overlayHost = h("div", { class: "a-overlay-host" });
  const exitPreview = h("button", { type: "button", class: "btn a-exit-preview", onclick: () => setPreview(false) }, DS.icon("x", 16), h("span", null, t("Exit preview")), h("span", { class: "kbd" }, "Esc"));
  foot.append(footStatus);
  root.append(top, h("main", { class: "a-main" }, h("section", { class: "a-canvas-col", "aria-label": t("Desktop") }, toolbar, h("div", { class: "a-canvas-wrap" }, canvasHost), foot), inspector), overlayHost, exitPreview);

  const ed = DS.DesktopEditor(canvasHost, {
    store, actions: A, ui, statusHost: footStatus, tips: () => ui.tips,
    afterRender: () => { const z = toolbar.querySelector(".a-zoom-val"); if (z && ed) z.textContent = Math.round(ed.k * 100) + "%"; },
    onSelect: () => { ui.view = null; hideHint(); renderInspector(); renderToolbar(); nav(); },
    onEditIsland: () => selectIsland(), onWallpaper: () => openView("wallpaper"),
    onOwnLook: (id) => { ui.sel = { type: "group", id }; renderInspector(); setTimeout(() => jump("look"), 30); },
    onInvalidDrop: () => { DS.toast(t("Not moved. Drop the app on a group."), { kind: "info" }); DS.reportInvalid && DS.reportInvalid("drop"); },
  });

  /* ---------- canvas hint (first time) ---------- */
  const hint = h("div", { class: "tip-chip a-hint", role: "note" }, DS.icon("pointer", 16), h("span", null, t("This is your desktop. Click anything to edit it, or drag apps between groups.")), DS.iconBtn("x", t("Hide tip"), () => hideHint(true), { cls: "sm" }));
  canvasHost.append(hint);
  function hideHint(forever) { hint.hidden = true; ui.hintSeen = true; if (forever) localStorage.setItem(LS + ":hint", "off"); }
  canvasHost.addEventListener("pointerdown", (e) => { if (e.target.closest(".dc-stage")) hideHint(); }, true);
  const syncHint = () => { hint.hidden = !ui.tips || ui.hintSeen || localStorage.getItem(LS + ":hint") === "off"; };

  /* ---------- top bar ---------- */
  function renderTop() {
    DS.renderInto(top, () => [
      DS.brand(), h("span", { class: "a-sep" }), DS.profileButton(store, A, () => openOverlay("profiles")),
      h("span", { class: "a-sep" }), DS.undoRedo(store), DS.saveStatus(ui),
      h("span", { class: "grow" }),
      DS.btn(ui.tips ? t("Tips on") : t("Tips off"), { kind: "subtle", icon: "info", tip: t("Hints under the desktop"), fk: "tips", onclick: () => { ui.tips = !ui.tips; localStorage.setItem(LS + ":tips", ui.tips ? "on" : "off"); syncHint(); renderTop(); footStatus.textContent = ""; } }),
      DS.iconBtn("help", t("Take the tour"), () => tour.start(), { fk: "help" }),
      DS.langButton(setLang),
      DS.iconBtn("settings", t("Settings"), () => openOverlay("settings"), { fk: "settings", pressed: ui.overlay === "settings" }),
      DS.winControls(),
    ]);
  }

  /* ---------- toolbar ---------- */
  function tool(id, icon, label, onclick, pressed) {
    return h("button", { type: "button", class: "a-tool", "aria-pressed": String(!!pressed), "data-test": "tool-" + id, "data-fk": "tool-" + id, onclick }, DS.icon(icon, 18), h("span", null, label));
  }
  function renderToolbar() {
    const pct = Math.round(ed.k * 100);
    DS.renderInto(toolbar, () => [
      tool("add-widget", "widget", t("Add Widget"), () => openView("add-widget"), ui.view === "add-widget"),
      tool("new-group", "folder-plus", t("New Group"), newGroup),
      tool("island", "island", t("Notch & Island"), selectIsland, ui.sel.type === "island"),
      tool("wallpaper", "image", t("Wallpaper"), () => openView("wallpaper"), ui.view === "wallpaper"),
      tool("appearance", "palette", t("Appearance"), () => openView("appearance"), ui.view === "appearance"),
      h("span", { class: "grow" }),
      h("div", { class: "a-zoom", role: "group", "aria-label": t("Zoom") },
        DS.iconBtn("zoom-out", t("Zoom out") + " (Ctrl+-)", () => zoom(ui.zoom / 1.2), { fk: "zout", disabled: ui.zoom <= 0.6 }),
        h("button", { type: "button", class: "a-zoom-val", "data-tip": t("Real size is 100%. Click to fit."), "aria-label": t("Zoom {n}%, click to fit", { n: pct }), onclick: () => zoom(1) }, pct + "%"),
        DS.iconBtn("zoom-in", t("Zoom in") + " (Ctrl+=)", () => zoom(ui.zoom * 1.2), { fk: "zin", disabled: ui.zoom >= 3 }),
        DS.iconBtn("fit", t("Fit to window") + " (Ctrl+0)", () => zoom(1), { fk: "zfit" }),
        DS.iconBtn("maximize", t("Full-screen preview"), () => setPreview(true), { fk: "zfull" })),
    ]);
  }
  function zoom(z) { ui.zoom = Math.max(0.6, Math.min(3, z)); ed.render(); renderToolbar(); ed.scrollToSel(); }
  function setPreview(on) { root.classList.toggle("is-preview", on); exitPreview.hidden = !on; ui.zoom = 1; setTimeout(() => { ed.render(); renderToolbar(); }, 30); nav(on ? "preview" : null); }
  exitPreview.hidden = true;

  /* ---------- inspector ---------- */
  const ctxKey = () => ui.view ? "v:" + ui.view : ui.sel.type === "none" ? "overview" : ui.sel.type + ":" + (ui.sel.id || (ui.sel.ids || []).join(","));
  function crumbs(parts) {
    return h("nav", { class: "a-crumbs", "aria-label": t("Breadcrumb") }, parts.map((p, i) => [i ? h("span", { class: "a-crumb-sep", "aria-hidden": "true" }, "›") : null,
      i < parts.length - 1 ? h("button", { type: "button", class: "link-btn", onclick: p.go }, p.label) : h("span", { "aria-current": "page" }, p.label)]));
  }
  function head(icon, title, sub, extra) {
    const back = ui.view || ui.sel.type !== "none";
    return h("div", { class: "a-insp-head" },
      h("div", { class: "a-insp-crumbrow" }, back ? DS.btn(t("Overview"), { kind: "subtle sm", icon: DS.lang === "ar" ? "arrow-right" : "arrow-left", fk: "back", onclick: backToOverview }) : null, crumbs([{ label: t("Desktop"), go: backToOverview }, ...(back ? [{ label: sub }] : [])])),
      h("div", { class: "a-insp-title" }, h("span", { class: "a-insp-ico" }, icon), h("h2", { class: "t-panel" }, title), extra || null));
  }
  function jumpChips(list) {
    return h("div", { class: "a-jumps", role: "navigation", "aria-label": t("Sections") }, list.map(([id, n]) => h("button", { type: "button", class: "chip", onclick: () => jump(id) }, t(n))));
  }
  function jump(id) { const el = inspector.querySelector(`[data-sec="${id}"]`); if (el) { el.scrollIntoView({ block: "start", behavior: "smooth" }); el.querySelector("button, input, select")?.focus({ preventScroll: true }); } }
  const tagSec = (id, el) => { el.setAttribute("data-sec", id); return el; };

  function renderInspector() {
    const st = store.state;
    const key = ctxKey();
    let header, body = [];
    if (ui.view === "add-widget") {
      header = head(DS.icon("widget", 18), t("Add a widget"), t("Add widget"));
      body = [h("p", { class: "t-desc" }, t("Click Add. The widget appears on the desktop, where you can drag and resize it.")), F.widgetGallery({ compact: true })];
    } else if (ui.view === "wallpaper") {
      header = head(DS.icon("image", 18), t("Wallpaper"), t("Wallpaper"));
      body = F.wallpapers({ compact: true });
    } else if (ui.view === "appearance") {
      header = head(DS.icon("palette", 18), t("Appearance"), t("Appearance"));
      body = [F.lookPresets({ compact: true }), F.lookFine(), F.typography()];
    } else if (ui.sel.type === "group" && DS.findGroup(st, ui.sel.id)) {
      const g = DS.findGroup(st, ui.sel.id);
      header = head(DS.icon(g.icon || "folder", 18), t(g.name), t("Group: {g}", { g: t(g.name) }), h("span", { class: "badge" }, t("Group")));
      body = [jumpChips([["general", "General"], ["apps", "Apps"], ["layout", "Layout"], ["look", "Look"], ["rules", "Rules"], ["advanced", "Advanced"]]),
        tagSec("general", F.groupGeneral(g)), tagSec("apps", F.groupItems(g)), tagSec("layout", F.groupLayout(g)), tagSec("look", F.groupLook(g)), tagSec("rules", F.groupRules(g)), tagSec("advanced", F.groupDanger(g))];
    } else if (ui.sel.type === "icons" && ui.sel.ids.every((id) => st.apps[id])) {
      const ids = ui.sel.ids, g = DS.groupOf(st, ids[0]);
      const one = ids.length === 1 ? st.apps[ids[0]] : null;
      header = head(one ? DS.appIcon(one.icon, 22) : DS.icon("layers", 18), one ? one.name : t("{n} apps selected", { n: ids.length }), one ? one.name : t("{n} apps", { n: ids.length }), h("span", { class: "badge" }, t("App")));
      const others = st.groups.filter((x) => x.id !== g?.id);
      const mv = h("select", { class: "select", "aria-label": t("Move to group"), "data-test": "insp-moveto", "data-fk": "insp-moveto" }, h("option", { value: "" }, t("Choose a group…")), others.map((o) => h("option", { value: o.id }, t(o.name))));
      mv.addEventListener("change", () => { if (mv.value) { const to = mv.value; A.moveApps(ids, to); ui.sel = { type: "icons", ids, group: to }; renderAll(); } });
      const pinned = g && ids.every((id) => (g.pinned || []).includes(id));
      body = [
        h("section", { class: "section" }, h("h3", { class: "t-section" }, t("Group")), h("div", { class: "row" }, h("span", { class: "dot", style: { background: g?.color } }), h("span", { class: "grow" }, g ? t(g.name) : "—"), g ? DS.btn(t("Edit group"), { kind: "subtle sm", onclick: () => ed.select({ type: "group", id: g.id }) }) : null)),
        h("section", { class: "section" }, h("h3", { class: "t-section" }, t("Move to another group")), h("p", { class: "t-desc" }, t("Or drag it on the desktop onto another group.")), mv,
          DS.btn(t("Move into a new group…"), { icon: "folder-plus", onclick: async () => { const n = await DS.prompt({ title: t("New group"), label: t("Group name"), confirm: t("Create group"), icon: "folder-plus" }); if (n) { const id = A.newGroup({ name: n, apps: ids }); ed.select({ type: "group", id }); } } })),
        h("section", { class: "section" }, h("h3", { class: "t-section" }, t("Placement")), h("div", { class: "callout" }, DS.icon("pin", 16), h("span", null, pinned ? t("Placed by you. Auto-sort rules will not move it.") : t("Placed by auto-sort. If you move it yourself, rules will leave it where you put it.")))),
        h("section", { class: "section" }, one ? DS.btn(t("Open {a}", { a: one.name }), { icon: "external", onclick: () => A.openApp(one.id) }) : null, DS.btn(t("Remove from group"), { kind: "danger", icon: "x", disabled: g?.id === "unsorted", onclick: () => { A.removeFromGroup(ids); ed.select({ type: "none" }); } })),
      ];
    } else if (ui.sel.type === "widget" && DS.findWidget(st, ui.sel.id)) {
      const w = DS.findWidget(st, ui.sel.id), type = DS.widgetType(w.kind);
      header = head(DS.icon(DS.WIDGET_ICON[w.kind], 18), t(type.name), t("Widget: {w}", { w: t(type.name) }), h("span", { class: "badge" }, t("Widget")));
      body = F.widgetSettings(w);
    } else if (ui.sel.type === "island") {
      header = head(DS.icon("island", 18), t("Notch & Island"), t("Notch & Island"), DS.btn(t("Large preview"), { kind: "subtle sm", icon: "maximize", onclick: () => openOverlay("island-studio") }));
      body = [F.islandPreview(), h("div", { class: "isl-tabs", role: "tablist", "aria-label": t("Notch & Island sections") }, F.ISLAND_TABS.map(([id, n, ic]) => h("button", { type: "button", role: "tab", class: "chip", "aria-selected": String(ui.islTab === id), "data-fk": "itab-" + id, "data-test": "itab-" + id, onclick: () => { ui.islTab = id; renderInspector(); } }, DS.icon(ic, 14), t(n)))),
        F.islandSection(ui.islTab)];
    } else {
      if (ui.sel.type !== "none") ui.sel = { type: "none" };
      const apps = st.groups.reduce((a, g) => a + g.items.length, 0);
      header = head(DS.icon("monitor", 18), t("Desktop"), t("Desktop"));
      body = [
        h("p", { class: "t-desc" }, t("{g} groups, {a} apps, {w} widgets. Click a group, an app or a widget on the desktop to edit it.", { g: st.groups.length, a: apps, w: st.widgets.length })),
        h("section", { class: "section" }, h("h3", { class: "t-section" }, t("Groups")), h("div", { class: "list" }, st.groups.map((g) => h("button", { type: "button", class: "list-row as-btn", "data-test": "ov-group-" + g.id, onclick: () => ed.select({ type: "group", id: g.id }) }, h("span", { class: "dot", style: { background: g.color } }), h("span", { class: "name" }, t(g.name)), g.style ? h("span", { class: "badge", "data-tip": t("This group has its own look") }, DS.icon("palette", 12), t("Own look")) : null, h("span", { class: "t-meta" }, g.items.length), DS.icon(DS.lang === "ar" ? "chevron-left" : "chevron-right", 16)))),
          DS.btn(t("New group"), { icon: "folder-plus", onclick: newGroup })),
        F.layoutPresets(), F.spacing(),
        h("section", { class: "section" }, h("h3", { class: "t-section" }, t("Appearance")), h("button", { type: "button", class: "list-row as-btn", onclick: () => openView("appearance") }, DS.icon("palette", 18), h("span", { class: "name" }, t("Look for all groups: {x}", { x: t(DS.lookById(st.look.preset)?.name || "Custom") })), DS.icon(DS.lang === "ar" ? "chevron-left" : "chevron-right", 16)),
          h("button", { type: "button", class: "list-row as-btn", onclick: selectIsland }, DS.icon("island", 18), h("span", { class: "name" }, t("Notch & Island: {x}", { x: t({ off: "Off", notch: "Notch", island: "Island" }[st.island.mode]) })), DS.icon(DS.lang === "ar" ? "chevron-left" : "chevron-right", 16)),
          h("button", { type: "button", class: "list-row as-btn", onclick: () => openView("wallpaper") }, DS.icon("image", 18), h("span", { class: "name" }, t("Wallpaper: {x}", { x: t(DS.wallpaper(st.wallpaper.id).name) })), DS.icon(DS.lang === "ar" ? "chevron-left" : "chevron-right", 16))),
      ];
    }
    const scroller = h("div", { class: "a-insp-body", "data-scroll": key }, ...[].concat(body));
    scroller.addEventListener("scroll", () => { ui.scroll[key] = scroller.scrollTop; }, { passive: true });
    const act = document.activeElement, fk = act && inspector.contains(act) ? act.getAttribute("data-fk") : null;
    inspector.replaceChildren(header, scroller);
    scroller.scrollTop = ui.scroll[key] || 0;
    if (fk) inspector.querySelector(`[data-fk="${CSS.escape(fk)}"]`)?.focus({ preventScroll: true });
  }
  function backToOverview() { ui.view = null; ed.select({ type: "none" }); }
  function openView(v) { ui.view = ui.view === v ? null : v; if (ui.view) ui.sel = { type: "none" }; ed.render(); renderInspector(); renderToolbar(); nav(); inspector.querySelector(".a-insp-body button, .a-insp-body input")?.focus({ preventScroll: true }); }
  function selectIsland() { ui.view = null; ed.select({ type: "island" }); }
  async function newGroup() {
    const name = await DS.prompt({ title: t("New group"), body: t("It appears on the desktop. Drag apps into it, or use “Move to”."), label: t("Group name"), confirm: t("Create group"), icon: "folder-plus" });
    if (name) { const id = A.newGroup({ name }); ed.select({ type: "group", id }); ed.scrollToSel(); }
  }

  /* ---------- overlays (settings, profiles, large island studio) ---------- */
  function openOverlay(kind) { ui.overlay = kind; renderOverlay(); renderTop(); nav(); }
  function closeOverlay() { ui.overlay = null; renderOverlay(); renderTop(); nav(); }
  function renderOverlay() {
    if (!ui.overlay) { overlayHost.replaceChildren(); return; }
    const titles = { settings: t("Settings"), profiles: t("Profiles"), "island-studio": t("Notch & Island") };
    let body;
    if (ui.overlay === "settings") body = DS.settingsView(F, ui, renderOverlay);
    else if (ui.overlay === "profiles") body = h("div", { class: "a-sheet-pad" }, F.profiles());
    else body = h("div", { class: "a-studio" }, h("div", { class: "a-studio-prev" }, F.islandPreview({ large: true }), h("h3", { class: "t-section" }, t("Simulate a live activity")), F.liveStates()),
      h("div", { class: "a-studio-side" }, h("div", { class: "isl-tabs", role: "tablist" }, F.ISLAND_TABS.map(([id, n, ic]) => h("button", { type: "button", role: "tab", class: "chip", "aria-selected": String(ui.islTab === id), "data-fk": "otab-" + id, onclick: () => { ui.islTab = id; renderOverlay(); } }, DS.icon(ic, 14), t(n)))), F.islandSection(ui.islTab)));
    DS.renderInto(overlayHost, () => h("div", { class: "a-sheet-scrim", onpointerdown: (e) => { if (e.target.classList.contains("a-sheet-scrim")) closeOverlay(); } },
      h("div", { class: "a-sheet", role: "dialog", "aria-modal": "true", "aria-label": titles[ui.overlay] },
        h("div", { class: "a-sheet-head" }, h("h2", { class: "t-page" }, titles[ui.overlay]), h("span", { class: "grow" }), DS.btn(t("Close"), { icon: "x", kind: "subtle", fk: "sheet-close", onclick: closeOverlay })), body)));
    if (!overlayHost.contains(document.activeElement)) overlayHost.querySelector(".a-sheet input, .a-sheet button")?.focus();
  }

  /* ---------- glue ---------- */
  function renderAll() { renderTop(); renderToolbar(); renderInspector(); renderOverlay(); }
  let saveTm;
  store.on((kind) => {
    if (kind === "preview") return;
    const st = store.state;
    if (ui.sel.type === "group" && !DS.findGroup(st, ui.sel.id)) ui.sel = { type: "none" };
    if (ui.sel.type === "widget" && !DS.findWidget(st, ui.sel.id)) ui.sel = { type: "none" };
    if (ui.sel.type === "icons") { const g = DS.groupOf(st, ui.sel.ids[0]); if (!g) ui.sel = { type: "none" }; }
    ui.saving = true; clearTimeout(saveTm); saveTm = setTimeout(() => { ui.saving = false; renderTop(); }, 450);
    renderAll();
  });
  let lastNav = "";
  function nav(force) {
    const where = force || (ui.overlay ? ui.overlay : ui.view ? ui.view : ui.sel.type === "none" ? "overview" : ui.sel.type);
    if (where !== lastNav) { lastNav = where; DS.reportNav && DS.reportNav(where); }
  }
  function setLang(l) { localStorage.setItem(LS + ":lang", l); DS.setLang(l); ed.render(); renderAll(); hint.querySelector("span").textContent = t("This is your desktop. Click anything to edit it, or drag apps between groups."); }

  DS.globalKeys(store, {
    esc: () => {
      if (ui.overlay) return closeOverlay();
      if (root.classList.contains("is-preview")) return setPreview(false);
      if (ui.view || ui.sel.type !== "none") { backToOverview(); }
    },
    del: (e) => {
      if (ui.overlay || !(e.target.closest(".dc-stage") || e.target === document.body)) return;
      if (ui.sel.type === "widget") { A.removeWidget(ui.sel.id); ui.sel = { type: "none" }; renderAll(); }
      else if (ui.sel.type === "group") A.deleteGroup(ui.sel.id);
      else if (ui.sel.type === "icons") { A.removeFromGroup(ui.sel.ids); ed.select({ type: "none" }); }
    },
    other: (e) => {
      if (!(e.ctrlKey || e.metaKey)) return;
      if (e.key === "=" || e.key === "+") { e.preventDefault(); zoom(ui.zoom * 1.2); }
      if (e.key === "-") { e.preventDefault(); zoom(ui.zoom / 1.2); }
      if (e.key === "0") { e.preventDefault(); zoom(1); }
    },
  });

  const tour = DS.createTour({
    key: LS, onQuickSetup: () => openView("appearance"),
    steps: [
      { sel: ".dc-group[data-id='games']", title: "Move an app", body: "Drag an app, like Steam, onto another group. Or right-click it and choose Move to." },
      { sel: "[data-test='tool-new-group']", title: "Create a group", body: "New Group makes an empty group on the desktop. You can also drop apps on “new group” while dragging." },
      { sel: "[data-test='tool-add-widget']", title: "Add a widget", body: "Pick a widget and click Add. Then drag it where you want it." },
      { sel: "[data-test='tool-island']", title: "Customise the Island", body: "Choose Notch (on the top edge) or Island (floating), its style and what it shows." },
    ],
  });
  DS.bridge({ proto: "A", store, getNav: () => lastNav, onConfig: (m) => {
    if (m.tips != null) { ui.tips = !!m.tips; localStorage.setItem(LS + ":tips", ui.tips ? "on" : "off"); }
    if (m.lang) setLang(m.lang);
    if (m.reset) { ui.sel = { type: "none" }; ui.view = null; ui.overlay = null; ui.zoom = 1; ui.live = "idle"; ui.hintSeen = false; localStorage.removeItem(LS + ":hint"); }
    syncHint(); renderAll(); ed.render();
  } });

  renderAll(); syncHint();
  const inFrame = window.parent !== window;
  if (!inFrame && new URLSearchParams(location.search).get("onboarding") !== "off") setTimeout(() => tour.welcome(), 400);
  window.DS_APP = { store, ui, ed, A };
})();
