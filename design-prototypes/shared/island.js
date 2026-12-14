/* Notch / Island preview. DS.islandEl(island, live, k, wallpaper) draws the shape at the top of a desktop.
   Notch = joined to the top edge. Island = floating with a gap. Off = nothing on the desktop.
   live is one of DS.LIVE_STATES; the shape grows for the bigger states like the real one. */
(function () {
  const h = DS.h, t = DS.t;
  DS.LIVE_STATES = [
    ["idle", "Idle", "clock"], ["music", "Music playing", "music"], ["media", "Media controls", "play"], ["volume", "Volume", "volume"],
    ["mic", "Microphone in use", "mic"], ["camera", "Camera in use", "camera"], ["lang", "Keyboard language", "language"],
    ["caps", "Caps Lock", "caps"], ["timer", "Timer", "timer"], ["weather", "Weather", "cloud-sun"],
  ];
  const art = () => h("span", { class: "isl-art" });
  const bars = () => h("span", { class: "isl-bars", "aria-hidden": "true" }, h("i"), h("i"), h("i"), h("i"));

  DS.islandBg = function (isl, wall) {
    const base = isl.wallColors && wall ? DS.mix(wall.palette[0], "#000000", 0.55) : isl.bg;
    if (isl.style === "solid") return { background: base, backdropFilter: "none" };
    if (isl.style === "transparent") return { background: DS.rgba(base, isl.opacity * 0.3), backdropFilter: "none", textShadow: "0 1px 2px rgba(0,0,0,.6)" };
    return { background: DS.rgba(base, isl.opacity * 0.78), backdropFilter: "blur(16px) saturate(1.4)" };
  };

  DS.islandEl = function (isl, live = "idle", k = 1, wall, opts = {}) {
    if (isl.mode === "off") return opts.showOff ? h("div", { class: "isl isl-off", style: { "--k": k } }, h("span", null, t("Notch & Island are off"))) : null;
    const c = isl.content || {};
    let size = "compact", body;
    const fs = (v) => Math.max(12, Math.round(v * k)) + "px";
    switch (live) {
      case "music": body = [art(), h("span", { class: "isl-grow" }), bars()]; break;
      case "media":
        size = "expanded";
        body = h("div", { class: "isl-media" }, h("span", { class: "isl-art lg" }),
          h("div", { class: "isl-meta" }, h("b", { style: { fontSize: fs(14) } }, "Midnight Drive"), h("span", { style: { fontSize: fs(12) } }, "Nova Lane · Spotify"),
            h("div", { class: "isl-prog" }, h("i", { style: { width: "38%" } })),
            h("div", { class: "isl-ctl" }, DS.icon("skip-back", 16), DS.icon("pause", 20), DS.icon("skip-fwd", 16))));
        break;
      case "volume": size = "wide"; body = [DS.icon("volume", 16), h("span", { class: "isl-vol" }, h("i", { style: { width: "64%" } })), h("span", { style: { fontSize: fs(12) } }, "64")]; break;
      case "mic": size = "wide"; body = [h("span", { class: "isl-dot orange" }), DS.icon("mic", 15), h("span", { class: "isl-txt", style: { fontSize: fs(12) } }, "Discord"), h("span", { class: "isl-grow" }), DS.icon("mic-off", 15)]; break;
      case "camera": size = "wide"; body = [h("span", { class: "isl-dot green" }), DS.icon("camera", 15), h("span", { class: "isl-txt", style: { fontSize: fs(12) } }, "Zoom Workplace")]; break;
      case "lang": size = "wide"; body = [DS.icon("language", 15), h("span", { class: "isl-txt", style: { fontSize: fs(12.5) } }, DS.lang === "ar" ? "English (US)" : "العربية (101)")]; break;
      case "caps": size = "wide"; body = [DS.icon("caps", 15), h("span", { class: "isl-txt", style: { fontSize: fs(12.5) } }, t("Caps Lock on"))]; break;
      case "timer": size = "wide"; body = [DS.icon("timer", 15), h("span", { class: "isl-txt mono", style: { fontSize: fs(13) } }, "24:12"), h("span", { class: "isl-grow" }), h("span", { class: "isl-ring" })]; break;
      case "weather":
        size = "expanded";
        body = h("div", { class: "isl-wx" }, DS.icon("cloud-sun", 30), h("div", null, h("b", { style: { fontSize: fs(18) } }, "18°"), h("div", { style: { fontSize: fs(12) } }, t("Baghdad") + " · " + t("Partly cloudy"))));
        break;
      default:
        body = [c.time !== false ? h("span", { class: "isl-txt mono", style: { fontSize: fs(12.5) } }, "9:41") : null, h("span", { class: "isl-grow" }),
          c.weather !== false ? h("span", { class: "isl-txt", style: { fontSize: fs(12) } }, "18°") : null];
    }
    const el = h("div", { class: `isl isl-${isl.mode} isl-${size}`, style: { "--k": k, "--isl-w": isl.width || 1, color: isl.text }, role: "img", "aria-label": (isl.mode === "notch" ? t("Notch") : t("Island")) + ": " + t(DS.LIVE_STATES.find((s) => s[0] === live)?.[1] || "Idle") },
      h("div", { class: "isl-in" }, body));
    Object.assign(el.style, DS.islandBg(isl, wall));
    return el;
  };

  /** The visual explainer used by both prototypes: three picture cards Off / Notch / Island. */
  DS.islandModePicker = function (mode, onPick, opts = {}) {
    const card = (id, title, desc) => {
      const pic = h("div", { class: "imp-pic" }, h("div", { class: "imp-screen" }, id === "off" ? null : h("div", { class: "imp-shape imp-" + id }), id === "island" ? h("span", { class: "imp-gap" }) : null));
      const b = h("button", { type: "button", role: "radio", class: "imp-card", "aria-checked": String(mode === id), "data-test": "island-mode-" + id, "data-fk": "imode-" + id },
        pic, h("div", { class: "imp-txt" }, h("span", { class: "t-label" }, title), h("span", { class: "t-desc" }, desc)), mode === id ? h("span", { class: "imp-tick" }, DS.icon("check", 14)) : null);
      b.addEventListener("click", () => onPick(id));
      return b;
    };
    return h("div", { class: "imp" + (opts.compact ? " compact" : ""), role: "radiogroup", "aria-label": t("Notch or Island") },
      card("off", t("Off"), t("Nothing at the top of the screen.")),
      card("notch", t("Notch"), t("Joined to the top edge of the screen, like a camera notch.")),
      card("island", t("Island"), t("Floats a little below the top edge, with a gap around it.")));
  };
})();
