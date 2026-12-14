/* Mock wallpapers drawn as SVG (no photos, no network). "Video" ones get a slow CSS motion layer
   to stand in for moving wallpapers. Each has a palette used by "colours from wallpaper". */
(function () {
  const svg = (w) => "url(\"data:image/svg+xml," + encodeURIComponent(w) + "\")";
  const W = (inner, defs = "") =>
    `<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 1600 900' preserveAspectRatio='xMidYMid slice'><defs>${defs}</defs>${inner}</svg>`;

  const ridge = W(
    `<rect width='1600' height='900' fill='url(#sky)'/><circle cx='1180' cy='520' r='120' fill='#ffcf9a' opacity='.55'/>
     <path d='M0 560 L180 430 L330 520 L520 360 L700 500 L880 380 L1060 520 L1250 400 L1420 500 L1600 420 V900 H0Z' fill='#2b3f72'/>
     <path d='M0 640 L220 520 L420 620 L640 500 L860 640 L1080 540 L1300 650 L1600 540 V900 H0Z' fill='#1b2b55'/>
     <path d='M0 740 L260 640 L520 730 L800 640 L1100 750 L1380 660 L1600 720 V900 H0Z' fill='#101b3a'/>
     <path d='M0 820 Q400 760 800 820 T1600 800 V900 H0Z' fill='#0a1229'/>`,
    `<linearGradient id='sky' x1='0' y1='0' x2='0' y2='1'><stop offset='0' stop-color='#1a2a5e'/><stop offset='.55' stop-color='#5a4d8a'/><stop offset='.85' stop-color='#e58e73'/><stop offset='1' stop-color='#f4b38a'/></linearGradient>`
  );
  const aurora = W(
    `<rect width='1600' height='900' fill='#06101f'/><g opacity='.85'><path d='M-100 380 C200 200 500 520 800 300 S1400 180 1700 340 L1700 520 C1400 360 1100 600 800 470 S200 420 -100 600Z' fill='url(#a1)'/>
     <path d='M-100 250 C300 120 600 360 900 200 S1500 120 1700 220 L1700 320 C1400 240 1100 420 800 330 S300 260 -100 380Z' fill='url(#a2)' opacity='.7'/></g>
     <g fill='#fff'>${Array.from({ length: 70 }, (_, i) => `<circle cx='${(i * 223) % 1600}' cy='${(i * 97) % 420}' r='${(i % 3) * 0.6 + 0.6}' opacity='${0.3 + (i % 5) / 8}'/>`).join("")}</g>
     <path d='M0 760 L300 690 L560 740 L900 660 L1250 730 L1600 680 V900 H0Z' fill='#030812'/>`,
    `<linearGradient id='a1' x1='0' x2='1'><stop offset='0' stop-color='#1de9b6' stop-opacity='0'/><stop offset='.4' stop-color='#1de9b6'/><stop offset='.7' stop-color='#3d8bff'/><stop offset='1' stop-color='#7c4dff' stop-opacity='0'/></linearGradient>
     <linearGradient id='a2' x1='0' x2='1'><stop offset='0' stop-color='#3d8bff' stop-opacity='0'/><stop offset='.5' stop-color='#64ffda'/><stop offset='1' stop-color='#3d8bff' stop-opacity='0'/></linearGradient>`
  );
  const ocean = W(
    `<rect width='1600' height='900' fill='url(#o)'/>
     <path d='M0 520 Q200 490 400 520 T800 520 T1200 520 T1600 520 V900 H0Z' fill='#0c4a7a' opacity='.8'/>
     <path d='M0 600 Q200 570 400 600 T800 600 T1200 600 T1600 600 V900 H0Z' fill='#08365d' opacity='.9'/>
     <path d='M0 700 Q200 670 400 700 T800 700 T1200 700 T1600 700 V900 H0Z' fill='#05223f'/>
     <circle cx='420' cy='300' r='70' fill='#d8ecff' opacity='.5'/>`,
    `<linearGradient id='o' x1='0' y1='0' x2='0' y2='1'><stop offset='0' stop-color='#0b1f3f'/><stop offset='.5' stop-color='#1d5f99'/><stop offset='1' stop-color='#0a2a4f'/></linearGradient>`
  );
  const dunes = W(
    `<rect width='1600' height='900' fill='url(#d)'/>
     <path d='M0 560 Q400 420 800 540 T1600 500 V900 H0Z' fill='#c97b4a'/>
     <path d='M0 660 Q500 540 1000 660 T1600 620 V900 H0Z' fill='#a85d36'/>
     <path d='M0 780 Q600 680 1200 780 T1600 760 V900 H0Z' fill='#7e4127'/>
     <circle cx='1240' cy='260' r='80' fill='#fff2d6' opacity='.7'/>`,
    `<linearGradient id='d' x1='0' y1='0' x2='0' y2='1'><stop offset='0' stop-color='#3a5a9a'/><stop offset='.6' stop-color='#e7a77a'/><stop offset='1' stop-color='#f3c39a'/></linearGradient>`
  );
  const bloom = W(
    `<rect width='1600' height='900' fill='#0b1022'/>
     <circle cx='300' cy='200' r='420' fill='url(#b1)'/><circle cx='1300' cy='700' r='520' fill='url(#b2)'/><circle cx='1100' cy='150' r='300' fill='url(#b3)'/>`,
    `<radialGradient id='b1'><stop offset='0' stop-color='#3d8bff' stop-opacity='.8'/><stop offset='1' stop-color='#3d8bff' stop-opacity='0'/></radialGradient>
     <radialGradient id='b2'><stop offset='0' stop-color='#8a5cf6' stop-opacity='.7'/><stop offset='1' stop-color='#8a5cf6' stop-opacity='0'/></radialGradient>
     <radialGradient id='b3'><stop offset='0' stop-color='#21c7a8' stop-opacity='.5'/><stop offset='1' stop-color='#21c7a8' stop-opacity='0'/></radialGradient>`
  );
  const city = W(
    `<rect width='1600' height='900' fill='url(#c)'/>
     <g fill='#0d1430'>${Array.from({ length: 26 }, (_, i) => { const w = 40 + (i * 37) % 60, h = 160 + (i * 89) % 300; return `<rect x='${i * 64}' y='${900 - h}' width='${w}' height='${h}'/>`; }).join("")}</g>
     <g fill='#ffd27a' opacity='.75'>${Array.from({ length: 160 }, (_, i) => `<rect x='${(i * 61) % 1600 + 8}' y='${880 - ((i * 53) % 330)}' width='5' height='7'/>`).join("")}</g>`,
    `<linearGradient id='c' x1='0' y1='0' x2='0' y2='1'><stop offset='0' stop-color='#0a1030'/><stop offset='.7' stop-color='#3b2a6a'/><stop offset='1' stop-color='#a0487a'/></linearGradient>`
  );

  window.DS = window.DS || {};
  DS.WALLPAPERS = [
    { id: "ridge", name: "Dusk Ridge", kind: "image", res: "3840 × 2160", css: svg(ridge), palette: ["#2b3f72", "#e58e73", "#5a4d8a"] },
    { id: "aurora", name: "Aurora", kind: "video", res: "3840 × 2160 · 30 fps", css: svg(aurora), palette: ["#1de9b6", "#3d8bff", "#06101f"] },
    { id: "ocean", name: "Deep Ocean", kind: "image", res: "2560 × 1440", css: svg(ocean), palette: ["#1d5f99", "#0b1f3f", "#d8ecff"] },
    { id: "dunes", name: "Dunes", kind: "image", res: "3840 × 2160", css: svg(dunes), palette: ["#c97b4a", "#3a5a9a", "#f3c39a"] },
    { id: "bloom", name: "Bloom", kind: "image", res: "3840 × 2160", css: svg(bloom), palette: ["#3d8bff", "#8a5cf6", "#21c7a8"] },
    { id: "city", name: "City Lights", kind: "video", res: "1920 × 1080 · 60 fps", css: svg(city), palette: ["#3b2a6a", "#ffd27a", "#a0487a"] },
  ];
  DS.wallpaper = (id) => DS.WALLPAPERS.find((w) => w.id === id) || DS.WALLPAPERS[0];
})();
