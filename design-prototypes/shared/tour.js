/* Optional onboarding: a first-run choice (Quick Setup / Customize Manually / Explore) and a skippable,
   restartable tour. Turned off by the test runner for the first test round (config: onboarding=false). */
(function () {
  const h = DS.h, t = DS.t;
  DS.createTour = function ({ key, steps, onQuickSetup }) {
    let i = 0, ring, pop;
    const close = () => { ring?.remove(); pop?.remove(); ring = pop = null; document.removeEventListener("keydown", esc, true); };
    const esc = (e) => { if (e.key === "Escape") { e.stopPropagation(); close(); } };
    function show() {
      close();
      const st = steps[i];
      if (st.before) st.before();
      setTimeout(() => {
        const target = document.querySelector(st.sel);
        const r = target ? target.getBoundingClientRect() : { left: innerWidth / 2 - 100, top: innerHeight / 2 - 40, width: 200, height: 80, right: innerWidth / 2 + 100, bottom: innerHeight / 2 + 40 };
        ring = h("div", { class: "tour-ring", style: { left: r.left - 6 + "px", top: r.top - 6 + "px", width: r.width + 12 + "px", height: r.height + 12 + "px" } });
        pop = h("div", { class: "tour-pop", role: "dialog", "aria-label": t("Tour") },
          h("div", { class: "t-meta" }, t("Step {a} of {b}", { a: i + 1, b: steps.length })),
          h("h2", { class: "t-section" }, t(st.title)), h("p", { class: "t-desc" }, t(st.body)),
          h("div", { class: "dialog-actions" }, DS.btn(t("Skip tour"), { kind: "subtle", onclick: close }), i > 0 ? DS.btn(t("Back"), { onclick: () => { i--; show(); } }) : null,
            DS.btn(i === steps.length - 1 ? t("Done") : t("Next"), { kind: "primary", onclick: () => { if (i === steps.length - 1) close(); else { i++; show(); } } })));
        document.body.append(ring, pop);
        const pr = pop.getBoundingClientRect();
        let top = r.bottom + 14, left = r.left;
        if (top + pr.height > innerHeight - 8) top = Math.max(8, r.top - pr.height - 14);
        if (top < 8) top = 8;
        left = Math.max(8, Math.min(left, innerWidth - pr.width - 8));
        pop.style.top = top + "px"; pop.style.left = left + "px";
        pop.querySelector(".btn.primary").focus();
        document.addEventListener("keydown", esc, true);
      }, 60);
    }
    return {
      start() { i = 0; show(); },
      async welcome(force) {
        if (!force && localStorage.getItem(key + ":welcomed")) return;
        localStorage.setItem(key + ":welcomed", "1");
        const choice = await new Promise((res) => {
          const opt = (id, icon, title, desc) => { const b = h("button", { type: "button", class: "welcome-opt", "data-test": "welcome-" + id }, DS.icon(icon, 22), h("span", null, h("b", null, t(title)), h("span", { class: "t-desc" }, t(desc)))); b.addEventListener("click", () => { scrim.remove(); res(id); }); return b; };
          const scrim = h("div", { class: "dialog-scrim" }, h("div", { class: "dialog", role: "dialog", "aria-modal": "true", "aria-label": t("Welcome to Desktop Studio") },
            h("h2", { class: "t-panel" }, t("Welcome to Desktop Studio")), h("p", { class: "t-desc" }, t("Your desktop icons are sorted into groups. Nothing on your PC is moved until you say so.")),
            h("div", { class: "welcome-list" }, opt("quick", "wand", "Quick Setup", "Pick a look and a layout in two steps."), opt("manual", "pencil", "Customize Manually", "Start editing the desktop right away."), opt("tour", "sparkle", "Explore", "A short tour of the four main things.")),
            h("div", { class: "dialog-actions" }, DS.btn(t("Skip"), { kind: "subtle", onclick: () => { scrim.remove(); res("skip"); } }))));
          document.body.append(scrim);
          scrim.querySelector(".welcome-opt").focus();
        });
        if (choice === "tour") this.start();
        if (choice === "quick" && onQuickSetup) onQuickSetup();
      },
    };
  };
})();
