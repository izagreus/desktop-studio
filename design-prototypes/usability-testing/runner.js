/* A/B usability test runner. Moderator console on the left, the prototype in an iframe on the right.
   Everything is recorded in this browser only (localStorage). No names, no network. Nothing is invented:
   tables show only what was recorded, and "no data" when nothing was. */
(function () {
  const h = DS.h;
  const KEY = "ds-usability-results-v1";
  const load = () => { try { return JSON.parse(localStorage.getItem(KEY) || "[]"); } catch { return []; } };
  const saveAll = (rows) => localStorage.setItem(KEY, JSON.stringify(rows));
  const PROTO_URL = { A: "../prototype-a/index.html", B: "../prototype-b/index.html" };

  const S = {
    view: "setup", // setup | run | between | done | results
    participant: "", lang: "en", tips: false, order: ["A", "B"], round: 0, taskIndex: 0,
    task: null, // live task record
    lastState: null, lastDepth: 0, ready: false, protoStart: 0, firstCanvas: null,
  };
  const root = document.getElementById("runner");
  const side = h("aside", { class: "r-side", "aria-label": "Moderator console" });
  const stage = h("section", { class: "r-stage" });
  const banner = h("div", { class: "r-banner", role: "status", "aria-live": "polite" });
  const frame = h("iframe", { class: "r-frame", title: "Prototype under test" });
  stage.append(banner, frame);
  root.append(side, stage);

  /* ---------- participant numbering and order ---------- */
  function nextParticipant() {
    const rows = load();
    const ids = new Set(rows.map((r) => r.participant));
    let n = 1; while (ids.has("P" + String(n).padStart(2, "0"))) n++;
    return "P" + String(n).padStart(2, "0");
  }
  const orderFor = (pid) => (parseInt(pid.replace(/\D/g, ""), 10) % 2 === 1 ? ["A", "B"] : ["B", "A"]);

  /* ---------- messages from the prototype ---------- */
  const send = (msg) => frame.contentWindow && frame.contentWindow.postMessage({ src: "ds-runner", ...msg }, "*");
  window.addEventListener("message", (e) => {
    const m = e.data; if (!m || m.src !== "ds-proto") return;
    if (m.type === "ready") { S.ready = true; onReady(); return; }
    if (m.type === "state") { S.lastState = m.state; S.lastDepth = m.depth; if (S.task) { S.task.depth = m.depth; evaluate(); } return; }
    const tk = S.task;
    if (m.type === "click") {
      if (m.canvas && S.firstCanvas == null && S.protoStart) S.firstCanvas = Date.now() - S.protoStart;
      if (!tk || !tk.running) return;
      tk.clicks++;
      const def = TASKS[S.taskIndex];
      if (tk.firstClick == null) tk.firstClick = Date.now() - tk.t0;
      if (tk.firstRelevant == null && def.relevant && def.relevant.test(m.what || "")) tk.firstRelevant = Date.now() - tk.t0;
      return;
    }
    if (!tk || !tk.running) return;
    if (m.type === "nav") tk.nav++;
    if (m.type === "invalid") tk.invalid++;
    if (m.type === "cmd") {
      tk.cmds.push({ kind: m.kind, type: m.cmd });
      const def = TASKS[S.taskIndex];
      if (m.kind === "undo" || m.kind === "redo") { if (def.id !== "undo") tk.undos++; }
      else if (!def.allowed.includes(m.cmd)) tk.wrong++;
    }
  });

  function loadProto(p, then) {
    S.ready = false; S.onReadyThen = then;
    frame.src = PROTO_URL[p] + "?test=1";
  }
  function onReady() {
    send({ type: "reset" });
    send({ type: "config", reset: true, tips: S.tips, lang: S.lang, onboarding: false });
    S.protoStart = Date.now(); S.firstCanvas = null;
    const fn = S.onReadyThen; S.onReadyThen = null; fn && fn();
  }

  /* ---------- task flow ---------- */
  const proto = () => S.order[S.round];
  function newTask() {
    S.task = { running: false, t0: 0, ms: 0, clicks: 0, nav: 0, wrong: 0, invalid: 0, undos: 0, assists: 0, firstClick: null, firstRelevant: null, cmds: [], start: null, startDepth: 0, depth: 0, done: false, status: "" };
  }
  function startTask() {
    const tk = S.task;
    tk.start = JSON.parse(JSON.stringify(S.lastState)); tk.startDepth = S.lastDepth; tk.depth = S.lastDepth;
    tk.running = true; tk.t0 = Date.now(); tk.status = "";
    render(); tick();
  }
  function evaluate() {
    const tk = S.task; if (!tk || !tk.running || !S.lastState) return;
    const def = TASKS[S.taskIndex];
    let ok = false;
    try { ok = !!def.check(S.lastState, tk); } catch { ok = false; }
    if (ok) finish("completed");
  }
  function finish(status) {
    const tk = S.task; if (!tk || tk.done) return;
    tk.running = false; tk.done = true; tk.ms = tk.t0 ? Date.now() - tk.t0 : 0; tk.status = status;
    record(tk, status);
    render();
    if (status === "completed") setTimeout(() => { if (S.task === tk) nextTask(); }, 1400);
  }
  function record(tk, status) {
    const def = TASKS[S.taskIndex];
    const rows = load();
    rows.push({
      participant: S.participant, order: S.order.join(""), prototype: proto(), position: S.round + 1, task: S.taskIndex + 1, task_id: def.id,
      completed: status === "completed", skipped: status === "skipped", abandoned: status === "abandoned",
      unassisted: status === "completed" && tk.assists === 0,
      time_s: +(tk.ms / 1000).toFixed(1), clicks: tk.clicks, nav_steps: tk.nav, wrong_actions: tk.wrong + tk.invalid, invalid_drops: tk.invalid, corrections_undo: tk.undos, assists: tk.assists,
      first_click_s: tk.firstClick == null ? null : +(tk.firstClick / 1000).toFixed(1), first_relevant_s: tk.firstRelevant == null ? null : +(tk.firstRelevant / 1000).toFixed(1),
      first_canvas_s: S.firstCanvas == null ? null : +(S.firstCanvas / 1000).toFixed(1),
      lang: S.lang, tips: S.tips, at: new Date().toISOString(),
    });
    saveAll(rows);
  }
  function nextTask() {
    if (S.taskIndex < TASKS.length - 1) { S.taskIndex++; newTask(); render(); return; }
    if (S.round === 0) { S.view = "between"; S.task = null; render(); return; }
    S.view = "done"; S.task = null; render();
  }
  let tickTm;
  function tick() { clearTimeout(tickTm); if (S.task && S.task.running) { const el = side.querySelector(".r-timer"); if (el) el.textContent = ((Date.now() - S.task.t0) / 1000).toFixed(1) + " s"; tickTm = setTimeout(tick, 100); } }

  /* ---------- views ---------- */
  function render() {
    renderBanner();
    const views = { setup: vSetup, run: vRun, between: vBetween, done: vDone, results: vResults };
    DS.renderInto(side, () => [h("div", { class: "r-head" }, h("h1", { class: "t-panel" }, "A/B usability test"), h("div", { class: "r-tabs" },
      h("button", { type: "button", class: "chip", "aria-pressed": String(S.view !== "results"), onclick: () => { if (S.view === "results") { S.view = S.participant ? (S.task ? "run" : "setup") : "setup"; render(); } } }, "Session"),
      h("button", { type: "button", class: "chip", "aria-pressed": String(S.view === "results"), onclick: () => { S.prev = S.view; S.view = "results"; render(); } }, "Results"))), h("div", { class: "r-body", "data-scroll": "side" }, views[S.view]())]);
    stage.classList.toggle("is-wide", S.view === "results");
    tick();
  }
  function renderBanner() {
    const tk = S.task, def = TASKS[S.taskIndex];
    if (S.view !== "run" || !tk) { banner.replaceChildren(h("span", { class: "r-banner-idle" }, S.view === "between" ? "Short break. The moderator switches to the next prototype." : S.view === "done" ? "Thank you! The test is finished." : "Waiting for the moderator to start.")); return; }
    const text = S.lang === "ar" ? def.ar : def.text;
    banner.dir = S.lang === "ar" ? "rtl" : "ltr";
    banner.replaceChildren(
      h("span", { class: "r-task-n" }, (S.lang === "ar" ? "المهمة " : "Task ") + (S.taskIndex + 1) + " / " + TASKS.length),
      h("span", { class: "r-task-text" }, text),
      tk.running ? h("span", { class: "r-banner-run" }, DS.icon("clock", 16), S.lang === "ar" ? "جارٍ" : "In progress") : tk.done ? h("span", { class: "r-banner-ok " + tk.status }, DS.icon(tk.status === "completed" ? "check" : "x", 16), tk.status === "completed" ? (S.lang === "ar" ? "تم" : "Done") : tk.status) :
        DS.btn(S.lang === "ar" ? "ابدأ المهمة" : "Start task", { kind: "primary", onclick: startTask }),
      tk.running ? DS.btn(S.lang === "ar" ? "لا أستطيع إكمالها" : "I can’t do this", { kind: "subtle", onclick: () => finish("abandoned") }) : null);
  }
  function vSetup() {
    if (!S.participant) S.participant = nextParticipant();
    S.order = orderFor(S.participant);
    const pid = h("input", { class: "input", value: S.participant, "aria-label": "Participant code", maxlength: 8 });
    pid.addEventListener("change", () => { S.participant = pid.value.trim().toUpperCase().replace(/[^A-Z0-9-]/g, "") || nextParticipant(); render(); });
    return [
      h("p", { class: "t-desc" }, "Each participant does the same 8 tasks on both prototypes, from the same starting data. The order alternates by participant number so learning effects balance out."),
      h("div", { class: "field" }, h("label", null, "Participant code (no names)"), pid),
      h("div", { class: "r-order" }, h("span", { class: "t-label" }, "Order for " + S.participant + ":"), h("span", { class: "badge accent" }, "Prototype " + S.order[0]), DS.icon("arrow-right", 14), h("span", { class: "badge" }, "Prototype " + S.order[1])),
      h("div", { class: "field" }, h("span", { class: "field-label" }, "Prototype language"), DS.seg([["en", "English"], ["ar", "العربية"]], S.lang, (v) => { S.lang = v; }, "Language")),
      DS.settingRow("Contextual tips in the prototype", "Off for the first test round (no hints).", DS.switch(S.tips, (v) => { S.tips = v; }, "Tips")),
      h("div", { class: "callout" }, DS.icon("info", 16), h("span", null, "Onboarding and the tour are always off in test mode. Tasks are shown to the participant above the prototype, without hints.")),
      DS.btn("Start session", { kind: "primary lg block", icon: "play", onclick: () => { S.view = "run"; S.round = 0; S.taskIndex = 0; newTask(); loadProto(proto(), render); render(); } }),
    ];
  }
  function vRun() {
    const tk = S.task, def = TASKS[S.taskIndex];
    const stat = (label, v) => h("div", { class: "r-stat" }, h("span", { class: "t-meta" }, label), h("b", null, v));
    return [
      h("div", { class: "r-now" }, h("span", { class: "badge accent" }, "Prototype " + proto()), h("span", { class: "t-desc" }, S.participant + " · " + (S.round + 1) + " of 2 · " + (S.ready ? "ready" : "loading…"))),
      h("div", { class: "r-task" }, h("span", { class: "t-meta" }, "Task " + (S.taskIndex + 1) + " of " + TASKS.length), h("b", null, def.text),
        h("span", { class: "t-desc" }, "Done when: checked against the prototype state. Allowed changes: " + (def.allowed.length ? def.allowed.join(", ") : "undo only") + ".")),
      h("div", { class: "r-stats" }, stat("Time", h("span", { class: "r-timer" }, (tk.ms / 1000).toFixed(1) + " s")), stat("Clicks", tk.clicks), stat("Navigation", tk.nav), stat("Wrong", tk.wrong + tk.invalid), stat("Undo", tk.undos), stat("Assists", tk.assists)),
      tk.done ? h("div", { class: "callout " + (tk.status === "completed" ? "" : "warn") }, DS.icon(tk.status === "completed" ? "check" : "alert", 16), h("span", null, "Recorded: " + tk.status + ".")) : null,
      h("div", { class: "r-actions" },
        !tk.running && !tk.done ? DS.btn("Start task", { kind: "primary", icon: "play", onclick: startTask, disabled: !S.ready }) : null,
        tk.running ? DS.btn("Assistance given (+1)", { icon: "help", onclick: () => { tk.assists++; render(); } }) : null,
        tk.running ? DS.btn("Mark abandoned", { icon: "flag", onclick: () => finish("abandoned") }) : null,
        !tk.done ? DS.btn("Skip task", { kind: "subtle", icon: "skip-fwd", onclick: () => { if (!tk.running) { tk.t0 = Date.now(); } finish("skipped"); } }) : DS.btn("Next task", { kind: "primary", icon: "arrow-right", onclick: nextTask }),
        DS.btn("Reset task", { kind: "subtle", icon: "rotate-ccw", disabled: !tk.start || def.noReset, onclick: () => { send({ type: "load", state: tk.start }); newTask(); render(); }, title: def.noReset ? "Undo needs the history from the previous task, so this task can’t be reset." : null })),
      h("hr", { class: "divider" }),
      h("div", { class: "r-actions" },
        DS.btn("Reset prototype", { kind: "subtle", icon: "refresh", onclick: async () => { if (await DS.dialog({ title: "Reset the prototype?", body: "It goes back to the starting data. Recorded results stay.", confirm: "Reset", danger: true, icon: "refresh" })) { send({ type: "reset" }); send({ type: "config", reset: true }); newTask(); render(); } } }),
        DS.btn("Restart test", { kind: "subtle", icon: "rotate-ccw", onclick: async () => { if (await DS.dialog({ title: "Restart this participant’s test?", body: "Starts again from task 1 on the first prototype. Results already recorded stay in Results.", confirm: "Restart", danger: true, icon: "rotate-ccw" })) { S.round = 0; S.taskIndex = 0; newTask(); loadProto(proto(), render); render(); } } })),
    ];
  }
  function vBetween() {
    return [h("p", null, "Prototype " + S.order[0] + " is finished. Next: prototype " + S.order[1] + ", same 8 tasks, same starting data."),
      DS.btn("Start prototype " + S.order[1], { kind: "primary lg block", icon: "play", onclick: () => { S.round = 1; S.taskIndex = 0; newTask(); S.view = "run"; loadProto(proto(), render); render(); } })];
  }
  function vDone() {
    return [h("p", null, "Session " + S.participant + " is complete."), DS.btn("Next participant", { kind: "primary block", icon: "user", onclick: () => { S.participant = ""; S.view = "setup"; S.task = null; frame.src = "about:blank"; render(); } }), DS.btn("See results", { block: true, icon: "list", onclick: () => { S.view = "results"; render(); } })];
  }

  /* ---------- results ---------- */
  const median = (a) => { if (!a.length) return null; const s = a.slice().sort((x, y) => x - y); const m = Math.floor(s.length / 2); return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
  const mean = (a) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : null);
  const fmt = (v, d = 1, suf = "") => (v == null ? "—" : (+v).toFixed(d) + suf);
  function summary(rows) {
    return TASKS.map((tk, i) => {
      const cell = (p) => {
        const r = rows.filter((x) => x.prototype === p && x.task === i + 1);
        if (!r.length) return { n: 0 };
        const done = r.filter((x) => x.completed);
        return { n: r.length, done: done.length / r.length, unassisted: r.filter((x) => x.unassisted).length / r.length, time: median(done.map((x) => x.time_s)), clicks: mean(r.map((x) => x.clicks)), wrong: mean(r.map((x) => x.wrong_actions)), assists: mean(r.map((x) => x.assists)), firstRel: median(r.map((x) => x.first_relevant_s).filter((x) => x != null)) };
      };
      return { task: i + 1, text: tk.text, A: cell("A"), B: cell("B") };
    });
  }
  function table(rows) {
    const sum = summary(rows);
    const pair = (s, f) => h("td", { class: "r-pair" }, h("span", { class: "pa" }, s.A.n ? f(s.A) : "no data"), h("span", { class: "pb" }, s.B.n ? f(s.B) : "no data"));
    const cols = [["Runs", (x) => String(x.n)], ["Done", (x) => fmt(x.done * 100, 0, "%")], ["Unassisted", (x) => fmt(x.unassisted * 100, 0, "%")], ["Median time", (x) => fmt(x.time, 1, " s")], ["Clicks", (x) => fmt(x.clicks)], ["Wrong", (x) => fmt(x.wrong)], ["Assists", (x) => fmt(x.assists)], ["First relevant click", (x) => fmt(x.firstRel, 1, " s")]];
    return h("table", { class: "r-table" }, h("thead", null, h("tr", null, h("th", null, "Task"), cols.map(([n]) => h("th", null, n, h("span", { class: "r-ab" }, "A · B"))))),
      h("tbody", null, sum.map((s) => h("tr", null, h("td", { class: "r-tasktd" }, s.task + ". " + s.text), cols.map(([, f]) => pair(s, f))))));
  }
  function vResults() {
    const rows = load();
    const people = new Set(rows.map((r) => r.participant)).size;
    const firstOnly = rows.filter((r) => r.position === 1);
    const canvas = (p) => { const per = {}; rows.filter((r) => r.prototype === p && r.first_canvas_s != null).forEach((r) => (per[r.participant + p] = r.first_canvas_s)); return median(Object.values(per)); };
    return [
      h("div", { class: "r-actions" }, DS.btn("Export JSON", { icon: "download", onclick: () => download("desktop-studio-ab-results.json", JSON.stringify(rows, null, 2), "application/json"), disabled: !rows.length }),
        DS.btn("Export CSV", { icon: "download", onclick: () => download("desktop-studio-ab-results.csv", toCsv(rows), "text/csv"), disabled: !rows.length }),
        DS.btn("Clear all results", { kind: "danger", icon: "trash", disabled: !rows.length, onclick: async () => { if (await DS.dialog({ title: "Delete all recorded results?", body: "This removes every row from this browser. Export first if you need them. It cannot be undone.", danger: true, confirm: "Delete results", icon: "trash" })) { saveAll([]); render(); } } })),
      h("p", { class: "t-desc" }, rows.length ? `${rows.length} task records from ${people} participant(s). Only recorded data is shown; empty cells say “no data”.` : "No results recorded yet. Run a session first. Nothing is estimated or filled in."),
      h("h2", { class: "t-section" }, "A vs B, all runs"), table(rows),
      h("h2", { class: "t-section" }, "A vs B, first prototype only (no learning effect)"), table(firstOnly),
      h("h2", { class: "t-section" }, "First interaction with the desktop canvas (median)"), h("p", null, "A: " + fmt(canvas("A"), 1, " s") + " · B: " + fmt(canvas("B"), 1, " s")),
      h("h2", { class: "t-section" }, "Design targets (goals, not results)"), h("table", { class: "r-table small" }, h("tbody", null, TARGETS.map(([a, b]) => h("tr", null, h("td", null, a), h("td", null, b))))),
      h("h2", { class: "t-section" }, "How a wrong action is counted"), h("ul", { class: "r-list" }, WRONG_RULES.map((x) => h("li", null, x))),
      h("h2", { class: "t-section" }, "All records"), rows.length ? h("div", { class: "r-raw" }, h("table", { class: "r-table small" }, h("thead", null, h("tr", null, Object.keys(rows[0]).map((k) => h("th", null, k)))), h("tbody", null, rows.map((r) => h("tr", null, Object.values(r).map((v) => h("td", null, v == null ? "" : String(v)))))))) : h("p", { class: "t-desc" }, "None."),
    ];
  }
  function toCsv(rows) {
    if (!rows.length) return "";
    const keys = Object.keys(rows[0]);
    const q = (v) => { const s = v == null ? "" : String(v); return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
    return [keys.join(","), ...rows.map((r) => keys.map((k) => q(r[k])).join(","))].join("\n");
  }
  function download(name, text, type) {
    const url = URL.createObjectURL(new Blob([text], { type }));
    const a = h("a", { href: url, download: name }); document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  render();
  window.RUNNER = { S, load };
})();
