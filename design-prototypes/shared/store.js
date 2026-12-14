/* State store with real undo/redo. Every change goes through commit(), which snapshots the state before it.
   Live slider drags use preview() and are folded into one undo step by the commit() that ends them.
   Emits events for the UI, toasts and the usability-test bridge. */
(function () {
  const clone = (o) => JSON.parse(JSON.stringify(o));
  DS.clone = clone;
  let seq = 0;
  DS.uid = (p = "id") => `${p}-${Date.now().toString(36)}-${(++seq).toString(36)}`;

  DS.createStore = function ({ key, initial }) {
    const saved = (() => { try { return JSON.parse(localStorage.getItem(key) || "null"); } catch { return null; } })();
    const s = {
      state: saved && saved.v === initial().v ? saved : initial(),
      past: [], future: [], base: null, listeners: new Set(), lastCmd: null,
    };
    const save = () => { try { localStorage.setItem(key, JSON.stringify(s.state)); } catch { /* storage full or blocked: keep working in memory */ } };
    const emit = (kind, info) => s.listeners.forEach((fn) => fn(kind, info || {}));

    const api = {
      get state() { return s.state; },
      get canUndo() { return s.past.length > 0; },
      get canRedo() { return s.future.length > 0; },
      get depth() { return s.past.length; },
      get undoLabel() { return s.past.length ? s.past[s.past.length - 1].label : ""; },
      get redoLabel() { return s.future.length ? s.future[s.future.length - 1].label : ""; },
      on(fn) { s.listeners.add(fn); return () => s.listeners.delete(fn); },
      /** One undoable change. type is a stable id used by the test tracker (e.g. "icon.move"). */
      commit(type, label, fn, meta = {}) {
        const before = s.base || clone(s.state);
        s.base = null;
        fn(s.state);
        s.past.push({ before, label, type });
        if (s.past.length > 200) s.past.shift();
        s.future = [];
        s.lastCmd = { type, label, meta };
        save();
        emit("commit", { type, label, meta });
      },
      /** Live change without a history step (slider drag). The next commit() records the state from before it. */
      preview(fn) {
        if (!s.base) s.base = clone(s.state);
        fn(s.state);
        emit("preview", {});
      },
      cancelPreview() { if (s.base) { s.state = s.base; s.base = null; emit("preview", {}); } },
      undo() {
        if (!s.past.length) return false;
        const e = s.past.pop();
        s.future.push({ after: clone(s.state), label: e.label, type: e.type });
        s.state = e.before; s.base = null;
        save(); emit("undo", { label: e.label, type: e.type });
        return true;
      },
      redo() {
        if (!s.future.length) return false;
        const f = s.future.pop();
        s.past.push({ before: clone(s.state), label: f.label, type: f.type });
        s.state = f.after; s.base = null;
        save(); emit("redo", { label: f.label, type: f.type });
        return true;
      },
      /** Replace everything (reset prototype, reset task, profile switch). Clears history unless keepHistory. */
      replace(next, { keepHistory = false, reason = "reset" } = {}) {
        s.state = clone(next); s.base = null;
        if (!keepHistory) { s.past = []; s.future = []; }
        save(); emit("reset", { reason });
      },
      reset() { api.replace(initial(), { reason: "reset" }); },
      snapshot() { return { state: clone(s.state), depth: s.past.length }; },
    };
    return api;
  };

  /* ---- shared selectors and mutations (used by both prototypes so behaviour is identical) ---- */
  DS.groupOf = (st, appId) => st.groups.find((g) => g.items.includes(appId));
  DS.findGroup = (st, id) => st.groups.find((g) => g.id === id);
  DS.findWidget = (st, id) => st.widgets.find((w) => w.id === id);

  /** Move apps to a group (at index, or the end). Marks them as placed by hand so auto rules leave them alone. */
  DS.moveApps = function (st, ids, toGroupId, index = -1) {
    const to = DS.findGroup(st, toGroupId);
    if (!to) return;
    for (const g of st.groups) {
      g.items = g.items.filter((i) => !ids.includes(i));
      g.pinned = (g.pinned || []).filter((i) => !ids.includes(i));
    }
    const at = index < 0 || index > to.items.length ? to.items.length : index;
    to.items.splice(at, 0, ...ids);
    to.pinned = Array.from(new Set([...(to.pinned || []), ...ids]));
    if (to.sort !== "manual") DS.sortGroup(st, to);
  };
  DS.sortGroup = function (st, g) {
    const name = (id) => (st.apps[id]?.name || "").toLowerCase();
    const type = (id) => st.apps[id]?.type || "";
    if (g.sort === "name") g.items.sort((a, b) => name(a).localeCompare(name(b)));
    if (g.sort === "type") g.items.sort((a, b) => type(a).localeCompare(type(b)) || name(a).localeCompare(name(b)));
  };
  /** Find a free spot for a new box of size w x h on the virtual desktop. */
  DS.freeSpot = function (st, w, h, prefer = "right") {
    const boxes = [...st.groups.map((g) => DS.groupBox(st, g)), ...st.widgets.map((x) => ({ x: x.x, y: x.y, w: DS.WIDGET_SIZE[x.size].w, h: DS.WIDGET_SIZE[x.size].h }))];
    const hit = (x, y) => boxes.some((b) => x < b.x + b.w + 12 && x + w + 12 > b.x && y < b.y + b.h + 12 && y + h + 12 > b.y);
    const xs = []; for (let x = 24; x <= 1600 - w - 16; x += 18) xs.push(x);
    if (prefer === "right") xs.reverse();
    for (let y = 64; y <= 900 - h - 16; y += 18) for (const x of xs) if (!hit(x, y)) return { x, y };
    return { x: 1600 - w - 24, y: 900 - h - 24 };
  };
  DS.TILE = { w: 84, h: 90, head: 36, pad: 8 };
  DS.groupBox = function (st, g) {
    const n = Math.max(1, g.items.length);
    const cols = Math.max(1, g.cols);
    const rows = Math.max(1, Math.ceil(n / cols));
    return { x: g.x, y: g.y, w: cols * DS.TILE.w + DS.TILE.pad * 2, h: DS.TILE.head + rows * DS.TILE.h + DS.TILE.pad };
  };
})();
