// Synthetic fixtures. Shapes and geometry mirror a real read-only probe (4K @150 %, spacing 112x127,
// grid origin 29,2) but names are generic and no personal paths are included.
import type { ScanPayload } from "../core/scan";

const U = "C:\\Users\\Demo\\Desktop\\";
const P = "C:\\Users\\Public\\Desktop\\";
const LINK = 1078001664; // SFGAO_LINK | SFGAO_FILESYSTEM | SFGAO_STREAM ...
const FILE = 1077936128;
const FOLDER = 1610612736;
const HIDDEN_FOLDER = 1611137024;
const VIRTUAL = 536870912;

type Spec = [name: string, path: string, attributes: number];

const SINGLE_ITEMS: Spec[] = [
  ["Recycle Bin", "::{645FF040-5081-101B-9F08-00AA002F954E}", VIRTUAL],
  ["This PC", "::{20D04FE0-3AEA-1069-A2D8-08002B30309D}", VIRTUAL],
  ["Network", "::{F02C1A0D-BE21-4350-88B0-7367FC96EF3C}", VIRTUAL],
  ["Control Panel", "::{5399E694-6CE5-4D6C-8FCE-1D8870FDCBA0}", 0],
  ["Telegram", U + "Telegram.lnk", LINK],
  ["Microsoft Edge", P + "Microsoft Edge.lnk", LINK],
  ["Google Chrome", P + "Google Chrome.lnk", LINK],
  ["Work - Chrome", U + "Work - Chrome.lnk", LINK],
  ["Discord", U + "Discord.lnk", LINK],
  ["Signal", U + "Signal.lnk", LINK],
  ["GitHub Desktop", U + "GitHub Desktop.lnk", LINK],
  ["Visual Studio Code", U + "Visual Studio Code.lnk", LINK],
  ["Postman", U + "Postman.lnk", LINK],
  ["Steam", P + "Steam.lnk", LINK],
  ["Epic Games Launcher", P + "Epic Games Launcher.lnk", LINK],
  ["GOG GALAXY", P + "GOG GALAXY.lnk", LINK],
  ["Riot Client", U + "Riot Client.lnk", LINK],
  ["Counter-Strike 2", U + "Counter-Strike 2.url", LINK],
  ["Portal 2", U + "Portal 2.url", LINK],
  ["Hollow Knight", U + "Hollow Knight.url", LINK],
  ["OBS Studio", P + "OBS Studio.lnk", LINK],
  ["VLC media player", P + "VLC media player.lnk", LINK],
  ["Audacity", U + "Audacity.lnk", LINK],
  ["Blender", U + "Blender.lnk", LINK],
  ["DaVinci Resolve", P + "DaVinci Resolve.lnk", LINK],
  ["Wallpaper Engine", U + "Wallpaper Engine.url", LINK],
  ["CPUID CPU-Z", P + "CPUID CPU-Z.lnk", LINK],
  ["TechPowerUp GPU-Z", P + "TechPowerUp GPU-Z.lnk", LINK],
  ["MSI Afterburner", U + "MSI Afterburner.lnk", LINK],
  ["Bitwarden", U + "Bitwarden.lnk", LINK],
  ["AnyDesk", P + "AnyDesk.lnk", LINK],
  ["Recuva", P + "Recuva.lnk", LINK],
  ["Quarterly report.xlsx", U + "Quarterly report.xlsx", FILE],
  ["Invoice 0142.pdf", U + "Invoice 0142.pdf", FILE],
  ["notes.txt", U + "notes.txt", FILE],
  ["Screenshot 2026-11-02.png", U + "Screenshot 2026-11-02.png", FILE],
  ["Projects", U + "Projects", FOLDER],
  ["Downloads (old)", U + "Downloads (old)", FOLDER],
  [".sync-temp", U + ".sync-temp", HIDDEN_FOLDER],
  ["Tool Launcher", U + "Tool Launcher.lnk", LINK],
  // Same display name on user + public desktop: an identity-collision case.
  ["Notepad++", U + "Notepad++.lnk", LINK],
  ["Notepad++", P + "Notepad++.lnk", LINK],
];

// Deterministic "messy" positions on the real grid: a few columns down the left, clusters elsewhere.
function scatter(n: number, origin: { x: number; y: number }, spacing: { x: number; y: number }, cols: number, rows: number) {
  const cells: { x: number; y: number }[] = [];
  const used = new Set<string>();
  let seed = 7;
  const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
  for (let i = 0; i < n; i++) {
    let c: number, r: number;
    if (i < 14) { c = Math.floor(i / rows); r = i % rows; } // looks like default left-column fill
    else do { c = Math.floor(rnd() * cols); r = Math.floor(rnd() * rows); } while (used.has(`${c},${r}`));
    used.add(`${c},${r}`);
    cells.push({ x: origin.x + c * spacing.x, y: origin.y + r * spacing.y });
  }
  return cells;
}

const s1 = { x: 112, y: 127 };
const pos1 = scatter(SINGLE_ITEMS.length, { x: 29, y: 2 }, s1, 34, 16);

export const singleMonitor4k: ScanPayload = {
  capturedAt: "2026-11-30T09:00:00.000Z",
  monitors: [{ device: "\\\\.\\DISPLAY1", primary: true, bounds: { x: 0, y: 0, w: 3840, h: 2160 }, work: { x: 0, y: 0, w: 3840, h: 2088 }, dpi: 144 }],
  virtualScreen: { x: 0, y: 0, w: 3840, h: 2160 },
  view: { windowRect: { x: 0, y: 0, w: 3840, h: 2160 }, viewMode: 1, iconSize: 35, spacing: s1, autoArrange: false, snapToGrid: true },
  items: SINGLE_ITEMS.map(([name, parsingPath, attributes], i) => ({ name, parsingPath, attributes, position: pos1[i] })),
};

// Secondary monitor on the LEFT (negative virtual coords) and offset vertically; mixed scaling.
const s2 = { x: 76, y: 105 };
const view2 = { x: -1920, y: 0 };
const DUAL_ITEMS = SINGLE_ITEMS.slice(0, 24);
export const dualMonitor: ScanPayload = {
  capturedAt: "2026-11-30T09:00:00.000Z",
  monitors: [
    { device: "\\\\.\\DISPLAY1", primary: true, bounds: { x: 0, y: 0, w: 2560, h: 1440 }, work: { x: 0, y: 0, w: 2560, h: 1392 }, dpi: 96 },
    { device: "\\\\.\\DISPLAY2", primary: false, bounds: { x: -1920, y: 180, w: 1920, h: 1080 }, work: { x: -1920, y: 180, w: 1920, h: 1032 }, dpi: 120 },
  ],
  virtualScreen: { x: -1920, y: 0, w: 4480, h: 1440 },
  view: { windowRect: { x: view2.x, y: view2.y, w: 4480, h: 1440 }, viewMode: 1, iconSize: 32, spacing: s2, autoArrange: false, snapToGrid: true },
  // Positions are view-relative: primary monitor starts at view x = 1920.
  items: DUAL_ITEMS.map(([name, parsingPath, attributes], i) => ({
    name, parsingPath, attributes,
    position: { x: 1920 + 20 + (i % 3) * s2.x, y: 2 + Math.floor(i / 3) * s2.y },
  })),
};

export const FIXTURES = [
  { id: "single-4k", label: "Sample · 4K at 150 %", scan: singleMonitor4k },
  { id: "dual", label: "Sample · two monitors, mixed DPI", scan: dualMonitor },
];
