/* Group looks (the app's 10 presets, same numbers as src/core/style.ts) and how a group panel is painted.
   A group follows the global look unless it has its own style (group.style), which the UI marks clearly. */
(function () {
  const L = (fill, tint, opacity, blur, brightness, roundness, extra = {}) => ({ fill, tint, opacity, blur, brightness, roundness, perGroupColor: true, ...extra });
  DS.LOOKS = [
    { id: "glass", name: "Glass", look: L("image", 0.16, 0.85, 18, 0.85, 14) },
    { id: "clear", name: "Clear", look: L("image", 0.08, 0.55, 4, 0.95, 14) },
    { id: "transparent", name: "Transparent", look: L("image", 0.3, 0, 0, 1, 14) },
    { id: "frosted", name: "Frosted", look: L("image", 0.1, 0.95, 34, 1.08, 20) },
    { id: "dark", name: "Dark", look: L("solid", 0.18, 0.72, 0, 0.6, 8) },
    { id: "color", name: "Color", look: L("gradient", 0.55, 0.78, 0, 0.9, 20) },
    { id: "minimal", name: "Minimal", look: L("image", 0.06, 0.7, 26, 0.7, 6, { perGroupColor: false, color: "#8a94a8" }) },
    { id: "pastel", name: "Pastel", look: L("gradient", 0.32, 0.72, 20, 1.08, 24), palette: ["#ffb3ba", "#ffdfba", "#fff2a8", "#baffc9", "#bae1ff", "#d7baff", "#ffc6e8", "#c4f1f9", "#e2d1ff"] },
    { id: "neon", name: "Neon", look: L("image", 0.42, 0.82, 12, 0.7, 18), palette: ["#00e5ff", "#ff2bd6", "#a6ff00", "#ffb000", "#7c4dff", "#ff3d57", "#00ffa3", "#2979ff", "#ff9100"] },
    { id: "sunset", name: "Sunset", look: L("gradient", 0.48, 0.8, 10, 0.88, 16), palette: ["#ff7e5f", "#feb47b", "#ff5e62", "#ffcc70", "#c471ed", "#f64f59", "#fd9d5d", "#e96443", "#f7797d"] },
  ];
  DS.lookById = (id) => DS.LOOKS.find((l) => l.id === id);

  const hex = (c) => { const m = /^#?([0-9a-f]{6})$/i.exec(c || ""); const n = m ? parseInt(m[1], 16) : 0x3d8bff; return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; };
  DS.rgba = (c, a) => { const [r, g, b] = hex(c); return `rgba(${r},${g},${b},${a})`; };
  DS.mix = (c, d, amt) => { const a = hex(c), b = hex(d); return "#" + a.map((v, i) => Math.round(v + (b[i] - v) * amt).toString(16).padStart(2, "0")).join(""); };

  /** The look a group actually uses: global look, its preset palette colour, then its own overrides. */
  DS.effectiveLook = function (st, g, index = 0) {
    const base = { ...st.look };
    const own = g && g.style ? g.style : null;
    let look = own && own.preset ? { ...base, ...DS.lookById(own.preset).look, preset: own.preset } : base;
    if (own) look = { ...look, ...Object.fromEntries(Object.entries(own).filter(([k]) => k !== "preset")) };
    const preset = DS.lookById(look.preset);
    let color = look.perGroupColor === false ? look.color : (g ? g.color : look.color);
    if (preset && preset.palette && look.perGroupColor !== false && !(own && own.color)) color = preset.palette[index % preset.palette.length];
    if (own && own.color) color = own.color;
    return { ...look, colorUsed: color };
  };

  /** CSS for a group panel. */
  DS.panelCss = function (look) {
    const c = look.colorUsed || "#3d8bff";
    const dark = DS.mix(c, "#000000", 0.55);
    let bg;
    if (look.fill === "solid") bg = DS.rgba(DS.mix(c, "#0a0f1c", 0.82), look.opacity);
    else if (look.fill === "gradient") bg = `linear-gradient(160deg, ${DS.rgba(c, look.opacity * (0.55 + look.tint * 0.6))}, ${DS.rgba(dark, look.opacity * 0.9)})`;
    else bg = DS.rgba(DS.mix(c, "#0b1430", 1 - look.tint * 1.6), look.opacity * 0.62);
    const neon = look.preset === "neon";
    return {
      background: bg,
      backdropFilter: look.blur ? `blur(${look.blur}px) brightness(${look.brightness})` : `brightness(${look.brightness})`,
      borderRadius: look.roundness + "px",
      border: neon ? `1px solid ${DS.rgba(c, 0.85)}` : `1px solid rgba(255,255,255,${0.08 + look.opacity * 0.1})`,
      "--gc": c,
    };
  };

  /** Mini theme preview: a sample group with four icons over a wallpaper. */
  DS.themeThumb = function (lookId, wallCss, color = "#5b8def") {
    const preset = DS.lookById(lookId);
    const look = { ...preset.look, preset: lookId, colorUsed: preset.palette ? preset.palette[4] : (preset.look.color && preset.look.perGroupColor === false ? preset.look.color : color) };
    const css = DS.panelCss(look);
    const g = DS.h("div", { class: "mini-group" }, DS.h("div", { class: "mg-title" }, DS.t("Games")), DS.h("div", { class: "mg-icons" }, ["steam", "discord", "spotify", "vscode"].map((i) => DS.appIcon(i))));
    Object.assign(g.style, { background: css.background, backdropFilter: css.backdropFilter, borderRadius: Math.min(12, look.roundness) + "px", border: css.border });
    return DS.h("div", { class: "thumb", style: { backgroundImage: wallCss } }, g);
  };
})();
