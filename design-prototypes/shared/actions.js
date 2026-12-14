/* Every change a user can make, shared by both prototypes so the A/B test compares only the UI, never the behaviour.
   Each action is one undoable commit with a stable type id (read by the test tracker) and a toast. */
(function () {
  const t = DS.t;
  const nm = (st, id) => st.apps[id]?.name || id;
  const gname = (g) => (g ? t(g.name) : "");

  DS.createActions = function (store) {
    const S = () => store.state;
    const undoToast = (msg) => DS.toast(msg, { undo: () => store.undo() });
    const A = {
      moveApps(ids, toId, index = -1, { silent = false } = {}) {
        const st = S(), to = DS.findGroup(st, toId);
        if (!to || !ids.length) return;
        const from = DS.groupOf(st, ids[0]);
        if (from && from.id === toId && index < 0) return;
        const label = ids.length === 1 ? t("{a} moved to {g}", { a: nm(st, ids[0]), g: gname(to) }) : t("{n} apps moved to {g}", { n: ids.length, g: gname(to) });
        const reorder = from && from.id === toId;
        store.commit(reorder ? "icon.reorder" : "icon.move", reorder ? t("Reordered {g}", { g: gname(to) }) : label, (s) => DS.moveApps(s, ids, toId, index), { ids, to: toId, from: from?.id });
        if (!silent) undoToast(reorder ? t("Reordered {g}", { g: gname(to) }) : label);
      },
      removeFromGroup(ids) {
        const st = S(), un = st.groups.find((g) => g.id === "unsorted");
        if (!un) return;
        const label = ids.length === 1 ? t("{a} removed from its group", { a: nm(st, ids[0]) }) : t("{n} apps removed from their groups", { n: ids.length });
        store.commit("icon.remove", label, (s) => { DS.moveApps(s, ids, "unsorted"); const u = DS.findGroup(s, "unsorted"); u.pinned = u.pinned.filter((i) => !ids.includes(i)); }, { ids });
        undoToast(label + " · " + t("now in Unsorted"));
      },
      newGroup({ name, x, y, apps = [], icon = "folder", color }) {
        const st = S();
        const id = DS.uid("g");
        const cols = 3;
        const pos = x == null ? DS.freeSpot(st, cols * DS.TILE.w + 16, DS.TILE.head + DS.TILE.h + 8, "left") : { x, y };
        const label = apps.length ? t("Group “{g}” created with {a}", { g: name, a: apps.length === 1 ? nm(st, apps[0]) : apps.length + " " + t("apps") }) : t("Group “{g}” created", { g: name });
        store.commit("group.create", label, (s) => {
          s.groups.push({ id, name, icon, color: color || DS.GROUP_COLORS[s.groups.length % DS.GROUP_COLORS.length], x: Math.round(pos.x), y: Math.round(pos.y), cols, items: [], rules: [], sort: "manual", auto: true, style: null, pinned: [] });
          if (apps.length) DS.moveApps(s, apps, id);
        }, { id, name, apps });
        undoToast(label);
        return id;
      },
      renameGroup(id, name) {
        const g = DS.findGroup(S(), id); if (!g || !name || name === g.name) return;
        const label = t("Renamed “{a}” to “{b}”", { a: t(g.name), b: name });
        store.commit("group.rename", label, (s) => { DS.findGroup(s, id).name = name; }, { id, name });
        DS.toast(label);
      },
      setGroup(id, patch, label, type = "group.edit") {
        store.commit(type, label, (s) => { const g = DS.findGroup(s, id); Object.assign(g, patch); if (patch.sort && patch.sort !== "manual") DS.sortGroup(s, g); }, { id, patch });
      },
      moveGroup(id, x, y) {
        const g = DS.findGroup(S(), id);
        store.commit("group.move", t("Moved {g}", { g: gname(g) }), (s) => { const gg = DS.findGroup(s, id); gg.x = Math.round(x); gg.y = Math.round(y); }, { id });
      },
      resizeGroup(id, cols) {
        const g = DS.findGroup(S(), id); if (!g || g.cols === cols) return;
        store.commit("group.resize", t("{g}: {n} icons per row", { g: gname(g), n: cols }), (s) => { DS.findGroup(s, id).cols = cols; }, { id, cols });
      },
      async deleteGroup(id) {
        const g = DS.findGroup(S(), id); if (!g) return;
        if (id === "unsorted") { DS.toast(t("Unsorted can’t be deleted. It holds apps that have no group."), { kind: "info" }); return; }
        const ok = await DS.dialog({ title: t("Delete the group “{g}”?", { g: t(g.name) }), icon: "trash", danger: true, confirm: t("Delete group"),
          body: t("The group goes away. Its apps are not deleted."),
          bullets: [t("Its {n} apps move to Unsorted.", { n: g.items.length }), t("Files and shortcuts on your desktop stay as they are."), t("You can undo this.")] });
        if (!ok) return;
        const label = t("Deleted group “{g}”", { g: t(g.name) });
        store.commit("group.delete", label, (s) => { const gg = DS.findGroup(s, id); DS.findGroup(s, "unsorted")?.items.push(...gg.items); s.groups = s.groups.filter((x) => x.id !== id); }, { id });
        undoToast(label);
      },
      setGroupStyle(id, patch, label) {
        const g = DS.findGroup(S(), id);
        store.commit("group.style", label || t("Changed the look of {g} only", { g: gname(g) }), (s) => { const gg = DS.findGroup(s, id); gg.style = patch === null ? null : { ...(gg.style || {}), ...patch }; }, { id, patch });
      },
      applyLook(presetId) {
        const p = DS.lookById(presetId);
        store.commit("look.preset", t("Look for all groups: {x}", { x: t(p.name) }), (s) => { s.look = { ...s.look, ...p.look, preset: presetId }; }, { preset: presetId });
        const own = S().groups.filter((g) => g.style).length;
        DS.toast(t("Look for all groups: {x}", { x: t(p.name) }) + (own ? " · " + t("{n} groups keep their own look", { n: own }) : ""), { undo: () => store.undo() });
      },
      setLook(patch, label) { store.commit("look.set", label, (s) => { Object.assign(s.look, patch); }, { patch }); },
      resetLook() { const p = DS.lookById("glass"); store.commit("look.reset", t("Look reset to Glass"), (s) => { s.look = { ...s.look, ...p.look, preset: "glass", color: "#3d8bff" }; }); DS.toast(t("Look reset to Glass"), { undo: () => store.undo() }); },
      setLayout(patch, label) { store.commit("layout.set", label, (s) => { Object.assign(s.layout, patch); }, { patch }); },
      addWidget(kind, pos) {
        const st = S(), type = DS.widgetType(kind), size = type.def, dim = DS.WIDGET_SIZE[size];
        const p = pos || DS.freeSpot(st, dim.w, dim.h, "right");
        const id = DS.uid("w");
        const label = t("{w} widget added", { w: t(type.name) });
        store.commit("widget.add", label, (s) => { s.widgets.push({ id, kind, x: Math.round(Math.min(1600 - dim.w - 8, Math.max(8, p.x))), y: Math.round(Math.min(900 - dim.h - 8, Math.max(40, p.y))), size, settings: DS.clone(type.settings), style: null }); }, { id, kind });
        undoToast(label);
        return id;
      },
      updateWidget(id, patch, label) {
        const w = DS.findWidget(S(), id); if (!w) return;
        store.commit("widget.edit", label || t("{w} updated", { w: t(DS.widgetType(w.kind).name) }), (s) => { Object.assign(DS.findWidget(s, id).settings, patch); }, { id, kind: w.kind, patch });
      },
      setWidget(id, patch, label, type = "widget.edit") {
        const w = DS.findWidget(S(), id); if (!w) return;
        store.commit(type, label, (s) => { Object.assign(DS.findWidget(s, id), patch); }, { id, kind: w.kind, patch });
      },
      removeWidget(id) {
        const w = DS.findWidget(S(), id); if (!w) return;
        const label = t("{w} widget removed", { w: t(DS.widgetType(w.kind).name) });
        store.commit("widget.remove", label, (s) => { s.widgets = s.widgets.filter((x) => x.id !== id); }, { id, kind: w.kind });
        undoToast(label);
      },
      setIsland(patch, label) {
        const before = S().island.mode;
        const names = { off: t("Off"), notch: t("Notch"), island: t("Island") };
        const l = label || (patch.mode && patch.mode !== before ? t("Changed {a} to {b}", { a: names[before], b: names[patch.mode] }) : t("Notch & Island updated"));
        store.commit(patch.mode && patch.mode !== before ? "island.mode" : "island.set", l, (s) => { Object.assign(s.island, patch); }, { patch, from: before });
        if (patch.mode && patch.mode !== before) DS.toast(l, { undo: () => store.undo() });
      },
      setIslandContent(key, val) { store.commit("island.set", t("Notch & Island updated"), (s) => { s.island.content[key] = val; }, { key }); },
      setWallpaper(id) {
        const w = DS.wallpaper(id);
        store.commit("wallpaper.set", t("Wallpaper: {w}", { w: t(w.name) }), (s) => { s.wallpaper.id = id; }, { id });
        DS.toast(t("Wallpaper: {w}", { w: t(w.name) }) + " · " + t("simulated, Windows is not changed"), { undo: () => store.undo() });
      },
      setWallpaperOpt(patch, label) { store.commit("wallpaper.set", label, (s) => { Object.assign(s.wallpaper, patch); }, { patch }); },
      setSetting(key, val, label) { store.commit("settings.set", label || t("Setting changed"), (s) => { s.settings[key] = val; }, { key }); },
      switchProfile(id) {
        const st = S(); if (st.profiles.active === id) return;
        const target = st.profiles.list.find((p) => p.id === id);
        const keys = ["groups", "widgets", "look", "island", "wallpaper", "layout"];
        const label = t("Switched to profile “{p}”", { p: t(target.name) });
        store.commit("profile.switch", label, (s) => {
          const cur = s.profiles.list.find((p) => p.id === s.profiles.active);
          cur.data = Object.fromEntries(keys.map((k) => [k, DS.clone(s[k])]));
          const tg = s.profiles.list.find((p) => p.id === id);
          if (tg.data) keys.forEach((k) => { s[k] = DS.clone(tg.data[k]); });
          else s.wallpaper.id = tg.wall || s.wallpaper.id;
          s.profiles.active = id;
        }, { id });
        DS.toast(label + " · " + t("simulated"), { undo: () => store.undo() });
      },
      createProfile(name, from) {
        const id = DS.uid("p");
        store.commit("profile.create", t("Profile “{p}” created", { p: name }), (s) => {
          const src = from ? s.profiles.list.find((p) => p.id === from) : null;
          const data = from === s.profiles.active || !src?.data ? Object.fromEntries(["groups", "widgets", "look", "island", "wallpaper", "layout"].map((k) => [k, DS.clone(s[k])])) : DS.clone(src.data);
          s.profiles.list.push({ id, name, desc: from ? t("Copy of {p}", { p: t(src.name) }) : t("New set-up"), wall: data.wallpaper.id, data });
        }, { id });
        DS.toast(t("Profile “{p}” created", { p: name }), { undo: () => store.undo() });
        return id;
      },
      renameProfile(id, name) { store.commit("profile.rename", t("Profile renamed to “{p}”", { p: name }), (s) => { s.profiles.list.find((p) => p.id === id).name = name; }); },
      async deleteProfile(id) {
        const st = S(), p = st.profiles.list.find((x) => x.id === id);
        if (st.profiles.active === id) { DS.toast(t("Switch to another profile before deleting this one."), { kind: "info" }); return; }
        const ok = await DS.dialog({ title: t("Delete the profile “{p}”?", { p: t(p.name) }), icon: "trash", danger: true, confirm: t("Delete profile"), body: t("Its groups, widgets, look, wallpaper choice and island settings are removed. Your desktop files are not touched."), bullets: [t("The active profile is not affected."), t("You can undo this.")] });
        if (!ok) return;
        store.commit("profile.delete", t("Deleted profile “{p}”", { p: t(p.name) }), (s) => { s.profiles.list = s.profiles.list.filter((x) => x.id !== id); });
        DS.toast(t("Deleted profile “{p}”", { p: t(p.name) }), { undo: () => store.undo() });
      },
      async resortIcons() {
        const ok = await DS.dialog({ title: t("Sort icons again with the rules?"), icon: "refresh", danger: true, confirm: t("Re-sort icons"),
          body: t("Apps you placed by hand stay where they are. Only apps the rules placed can move."),
          bullets: [t("Unsorted apps that match a group’s rules move into that group."), t("No file is moved, renamed or deleted."), t("You can undo this.")] });
        if (!ok) return;
        const map = { pdf: "work", xlsx: "work", jpg: "media", mp4: "media", setup: "utils" };
        let moved = 0;
        store.commit("icons.resort", t("Icons sorted again"), (s) => {
          const un = DS.findGroup(s, "unsorted"); if (!un) return;
          for (const id of un.items.slice()) { if ((un.pinned || []).includes(id)) continue; const to = map[s.apps[id]?.icon]; if (to && DS.findGroup(s, to)) { un.items = un.items.filter((x) => x !== id); DS.findGroup(s, to).items.push(id); moved++; } }
        });
        DS.toast(t("Icons sorted again · {n} moved", { n: moved }), { undo: () => store.undo() });
      },
      async resetSettings() {
        const ok = await DS.dialog({ title: t("Reset all settings?"), icon: "rotate-ccw", danger: true, confirm: t("Reset settings"), body: t("Layout, look, notch & island and wallpaper go back to the defaults."), bullets: [t("Your groups, the apps in them and your widgets stay."), t("You can undo this.")] });
        if (!ok) return;
        const init = DS.initialState();
        store.commit("settings.reset", t("Settings reset"), (s) => { ["look", "layout", "island", "wallpaper", "settings"].forEach((k) => { s[k] = init[k]; }); s.groups.forEach((g) => (g.style = null)); });
        DS.toast(t("Settings reset"), { undo: () => store.undo() });
      },
      async restoreOriginal() {
        const ok = await DS.dialog({ title: t("Restore your original desktop?"), icon: "lifebuoy", danger: true, confirm: t("Restore desktop"),
          body: t("Every icon goes back to where it was before Desktop Studio, with your Windows icon settings and wallpaper."),
          bullets: [t("Arranging, widgets and the notch switch off."), t("Your groups are kept, so you can turn it back on."), t("In this prototype nothing on Windows changes.")] });
        if (!ok) return;
        store.commit("desktop.restore", t("Original desktop restored (simulated)"), (s) => { s.layout.autoArrange = false; s.island.mode = "off"; });
        DS.toast(t("Original desktop restored (simulated)"), { undo: () => store.undo() });
      },
      openApp(id) { DS.toast(t("Opening {a} (simulated)", { a: nm(S(), id) }), { kind: "info" }); },
    };
    return A;
  };
})();
