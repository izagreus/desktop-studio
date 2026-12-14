/* Shared editing sections. Both prototypes use the same controls and behaviour; only where they live differs
   (A: a contextual inspector beside the canvas; B: full pages from the left navigation). */
(function () {
  const h = DS.h, t = DS.t;
  const sec = (title, desc, ...body) => h("section", { class: "section" }, h("div", { class: "section-head" }, h("h3", { class: "t-section" }, title)), desc ? h("p", { class: "t-desc" }, desc) : null, ...body);

  DS.createForms = function (store, A, ctx) {
    const S = () => store.state;
    /** Slider bound to state: live preview while dragging, one undo step on release. */
    const live = (label, get, set, min, max, step, fmt, type, commitLabel, fk) =>
      DS.range(label, get(S()), min, max, step, fmt, (v) => store.preview((s) => set(s, v)), (v) => store.commit(type, commitLabel || label, (s) => set(s, v)), fk);
    const pct = (v) => Math.round(v * 100) + "%";
    const F = {};

    /* ======================= groups ======================= */
    F.groupGeneral = (g) => {
      const name = h("input", { class: "input", value: t(g.name), "aria-label": t("Group name"), maxlength: 30, "data-fk": "gname", "data-test": "group-name" });
      name.addEventListener("change", () => { const v = name.value.trim(); if (v) A.renameGroup(g.id, v); else name.value = t(g.name); });
      name.addEventListener("keydown", (e) => { if (e.key === "Enter") name.blur(); });
      const icons = h("div", { class: "icon-pick", role: "radiogroup", "aria-label": t("Group icon") }, DS.GROUP_ICONS.map((ic) => {
        const b = h("button", { type: "button", role: "radio", class: "icon-btn sm", "aria-checked": String(g.icon === ic), "aria-label": ic, "data-fk": "gicon-" + ic }, DS.icon(ic, 16));
        b.addEventListener("click", () => A.setGroup(g.id, { icon: ic }, t("Changed the icon of {g}", { g: t(g.name) }), "group.icon"));
        return b;
      }));
      return sec(t("Name and icon"), null, h("div", { class: "field" }, h("label", null, t("Name")), name), h("div", { class: "field" }, h("span", { class: "field-label" }, t("Icon")), icons),
        h("div", { class: "field" }, h("span", { class: "field-label" }, t("Colour")), DS.swatches(DS.GROUP_COLORS, g.color, (c) => A.setGroup(g.id, { color: c }, t("Changed the colour of {g}", { g: t(g.name) }), "group.color"), t("Group colour"))));
    };

    /** Apps in a group as a list: the keyboard and screen-reader friendly alternative to drag and drop. */
    F.groupItems = (g, opts = {}) => {
      const st = S();
      const picked = new Set(ctx.ui.listPick?.[g.id] || []);
      const setPick = () => { ctx.ui.listPick = { ...(ctx.ui.listPick || {}), [g.id]: [...picked] }; bulk.hidden = picked.size === 0; count.textContent = t("{n} selected", { n: picked.size }); };
      const others = st.groups.filter((x) => x.id !== g.id);
      const moveSel = (ids, to) => { if (!to) return; picked.clear(); ctx.ui.listPick = {}; A.moveApps(ids, to); };
      const rows = g.items.map((id) => {
        const app = st.apps[id], pinned = (g.pinned || []).includes(id);
        const cb = h("input", { type: "checkbox", class: "check", checked: picked.has(id), "aria-label": t("Select {a}", { a: app.name }) });
        cb.addEventListener("change", () => { cb.checked ? picked.add(id) : picked.delete(id); setPick(); });
        const mv = h("select", { class: "select sm-select", "aria-label": t("Move {a} to", { a: app.name }), "data-test": "row-moveto-" + id, "data-fk": "mv-" + id },
          h("option", { value: "" }, t("Move to…")), others.map((o) => h("option", { value: o.id }, t(o.name))));
        mv.addEventListener("change", () => moveSel([id], mv.value));
        return h("div", { class: "list-row", "data-app": id }, opts.noCheck ? null : cb, DS.appIcon(app.icon, 28), h("span", { class: "name", "data-tip": app.name, "data-trunc": "" }, h("span", { class: "lbl" }, app.name)),
          pinned ? h("span", { class: "badge", "data-tip": t("You placed this app here. Auto-sort rules will not move it.") }, DS.icon("pin", 12), t("By you")) : h("span", { class: "badge", "data-tip": t("Placed by the group’s rules or the first sort.") }, t("Auto")), mv);
      });
      const count = h("span", { class: "t-desc" });
      const bulkTo = h("select", { class: "select", "aria-label": t("Move selected apps to"), "data-test": "bulk-moveto" }, h("option", { value: "" }, t("Move selected to…")), others.map((o) => h("option", { value: o.id }, t(o.name))));
      bulkTo.addEventListener("change", () => moveSel([...picked], bulkTo.value));
      const bulk = h("div", { class: "bulk-bar" }, count, bulkTo, DS.btn(t("Remove from group"), { kind: "subtle sm", icon: "x", onclick: () => { const ids = [...picked]; picked.clear(); ctx.ui.listPick = {}; A.removeFromGroup(ids); } }));
      setPick();
      return sec(t("Apps in this group") + ` (${g.items.length})`, opts.desc === false ? null : t("Drag apps on the desktop, or use “Move to” here."), bulk,
        g.items.length ? h("div", { class: "list" }, rows) : h("div", { class: "empty" }, DS.icon("inbox", 28), h("span", null, t("No apps yet. Drag apps onto this group on the desktop."))));
    };

    F.groupLayout = (g) => sec(t("Layout"), null,
      h("div", { class: "field" }, h("span", { class: "field-label" }, t("Icons per row")), DS.seg([2, 3, 4, 5, 6].map((n) => [n, String(n)]), g.cols, (v) => A.resizeGroup(g.id, v), t("Icons per row"), { fk: "gcols" })),
      h("div", { class: "field" }, h("span", { class: "field-label" }, t("Order of apps")), DS.seg([["manual", t("As placed")], ["name", t("Name")], ["type", t("Type")]], g.sort, (v) => A.setGroup(g.id, { sort: v }, t("{g} sorted: {s}", { g: t(g.name), s: v }), "group.sort"), t("Order of apps"), { block: true, fk: "gsort" })));

    F.groupRules = (g) => {
      const inp = h("input", { class: "input", placeholder: t("Add a word or file type, e.g. .psd"), "aria-label": t("New rule"), "data-fk": "rule-in" });
      const add = () => { const v = inp.value.trim(); if (!v) return; A.setGroup(g.id, { rules: [...g.rules, v] }, t("Rule “{r}” added to {g}", { r: v, g: t(g.name) }), "group.rules"); };
      inp.addEventListener("keydown", (e) => { if (e.key === "Enter") add(); });
      return sec(t("Auto-sort rules"), null,
        DS.settingRow(t("Sort new apps into this group"), t("New desktop icons that match a rule land here."), DS.switch(g.auto, (v) => A.setGroup(g.id, { auto: v }, v ? t("Auto-sort on for {g}", { g: t(g.name) }) : t("Auto-sort off for {g}", { g: t(g.name) }), "group.rules"), t("Sort new apps into this group"), "gauto")),
        h("div", { class: "chips" }, g.rules.length ? g.rules.map((r) => h("span", { class: "badge rule" }, r, h("button", { type: "button", class: "chip-x", "aria-label": t("Remove rule {r}", { r }), onclick: () => A.setGroup(g.id, { rules: g.rules.filter((x) => x !== r) }, t("Rule “{r}” removed", { r }), "group.rules") }, DS.icon("x", 12)))) : h("span", { class: "t-desc" }, t("No rules. Apps only come here when you move them."))),
        h("div", { class: "row" }, h("div", { class: "grow" }, inp), DS.btn(t("Add rule"), { icon: "plus", onclick: add })),
        h("div", { class: "callout" }, DS.icon("pin", 16), h("div", null, h("b", null, t("Rules never move apps you placed by hand.")), " ", t("Apps you moved yourself show a pin and stay put. Rules only sort new icons, or everything else when you choose “Re-sort icons”."))));
    };

    F.groupLook = (g, opts = {}) => {
      const own = !!g.style;
      const st = S();
      const mode = DS.seg([["all", t("Same as all groups")], ["own", t("Own look")]], own ? "own" : "all", (v) => {
        if (v === "own") A.setGroupStyle(g.id, { preset: st.look.preset === "frosted" ? "dark" : "frosted" }, t("{g} now has its own look", { g: t(g.name) }));
        else A.setGroupStyle(g.id, null, t("{g} follows the look for all groups again", { g: t(g.name) }));
      }, t("Look of this group"), { block: true, fk: "glook-mode" });
      const body = [h("div", { class: "callout" }, DS.icon("info", 16), h("span", null, own ? t("Only {g} uses this look. Other groups keep the look for all groups.", { g: t(g.name) }) : t("This group uses the look for all groups ({x}). Choose “Own look” to change only this group.", { x: t(DS.lookById(st.look.preset)?.name || "Custom") })))];
      if (own) {
        const cur = g.style.preset || st.look.preset;
        body.push(h("div", { class: "theme-grid compact" }, DS.LOOKS.map((L) => {
          const b = h("button", { type: "button", class: "theme-card", role: "radio", "aria-checked": String(cur === L.id), "data-test": "glook-" + L.id, "data-fk": "glook-" + L.id }, DS.themeThumb(L.id, DS.wallpaper(st.wallpaper.id).css, g.color), h("span", { class: "name" }, t(L.name), cur === L.id ? h("span", { class: "tick" }, DS.icon("check", 12)) : null));
          b.addEventListener("click", () => A.setGroupStyle(g.id, { preset: L.id }, t("{g}: own look {x}", { g: t(g.name), x: t(L.name) })));
          return b;
        })));
        const eff = DS.effectiveLook(st, g, 0);
        body.push(live(t("Opacity"), () => eff.opacity, (s, v) => { const gg = DS.findGroup(s, g.id); gg.style = { ...(gg.style || {}), opacity: v }; }, 0, 1, 0.01, pct, "group.style", t("{g}: opacity", { g: t(g.name) }), "g-op"),
          live(t("Blur"), () => eff.blur, (s, v) => { const gg = DS.findGroup(s, g.id); gg.style = { ...(gg.style || {}), blur: v }; }, 0, 40, 1, (v) => v + " px", "group.style", t("{g}: blur", { g: t(g.name) }), "g-blur"));
      }
      return sec(t("Appearance"), opts.desc === false ? null : null, mode, ...body);
    };

    F.groupDanger = (g) => sec(t("Advanced"), null, h("div", { class: "danger-zone" },
      DS.settingRow(t("Delete this group"), t("Its apps move to Unsorted. No file is deleted."), DS.btn(t("Delete group…"), { kind: "danger", icon: "trash", onclick: () => A.deleteGroup(g.id), disabled: g.id === "unsorted" }))));

    /* ======================= look (all groups) ======================= */
    F.lookPresets = (opts = {}) => {
      const st = S();
      const wall = DS.wallpaper(st.wallpaper.id).css;
      const grid = h("div", { class: "theme-grid" + (opts.compact ? " compact" : ""), role: "radiogroup", "aria-label": t("Look for all groups") }, DS.LOOKS.map((L) => {
        const on = st.look.preset === L.id;
        const b = h("button", { type: "button", class: "theme-card", role: "radio", "aria-checked": String(on), "data-test": "look-" + L.id, "data-fk": "look-" + L.id }, DS.themeThumb(L.id, wall), h("span", { class: "name" }, t(L.name), on ? h("span", { class: "tick" }, DS.icon("check", 12)) : null));
        b.addEventListener("pointerenter", () => { if (!on) store.preview((s) => { s.look = { ...s.look, ...L.look, preset: L.id }; }); });
        b.addEventListener("pointerleave", () => store.cancelPreview());
        b.addEventListener("click", () => A.applyLook(L.id));
        return b;
      }));
      const own = st.groups.filter((g) => g.style);
      return sec(opts.title || t("Look for all groups"), t("Hover to preview on the desktop, click to apply. Groups with their own look keep it."), grid,
        own.length ? h("div", { class: "callout" }, DS.icon("palette", 16), h("span", null, t("{n} groups have their own look and are not changed here: {list}", { n: own.length, list: own.map((g) => t(g.name)).join(", ") }))) : null);
    };
    F.lookFine = () => {
      const st = S();
      return sec(t("Fine-tune"), t("Changes apply to every group that follows the look for all groups."),
        live(t("Opacity"), () => st.look.opacity, (s, v) => { s.look.opacity = v; s.look.preset = s.look.preset; }, 0, 1, 0.01, pct, "look.set", t("Opacity changed"), "l-op"),
        live(t("Blur"), () => st.look.blur, (s, v) => { s.look.blur = v; }, 0, 40, 1, (v) => v + " px", "look.set", t("Blur changed"), "l-blur"),
        live(t("Tint"), () => st.look.tint, (s, v) => { s.look.tint = v; }, 0, 0.6, 0.01, pct, "look.set", t("Tint changed"), "l-tint"),
        live(t("Corner radius"), () => st.look.roundness, (s, v) => { s.look.roundness = v; }, 0, 28, 1, (v) => v + " px", "look.set", t("Corner radius changed"), "l-rad"),
        DS.settingRow(t("One colour per group"), t("Off: every group uses one colour."), DS.switch(st.look.perGroupColor, (v) => A.setLook({ perGroupColor: v }, v ? t("Each group has its own colour") : t("One colour for all groups")), t("One colour per group"), "l-pgc")),
        !st.look.perGroupColor ? h("div", { class: "field" }, h("span", { class: "field-label" }, t("Colour for all groups")), DS.swatches(DS.GROUP_COLORS, st.look.color, (c) => A.setLook({ color: c }, t("Colour changed")), t("Colour for all groups"))) : null,
        h("div", { class: "row" }, DS.btn(t("Reset look"), { icon: "rotate-ccw", kind: "subtle", onclick: () => A.resetLook() })));
    };
    F.typography = () => {
      const st = S();
      return sec(t("Text and icons"), null,
        h("div", { class: "field" }, h("span", { class: "field-label" }, t("Icon size")), DS.seg([["s", t("Small")], ["m", t("Medium")], ["l", t("Large")]], st.look.iconSize, (v) => A.setLook({ iconSize: v }, t("Icon size changed")), t("Icon size"), { block: true, fk: "isz" })),
        live(t("Label size"), () => st.look.font, (s, v) => { s.look.font = v; }, 12, 16, 1, (v) => v + " px", "look.set", t("Label size changed"), "l-font"),
        DS.settingRow(t("Show app names"), null, DS.switch(st.look.labels, (v) => A.setLook({ labels: v }, t("App names changed")), t("Show app names"), "l-labels")));
    };

    /* ======================= layout ======================= */
    const LAYOUTS = [["board", "Board", "layout-grid"], ["left", "Left", "panel-left"], ["right", "Right", "panel-left"], ["spread", "Spread", "maximize"], ["center", "Center", "fit"], ["edges", "Edges", "box-dashed"]];
    DS.arrange = function (s, preset) {
      const gap = s.layout.gap, top = 64, maxY = 880;
      const boxes = s.groups.map((g) => ({ g, b: DS.groupBox(s, g) }));
      const cols = []; let col = [], y = top;
      for (const it of boxes) { if (y + it.b.h > maxY && col.length) { cols.push(col); col = []; y = top; } col.push(it); y += it.b.h + gap; }
      if (col.length) cols.push(col);
      const widths = cols.map((c) => Math.max(...c.map((i) => i.b.w)));
      const total = widths.reduce((a, b) => a + b, 0) + gap * (cols.length - 1);
      const usable = 1240;
      let xs = [];
      let x = preset === "right" ? 1600 - 24 - total : preset === "center" ? (1600 - total) / 2 : 24;
      const g2 = preset === "spread" && cols.length > 1 ? Math.max(gap, (usable - total + gap * (cols.length - 1)) / (cols.length - 1)) : gap;
      widths.forEach((w) => { xs.push(x); x += w + g2; });
      if (preset === "edges") { const half = Math.ceil(cols.length / 2); xs = widths.map((w, i) => (i < half ? 24 + widths.slice(0, i).reduce((a, b) => a + b + gap, 0) : 1600 - 24 - widths.slice(i).reduce((a, b) => a + b + gap, 0) + gap)); }
      cols.forEach((c, ci) => { let yy = top; c.forEach((it) => { it.g.x = Math.round(xs[ci]); it.g.y = Math.round(yy); yy += it.b.h + gap; }); });
      if (preset === "right" || preset === "edges" || preset === "center" || preset === "spread") s.widgets.forEach((w, i) => { w.x = preset === "right" ? 24 + (i % 2) * 170 : w.x; });
      s.layout.preset = preset;
    };
    F.layoutPresets = () => {
      const st = S();
      return sec(t("Layout presets"), t("Puts every group back in rows. Widgets stay where they are."), h("div", { class: "layout-grid" }, LAYOUTS.map(([id, name, ic]) => {
        const b = h("button", { type: "button", class: "layout-card", "aria-pressed": String(st.layout.preset === id), "data-fk": "lay-" + id }, h("span", { class: "lay-pic lay-" + id }, h("i"), h("i"), h("i"), h("i")), h("span", null, t(name)));
        b.addEventListener("click", () => store.commit("layout.preset", t("Layout: {x}", { x: t(name) }), (s) => DS.arrange(s, id)));
        return b;
      })));
    };
    F.spacing = () => {
      const st = S();
      return sec(t("Spacing"), null,
        live(t("Space between groups"), () => st.layout.gap, (s, v) => { s.layout.gap = v; }, 8, 64, 2, (v) => v + " px", "layout.set", t("Space between groups changed"), "gap"),
        live(t("Space between icons"), () => st.layout.iconGap, (s, v) => { s.layout.iconGap = v; }, 0, 16, 1, (v) => v + " px", "layout.set", t("Space between icons changed"), "igap"),
        DS.settingRow(t("Snap to other boxes"), t("Shows guides while you drag. Hold Alt to place freely."), DS.switch(st.layout.snap, (v) => A.setLayout({ snap: v }, v ? t("Snapping on") : t("Snapping off")), t("Snap to other boxes"), "snap")));
    };

    /* ======================= widgets ======================= */
    F.widgetPreview = (kind, size, k = 0.62) => {
      const type = DS.widgetType(kind), dim = DS.WIDGET_SIZE[size || type.def];
      const w = { id: "prev-" + kind, kind, size: size || type.def, settings: DS.clone(type.settings) };
      if (kind === "notes") w.settings.text = "Buy milk\nCall Sara";
      const css = DS.panelCss({ ...S().look, colorUsed: "#4a6aa8" });
      return h("div", { class: "wg-prev", style: { backgroundImage: DS.wallpaper(S().wallpaper.id).css } },
        h("div", { class: "wg-prev-box", style: { width: dim.w * k + "px", height: dim.h * k + "px", background: css.background, backdropFilter: css.backdropFilter, borderRadius: "12px", border: css.border } }, DS.widgetFace(w, k)));
    };
    F.widgetGallery = (opts = {}) => {
      const st = S();
      const q = (ctx.ui.wq || "").toLowerCase(), cat = ctx.ui.wcat || "all";
      const list = DS.WIDGET_TYPES.filter((w) => (cat === "all" || w.cat === cat) && (!q || (t(w.name) + " " + w.name + " " + t(w.desc)).toLowerCase().includes(q)));
      const search = h("div", { class: "search" }, DS.icon("search", 16), h("input", { class: "input", type: "search", placeholder: t("Search widgets"), value: ctx.ui.wq || "", "aria-label": t("Search widgets"), "data-fk": "wq" }));
      search.querySelector("input").addEventListener("input", (e) => { ctx.ui.wq = e.target.value; ctx.rerender(); });
      const cats = h("div", { class: "chips", role: "tablist", "aria-label": t("Widget categories") }, DS.WIDGET_CATS.map(([id, n]) => h("button", { type: "button", class: "chip", role: "tab", "aria-selected": String(cat === id), "data-fk": "wcat-" + id, onclick: () => { ctx.ui.wcat = id; ctx.rerender(); } }, t(n))));
      const cards = list.map((w) => {
        const active = st.widgets.filter((x) => x.kind === w.kind).length;
        return h("article", { class: "wg-card" + (opts.compact ? " compact" : ""), "data-test": "gallery-" + w.kind },
          F.widgetPreview(w.kind, opts.compact ? "s" : w.def === "l" ? "m" : w.def, opts.compact ? 0.5 : 0.62),
          h("div", { class: "wg-body" },
            h("div", { class: "wg-title" }, h("h3", { class: "t-section" }, t(w.name)), active ? h("span", { class: "badge success" }, DS.icon("check", 12), t("{n} on desktop", { n: active })) : null),
            opts.compact ? null : h("p", { class: "t-desc" }, t(w.desc)),
            h("div", { class: "wg-foot" }, h("span", { class: "t-meta" }, t("Sizes") + ": " + w.sizes.map((s) => s.toUpperCase()).join(" · ")),
              DS.btn(active ? t("Add another") : t("Add"), { kind: active ? "" : "primary", icon: "plus", onclick: () => { const id = A.addWidget(w.kind); ctx.onWidgetAdded && ctx.onWidgetAdded(id); } }))));
      });
      return h("div", { class: "wg-gallery" }, opts.noSearch ? null : h("div", { class: "wg-tools" }, search, cats), cards.length ? h("div", { class: "wg-grid" + (opts.compact ? " compact" : "") }, cards) : h("div", { class: "empty" }, DS.icon("search", 28), h("span", null, t("No widget matches “{q}”.", { q: ctx.ui.wq }))));
    };
    F.widgetSettings = (w) => {
      const type = DS.widgetType(w.kind), s = w.settings;
      const set = (patch, label) => A.updateWidget(w.id, patch, label);
      const rows = [];
      if (w.kind === "clock") rows.push(h("div", { class: "field" }, h("span", { class: "field-label" }, t("Face")), DS.seg([["digital", t("Digital")], ["analog", t("Analog")], ["minimal", t("Minimal")]], s.face, (v) => set({ face: v }, t("Clock face: {x}", { x: v })), t("Clock face"), { block: true, fk: "cface" })),
        DS.settingRow(t("12-hour time"), null, DS.switch(s.h12, (v) => set({ h12: v }), t("12-hour time"), "h12")), DS.settingRow(t("Show seconds"), null, DS.switch(s.seconds, (v) => set({ seconds: v }), t("Show seconds"), "secs")),
        h("div", { class: "field" }, h("span", { class: "field-label" }, t("Second city")), DS.select([["", t("None")], ["London", t("London")], ["Dubai", t("Dubai")], ["Tokyo", t("Tokyo")]], s.city, (v) => set({ city: v }), t("Second city"), "city")));
      if (w.kind === "calendar") rows.push(DS.settingRow(t("Show the Hijri date"), null, DS.switch(s.hijri, (v) => set({ hijri: v }), t("Show the Hijri date"), "hijri")));
      if (w.kind === "weather") rows.push(h("div", { class: "field" }, h("span", { class: "field-label" }, t("City")), DS.select([["Baghdad", t("Baghdad")], ["Basra", t("Basra")], ["Erbil", t("Erbil")], ["London", t("London")]], s.city, (v) => set({ city: v }, t("Weather city: {x}", { x: t(v) })), t("City"), "wcity")),
        h("div", { class: "field" }, h("span", { class: "field-label" }, t("Units")), DS.seg([["c", "°C"], ["f", "°F"]], s.unit, (v) => set({ unit: v }), t("Units"), { fk: "unit" })));
      if (w.kind === "folder") rows.push(
        h("div", { class: "callout" }, DS.icon("info", 16), h("span", null, t("A Folder View shows the files inside a folder. It is not a desktop group: nothing is moved, and desktop icons are not affected."))),
        h("div", { class: "field" }, h("span", { class: "field-label" }, t("Folder")), DS.select([["Downloads", t("Downloads")], ["Documents", t("Documents")], ["Pictures", t("Pictures")], ["Projects", "Projects"]], s.folder, (v) => set({ folder: v }, t("Folder View shows {x}", { x: t(v) })), t("Folder"), "ffolder")),
        h("div", { class: "field" }, h("span", { class: "field-label" }, t("Sort by")), DS.seg([["name", t("Name")], ["date", t("Date")], ["size", t("Size")], ["type", t("Type")]], s.by, (v) => set({ by: v }, t("Folder sorted by {x}", { x: t(v === "date" ? "Date modified" : v[0].toUpperCase() + v.slice(1)) })), t("Sort by"), { block: true, fk: "fby" })),
        h("div", { class: "field" }, h("span", { class: "field-label" }, t("Direction")), DS.seg([[false, t("Ascending"), "sort-asc"], [true, t("Descending"), "sort-desc"]], s.desc, (v) => set({ desc: v }, v ? t("Descending") : t("Ascending")), t("Direction"), { block: true, fk: "fdir" })),
        DS.settingRow(t("Folders first"), null, DS.switch(s.foldersFirst, (v) => set({ foldersFirst: v }), t("Folders first"), "ffirst")));
      if (w.kind === "notes") {
        const ta = h("textarea", { class: "textarea", "aria-label": t("Note text"), "data-fk": "ntext" }, s.text);
        ta.addEventListener("change", () => set({ text: ta.value }, t("Note edited")));
        rows.push(h("div", { class: "field" }, h("span", { class: "field-label" }, t("Kind")), DS.seg([["text", t("Text")], ["checklist", t("Checklist")]], s.mode, (v) => set({ mode: v }), t("Kind"), { block: true, fk: "nmode" })), h("div", { class: "field" }, h("label", null, t("Text, one item per line")), ta));
      }
      if (w.kind === "sysmon") rows.push(h("p", { class: "t-desc" }, t("Updates every 2 seconds and pauses during full-screen games.")));
      if (w.kind === "hardware") rows.push(h("p", { class: "t-desc" }, t("Read once when the app starts. Nothing is sent anywhere.")));
      if (w.kind === "mixer") rows.push(h("p", { class: "t-desc" }, t("Lists apps that are playing sound right now.")));
      const sizeSeg = DS.seg(type.sizes.map((x) => [x, { s: t("Small"), m: t("Medium"), l: t("Large") }[x]]), w.size, (v) => A.setWidget(w.id, { size: v }, t("{w} size {s}", { w: t(type.name), s: v.toUpperCase() }), "widget.resize"), t("Size"), { block: true, fk: "wsize" });
      return [
        sec(t("Content"), null, ...rows),
        sec(t("Size"), null, sizeSeg),
        sec(t("Appearance"), null, DS.settingRow(t("Glass background"), t("Off: only the content shows on the wallpaper."), DS.switch(!w.plain, (v) => A.setWidget(w.id, { plain: !v }, t("Widget background changed"), "widget.style"), t("Glass background"), "wglass")),
          h("div", { class: "field" }, h("span", { class: "field-label" }, t("Look")), DS.select([["", t("Same as groups")], ...DS.LOOKS.map((L) => [L.id, t(L.name)])], w.style?.preset || "", (v) => A.setWidget(w.id, { style: v ? { preset: v } : null }, t("Widget look changed"), "widget.style"), t("Look"), "wlook"))),
        sec(t("Behaviour"), null, DS.settingRow(t("Lock position"), t("Stops accidental drags."), DS.switch(!!w.locked, (v) => A.setWidget(w.id, { locked: v }, v ? t("Widget locked") : t("Widget unlocked"), "widget.edit"), t("Lock position"), "wlock"))),
        sec(t("Remove"), null, DS.settingRow(t("Remove this widget"), t("You can undo it right after."), DS.btn(t("Remove widget"), { kind: "danger", icon: "trash", onclick: () => { A.removeWidget(w.id); ctx.onRemoved && ctx.onRemoved(); } }))),
      ];
    };

    /* ======================= notch & island ======================= */
    F.islandPreview = (opts = {}) => {
      const st = S(), wall = DS.wallpaper(st.wallpaper.id);
      const stage = h("div", { class: "isl-stage" + (opts.large ? " large" : ""), style: { backgroundImage: wall.css } }, h("div", { class: "isl-stage-bar" }));
      const el = DS.islandEl(st.island, ctx.ui.live || "idle", opts.large ? 1.7 : 0.9, wall, { showOff: true });
      if (el) stage.append(el);
      if (st.island.mode === "island") stage.append(h("span", { class: "isl-gap-note" }, t("gap")));
      return stage;
    };
    F.liveStates = () => h("div", { class: "live-grid", role: "radiogroup", "aria-label": t("Simulate a live activity") }, DS.LIVE_STATES.map(([id, n, ic]) => {
      const b = h("button", { type: "button", class: "chip", role: "radio", "aria-checked": String((ctx.ui.live || "idle") === id), "aria-pressed": String((ctx.ui.live || "idle") === id), "data-test": "live-" + id, "data-fk": "live-" + id }, DS.icon(ic, 14), t(n));
      b.addEventListener("click", () => { ctx.ui.live = id; ctx.onLive ? ctx.onLive(id) : ctx.rerender(); });
      return b;
    }));
    F.islandSection = (tab) => {
      const st = S(), isl = st.island, off = isl.mode === "off";
      const c = isl.content;
      const content = {
        style: () => [DS.islandModePicker(isl.mode, (m) => A.setIsland({ mode: m })), off ? h("p", { class: "t-desc" }, t("Turned off. Pick Notch or Island to show it again.")) : null],
        appearance: () => [
          h("div", { class: "field" }, h("span", { class: "field-label" }, t("Material")), DS.seg([["solid", t("Solid")], ["glass", t("Glass")], ["transparent", t("Transparent")]], isl.style, (v) => A.setIsland({ style: v }, t("Material: {x}", { x: t(v[0].toUpperCase() + v.slice(1)) })), t("Material"), { block: true, fk: "imat" })),
          live(t("Opacity"), () => isl.opacity, (s, v) => { s.island.opacity = v; }, 0.2, 1, 0.01, pct, "island.set", t("Notch & Island opacity"), "iop"),
          live(t("Width"), () => isl.width, (s, v) => { s.island.width = v; }, 0.8, 1.4, 0.05, (v) => Math.round(v * 100) + "%", "island.set", t("Notch & Island width"), "iw"),
          DS.settingRow(t("Colours from the wallpaper"), t("Picks a background that matches your wallpaper."), DS.switch(isl.wallColors, (v) => A.setIsland({ wallColors: v }, t("Colours from the wallpaper")), t("Colours from the wallpaper"), "iwc")),
          isl.wallColors ? null : h("div", { class: "row" }, h("div", { class: "field grow" }, h("span", { class: "field-label" }, t("Background")), colorInput(isl.bg, (v) => A.setIsland({ bg: v }, t("Background colour")), t("Background colour"))), h("div", { class: "field grow" }, h("span", { class: "field-label" }, t("Text")), colorInput(isl.text, (v) => A.setIsland({ text: v }, t("Text colour")), t("Text colour"))))],
        content: () => [["time", "Time"], ["weather", "Weather"], ["media", "Music and media"], ["battery", "Battery (laptops)"], ["timer", "Timer"]].map(([key, n]) => DS.settingRow(t(n), null, DS.switch(c[key], (v) => A.setIslandContent(key, v), t(n), "ic-" + key))),
        live: () => [h("p", { class: "t-desc" }, t("Try what it shows when something happens. This only changes the preview.")), F.liveStates(),
          ...[["mic", "Microphone in use"], ["camera", "Camera in use"], ["lang", "Keyboard language"], ["caps", "Caps Lock"]].map(([key, n]) => DS.settingRow(t("Show when: {x}", { x: t(n) }), null, DS.switch(c[key], (v) => A.setIslandContent(key, v), t(n), "ic-" + key)))],
        behavior: () => [DS.settingRow(t("Open when the pointer is over it"), null, DS.switch(isl.hoverExpand, (v) => A.setIsland({ hoverExpand: v }), t("Open when the pointer is over it"), "ihov")),
          DS.settingRow(t("Hide automatically"), t("Slides away until the pointer reaches the top edge."), DS.switch(isl.autoHide, (v) => A.setIsland({ autoHide: v }), t("Hide automatically"), "iah")),
          DS.settingRow(t("Stay above open apps"), null, DS.switch(isl.onTop, (v) => A.setIsland({ onTop: v }), t("Stay above open apps"), "itop")),
          DS.settingRow(t("Hide in full-screen games"), null, DS.switch(isl.hideFullscreen, (v) => A.setIsland({ hideFullscreen: v }), t("Hide in full-screen games"), "ifs"))],
        shortcuts: () => [DS.settingRow(t("Hide over the current app"), t("Press it again to bring it back."), h("span", { class: "kbd" }, isl.shortcut)), h("p", { class: "t-desc" }, t("Shortcuts can be changed in Settings › Keyboard shortcuts."))],
      };
      return h("div", { class: "section isl-sec" + (off && tab !== "style" ? " is-off" : "") }, (content[tab] || content.style)());
    };
    const colorInput = (v, on, label) => { const i = h("input", { type: "color", value: v, "aria-label": label }); i.addEventListener("change", () => on(i.value)); return i; };
    F.ISLAND_TABS = [["style", "Style", "island"], ["appearance", "Appearance", "palette"], ["content", "Content", "layers"], ["live", "Live Activities", "activity"], ["behavior", "Behavior", "sliders"], ["shortcuts", "Shortcuts", "keyboard"]];

    /* ======================= wallpaper ======================= */
    F.wallpapers = (opts = {}) => {
      const st = S(), cur = DS.wallpaper(st.wallpaper.id);
      const kind = ctx.ui.wallKind || "all";
      const list = [...DS.WALLPAPERS, ...(ctx.ui.imported || [])].filter((w) => kind === "all" || w.kind === kind);
      const grid = h("div", { class: "wall-grid" + (opts.compact ? " compact" : ""), role: "radiogroup", "aria-label": t("Wallpapers") }, list.map((w) => {
        const b = h("button", { type: "button", class: "wall-card", role: "radio", "aria-checked": String(w.id === cur.id), "data-test": "wall-" + w.id, "data-fk": "wall-" + w.id }, h("span", { class: "wall-thumb" + (w.kind === "video" ? " is-video" : ""), style: { backgroundImage: w.css } }, w.kind === "video" ? h("span", { class: "badge" }, DS.icon("video", 12), t("Video")) : null),
          h("span", { class: "wall-name" }, h("span", null, t(w.name)), w.id === cur.id ? h("span", { class: "tick" }, DS.icon("check", 12)) : null));
        b.addEventListener("click", () => A.setWallpaper(w.id));
        return b;
      }));
      const importBtn = DS.btn(t("Import picture or video…"), { icon: "upload", onclick: async () => {
        const ok = await DS.dialog({ title: t("Import a wallpaper"), body: t("In the app this opens the Windows file picker. Here it adds a sample picture."), icon: "upload", confirm: t("Add sample") });
        if (!ok) return;
        const n = (ctx.ui.imported || []).length + 1;
        const base = DS.WALLPAPERS[(n + 2) % DS.WALLPAPERS.length];
        ctx.ui.imported = [...(ctx.ui.imported || []), { ...base, id: "imp-" + n, name: t("My picture {n}", { n }), kind: "image" }];
        DS.WALLPAPERS.push(ctx.ui.imported[ctx.ui.imported.length - 1]);
        A.setWallpaper("imp-" + n);
      } });
      return [
        opts.current === false ? null : sec(t("Current wallpaper"), null, h("div", { class: "wall-current" }, h("div", { class: "wall-hero" + (cur.kind === "video" ? " is-video" : ""), style: { backgroundImage: cur.css } }), h("div", { class: "wall-info" }, h("b", null, t(cur.name)), h("span", { class: "t-desc" }, (cur.kind === "video" ? t("Video") : t("Picture")) + " · " + cur.res), cur.kind === "video" ? h("span", { class: "t-desc" }, t("Motion pauses during games.")) : null))),
        sec(t("Choose a wallpaper"), null, h("div", { class: "row wrap" }, DS.seg([["all", t("All")], ["image", t("Pictures")], ["video", t("Videos")]], kind, (v) => { ctx.ui.wallKind = v; ctx.rerender(); }, t("Wallpaper type"), { fk: "wkind" }), h("span", { class: "grow" }), importBtn), grid),
        sec(t("Fit and appearance"), t("These settings belong to this wallpaper."),
          h("div", { class: "field" }, h("span", { class: "field-label" }, t("Fit")), DS.seg([["fill", t("Fill")], ["fit", t("Fit")], ["stretch", t("Stretch")], ["center", t("Center")]], st.wallpaper.fit, (v) => A.setWallpaperOpt({ fit: v }, t("Wallpaper fit: {x}", { x: t(v[0].toUpperCase() + v.slice(1)) })), t("Fit"), { block: true, fk: "wfit" })),
          live(t("Darken"), () => st.wallpaper.dim, (s, v) => { s.wallpaper.dim = v; }, 0, 0.6, 0.01, pct, "wallpaper.set", t("Wallpaper darkened"), "wdim")),
      ];
    };

    /* ======================= profiles ======================= */
    F.profiles = () => {
      const st = S();
      const cards = st.profiles.list.map((p) => {
        const on = st.profiles.active === p.id;
        const wall = DS.wallpaper(on ? st.wallpaper.id : p.data?.wallpaper?.id || p.wall);
        return h("article", { class: "prof-card" + (on ? " is-active" : ""), "data-test": "profile-" + p.id },
          h("div", { class: "prof-thumb", style: { backgroundImage: wall.css } }, h("span", { class: "pt-g" }), h("span", { class: "pt-g b" }), h("span", { class: "pt-w" }), on ? h("span", { class: "badge accent prof-on" }, DS.icon("check", 12), t("Active")) : null),
          h("div", { class: "prof-body" }, h("h3", { class: "t-section" }, t(p.name)), h("p", { class: "t-desc" }, t(p.desc || ""))),
          h("div", { class: "prof-actions" },
            on ? DS.btn(t("In use"), { kind: "subtle", disabled: true }) : DS.btn(t("Switch to this"), { kind: "primary", onclick: () => A.switchProfile(p.id) }),
            DS.iconBtn("pencil", t("Rename {p}", { p: t(p.name) }), async () => { const n = await DS.prompt({ title: t("Rename profile"), label: t("Profile name"), value: t(p.name) }); if (n) A.renameProfile(p.id, n); }),
            DS.iconBtn("copy", t("Duplicate {p}", { p: t(p.name) }), () => A.createProfile(t("{p} copy", { p: t(p.name) }), p.id)),
            DS.iconBtn("trash", t("Delete {p}", { p: t(p.name) }), () => A.deleteProfile(p.id), { disabled: on })));
      });
      return [
        h("div", { class: "callout" }, DS.icon("info", 16), h("div", null, h("b", null, t("What a profile keeps: ")), t("groups and the apps in them, widgets, the look, the wallpaper, Notch & Island and the layout. Your files and shortcuts are the same in every profile."))),
        h("div", { class: "prof-grid" }, cards, h("button", { type: "button", class: "prof-new", "data-test": "profile-new", onclick: async () => { const n = await DS.prompt({ title: t("New profile"), body: t("It starts as a copy of the profile you use now."), label: t("Profile name"), confirm: t("Create profile"), icon: "users" }); if (n) A.createProfile(n, st.profiles.active); } }, DS.icon("plus", 22), h("span", null, t("New profile")))),
      ];
    };

    /* ======================= settings ======================= */
    F.SETTINGS = [
      ["general", "General", "settings"], ["integration", "Desktop Integration", "monitor"], ["appearance", "App Appearance", "palette"], ["keys", "Keyboard Shortcuts", "keyboard"],
      ["perf", "Performance", "gauge"], ["io", "Import & Export", "download"], ["updates", "Updates", "refresh"], ["diag", "Diagnostics", "activity"], ["recovery", "Recovery", "lifebuoy"], ["about", "About", "info"],
    ];
    F.settingsSection = (id) => {
      const st = S(), s = st.settings;
      const sw = (key, title, desc) => DS.settingRow(t(title), desc ? t(desc) : null, DS.switch(s[key], (v) => A.setSetting(key, v, t(title)), t(title), "set-" + key));
      const map = {
        general: () => [sw("startWithWindows", "Start with Windows"), sw("closeToTray", "Closing the window keeps it in the tray"),
          DS.settingRow(t("Language"), t("The prototype shows English and Arabic."), DS.select([["en", "English"], ["ar", "العربية"]], DS.lang, (v) => ctx.setLang && ctx.setLang(v), t("Language"), "set-lang"))],
        integration: () => [sw("keepTidy", "Keep icons tidy", "Icons moved by mistake go back to their group."), sw("newIconsToGroups", "Put new icons into groups", "Uses each group’s auto-sort rules."),
          sw("editDoubleClick", "Double-click a group on the desktop to edit it"), sw("hideIconsDoubleClick", "Double-click empty desktop to hide icons")],
        appearance: () => [DS.settingRow(t("App theme"), t("Only this window. Groups and widgets have their own look."), DS.seg([["dark", t("Dark")], ["light", t("Light")]], s.appTheme, (v) => { A.setSetting("appTheme", v, t("App theme")); document.documentElement.dataset.theme = v; }, t("App theme"), { fk: "apptheme" })),
          DS.settingRow(t("Reduce motion"), t("Turns off animations in this window."), DS.switch(document.documentElement.dataset.motion === "off", (v) => { document.documentElement.dataset.motion = v ? "off" : ""; }, t("Reduce motion"), "set-motion"))],
        keys: () => [["search", "Quick search"], ["clean", "Clean screen"], ["note", "New note"], ["island", "Hide Notch & Island"]].map(([k, n]) => DS.settingRow(t(n), null, h("span", { class: "kbd" }, s.shortcuts[k]))),
        perf: () => [DS.settingRow(t("Effects"), t("Auto goes lighter on slower PCs."), DS.seg([["auto", t("Auto")], ["high", t("High")], ["low", t("Low")]], s.effects, (v) => A.setSetting("effects", v, t("Effects")), t("Effects"), { fk: "fx" })), sw("pauseInGames", "Pause moving wallpapers and widgets in games")],
        io: () => [DS.settingRow(t("Export look"), t("Colours, groups’ look, widgets, notch and wallpaper. No icon positions, no file paths."), DS.btn(t("Export…"), { icon: "download", onclick: () => DS.toast(t("Look exported (simulated)"), { kind: "info" }) })),
          DS.settingRow(t("Import look"), null, DS.btn(t("Import…"), { icon: "upload", onclick: () => DS.toast(t("Nothing imported in the prototype"), { kind: "info" }) }))],
        updates: () => [sw("autoUpdate", "Update automatically"), DS.settingRow(t("Version 0.2.0 (prototype)"), t("You have the latest version."), DS.btn(t("Check now"), { icon: "refresh", onclick: (e) => { const b = e.currentTarget; b.classList.add("is-loading"); setTimeout(() => { b.classList.remove("is-loading"); DS.toast(t("You have the latest version.")); }, 900); } }))],
        diag: () => [sw("diagnostics", "Keep a detailed log", "Stays on this PC. Has no file names."), DS.settingRow(t("Save a problem report"), null, DS.btn(t("Save report…"), { icon: "download", onclick: () => DS.toast(t("Report saved (simulated)"), { kind: "info" }) }))],
        recovery: () => [h("div", { class: "callout warn" }, DS.icon("alert", 16), h("span", null, t("These actions change many things at once. Each one asks first and can be undone."))),
          h("div", { class: "danger-zone" },
            DS.settingRow(t("Re-sort icons"), t("Applies the auto-sort rules again. Apps you placed by hand stay."), DS.btn(t("Re-sort…"), { kind: "danger", icon: "refresh", onclick: () => A.resortIcons() })),
            DS.settingRow(t("Reset settings"), t("Layout, look, notch & island and wallpaper go back to the defaults. Groups and widgets stay."), DS.btn(t("Reset…"), { kind: "danger", icon: "rotate-ccw", onclick: () => A.resetSettings() })),
            DS.settingRow(t("Restore original desktop"), t("Puts every icon back where it was before Desktop Studio."), DS.btn(t("Restore…"), { kind: "danger", icon: "lifebuoy", onclick: () => A.restoreOriginal() })),
            DS.settingRow(t("Delete a group or remove a widget"), t("Select it on the desktop and use Delete, or its menu. Both can be undone."), null))],
        about: () => [h("p", { class: "t-desc" }, t("Desktop Studio by Nezero Studio. Design prototype for usability testing. Mock data only; nothing on this PC is changed."))],
      };
      return (map[id] || map.general)();
    };
    /** Every setting with its words, for settings search. */
    F.settingsIndex = () => F.SETTINGS.flatMap(([id, n]) => { const box = h("div", null, ...F.settingsSection(id)); return [...box.querySelectorAll(".row-setting .t-label")].map((el) => ({ id, section: n, label: el.textContent })); });

    return F;
  };
})();
