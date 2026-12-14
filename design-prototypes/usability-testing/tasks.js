/* The 8 test tasks. Completion is checked against the prototype's real state (sent by shared/bridge.js),
   never against clicks. Wrong-action criteria are defined per task (allowed command types).
   ctx = { start: state at task start, startDepth: undo depth at task start, cmds: [commands during the task], depth: current undo depth } */
(function () {
  const groupOf = (st, app) => st.groups.find((g) => g.items.includes(app));
  const isDesign = (n) => /^(design|تصميم)$/i.test(String(n || "").trim());
  window.TASKS = [
    {
      id: "move-steam", text: "Move Steam from Games to Work & Dev.", ar: "انقل Steam من مجموعة الألعاب إلى العمل والتطوير.",
      allowed: ["icon.move", "icon.reorder"], relevant: /steam|moveto-work|work/i, target: { what: "Move an app", seconds: 15 },
      check: (st) => groupOf(st, "steam")?.id === "work",
    },
    {
      id: "add-weather", text: "Add a Weather widget.", ar: "أضف أداة الطقس.",
      allowed: ["widget.add", "widget.move", "widget.resize", "widget.edit"], relevant: /widget|gallery-weather|weather/i, target: { what: "Add a widget", seconds: 10 },
      check: (st, c) => st.widgets.filter((w) => w.kind === "weather").length > c.start.widgets.filter((w) => w.kind === "weather").length,
    },
    {
      id: "notch-to-island", text: "Change the Notch into a floating Island.", ar: "حوّل النوتش إلى جزيرة عائمة.",
      allowed: ["island.mode", "island.set"], relevant: /island|notch/i, target: { what: "Find the Island", seconds: 5 },
      check: (st) => st.island.mode === "island",
    },
    {
      id: "design-group", text: "Create a group called “Design” and move Blender into it.", ar: "أنشئ مجموعة باسم «تصميم» (Design) وانقل Blender إليها.",
      allowed: ["group.create", "icon.move", "icon.reorder", "group.rename", "group.move", "group.resize"], relevant: /group|blender/i, target: { what: "Create a group", seconds: 15 },
      check: (st) => st.groups.some((g) => isDesign(g.name) && g.items.includes("blender")),
    },
    {
      id: "frosted", text: "Change the look of all groups to Frosted.", ar: "غيّر مظهر كل المجموعات إلى «مُصنفَر» (Frosted).",
      allowed: ["look.preset", "look.set"], relevant: /look|appearance|frosted|theme/i, target: { what: "Change theme", seconds: 10 },
      check: (st) => st.look.preset === "frosted",
    },
    {
      id: "folder-date", text: "Add a Folder View widget and sort it by date.", ar: "أضف أداة عرض المجلد ورتّبها حسب التاريخ.",
      allowed: ["widget.add", "widget.edit", "widget.move", "widget.resize"], relevant: /folder|sort/i, target: null,
      check: (st, c) => st.widgets.some((w) => w.kind === "folder" && w.settings.by === "date" && !c.start.widgets.some((x) => x.id === w.id && x.settings.by === "date")),
    },
    {
      id: "one-group-look", text: "Change the look of one group without changing the others.", ar: "غيّر مظهر مجموعة واحدة فقط من دون تغيير بقية المجموعات.",
      allowed: ["group.style"], relevant: /look|own|glook|perg|appearance/i, target: null,
      check: (st, c) => {
        if (st.look.preset !== c.start.look.preset) return false;
        const changed = st.groups.filter((g) => { const s = c.start.groups.find((x) => x.id === g.id); return s && JSON.stringify(s.style) !== JSON.stringify(g.style) && g.style; });
        return changed.length === 1;
      },
    },
    {
      id: "undo", text: "Undo the previous action.", ar: "تراجع عن الإجراء السابق.",
      allowed: [], relevant: /undo/i, target: null, noReset: true,
      check: (st, c) => c.cmds.some((x) => x.kind === "undo") && c.depth === c.startDepth - 1,
    },
  ];
  window.TARGETS = [
    ["Unassisted completion rate", "80% or more"], ["Canvas understood as interactive", "first canvas interaction within 5 s"],
    ["Add a widget", "within 10 s"], ["Find the Island", "within 5 s"], ["Move an app", "within 15 s"], ["Change theme", "within 10 s"], ["Create a group", "within 15 s"],
  ];
  window.WRONG_RULES = [
    "A saved change whose type is not in the task’s allowed list (for example adding a widget during “Move Steam”).",
    "A drop on an invalid target (an app dropped on a widget, the island or empty desktop).",
    "Undo during tasks 1–7 is counted separately as a correction, not as a wrong action.",
    "Opening pages or panels is counted as navigation steps, not as wrong actions.",
  ];
})();
