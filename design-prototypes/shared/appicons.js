/* Mock app icons for the prototypes. Hand-drawn simplified SVGs that suggest each app's colours and mark,
   so testers recognise apps at a glance. They are mock artwork for local usability tests only, not the
   official logos, and must not ship in the product (production uses the real shell icons from Windows). */
(function () {
  const sq = (a, b, inner, rx = 11) =>
    `<defs><linearGradient id="g" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${a}"/><stop offset="1" stop-color="${b}"/></linearGradient></defs><rect x="3" y="3" width="42" height="42" rx="${rx}" fill="url(#g)"/>${inner}`;
  const circ = (a, b, inner) =>
    `<defs><linearGradient id="g" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${a}"/><stop offset="1" stop-color="${b}"/></linearGradient></defs><circle cx="24" cy="24" r="21" fill="url(#g)"/>${inner}`;
  const folder = (tint, glyph = "") =>
    `<path d="M4 12a4 4 0 0 1 4-4h10l4 4h18a4 4 0 0 1 4 4v20a4 4 0 0 1-4 4H8a4 4 0 0 1-4-4z" fill="#d79a1f"/><path d="M4 17a4 4 0 0 1 4-4h32a4 4 0 0 1 4 4v19a4 4 0 0 1-4 4H8a4 4 0 0 1-4-4z" fill="${tint}"/>${glyph}`;
  const doc = (band, label) =>
    `<path d="M11 4h18l10 10v28a3 3 0 0 1-3 3H11a3 3 0 0 1-3-3V7a3 3 0 0 1 3-3z" fill="#f1f4f9"/><path d="M29 4v8a2 2 0 0 0 2 2h8z" fill="#c9d1de"/><rect x="5" y="24" width="28" height="13" rx="3" fill="${band}"/><text x="19" y="33.5" font-family="Segoe UI,Arial" font-size="8.5" font-weight="700" fill="#fff" text-anchor="middle">${label}</text>`;

  const A = {
    thispc: sq("#3aa0ff", "#1c64d8", `<rect x="11" y="13" width="26" height="17" rx="2.5" fill="#e8f3ff"/><rect x="13.5" y="15.5" width="21" height="12" rx="1" fill="#59b4ff"/><rect x="19" y="32" width="10" height="3" fill="#e8f3ff"/><rect x="15" y="35" width="18" height="2.5" rx="1.2" fill="#e8f3ff"/>`),
    recycle: `<path d="M12 13h24l-2.4 28a3 3 0 0 1-3 2.7H17.4a3 3 0 0 1-3-2.7z" fill="#dfe8f5" stroke="#9fb2cc" stroke-width="1.2"/><rect x="9" y="8" width="30" height="5" rx="2" fill="#c6d3e6"/><path d="M19 19v18M24 19v18M29 19v18" stroke="#8aa0bf" stroke-width="2" stroke-linecap="round"/>`,
    control: sq("#56c1ff", "#1f7ad6", `<rect x="11" y="13" width="26" height="22" rx="3" fill="#fff" opacity=".95"/><rect x="14" y="17" width="9" height="6" rx="1.5" fill="#2f8be6"/><rect x="25" y="17" width="9" height="6" rx="1.5" fill="#43c17a"/><rect x="14" y="25" width="9" height="6" rx="1.5" fill="#f2a93b"/><rect x="25" y="25" width="9" height="6" rx="1.5" fill="#e35d5d"/>`),
    settings: circ("#5a6b85", "#2f3b52", `<circle cx="24" cy="24" r="9" fill="none" stroke="#e9eef6" stroke-width="4" stroke-dasharray="4 3.1"/><circle cx="24" cy="24" r="5.5" fill="none" stroke="#e9eef6" stroke-width="3"/>`),
    explorer: folder("#ffc83d", `<rect x="10" y="22" width="28" height="4" rx="2" fill="#2b7de9" opacity=".9"/>`),
    steam: circ("#1d3d66", "#0e1a2e", `<circle cx="30" cy="18" r="6.5" fill="none" stroke="#fff" stroke-width="2.6"/><circle cx="30" cy="18" r="3" fill="#fff"/><circle cx="17" cy="31" r="5" fill="none" stroke="#fff" stroke-width="2.4"/><path d="M5 26l10 4M20 28l6-6" stroke="#fff" stroke-width="2.6" stroke-linecap="round"/>`),
    epic: `<path d="M9 4h30a3 3 0 0 1 3 3v30l-18 7-18-7V7a3 3 0 0 1 3-3z" fill="#2a2a2a"/><text x="24" y="26" font-family="Segoe UI,Arial" font-size="12" font-weight="800" fill="#fff" text-anchor="middle">EPIC</text><text x="24" y="36" font-family="Segoe UI,Arial" font-size="6" font-weight="700" fill="#cfcfcf" text-anchor="middle">GAMES</text>`,
    valorant: sq("#ff4655", "#c8323f", `<path d="M10 14l14 17h-7L10 22z" fill="#fff"/><path d="M38 14L27 27h-6l17-13z" fill="#fff"/>`),
    minecraft: `<rect x="5" y="5" width="38" height="38" rx="3" fill="#7d5a3a"/><rect x="5" y="5" width="38" height="14" rx="3" fill="#5eac3e"/><rect x="5" y="15" width="38" height="4" fill="#4a8f30"/><rect x="10" y="24" width="6" height="6" fill="#6a4a2e"/><rect x="26" y="30" width="6" height="6" fill="#906a47"/><rect x="18" y="35" width="5" height="5" fill="#5f4128"/>`,
    battlenet: circ("#148eff", "#0a4ea8", `<path d="M15 33c-4-8 5-22 13-21M33 33c4-8-5-22-13-21M14 22c6-4 18-4 22 3" fill="none" stroke="#fff" stroke-width="2.8" stroke-linecap="round"/>`),
    xbox: circ("#1aa01a", "#0b6a0b", `<path d="M14 15c5 3 8 7 10 11 2-4 5-8 10-11M13 35c3-6 7-10 11-13 4 3 8 7 11 13" fill="none" stroke="#fff" stroke-width="3" stroke-linecap="round"/>`),
    chrome: `<circle cx="24" cy="24" r="21" fill="#db4437"/><path d="M24 24 5.8 34.5A21 21 0 0 0 24 45z" fill="#0f9d58"/><path d="M24 45a21 21 0 0 0 18.2-31.5H24z" fill="#f4b400"/><path d="M24 24 5.8 34.5 12.3 13.5" fill="#0f9d58" opacity="0"/><path d="M24 3a21 21 0 0 0-18.2 31.5L15 18.6A10 10 0 0 1 24 13.5h18.2A21 21 0 0 0 24 3z" fill="#db4437"/><path d="M5.8 34.5A21 21 0 0 0 24 45l9-15.6A10 10 0 0 1 15 29z" fill="#0f9d58"/><circle cx="24" cy="24" r="9.5" fill="#fff"/><circle cx="24" cy="24" r="7.2" fill="#4285f4"/>`,
    edge: `<defs><linearGradient id="e1" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#37c2b1"/><stop offset="1" stop-color="#1b6fd8"/></linearGradient></defs><circle cx="24" cy="24" r="21" fill="url(#e1)"/><path d="M35 30c-3 5-9 7-14 5s-8-7-6-12c2-6 9-8 14-6 4 2 5 6 3 8h-10c-1 4 3 7 8 6 2 0 4-1 5-1z" fill="#fff" opacity=".93"/>`,
    firefox: `<circle cx="24" cy="24" r="21" fill="#7542e5"/><path d="M41 18c2 9-4 23-17 24C11 43 5 33 7 24c1-4 3-6 4-7 0 2 1 4 3 5-1-4 1-9 5-11-1 3 1 6 4 7 5 1 9 4 8 9 3-2 4-6 2-10 4 2 7 4 8 1z" fill="#ff7139"/><circle cx="23" cy="26" r="8" fill="#ffbd4f" opacity=".85"/>`,
    discord: sq("#6d7cf4", "#4b58d6", `<path d="M15 16c3-1.6 5.5-2 5.5-2l.8 1.6c2-.3 3.4-.3 5.4 0l.8-1.6s2.5.4 5.5 2c2.6 4.2 3.6 8.5 3.3 13.4-2.4 1.8-4.7 2.8-6.6 3.3l-1.5-2.4c1.1-.4 2-.9 2.9-1.5-4.3 2-9.9 2-14.2 0 .9.6 1.8 1.1 2.9 1.5L15 32.7c-1.9-.5-4.2-1.5-6.6-3.3-.3-4.9.7-9.2 3.3-13.4z" fill="#fff"/><circle cx="19.8" cy="24.6" r="2.3" fill="#5865f2"/><circle cx="28.2" cy="24.6" r="2.3" fill="#5865f2"/>`, 12),
    telegram: circ("#3cb1ec", "#1d8fd0", `<path d="M12 23.5l22-8.6c1-.4 1.9.3 1.6 1.8l-3.7 17.5c-.3 1.2-1 1.5-2 .9l-5.6-4.1-2.7 2.6c-.3.3-.6.5-1.1.5l.4-5.7L31 18.9c.5-.4-.1-.6-.7-.2L17.6 26.7l-5.4-1.7c-1.2-.4-1.2-1.2.2-1.5z" fill="#fff"/>`),
    whatsapp: circ("#3ddc71", "#1aa853", `<path d="M24 11a13 13 0 0 0-11.2 19.6L11 37l6.6-1.7A13 13 0 1 0 24 11z" fill="#fff"/><path d="M19.5 18c.4-.6 1-.6 1.4 0l1.3 2.6c.2.5 0 1-.4 1.4l-.7.7c.9 1.8 2.3 3.2 4.1 4.1l.7-.7c.4-.4.9-.6 1.4-.4l2.6 1.3c.6.4.6 1 0 1.4-1.4 1.6-3.3 1.6-5.4.6a12.6 12.6 0 0 1-5.6-5.6c-1-2.1-1-4 .6-5.4z" fill="#25c264"/>`),
    spotify: circ("#2be06b", "#18b453", `<path d="M13 19c7-2.2 15-1.7 22 1.8M14.5 25c6-1.7 12.5-1.2 18 1.6M16 30.6c4.7-1.2 9.6-.8 13.8 1.3" fill="none" stroke="#0c2414" stroke-width="3" stroke-linecap="round"/>`),
    vlc: `<path d="M24 5l14 33H10z" fill="#ff8800"/><path d="M15.6 22h16.8M13 30h22" stroke="#fff" stroke-width="4"/><rect x="7" y="37" width="34" height="6" rx="2" fill="#ff8800"/><rect x="7" y="37" width="34" height="2.5" rx="1" fill="#cc6a00"/>`,
    obs: circ("#38404d", "#1e232b", `<circle cx="24" cy="24" r="15" fill="none" stroke="#fff" stroke-width="2"/><circle cx="24" cy="14.5" r="5" fill="#fff"/><circle cx="16" cy="29" r="5" fill="#fff"/><circle cx="32" cy="29" r="5" fill="#fff"/><circle cx="24" cy="14.5" r="2.2" fill="#38404d"/><circle cx="16" cy="29" r="2.2" fill="#38404d"/><circle cx="32" cy="29" r="2.2" fill="#38404d"/>`),
    blender: `<circle cx="27" cy="27" r="13" fill="#ea7600"/><circle cx="27" cy="27" r="7.5" fill="#fff"/><circle cx="27" cy="27" r="4.5" fill="#265787"/><path d="M5 22l16-12h8L14 21h9" fill="#ea7600"/>`,
    photoshop: sq("#0d1b33", "#001226", `<rect x="5.5" y="5.5" width="37" height="37" rx="9" fill="none" stroke="#31a8ff" stroke-width="2.4"/><text x="24" y="30" font-family="Segoe UI,Arial" font-size="15" font-weight="700" fill="#31a8ff" text-anchor="middle">Ps</text>`),
    resolve: circ("#3a3f4b", "#16181d", `<circle cx="17" cy="20" r="6" fill="#ec5f3a"/><circle cx="31" cy="20" r="6" fill="#55c3f0"/><circle cx="24" cy="31" r="6" fill="#f3c23a"/>`),
    audacity: sq("#1c2f73", "#0b1640", `<circle cx="24" cy="25" r="12" fill="none" stroke="#f9a33d" stroke-width="3"/><path d="M14 25h3l2-6 3 12 3-15 3 13 2-4h4" fill="none" stroke="#fff" stroke-width="2.2" stroke-linejoin="round"/>`),
    vscode: `<path d="M34 5 18 20 9.5 13.5 6 15.2v17.6l3.5 1.7L18 28l16 15 8-3.8V8.8z" fill="#1f9cf0"/><path d="M34 5v38l8-3.8V8.8z" fill="#0065a9"/><path d="M34 15 22 24l12 9z" fill="#fff" opacity=".9"/><path d="M9.5 18.5v11L14.8 24z" fill="#fff" opacity=".9"/>`,
    terminal: sq("#3a3f48", "#1b1e24", `<path d="M13 17l7 6-7 6" fill="none" stroke="#e8edf3" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/><path d="M23 31h12" stroke="#e8edf3" stroke-width="3" stroke-linecap="round"/>`),
    github: circ("#2f3540", "#151a21", `<path d="M24 11a13 13 0 0 0-4.1 25.3c.7.1.9-.3.9-.6v-2.3c-3.6.8-4.4-1.6-4.4-1.6-.6-1.5-1.4-1.9-1.4-1.9-1.2-.8.1-.8.1-.8 1.3.1 2 1.3 2 1.3 1.2 2 3.1 1.4 3.8 1.1.1-.8.5-1.4.8-1.7-2.9-.3-5.9-1.4-5.9-6.4 0-1.4.5-2.6 1.3-3.5-.1-.3-.6-1.6.1-3.4 0 0 1.1-.3 3.6 1.3a12.4 12.4 0 0 1 6.6 0c2.5-1.7 3.6-1.3 3.6-1.3.7 1.8.3 3.1.1 3.4.8.9 1.3 2.1 1.3 3.5 0 5-3 6.1-5.9 6.4.5.4.9 1.2.9 2.4v3.5c0 .4.2.8.9.6A13 13 0 0 0 24 11z" fill="#fff"/>`),
    figma: `<rect x="6" y="3" width="36" height="42" rx="10" fill="#1e1e1e"/><circle cx="20" cy="14" r="5" fill="#f24e1e"/><circle cx="28" cy="14" r="5" fill="#ff7262"/><circle cx="20" cy="24" r="5" fill="#a259ff"/><circle cx="28" cy="24" r="5" fill="#1abcfe"/><circle cx="20" cy="34" r="5" fill="#0acf83"/><rect x="15" y="9" width="10" height="10" fill="#f24e1e"/><rect x="23" y="9" width="5" height="10" fill="#ff7262"/><rect x="15" y="19" width="10" height="10" fill="#a259ff"/><path d="M15 29h10v5a5 5 0 0 1-10 0z" fill="#0acf83"/>`,
    notion: `<rect x="6" y="5" width="36" height="38" rx="7" fill="#fff"/><rect x="6" y="5" width="36" height="38" rx="7" fill="none" stroke="#222" stroke-width="2.4"/><path d="M16 14v20M16 14l15 20V14" fill="none" stroke="#111" stroke-width="3.4" stroke-linejoin="round"/>`,
    docker: sq("#2aa1ef", "#1a7ec9", `<path d="M9 25h29c1.5 0 2.4-1 3-2.3-1-.7-2.6-.7-3.6-.4-.4-1.6-1.5-2.8-2.6-3.4-.9 1.4-1 3.2-.3 4.2C33 33 25 37 18 37c-6 0-9-5-9-12z" fill="#fff"/><g fill="#fff"><rect x="13" y="19" width="4" height="4"/><rect x="18" y="19" width="4" height="4"/><rect x="23" y="19" width="4" height="4"/><rect x="18" y="14" width="4" height="4"/><rect x="23" y="14" width="4" height="4"/></g>`),
    postman: circ("#ff7a3d", "#ef5b25", `<path d="M15 33l10-10 3 3-10 9z" fill="#fff"/><circle cx="29" cy="19" r="6.5" fill="#fff"/><circle cx="29" cy="19" r="3.2" fill="#ff6c37"/>`),
    calculator: sq("#4d5868", "#2c333e", `<rect x="13" y="10" width="22" height="7" rx="1.8" fill="#9fe7c4"/><g fill="#e8edf3"><rect x="13" y="20" width="6" height="5" rx="1.2"/><rect x="21" y="20" width="6" height="5" rx="1.2"/><rect x="13" y="27" width="6" height="5" rx="1.2"/><rect x="21" y="27" width="6" height="5" rx="1.2"/><rect x="13" y="34" width="14" height="4" rx="1.2"/></g><rect x="29" y="20" width="6" height="18" rx="1.2" fill="#ff9f43"/>`),
    notepad: `<rect x="9" y="6" width="30" height="38" rx="4" fill="#f5f7fb"/><rect x="9" y="6" width="30" height="8" rx="4" fill="#3d8bff"/><path d="M15 21h18M15 27h18M15 33h12" stroke="#a7b3c6" stroke-width="2.2" stroke-linecap="round"/>`,
    snip: sq("#2f6fe6", "#1e48ad", `<circle cx="17" cy="31" r="4.5" fill="none" stroke="#fff" stroke-width="2.6"/><circle cx="31" cy="31" r="4.5" fill="none" stroke="#fff" stroke-width="2.6"/><path d="M20 28 32 12M28 28 16 12" stroke="#fff" stroke-width="2.6" stroke-linecap="round"/>`),
    zip: sq("#3a3a3a", "#1a1a1a", `<text x="24" y="31" font-family="Segoe UI,Arial" font-size="17" font-weight="800" fill="#fff" text-anchor="middle">7z</text>`),
    taskmgr: sq("#2b8a5e", "#17603f", `<path d="M10 30h6l3-9 5 14 4-19 3 14h7" fill="none" stroke="#fff" stroke-width="2.6" stroke-linejoin="round" stroke-linecap="round"/>`),
    word: sq("#2b7cd3", "#185abd", `<rect x="5" y="12" width="20" height="24" rx="3" fill="#103f91"/><text x="15" y="29.5" font-family="Segoe UI,Arial" font-size="13" font-weight="800" fill="#fff" text-anchor="middle">W</text><path d="M28 16h10M28 22h10M28 28h10M28 34h8" stroke="#fff" stroke-width="2" stroke-linecap="round" opacity=".8"/>`),
    excel: sq("#21a366", "#107c41", `<rect x="5" y="12" width="20" height="24" rx="3" fill="#0b5a2f"/><text x="15" y="29.5" font-family="Segoe UI,Arial" font-size="13" font-weight="800" fill="#fff" text-anchor="middle">X</text><path d="M28 16h10M28 22h10M28 28h10M28 34h10" stroke="#fff" stroke-width="2" stroke-linecap="round" opacity=".8"/>`),
    zoom: sq("#3a8cff", "#1c6ce8", `<rect x="10" y="17" width="19" height="14" rx="4" fill="#fff"/><path d="M30 21.5l8-4.5v14l-8-4.5z" fill="#fff"/>`, 14),
    projects: folder("#ffc83d", `<path d="M18 28l-3 3 3 3M30 28l3 3-3 3M26 27l-4 9" stroke="#8a5a00" stroke-width="2" fill="none" stroke-linecap="round"/>`),
    downloads: folder("#ffc83d", `<path d="M24 22v10M20 28l4 4 4-4" stroke="#2b7de9" stroke-width="2.6" fill="none" stroke-linecap="round"/>`),
    screenshots: folder("#ffc83d", `<rect x="17" y="23" width="14" height="10" rx="2" fill="none" stroke="#2b7de9" stroke-width="2.2"/><circle cx="24" cy="28" r="2.2" fill="#2b7de9"/>`),
    invoices: folder("#ffc83d", `<path d="M20 22h8v12l-2-1.5-2 1.5-2-1.5-2 1.5z" fill="#fff" stroke="#8a5a00" stroke-width="1.4"/>`),
    pdf: doc("#e0362c", "PDF"),
    xlsx: doc("#16824a", "XLSX"),
    jpg: `<rect x="6" y="9" width="36" height="30" rx="4" fill="#eaf1fb"/><rect x="9" y="12" width="30" height="22" rx="2" fill="#5aa9f5"/><path d="M9 30l9-9 7 7 4-4 10 10H9z" fill="#2c8a4f"/><circle cx="31" cy="18" r="3" fill="#ffe17a"/>`,
    setup: sq("#566174", "#353c49", `<rect x="13" y="14" width="22" height="20" rx="2" fill="#dde5f2"/><path d="M24 18v10M20 24l4 4 4-4" stroke="#2b7de9" stroke-width="2.4" fill="none" stroke-linecap="round"/>`),
    mp4: doc("#7b4ae2", "MP4"),
  };

  window.DS = window.DS || {};
  DS.appIconNames = Object.keys(A);
  let n = 0;
  /** Returns an element holding the app icon. Gradient ids are made unique per instance. */
  DS.appIcon = function (key, size) {
    const wrap = document.createElement("span");
    wrap.className = "app-ico";
    if (size) { wrap.style.width = size + "px"; wrap.style.height = size + "px"; }
    const id = "ai" + (++n);
    const body = (A[key] || A.setup).replace(/id="(g|e1)"/g, `id="${id}$1"`).replace(/url\(#(g|e1)\)/g, `url(#${id}$1)`);
    wrap.innerHTML = `<svg viewBox="0 0 48 48" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">${body}</svg>`;
    return wrap;
  };
})();
