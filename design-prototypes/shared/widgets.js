/* Widget faces (mock content). DS.widgetFace(widget, k, api) returns the inner DOM for a widget box.
   k is the canvas scale (1 = real size); text never goes below 12px. api.update(settingsPatch, label) commits a change. */
(function () {
  const h = DS.h, t = DS.t;
  const px = (v, k, min = 12) => Math.max(min, Math.round(v * k)) + "px";
  const now = () => new Date(2026, 11, 14, 9, 41, 0);   // fixed mock time so screenshots and tests are stable
  const pad = (n) => String(n).padStart(2, "0");
  const loc = () => (DS.lang === "ar" ? "ar-IQ-u-nu-latn" : "en-GB");

  const faces = {
    clock(w, k) {
      const d = now(), s = w.settings;
      const hh = s.h12 ? ((d.getHours() + 11) % 12) + 1 : d.getHours();
      const time = `${s.h12 ? hh : pad(hh)}:${pad(d.getMinutes())}${s.seconds ? ":" + pad(d.getSeconds()) : ""}`;
      const date = d.toLocaleDateString(loc(), { weekday: "long", day: "numeric", month: "long" });
      if (s.face === "analog") {
        const a = (deg, len, wd) => `<line x1="50" y1="50" x2="${50 + len * Math.sin(deg * Math.PI / 180)}" y2="${50 - len * Math.cos(deg * Math.PI / 180)}" stroke="currentColor" stroke-width="${wd}" stroke-linecap="round"/>`;
        const ticks = Array.from({ length: 12 }, (_, i) => `<circle cx="${50 + 40 * Math.sin(i * 30 * Math.PI / 180)}" cy="${50 - 40 * Math.cos(i * 30 * Math.PI / 180)}" r="${i % 3 ? 1.2 : 2}" fill="currentColor" opacity=".7"/>`).join("");
        return h("div", { class: "wf wf-clock analog" }, h("div", { class: "dial", html: `<svg viewBox="0 0 100 100"><circle cx="50" cy="50" r="46" fill="none" stroke="currentColor" stroke-opacity=".25" stroke-width="2"/>${ticks}${a(d.getHours() * 30 + d.getMinutes() / 2, 24, 4)}${a(d.getMinutes() * 6, 34, 3)}<circle cx="50" cy="50" r="3" fill="var(--accent,#3d8bff)"/></svg>` }),
          w.size !== "s" ? h("div", { class: "sub", style: { fontSize: px(14, k) } }, date) : null);
      }
      return h("div", { class: "wf wf-clock " + (s.face || "digital") },
        h("div", { class: "big", style: { fontSize: px(w.size === "s" ? 40 : w.size === "l" ? 76 : 58, k, 22) } }, time),
        h("div", { class: "sub", style: { fontSize: px(14, k) } }, date),
        s.city && w.size !== "s" ? h("div", { class: "sub dim", style: { fontSize: px(13, k) } }, `${s.city} ${pad((d.getHours() + 21) % 24)}:${pad(d.getMinutes())}`) : null);
    },
    calendar(w, k) {
      const d = now();
      const month = d.toLocaleDateString(loc(), { month: "long", year: "numeric" });
      if (w.size === "s") return h("div", { class: "wf wf-cal small" },
        h("div", { class: "dow", style: { fontSize: px(13, k) } }, d.toLocaleDateString(loc(), { weekday: "long" })),
        h("div", { class: "day", style: { fontSize: px(54, k, 26) } }, d.getDate()),
        h("div", { class: "sub", style: { fontSize: px(13, k) } }, d.toLocaleDateString(loc(), { month: "long" })),
        w.settings.hijri ? h("div", { class: "sub dim", style: { fontSize: px(12, k) } }, "23 Jumada II 1448") : null);
      const first = new Date(d.getFullYear(), d.getMonth(), 1).getDay();
      const days = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate();
      const cells = [];
      for (let i = 0; i < (first + 6) % 7; i++) cells.push(h("span"));
      for (let i = 1; i <= days; i++) cells.push(h("span", { class: i === d.getDate() ? "today" : "" }, i));
      return h("div", { class: "wf wf-cal" }, h("div", { class: "head", style: { fontSize: px(14, k) } }, month),
        h("div", { class: "grid", style: { fontSize: px(12, k) } }, ["M", "T", "W", "T", "F", "S", "S"].map((x) => h("span", { class: "dim" }, t(x))), cells));
    },
    weather(w, k) {
      const s = w.settings, c = (v) => (s.unit === "f" ? Math.round(v * 1.8 + 32) : v) + "°";
      const fc = [["Mon", 17, "sun"], ["Tue", 15, "cloud-sun"], ["Wed", 12, "cloud-sun"], ["Thu", 16, "sun"]];
      return h("div", { class: "wf wf-weather" },
        h("div", { class: "top" }, h("div", null, h("div", { class: "city", style: { fontSize: px(14, k) } }, t(s.city || "Baghdad")), h("div", { class: "big", style: { fontSize: px(w.size === "s" ? 38 : 48, k, 22) } }, c(18))),
          DS.icon("cloud-sun", Math.max(26, Math.round(52 * k)))),
        h("div", { class: "sub", style: { fontSize: px(13, k) } }, t("Partly cloudy"), " · ", t("H"), " ", c(21), " ", t("L"), " ", c(9)),
        w.size !== "s" ? h("div", { class: "fc", style: { fontSize: px(12, k) } }, fc.map(([d, v, ic]) => h("div", null, h("span", { class: "dim" }, t(d)), DS.icon(ic, Math.max(16, Math.round(20 * k))), h("span", null, c(v))))) : null);
    },
    folder(w, k, api) {
      const s = w.settings;
      const key = { name: (f) => f.name.toLowerCase(), date: (f) => f.date, size: (f) => f.size, type: (f) => f.type }[s.by] || ((f) => f.name);
      let files = DS.FOLDER_FILES.slice().sort((a, b) => { const x = key(a), y = key(b); return (x < y ? -1 : x > y ? 1 : 0) * (s.desc ? -1 : 1); });
      if (s.foldersFirst) files = [...files.filter((f) => f.type === "folder"), ...files.filter((f) => f.type !== "folder")];
      const label = { name: t("Name"), date: t("Date modified"), size: t("Size"), type: t("Type") }[s.by];
      const sortBtn = h("button", { type: "button", class: "wf-sort", "data-test": "folder-sort", "aria-label": t("Sort files") + ": " + label, style: { fontSize: px(12, k) } }, DS.icon(s.desc ? "sort-desc" : "sort-asc", 14), h("span", null, label));
      sortBtn.addEventListener("pointerdown", (e) => e.stopPropagation());
      sortBtn.addEventListener("click", (e) => {
        e.stopPropagation();
        const r = sortBtn.getBoundingClientRect();
        DS.menu([{ title: t("Sort files by") }, ...[["name", t("Name")], ["date", t("Date modified")], ["size", t("Size")], ["type", t("Type")]].map(([v, l]) => ({ label: l, icon: s.by === v ? "check" : null, test: "sort-" + v, onclick: () => api.update({ by: v }, t("Folder sorted by {x}", { x: l })) })),
          "-", { label: t("Ascending"), icon: !s.desc ? "check" : null, onclick: () => api.update({ desc: false }, t("Ascending")) }, { label: t("Descending"), icon: s.desc ? "check" : null, onclick: () => api.update({ desc: true }, t("Descending")) }], r.left, r.bottom + 4);
      });
      const list = h("div", { class: "files", "data-scroll": "folder-" + w.id, tabindex: "0", "aria-label": t("Files in {x}", { x: s.folder }) },
        files.map((f) => h("div", { class: "file", style: { fontSize: px(12.5, k) }, "data-tip": f.name, "data-trunc": "" }, DS.icon(f.type === "folder" ? "folder" : "note", 15), h("span", { class: "lbl" }, f.name), h("span", { class: "meta" }, s.by === "size" ? DS.fmtBytes(f.size) : s.by === "type" ? f.type.toUpperCase() : DS.fmtDate(f.date)))));
      list.addEventListener("wheel", (e) => e.stopPropagation(), { passive: true });
      return h("div", { class: "wf wf-folder" },
        h("div", { class: "head" }, DS.icon("folder-open", 16), h("span", { class: "name", style: { fontSize: px(13.5, k) } }, t(s.folder)), h("span", { class: "dim count", style: { fontSize: px(12, k) } }, files.length), sortBtn),
        list);
    },
    notes(w, k, api) {
      const s = w.settings;
      const lines = (s.text || "").split("\n").filter(Boolean);
      if (!lines.length) return h("div", { class: "wf wf-notes empty-note", style: { fontSize: px(13, k) } }, t("Empty note. Open it in the inspector to write."));
      if (s.mode === "checklist") return h("div", { class: "wf wf-notes", style: { fontSize: px(13, k) } }, h("div", { class: "nt", style: { fontSize: px(13, k) } }, t("To do")), lines.slice(0, w.size === "s" ? 4 : 9).map((l, i) => h("div", { class: "ck" + (i === 0 ? " done" : "") }, h("span", { class: "box" }), h("span", null, l))));
      return h("div", { class: "wf wf-notes", style: { fontSize: px(13, k) } }, lines.map((l) => h("div", null, l)));
    },
    sysmon(w, k) {
      const parts = [["CPU", 23], ["Memory", 61], ["GPU", 12], ["Disk", 48]];
      return h("div", { class: "wf wf-sys" + (w.size === "s" ? " small" : "") }, parts.map(([n, v], i) => h("div", { class: "bar", style: { fontSize: px(12, k) } }, h("span", { class: "n" }, t(n)), h("span", { class: "track" }, h("span", { class: "fill", style: { width: v + "%", animationDelay: i * 0.4 + "s" } })), h("span", { class: "v" }, v + "%"))));
    },
    hardware(w, k) {
      const rows = [["CPU", "Ryzen 7 7800X3D · 8 cores"], ["GPU", "GeForce RTX 4070 · 12 GB"], ["Memory", "32 GB DDR5"], ["Windows", "Windows 11 Home 25H2"], ["Display", "3840 × 2160 · 150%"]];
      return h("div", { class: "wf wf-hw" }, rows.slice(0, w.size === "l" ? 5 : 4).map(([a, b]) => h("div", { class: "hw", style: { fontSize: px(12.5, k) } }, h("span", { class: "dim" }, t(a)), h("span", { class: "v" }, b))));
    },
    mixer(w, k) {
      const apps = [["spotify", "Spotify", 72], ["chrome", "Google Chrome", 40], ["discord", "Discord", 55], ["valorant", "VALORANT", 30]];
      return h("div", { class: "wf wf-mix" }, apps.slice(0, w.size === "l" ? 4 : 3).map(([ic, n, v]) => h("div", { class: "mx", style: { fontSize: px(12, k) } }, DS.appIcon(ic, Math.max(18, Math.round(22 * k))), h("span", { class: "lbl" }, n), h("span", { class: "track" }, h("span", { class: "fill", style: { width: v + "%" } })), h("span", { class: "v" }, v))));
    },
  };
  DS.widgetFace = (w, k, api) => (faces[w.kind] || faces.clock)(w, k, api || { update() {} });
  DS.widgetType = (kind) => DS.WIDGET_TYPES.find((x) => x.kind === kind);
  DS.WIDGET_ICON = { clock: "clock", calendar: "calendar", weather: "cloud-sun", folder: "folder-open", notes: "note", sysmon: "activity", hardware: "cpu", mixer: "sliders" };
})();
