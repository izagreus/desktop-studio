/* Interactive desktop editor used by both prototypes (A: the main canvas; B: the Desktop page).
   Virtual desktop 1600 x 900. Pointer drag for icons (between groups, with a drop target and insert mark),
   group move by its title bar (snap + alignment guides), group resize (icons per row), widget move/resize,
   context menus, keyboard navigation, multi-select (Ctrl/Shift click). */
(function () {
  const h = DS.h, t = DS.t;
  const VW = 1600, VH = 900;

  DS.DesktopEditor = function (host, opt) {
    const { store, actions } = opt;
    const ui = opt.ui; // { sel, live, zoom, hover }
    let k = 1, fitK = 1;
    const viewport = h("div", { class: "dc-viewport", "data-scroll": "canvas" });
    const stage = h("div", { class: "dc-stage", role: "application", "aria-roledescription": t("desktop editor"), "aria-label": t("Your desktop. Drag apps between groups, drag a group by its title bar.") });
    const guides = h("div", { class: "dc-guides", "aria-hidden": "true" });
    const status = h("div", { class: "dc-status", role: "status", "aria-live": "polite" });
    viewport.append(stage);
    host.append(viewport);
    if (opt.statusHost) opt.statusHost.append(status);

    /* ---------- geometry ---------- */
    function measure() {
      const r = viewport.getBoundingClientRect();
      const pad = opt.pad ?? 16;
      fitK = Math.max(0.2, Math.min((r.width - pad * 2 - 4) / VW, (r.height - pad * 2 - 4) / VH));
      k = fitK * (ui.zoom || 1);
    }
    const P = (v) => v * k;
    const tileW = () => DS.TILE.w * k, tileH = () => DS.TILE.h * k;
    const icoPx = () => (opt.mini ? Math.round(44 * k) : Math.round(Math.max(26, Math.min(48, 44 * k))));
    const labelPx = () => Math.max(12, Math.min(13, 13 * k));

    /* ---------- render ---------- */
    function render() {
      measure();
      const st = store.state;
      const wall = DS.wallpaper(st.wallpaper.id);
      stage.style.width = P(VW) + "px"; stage.style.height = P(VH) + "px";
      stage.style.backgroundImage = wall.css;
      stage.style.setProperty("--k", k);
      stage.classList.toggle("is-video", wall.kind === "video");
      stage.classList.toggle("is-mini", !!opt.mini);
      stage.classList.toggle("is-zoomed", (ui.zoom || 1) > 1.001);
      const kids = [h("div", { class: "dc-wall-motion" }), h("div", { class: "dc-dim", style: { opacity: st.wallpaper.dim || 0 } })];
      st.groups.forEach((g, i) => kids.push(groupEl(g, i)));
      st.widgets.forEach((w) => kids.push(widgetEl(w)));
      const isl = DS.islandEl(st.island, ui.live || "idle", k, wall, { showOff: true });
      if (isl) {
        isl.classList.add("dc-island");
        isl.tabIndex = 0;
        isl.setAttribute("data-kind", "island");
        isl.setAttribute("role", "button");
        if (ui.sel.type === "island") isl.classList.add("is-selected");
        isl.addEventListener("click", (e) => { e.stopPropagation(); select({ type: "island" }); });
        isl.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { select({ type: "island" }); e.preventDefault(); } });
        isl.addEventListener("contextmenu", (e) => { e.preventDefault(); e.stopPropagation(); select({ type: "island" }); islandMenu(e.clientX, e.clientY); });
        isl.addEventListener("pointerenter", () => hint(t("Notch & Island: click to change its shape, style and what it shows.")));
        kids.push(isl);
      }
      kids.push(guides);
      const act = document.activeElement, fk = act && stage.contains(act) ? act.getAttribute("data-fk") : null;
      stage.replaceChildren(...kids);
      if (fk) { const n = stage.querySelector(`[data-fk="${CSS.escape(fk)}"]`); n && n.focus({ preventScroll: true }); }
      opt.afterRender && opt.afterRender();
    }

    function groupEl(g, i) {
      const st = store.state, look = DS.effectiveLook(st, g, i), css = DS.panelCss(look), box = DS.groupBox(st, g);
      const sel = ui.sel;
      const isSel = sel.type === "group" && sel.id === g.id;
      const el = h("div", { class: "dc-group" + (isSel ? " is-selected" : "") + (g.style ? " has-own" : ""), "data-kind": "group", "data-id": g.id, tabindex: "0", "data-fk": "g:" + g.id, role: "group",
        "aria-label": t("Group {g}, {n} apps", { g: t(g.name), n: g.items.length }), style: { left: P(g.x) + "px", top: P(g.y) + "px", width: P(box.w) + "px", minHeight: P(box.h) + "px" } });
      el.style.background = css.background; el.style.backdropFilter = css.backdropFilter; el.style.borderRadius = Math.max(6, look.roundness * Math.min(1, k * 1.3)) + "px"; el.style.border = css.border; el.style.setProperty("--gc", css["--gc"]);
      const head = h("div", { class: "dc-ghead", "data-tip": t("Drag the title bar to move the whole group"), style: { height: Math.max(26, P(DS.TILE.head)) + "px", fontSize: Math.max(12, Math.min(14, 13.5 * k)) + "px" } },
        h("span", { class: "dc-grip" }, DS.icon("grip", 14)), DS.icon(g.icon || "folder", 14), h("span", { class: "dc-gname" }, t(g.name)),
        g.style ? h("span", { class: "dc-own", "data-tip": t("This group has its own look") }, DS.icon("palette", 12)) : null,
        h("span", { class: "dc-gcount" }, g.items.length));
      const grid = h("div", { class: "dc-items", style: { gridTemplateColumns: `repeat(${g.cols}, ${tileW()}px)`, padding: `0 ${P(DS.TILE.pad)}px ${P(DS.TILE.pad)}px` } });
      g.items.forEach((id, idx) => grid.append(iconEl(st.apps[id], g, idx)));
      if (!g.items.length) grid.append(h("div", { class: "dc-empty-g", style: { gridColumn: "1 / -1", height: tileH() + "px" } }, t("Drop apps here")));
      el.append(head, grid);
      if (isSel) el.append(h("div", { class: "dc-resize dc-resize-g", "data-tip": t("Drag to change icons per row"), "aria-hidden": "true" }));
      // events
      head.addEventListener("pointerdown", (e) => startGroupDrag(e, g));
      el.addEventListener("pointerdown", (e) => { if (e.target.closest(".dc-resize-g")) startGroupResize(e, g); });
      el.addEventListener("click", (e) => { if (!e.target.closest(".dc-icon")) { e.stopPropagation(); select({ type: "group", id: g.id }); } });
      el.addEventListener("contextmenu", (e) => { if (e.target.closest(".dc-icon")) return; e.preventDefault(); e.stopPropagation(); select({ type: "group", id: g.id }); groupMenu(g, e.clientX, e.clientY); });
      el.addEventListener("keydown", (e) => groupKeys(e, g, el));
      head.addEventListener("pointerenter", () => hint(t("Title bar: drag to move the whole group. Click to edit the group.")));
      return el;
    }

    function iconEl(app, g, idx) {
      const sel = ui.sel;
      const picked = sel.type === "icons" && sel.ids.includes(app.id);
      const pinned = (g.pinned || []).includes(app.id);
      const el = h("div", { class: "dc-icon" + (picked ? " is-selected" : ""), "data-kind": "icon", "data-id": app.id, "data-group": g.id, "data-idx": idx, tabindex: "-1", "data-fk": "i:" + app.id,
        role: "button", "aria-label": app.name + (pinned ? ", " + t("placed by you") : ""), "aria-pressed": String(picked), "data-tip": app.name, "data-trunc": "",
        style: { width: tileW() + "px", height: tileH() + "px" } },
        DS.appIcon(app.icon, icoPx()), h("span", { class: "lbl", style: { fontSize: labelPx() + "px" } }, app.name),
        pinned && opt.showPins !== false ? h("span", { class: "dc-pin", "aria-hidden": "true" }, DS.icon("pin", 10)) : null);
      el.addEventListener("pointerdown", (e) => startIconDrag(e, app, g));
      el.addEventListener("dblclick", () => actions.openApp(app.id));
      el.addEventListener("contextmenu", (e) => { e.preventDefault(); e.stopPropagation(); if (!(ui.sel.type === "icons" && ui.sel.ids.includes(app.id))) select({ type: "icons", ids: [app.id], group: g.id }); iconMenu(e.clientX, e.clientY); });
      el.addEventListener("pointerenter", () => hint(t("App: drag it onto another group to move it. Right-click for “Move to”.")));
      return el;
    }

    function widgetEl(w) {
      const dim = DS.WIDGET_SIZE[w.size], isSel = ui.sel.type === "widget" && ui.sel.id === w.id;
      const look = w.style && w.style.preset ? { ...DS.lookById(w.style.preset).look, preset: w.style.preset, colorUsed: "#3d8bff" } : { ...store.state.look, colorUsed: "#3d8bff" };
      const css = DS.panelCss({ ...look, colorUsed: look.perGroupColor === false ? look.color : "#4a6aa8" });
      const el = h("div", { class: "dc-widget wk-" + w.kind + (isSel ? " is-selected" : ""), "data-kind": "widget", "data-id": w.id, tabindex: "0", "data-fk": "w:" + w.id, role: "group",
        "aria-label": t("{w} widget", { w: t(DS.widgetType(w.kind).name) }),
        style: { left: P(w.x) + "px", top: P(w.y) + "px", width: P(dim.w) + "px", height: P(dim.h) + "px", background: css.background, backdropFilter: css.backdropFilter, borderRadius: Math.max(8, Math.min(16, look.roundness)) + "px", border: css.border } },
        DS.widgetFace(w, k, { update: (patch, label) => actions.updateWidget(w.id, patch, label) }));
      if (isSel) el.append(h("div", { class: "dc-resize dc-resize-w", "data-tip": t("Drag to resize"), "aria-hidden": "true" }), h("div", { class: "dc-wtag" }, DS.icon(DS.WIDGET_ICON[w.kind], 12), t(DS.widgetType(w.kind).name), " · ", w.size.toUpperCase()));
      el.addEventListener("pointerdown", (e) => { if (e.target.closest("button, .files")) return; if (e.target.closest(".dc-resize-w")) startWidgetResize(e, w); else startWidgetDrag(e, w); });
      el.addEventListener("click", (e) => { e.stopPropagation(); if (!e.target.closest("button")) select({ type: "widget", id: w.id }); });
      el.addEventListener("contextmenu", (e) => { e.preventDefault(); e.stopPropagation(); select({ type: "widget", id: w.id }); widgetMenu(w, e.clientX, e.clientY); });
      el.addEventListener("keydown", (e) => {
        if (e.target !== el) return;
        if (e.key === "Enter" || e.key === " ") { select({ type: "widget", id: w.id }); e.preventDefault(); }
        if (e.key === "Delete" || e.key === "Backspace") { actions.removeWidget(w.id); select({ type: "none" }); e.preventDefault(); }
        if (e.key === "ContextMenu" || (e.shiftKey && e.key === "F10")) { const r = el.getBoundingClientRect(); widgetMenu(w, r.left + 20, r.top + 20); e.preventDefault(); }
        nudge(e, "widget", w);
      });
      el.addEventListener("pointerenter", () => hint(t("Widget: drag to move it, drag its corner to resize. Click to change its settings.")));
      return el;
    }

    /* ---------- selection and hints ---------- */
    function select(sel) {
      ui.sel = sel;
      opt.onSelect && opt.onSelect(sel);
      render();
    }
    function hint(msg) { if (opt.tips && !opt.tips()) { status.textContent = ""; return; } status.textContent = msg; }
    stage.addEventListener("pointerleave", () => hint(t("Click anything on the desktop to edit it.")));
    stage.addEventListener("click", (e) => { if (e.target === stage || e.target.classList.contains("dc-wall-motion") || e.target.classList.contains("dc-dim")) select({ type: "none" }); });
    stage.addEventListener("contextmenu", (e) => { if (e.target.closest(".dc-group, .dc-widget, .isl")) return; e.preventDefault(); const p = toVirtual(e.clientX, e.clientY); select({ type: "none" }); stageMenu(e.clientX, e.clientY, p); });

    function toVirtual(cx, cy) { const r = stage.getBoundingClientRect(); return { x: (cx - r.left) / k, y: (cy - r.top) / k }; }

    /* ---------- drag: icons ---------- */
    let drag = null;
    function startIconDrag(e, app, g) {
      if (e.button !== 0) return;
      e.stopPropagation();
      const multi = e.ctrlKey || e.metaKey || e.shiftKey;
      drag = { kind: "icon", x0: e.clientX, y0: e.clientY, app, g, started: false, multi };
      document.addEventListener("pointermove", onMove);
      document.addEventListener("pointerup", onUp, { once: true });
    }
    function iconClick(d) {
      const s = ui.sel;
      if (d.multi && s.type === "icons") {
        const ids = s.ids.includes(d.app.id) ? s.ids.filter((x) => x !== d.app.id) : [...s.ids, d.app.id];
        select(ids.length ? { type: "icons", ids, group: d.g.id } : { type: "none" });
      } else select({ type: "icons", ids: [d.app.id], group: d.g.id });
      const n = stage.querySelector(`[data-fk="i:${d.app.id}"]`); n && n.focus({ preventScroll: true });
    }
    function beginIconDrag(d) {
      d.started = true;
      const s = ui.sel;
      d.ids = s.type === "icons" && s.ids.includes(d.app.id) ? s.ids.slice() : [d.app.id];
      stage.classList.add("is-dragging-icon");
      d.ids.forEach((id) => stage.querySelector(`[data-id="${id}"].dc-icon`)?.classList.add("is-dragged"));
      d.ghost = h("div", { class: "dc-ghost" }, DS.appIcon(d.app.icon, icoPx()), h("span", null, d.ids.length > 1 ? t("Move {n} apps", { n: d.ids.length }) : t("Move {a}", { a: d.app.name })));
      document.body.append(d.ghost);
      d.newZone = h("div", { class: "dc-newzone", "data-test": "new-group-zone" }, DS.icon("folder-plus", 18), h("span", null, t("Drop here to make a new group")));
      stage.append(d.newZone);
      hint(t("Drop on a group to move. Drop on “new group” to make one. Esc cancels."));
    }
    function onMove(e) {
      const d = drag; if (!d) return;
      if (!d.started) { if (Math.hypot(e.clientX - d.x0, e.clientY - d.y0) < 5) return; if (d.kind === "icon") beginIconDrag(d); else d.started = true; }
      if (d.kind === "icon") moveIcon(e, d);
      else if (d.kind === "group") moveGroupLive(e, d);
      else if (d.kind === "gresize") resizeGroupLive(e, d);
      else if (d.kind === "widget") moveWidgetLive(e, d);
      else if (d.kind === "wresize") resizeWidgetLive(e, d);
      autoScroll(e);
    }
    function moveIcon(e, d) {
      d.ghost.style.transform = `translate(${e.clientX + 12}px, ${e.clientY + 10}px)`;
      stage.querySelectorAll(".is-drop-ok, .is-drop-bad, .is-drop-new").forEach((n) => n.classList.remove("is-drop-ok", "is-drop-bad", "is-drop-new"));
      stage.querySelector(".dc-caret")?.remove();
      d.ghost.classList.remove("bad");
      const under = document.elementsFromPoint(e.clientX, e.clientY);
      const zone = under.find((n) => n.classList?.contains("dc-newzone"));
      const gEl = under.find((n) => n.classList?.contains("dc-group"));
      const bad = under.find((n) => n.classList?.contains("dc-widget") || n.classList?.contains("isl"));
      d.target = null;
      if (zone) { zone.classList.add("is-drop-new"); d.target = { kind: "new" }; return; }
      if (gEl) {
        gEl.classList.add("is-drop-ok");
        const tiles = [...gEl.querySelectorAll(".dc-icon:not(.is-dragged)")];
        let idx = tiles.length, best = Infinity, caretAt = null;
        tiles.forEach((tl, i) => { const r = tl.getBoundingClientRect(); const dx = e.clientX - (r.left + r.width / 2), dy = e.clientY - (r.top + r.height / 2); const dist = Math.hypot(dx, dy); if (dist < best) { best = dist; const after = DS.lang === "ar" ? dx < 0 : dx > 0; idx = i + (after ? 1 : 0); caretAt = { r, after }; } });
        if (caretAt) { const sr = stage.getBoundingClientRect(); const x = (DS.lang === "ar" ? !caretAt.after : caretAt.after) ? caretAt.r.right : caretAt.r.left; stage.append(h("div", { class: "dc-caret", style: { left: x - sr.left - 1 + "px", top: caretAt.r.top - sr.top + 4 + "px", height: caretAt.r.height - 8 + "px" } })); }
        // translate idx among non-dragged items to an index in the real list
        const gid = gEl.getAttribute("data-id");
        const g = DS.findGroup(store.state, gid);
        const rest = g.items.filter((x) => !d.ids.includes(x));
        d.target = { kind: "group", id: gid, index: idx >= rest.length ? -1 : idx };
        hint(t("Drop to move to {g}", { g: t(g.name) }));
        return;
      }
      if (bad) { bad.classList.add("is-drop-bad"); d.ghost.classList.add("bad"); hint(t("Apps can only go into groups.")); }
      else hint(t("Drop on a group to move. Drop on “new group” to make one. Esc cancels."));
    }
    async function onUp(e) {
      document.removeEventListener("pointermove", onMove);
      const d = drag; drag = null;
      stage.classList.remove("is-dragging-icon", "is-dragging-group");
      guides.replaceChildren();
      if (!d) return;
      if (!d.started) { if (d.kind === "icon") iconClick(d); return; }
      if (d.kind === "icon") {
        d.ghost.remove(); d.newZone.remove(); stage.querySelector(".dc-caret")?.remove();
        stage.querySelectorAll(".is-drop-ok, .is-drop-bad").forEach((n) => n.classList.remove("is-drop-ok", "is-drop-bad"));
        if (d.cancelled) { render(); return; }
        if (d.target?.kind === "group") {
          const st = store.state, from = DS.groupOf(st, d.ids[0]);
          let index = d.target.index;
          actions.moveApps(d.ids, d.target.id, index);
          ui.sel = { type: "icons", ids: d.ids, group: d.target.id };
          opt.onSelect && opt.onSelect(ui.sel);
        } else if (d.target?.kind === "new") {
          const p = toVirtual(e.clientX, e.clientY);
          const name = await DS.prompt({ title: t("New group"), body: t("The apps you dragged go into it."), label: t("Group name"), confirm: t("Create group"), icon: "folder-plus" });
          if (name) { const id = actions.newGroup({ name, x: Math.min(1300, Math.max(10, p.x - 120)), y: Math.min(760, Math.max(48, p.y - 40)), apps: d.ids }); ui.sel = { type: "group", id }; opt.onSelect && opt.onSelect(ui.sel); }
        } else if (opt.onInvalidDrop) opt.onInvalidDrop();
        else DS.toast(t("Not moved. Drop the app on a group."), { kind: "info" });
        render();
        return;
      }
      if (d.cancelled) { render(); return; }
      if (d.kind === "group") { if (d.nx !== d.g.x || d.ny !== d.g.y) actions.moveGroup(d.g.id, d.nx, d.ny); else render(); }
      else if (d.kind === "gresize") { if (d.cols !== d.g.cols) actions.resizeGroup(d.g.id, d.cols); else render(); }
      else if (d.kind === "widget") { if (d.nx !== d.w.x || d.ny !== d.w.y) actions.setWidget(d.w.id, { x: Math.round(d.nx), y: Math.round(d.ny) }, t("Moved {w}", { w: t(DS.widgetType(d.w.kind).name) }), "widget.move"); else render(); }
      else if (d.kind === "wresize") { if (d.size !== d.w.size) actions.setWidget(d.w.id, { size: d.size }, t("{w} size {s}", { w: t(DS.widgetType(d.w.kind).name), s: d.size.toUpperCase() }), "widget.resize"); else render(); }
    }
    document.addEventListener("keydown", (e) => { if (e.key === "Escape" && drag && drag.started) { drag.cancelled = true; const ev = new PointerEvent("pointerup", { clientX: 0, clientY: 0 }); document.dispatchEvent(ev); e.stopPropagation(); } }, true);
    function autoScroll(e) {
      const r = viewport.getBoundingClientRect(), m = 28;
      if (e.clientX < r.left + m) viewport.scrollLeft -= 12; else if (e.clientX > r.right - m) viewport.scrollLeft += 12;
      if (e.clientY < r.top + m) viewport.scrollTop -= 12; else if (e.clientY > r.bottom - m) viewport.scrollTop += 12;
    }

    /* ---------- drag: groups (move + snap + guides) ---------- */
    function startGroupDrag(e, g) {
      if (e.button !== 0) return;
      e.stopPropagation();
      const el = e.currentTarget.closest(".dc-group");
      drag = { kind: "group", g, el, x0: e.clientX, y0: e.clientY, nx: g.x, ny: g.y, started: false };
      document.addEventListener("pointermove", onMove);
      document.addEventListener("pointerup", (ev) => { const d = drag; if (d && !d.started) { drag = null; document.removeEventListener("pointermove", onMove); select({ type: "group", id: g.id }); return; } onUp(ev); }, { once: true });
    }
    function snapBoxes(excludeId) {
      const st = store.state;
      return [...st.groups.filter((x) => x.id !== excludeId).map((x) => DS.groupBox(st, x)), ...st.widgets.filter((x) => x.id !== excludeId).map((x) => ({ x: x.x, y: x.y, w: DS.WIDGET_SIZE[x.size].w, h: DS.WIDGET_SIZE[x.size].h })),
        { x: 0, y: 0, w: VW, h: VH }];
    }
    function snap(nx, ny, w, hh, exclude) {
      const st = store.state;
      const lines = [];
      if (!st.layout.snap) return { nx, ny, lines };
      const th = 10 / Math.max(k, 0.4);
      const xs = [], ys = [];
      const gap = st.layout.gap;
      for (const b of snapBoxes(exclude)) {
        const isScreen = b.w === VW && b.h === VH;
        xs.push(...(isScreen ? [[b.x + 16, "l"], [b.x + b.w - 16, "r"], [VW / 2, "c"]] : [[b.x, "l"], [b.x + b.w, "r"], [b.x + b.w + gap, "l"], [b.x - gap, "r"]]));
        ys.push(...(isScreen ? [[b.y + 48, "t"], [b.y + b.h - 16, "b"]] : [[b.y, "t"], [b.y + b.h, "b"], [b.y + b.h + gap, "t"], [b.y - gap, "b"]]));
      }
      let bx = null, by = null;
      for (const [x, side] of xs) {
        const cand = side === "l" ? x : side === "r" ? x - w : x - w / 2;
        const ref = side === "l" ? nx : side === "r" ? nx + w : nx + w / 2;
        const target = side === "l" ? x : side === "r" ? x : x;
        if (Math.abs(ref - target) < th && (!bx || Math.abs(ref - target) < bx.d)) bx = { v: cand, d: Math.abs(ref - target), line: x };
      }
      for (const [y, side] of ys) {
        const cand = side === "t" ? y : y - hh;
        const ref = side === "t" ? ny : ny + hh;
        if (Math.abs(ref - y) < th && (!by || Math.abs(ref - y) < by.d)) by = { v: cand, d: Math.abs(ref - y), line: y };
      }
      if (bx) { nx = bx.v; lines.push({ x: bx.line }); }
      if (by) { ny = by.v; lines.push({ y: by.line }); }
      if (!bx) nx = Math.round(nx / 8) * 8;
      if (!by) ny = Math.round(ny / 8) * 8;
      return { nx, ny, lines };
    }
    function drawGuides(lines) {
      guides.replaceChildren(...lines.map((l) => h("div", { class: "dc-guide " + (l.x != null ? "v" : "h"), style: l.x != null ? { left: P(l.x) + "px" } : { top: P(l.y) + "px" } })));
    }
    function moveGroupLive(e, d) {
      stage.classList.add("is-dragging-group");
      d.el.classList.add("is-moving");
      const box = DS.groupBox(store.state, d.g);
      let nx = d.g.x + (e.clientX - d.x0) / k, ny = d.g.y + (e.clientY - d.y0) / k;
      nx = Math.max(0, Math.min(VW - box.w, nx)); ny = Math.max(0, Math.min(VH - box.h, ny));
      const s = e.altKey ? { nx, ny, lines: [] } : snap(nx, ny, box.w, box.h, d.g.id);
      d.nx = s.nx; d.ny = s.ny;
      d.el.style.left = P(d.nx) + "px"; d.el.style.top = P(d.ny) + "px";
      drawGuides(s.lines);
      hint(t("Moving the whole group {g}. Hold Alt to turn off snapping.", { g: t(d.g.name) }));
    }
    function startGroupResize(e, g) {
      if (e.button !== 0) return;
      e.stopPropagation(); e.preventDefault();
      drag = { kind: "gresize", g, el: e.currentTarget, x0: e.clientX, cols: g.cols, started: false };
      document.addEventListener("pointermove", onMove);
      document.addEventListener("pointerup", onUp, { once: true });
    }
    function resizeGroupLive(e, d) {
      const dx = (e.clientX - d.x0) * (DS.lang === "ar" ? -1 : 1) / k;
      const cols = Math.max(1, Math.min(8, Math.round(d.g.cols + dx / DS.TILE.w)));
      if (cols !== d.cols) {
        d.cols = cols;
        const grid = d.el.querySelector(".dc-items");
        grid.style.gridTemplateColumns = `repeat(${cols}, ${tileW()}px)`;
        d.el.style.width = P(cols * DS.TILE.w + DS.TILE.pad * 2) + "px";
        d.el.style.minHeight = "0";
      }
      hint(t("{n} icons per row", { n: cols }));
    }

    /* ---------- drag: widgets ---------- */
    function startWidgetDrag(e, w) {
      if (e.button !== 0) return;
      e.stopPropagation();
      drag = { kind: "widget", w, el: e.currentTarget, x0: e.clientX, y0: e.clientY, nx: w.x, ny: w.y, started: false };
      document.addEventListener("pointermove", onMove);
      document.addEventListener("pointerup", (ev) => { const d = drag; if (d && !d.started) { drag = null; document.removeEventListener("pointermove", onMove); select({ type: "widget", id: w.id }); return; } onUp(ev); }, { once: true });
    }
    function moveWidgetLive(e, d) {
      d.el.classList.add("is-moving");
      const dim = DS.WIDGET_SIZE[d.w.size];
      let nx = d.w.x + (e.clientX - d.x0) / k, ny = d.w.y + (e.clientY - d.y0) / k;
      nx = Math.max(0, Math.min(VW - dim.w, nx)); ny = Math.max(0, Math.min(VH - dim.h, ny));
      const s = e.altKey ? { nx, ny, lines: [] } : snap(nx, ny, dim.w, dim.h, d.w.id);
      d.nx = s.nx; d.ny = s.ny;
      d.el.style.left = P(d.nx) + "px"; d.el.style.top = P(d.ny) + "px";
      drawGuides(s.lines);
    }
    function startWidgetResize(e, w) {
      if (e.button !== 0) return;
      e.stopPropagation(); e.preventDefault();
      drag = { kind: "wresize", w, el: e.currentTarget.closest(".dc-widget"), x0: e.clientX, y0: e.clientY, size: w.size, started: false };
      document.addEventListener("pointermove", onMove);
      document.addEventListener("pointerup", onUp, { once: true });
    }
    function resizeWidgetLive(e, d) {
      const cur = DS.WIDGET_SIZE[d.w.size];
      const W = cur.w + (e.clientX - d.x0) * (DS.lang === "ar" ? -1 : 1) / k, H = cur.h + (e.clientY - d.y0) / k;
      const sizes = DS.widgetType(d.w.kind).sizes;
      let best = d.w.size, bd = Infinity;
      sizes.forEach((s) => { const z = DS.WIDGET_SIZE[s]; const dd = Math.hypot(z.w - W, z.h - H); if (dd < bd) { bd = dd; best = s; } });
      d.size = best;
      const z = DS.WIDGET_SIZE[best];
      d.el.style.width = P(z.w) + "px"; d.el.style.height = P(z.h) + "px";
      d.el.querySelector(".dc-wtag")?.replaceChildren(DS.icon(DS.WIDGET_ICON[d.w.kind], 12), t(DS.widgetType(d.w.kind).name), " · ", best.toUpperCase());
      hint(t("Size {s}. Sizes for this widget: {all}", { s: best.toUpperCase(), all: sizes.map((x) => x.toUpperCase()).join(", ") }));
    }

    /* ---------- keyboard ---------- */
    function nudge(e, kind, obj) {
      const arrows = { ArrowLeft: [-8, 0], ArrowRight: [8, 0], ArrowUp: [0, -8], ArrowDown: [0, 8] };
      if (!arrows[e.key] || !e.altKey) return;
      const [dx, dy] = arrows[e.key];
      if (kind === "group") actions.moveGroup(obj.id, Math.max(0, obj.x + dx), Math.max(0, obj.y + dy));
      else actions.setWidget(obj.id, { x: Math.max(0, obj.x + dx), y: Math.max(0, obj.y + dy) }, t("Moved {w}", { w: t(DS.widgetType(obj.kind).name) }), "widget.move");
      e.preventDefault();
    }
    function groupKeys(e, g, el) {
      const onIcon = e.target.classList.contains("dc-icon");
      const icons = [...el.querySelectorAll(".dc-icon")];
      if (!onIcon && e.target === el) {
        if (e.key === "Enter" || e.key === " ") { select({ type: "group", id: g.id }); e.preventDefault(); return; }
        if (e.key === "ArrowDown" && !e.altKey && icons[0]) { icons[0].focus(); e.preventDefault(); return; }
        if (e.key === "Delete") { actions.deleteGroup(g.id); e.preventDefault(); return; }
        if (e.key === "ContextMenu" || (e.shiftKey && e.key === "F10")) { const r = el.getBoundingClientRect(); groupMenu(g, r.left + 20, r.top + 20); e.preventDefault(); return; }
        nudge(e, "group", g);
        return;
      }
      if (!onIcon) return;
      const i = icons.indexOf(e.target), cols = g.cols;
      const rtl = DS.lang === "ar" ? -1 : 1;
      const mv = { ArrowRight: rtl, ArrowLeft: -rtl, ArrowDown: cols, ArrowUp: -cols }[e.key];
      if (mv != null) { const n = icons[i + mv]; if (n) n.focus(); else if (e.key === "ArrowUp") el.focus(); e.preventDefault(); return; }
      const id = e.target.getAttribute("data-id");
      if (e.key === " " || e.key === "Enter") {
        if (e.ctrlKey && ui.sel.type === "icons") { const ids = ui.sel.ids.includes(id) ? ui.sel.ids.filter((x) => x !== id) : [...ui.sel.ids, id]; select({ type: "icons", ids, group: g.id }); }
        else select({ type: "icons", ids: [id], group: g.id });
        stage.querySelector(`[data-fk="i:${id}"]`)?.focus();
        e.preventDefault();
      }
      if (e.key === "ContextMenu" || (e.shiftKey && e.key === "F10") || e.key === "m" || e.key === "M") {
        if (!(ui.sel.type === "icons" && ui.sel.ids.includes(id))) select({ type: "icons", ids: [id], group: g.id });
        const r = e.target.getBoundingClientRect(); iconMenu(r.left + 10, r.bottom); e.preventDefault();
      }
      if (e.key === "Escape") { el.focus(); }
    }

    /* ---------- context menus ---------- */
    function moveToItems(ids) {
      const st = store.state, cur = DS.groupOf(st, ids[0]);
      return [...st.groups.filter((g) => g.id !== cur?.id).map((g) => ({ label: t(g.name), icon: g.icon, test: "moveto-" + g.id, onclick: () => { actions.moveApps(ids, g.id); select({ type: "icons", ids, group: g.id }); } })),
        "-", { label: t("New group…"), icon: "folder-plus", onclick: async () => { const name = await DS.prompt({ title: t("New group"), label: t("Group name"), confirm: t("Create group"), icon: "folder-plus" }); if (name) { const id = actions.newGroup({ name, apps: ids }); select({ type: "group", id }); } } }];
    }
    function iconMenu(x, y) {
      const ids = ui.sel.ids, st = store.state, one = ids.length === 1 ? st.apps[ids[0]] : null;
      DS.menu([{ title: one ? one.name : t("{n} apps selected", { n: ids.length }) },
        one ? { label: t("Open"), icon: "external", hint: t("simulated"), onclick: () => actions.openApp(one.id) } : null,
        { label: t("Move to"), icon: "arrow-right-left", sub: moveToItems(ids), test: "menu-moveto" },
        { label: t("Remove from group"), icon: "x", onclick: () => { actions.removeFromGroup(ids); select({ type: "none" }); }, disabled: DS.groupOf(st, ids[0])?.id === "unsorted" },
        "-", { label: t("Edit its group"), icon: "pencil", onclick: () => select({ type: "group", id: DS.groupOf(st, ids[0]).id }) }].filter(Boolean), x, y, { label: t("App actions") });
    }
    function groupMenu(g, x, y) {
      DS.menu([{ title: t(g.name) },
        { label: t("Rename…"), icon: "pencil", onclick: async () => { const n = await DS.prompt({ title: t("Rename group"), label: t("Group name"), value: t(g.name) }); if (n) actions.renameGroup(g.id, n); } },
        { label: t("Sort apps"), icon: "arrow-up-down", sub: [["manual", t("Manual (as placed)")], ["name", t("By name")], ["type", t("By type")]].map(([v, l]) => ({ label: l, icon: g.sort === v ? "check" : null, onclick: () => actions.setGroup(g.id, { sort: v }, t("{g} sorted: {s}", { g: t(g.name), s: l }), "group.sort") })) },
        { label: t("Icons per row"), icon: "layout-grid", sub: [2, 3, 4, 5, 6].map((n) => ({ label: String(n), icon: g.cols === n ? "check" : null, onclick: () => actions.resizeGroup(g.id, n) })) },
        g.style ? { label: t("Follow the look for all groups"), icon: "palette", onclick: () => actions.setGroupStyle(g.id, null, t("{g} follows the look for all groups again", { g: t(g.name) })) } : { label: t("Give it its own look…"), icon: "palette", onclick: () => { select({ type: "group", id: g.id }); opt.onOwnLook && opt.onOwnLook(g.id); } },
        "-", { label: t("Delete group…"), icon: "trash", danger: true, onclick: () => actions.deleteGroup(g.id), disabled: g.id === "unsorted" }], x, y, { label: t("Group actions") });
    }
    function widgetMenu(w, x, y) {
      const type = DS.widgetType(w.kind);
      DS.menu([{ title: t(type.name) },
        { label: t("Settings"), icon: "sliders", onclick: () => select({ type: "widget", id: w.id }) },
        { label: t("Size"), icon: "resize", sub: type.sizes.map((s) => ({ label: { s: t("Small"), m: t("Medium"), l: t("Large") }[s], icon: w.size === s ? "check" : null, onclick: () => actions.setWidget(w.id, { size: s }, t("{w} size {s}", { w: t(type.name), s: s.toUpperCase() }), "widget.resize") })) },
        "-", { label: t("Remove widget"), icon: "trash", danger: true, onclick: () => { actions.removeWidget(w.id); select({ type: "none" }); } }], x, y, { label: t("Widget actions") });
    }
    function islandMenu(x, y) {
      const isl = store.state.island;
      DS.menu([{ title: t("Notch & Island") }, { label: t("Edit Notch & Island"), icon: "sliders", onclick: () => opt.onEditIsland ? opt.onEditIsland() : select({ type: "island" }) },
        isl.mode !== "island" ? { label: t("Make it a floating Island"), icon: "island", onclick: () => actions.setIsland({ mode: "island" }) } : { label: t("Make it a Notch"), icon: "notch", onclick: () => actions.setIsland({ mode: "notch" }) },
        isl.mode !== "off" ? { label: t("Turn off"), icon: "power", onclick: () => actions.setIsland({ mode: "off" }) } : null].filter(Boolean), x, y);
    }
    function stageMenu(x, y, p) {
      DS.menu([{ title: t("Desktop") },
        { label: t("Add widget"), icon: "widget", sub: DS.WIDGET_TYPES.map((w) => ({ label: t(w.name), icon: DS.WIDGET_ICON[w.kind], onclick: () => { const id = actions.addWidget(w.kind, { x: p.x, y: p.y }); select({ type: "widget", id }); } })) },
        { label: t("New group here…"), icon: "folder-plus", onclick: async () => { const name = await DS.prompt({ title: t("New group"), label: t("Group name"), confirm: t("Create group"), icon: "folder-plus" }); if (name) { const id = actions.newGroup({ name, x: p.x, y: p.y }); select({ type: "group", id }); } } },
        "-", { label: t("Change wallpaper"), icon: "image", onclick: () => opt.onWallpaper && opt.onWallpaper() },
        { label: t("Notch & Island"), icon: "island", onclick: () => opt.onEditIsland && opt.onEditIsland() }], x, y);
    }

    /* ---------- public ---------- */
    const ro = new ResizeObserver(() => render());
    ro.observe(viewport);
    store.on(() => render());
    return {
      render, select, stage, viewport,
      get k() { return k; }, get fitK() { return fitK; },
      openMenuFor(sel, x, y) { if (sel.type === "group") groupMenu(DS.findGroup(store.state, sel.id), x, y); },
      focusSelected() { const s = ui.sel; const key = s.type === "group" ? "g:" + s.id : s.type === "widget" ? "w:" + s.id : s.type === "icons" ? "i:" + s.ids[0] : null; if (key) stage.querySelector(`[data-fk="${key}"]`)?.focus(); },
      scrollToSel() { const el = stage.querySelector(".is-selected"); el && el.scrollIntoView({ block: "nearest", inline: "nearest" }); },
    };
  };
})();
