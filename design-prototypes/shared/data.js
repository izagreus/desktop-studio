/* Identical starting mock data for both prototypes and for every test participant.
   Desktop coordinates are in a virtual 1600 x 900 desktop; the canvas scales them. Nothing here is real. */
(function () {
  const app = (id, name, icon, type = "app") => ({ id, name, icon, type });
  const APPS = [
    app("thispc", "This PC", "thispc", "system"), app("recycle", "Recycle Bin", "recycle", "system"), app("control", "Control Panel", "control", "system"),
    app("settings", "Settings", "settings", "system"), app("explorer", "File Explorer", "explorer", "system"),
    app("steam", "Steam", "steam"), app("epic", "Epic Games Launcher", "epic"), app("valorant", "VALORANT", "valorant"), app("minecraft", "Minecraft Launcher", "minecraft"),
    app("battlenet", "Battle.net", "battlenet"), app("xbox", "Xbox", "xbox"),
    app("chrome", "Google Chrome", "chrome"), app("edge", "Microsoft Edge", "edge"), app("firefox", "Firefox", "firefox"), app("discord", "Discord", "discord"),
    app("telegram", "Telegram", "telegram"), app("whatsapp", "WhatsApp", "whatsapp"),
    app("spotify", "Spotify", "spotify"), app("vlc", "VLC media player", "vlc"), app("obs", "OBS Studio", "obs"), app("blender", "Blender", "blender"),
    app("photoshop", "Adobe Photoshop 2026", "photoshop"), app("resolve", "DaVinci Resolve", "resolve"), app("audacity", "Audacity", "audacity"),
    app("vscode", "Visual Studio Code", "vscode"), app("terminal", "Windows Terminal", "terminal"), app("github", "GitHub Desktop", "github"), app("figma", "Figma", "figma"),
    app("notion", "Notion", "notion"), app("docker", "Docker Desktop", "docker"), app("postman", "Postman", "postman"),
    app("calculator", "Calculator", "calculator"), app("notepad", "Notepad", "notepad"), app("snip", "Snipping Tool", "snip"), app("zip", "7-Zip File Manager", "zip"), app("taskmgr", "Task Manager", "taskmgr"),
    app("word", "Word", "word"), app("excel", "Excel", "excel"), app("zoom", "Zoom Workplace", "zoom"),
    app("projects", "Projects", "projects", "folder"), app("downloads", "Downloads", "downloads", "folder"), app("screens", "Screenshots", "screenshots", "folder"), app("invoices", "Invoices 2026", "invoices", "folder"),
    app("report", "Quarterly report - final v3.pdf", "pdf", "file"), app("budget", "budget-2027.xlsx", "xlsx", "file"), app("photo", "IMG_2041.jpg", "jpg", "file"),
    app("setup", "setup-tool-x64.exe", "setup", "file"), app("clip", "clip-0412.mp4", "mp4", "file"),
  ];

  const G = (id, name, icon, color, x, y, cols, items, rules = []) =>
    ({ id, name, icon, color, x, y, cols, items, rules, sort: "manual", auto: true, style: null, pinned: [] });
  const GROUPS = [
    G("system", "System", "monitor", "#5b8def", 24, 64, 3, ["thispc", "recycle", "control", "settings", "explorer"]),
    G("games", "Games", "gamepad", "#e0565b", 330, 64, 3, ["steam", "epic", "valorant", "minecraft", "battlenet", "xbox"], ["game", "launcher", "steam"]),
    G("internet", "Internet & Social", "globe", "#3fb6c9", 636, 64, 3, ["chrome", "edge", "firefox", "discord", "telegram", "whatsapp"], ["browser", "chat"]),
    G("media", "Media & Creative", "brush", "#b06ae0", 942, 64, 3, ["spotify", "vlc", "obs", "blender", "photoshop", "resolve", "audacity"], [".psd", ".blend", "video"]),
    G("work", "Work & Dev", "briefcase", "#4cbf86", 24, 330, 3, ["vscode", "terminal", "github", "figma", "notion", "docker", "postman"], ["code", ".json", "dev"]),
    G("utils", "Utilities", "wrench", "#e3a13b", 330, 330, 3, ["calculator", "notepad", "snip", "zip", "taskmgr"]),
    G("apps", "Applications", "app-window", "#6f86a8", 636, 330, 3, ["word", "excel", "zoom"]),
    G("folders", "Folders", "folder", "#d9a441", 636, 482, 2, ["projects", "downloads", "screens", "invoices"], ["folder"]),
    G("unsorted", "Unsorted", "inbox", "#7d8590", 330, 584, 3, ["report", "budget", "photo", "setup", "clip"]),
  ];

  const WIDGETS = [
    { id: "w-clock", kind: "clock", x: 1262, y: 64, size: "m", settings: { face: "digital", seconds: false, h12: false, city: "" }, style: null },
    { id: "w-cal", kind: "calendar", x: 1262, y: 236, size: "s", settings: { hijri: false }, style: null },
    { id: "w-notes", kind: "notes", x: 1424, y: 236, size: "s", settings: { mode: "checklist", text: "Renew domain\nSend invoice\nBackup photos" }, style: null },
  ];

  DS.WIDGET_TYPES = [
    { kind: "clock", name: "Clock", cat: "time", desc: "Time with five faces, 12/24-hour and a second city.", sizes: ["s", "m", "l"], def: "m", settings: { face: "digital", seconds: false, h12: false, city: "" } },
    { kind: "calendar", name: "Calendar", cat: "time", desc: "Month view, with an optional Hijri date.", sizes: ["s", "m", "l"], def: "s", settings: { hijri: false } },
    { kind: "weather", name: "Weather", cat: "info", desc: "Today and the next days for your city.", sizes: ["s", "m", "l"], def: "m", settings: { city: "Baghdad", unit: "c" } },
    { kind: "folder", name: "Folder View", cat: "files", desc: "Shows the files inside one folder, sorted your way. It does not move them.", sizes: ["m", "l"], def: "l", settings: { folder: "Downloads", by: "name", desc: false, foldersFirst: true } },
    { kind: "notes", name: "Notes", cat: "productivity", desc: "A sticky note or a checklist on the desktop.", sizes: ["s", "m", "l"], def: "s", settings: { mode: "text", text: "" } },
    { kind: "sysmon", name: "System Monitor", cat: "system", desc: "CPU, memory, GPU and disk use, live.", sizes: ["s", "m", "l"], def: "m", settings: { parts: ["cpu", "ram", "gpu", "disk"] } },
    { kind: "hardware", name: "Hardware Info", cat: "system", desc: "Your CPU, GPU, memory and Windows version.", sizes: ["m", "l"], def: "m", settings: {} },
    { kind: "mixer", name: "Audio Mixer", cat: "media", desc: "Volume for each app that plays sound.", sizes: ["m", "l"], def: "m", settings: {} },
  ];
  DS.WIDGET_CATS = [["all", "All"], ["time", "Time"], ["info", "Info"], ["files", "Files"], ["productivity", "Productivity"], ["system", "System"], ["media", "Media"]];
  DS.WIDGET_SIZE = { s: { w: 150, h: 150 }, m: { w: 312, h: 150 }, l: { w: 312, h: 312 } };

  /* Mock folder content for the Folder View widget (Downloads, 40 entries). */
  const exts = ["pdf", "zip", "png", "exe", "docx", "mp4", "xlsx", "jpg", "msi", "txt"];
  const words = ["invoice", "setup", "photo", "contract", "wallpaper", "driver", "report", "trip", "song", "recipe", "backup", "scan", "notes", "ticket", "manual", "draft", "export", "logo", "budget", "clip"];
  DS.FOLDER_FILES = Array.from({ length: 40 }, (_, i) => {
    const isDir = i % 9 === 0;
    const ext = exts[(i * 7) % exts.length];
    return {
      name: isDir ? `${words[i % 20][0].toUpperCase()}${words[i % 20].slice(1)} files` : `${words[(i * 3) % 20]}-${2020 + (i % 7)}-${String((i * 13) % 97).padStart(2, "0")}.${ext}`,
      type: isDir ? "folder" : ext,
      size: isDir ? 0 : ((i * 7919) % 900000) + 1200,
      date: new Date(2026, (i * 5) % 12, ((i * 11) % 27) + 1, (i * 3) % 24, (i * 17) % 60).getTime(),
    };
  });

  DS.PROFILE_LIST = [
    { id: "main", name: "Main", desc: "Everyday set-up", wall: "ridge" },
    { id: "gaming", name: "Gaming", desc: "Games first, notch hidden in full screen", wall: "city" },
    { id: "work", name: "Work", desc: "Work & Dev and Notes up front", wall: "ocean" },
  ];

  DS.initialState = function () {
    return JSON.parse(JSON.stringify({
      v: 1,
      apps: Object.fromEntries(APPS.map((a) => [a.id, a])),
      groups: GROUPS,
      widgets: WIDGETS,
      look: { preset: "glass", fill: "image", tint: 0.16, opacity: 0.85, blur: 18, brightness: 0.85, roundness: 14, perGroupColor: true, color: "#3d8bff", font: 13, iconSize: "m", labels: true },
      layout: { preset: "board", gap: 24, iconGap: 4, autoArrange: true, snap: true },
      island: {
        mode: "notch", style: "glass", opacity: 0.85, bg: "#0b1220", text: "#ffffff", wallColors: false,
        width: 1, autoHide: false, onTop: true, hideFullscreen: true, hoverExpand: true,
        content: { time: true, weather: true, media: true, battery: false, mic: true, camera: true, lang: true, caps: true, timer: true },
        shortcut: "Ctrl+Alt+I",
      },
      wallpaper: { id: "ridge", fit: "fill", dim: 0, perLook: false },
      profiles: { active: "main", list: DS.PROFILE_LIST },
      settings: {
        startWithWindows: true, closeToTray: true, language: "en", appTheme: "dark", autoUpdate: true, keepTidy: true,
        newIconsToGroups: true, editDoubleClick: true, hideIconsDoubleClick: false, effects: "auto", pauseInGames: true,
        shortcuts: { search: "Ctrl+Alt+F", clean: "Ctrl+Alt+H", note: "Ctrl+Alt+N", island: "Ctrl+Alt+I" }, diagnostics: false,
      },
    }));
  };
})();
