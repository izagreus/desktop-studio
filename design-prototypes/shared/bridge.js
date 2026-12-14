/* Test-mode bridge. When a prototype runs inside usability-testing/index.html (an iframe), it reports
   clicks, navigation and every state change to the test runner with postMessage, and obeys its commands
   (reset, load a state, turn tips off). No network, no personal data: only UI events and the mock state. */
(function () {
  DS.bridge = function ({ proto, store, onConfig, getNav }) {
    const inFrame = window.parent && window.parent !== window;
    const post = (msg) => { if (inFrame) window.parent.postMessage({ src: "ds-proto", proto, ...msg }, "*"); };
    const sendState = (why) => post({ type: "state", why, state: store.state, depth: store.depth, nav: getNav ? getNav() : "" });
    store.on((kind, info) => {
      if (kind === "preview") return;
      if (kind === "commit" || kind === "undo" || kind === "redo") post({ type: "cmd", kind, cmd: info.type, label: info.label, meta: info.meta || {} });
      sendState(kind);
    });
    document.addEventListener("pointerdown", (e) => {
      const tg = e.target.closest("button, [role=button], [role=radio], [role=tab], [role=menuitem], a, input, select, .dc-icon, .dc-group, .dc-widget, .isl") || e.target;
      post({ type: "click", canvas: !!e.target.closest(".dc-stage"), what: ((tg.getAttribute && (tg.getAttribute("data-test") || tg.getAttribute("aria-label"))) || tg.textContent || tg.tagName || "").slice(0, 80) });
    }, true);
    window.addEventListener("message", (e) => {
      const m = e.data; if (!m || m.src !== "ds-runner") return;
      if (m.type === "reset") { store.reset(); sendState("reset"); }
      if (m.type === "load") { store.replace(m.state, { reason: "load" }); sendState("load"); }
      if (m.type === "config") onConfig && onConfig(m);
      if (m.type === "ping") sendState("ping");
    });
    DS.reportNav = (where) => post({ type: "nav", where });
    DS.reportInvalid = (what) => post({ type: "invalid", what });
    if (inFrame) { document.documentElement.classList.add("in-test"); setTimeout(() => { post({ type: "ready" }); sendState("ready"); }, 50); }
    return { inFrame, post };
  };
})();
