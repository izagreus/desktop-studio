// Compares two runs of measure.ps1:  node tools/perf/compare.mjs .local/perf/before-*.json .local/perf/after-*.json
import { readFileSync } from "node:fs";

const load = (f) => JSON.parse(readFileSync(f, "utf8").replace(/^﻿/, ""));
const [a, b] = process.argv.slice(2).map(load);
if (!a || !b) { console.error("usage: node tools/perf/compare.mjs <before.json> <after.json>"); process.exit(1); }

const med = (xs) => { const s = [...xs].sort((x, y) => x - y); return s[Math.floor(s.length / 2)]; };
const rows = [
  ["startup: first window (median ms)", (r) => med(r.startup.map((s) => s.firstWindowMs))],
  ["startup: all windows up (median ms)", (r) => med(r.startup.map((s) => s.allWindowsMs))],
  ["idle CPU, % of all cores", (r) => r.idle.cpuPct],
  ["idle CPU, % of one core (all processes)", (r) => r.idle.cpuCorePctAll],
  ["  Rust host, % of one core", (r) => r.idle.host.cpuCorePct],
  ["  WebView2, CPU ms in the window", (r) => r.idle.webview.cpuMs],
  ["private working set, MB (RAM)", (r) => r.idle.totals.pwsMB],
  ["  Rust host, MB", (r) => r.idle.host.pwsMB],
  ["  WebView2, MB", (r) => r.idle.webview.pwsMB],
  ["private bytes, MB (committed)", (r) => r.idle.totals.privMB],
  ["  GPU process private bytes, MB (not VRAM)", (r) => r.idle.gpuProcessPrivMB],
  ["processes", (r) => r.idle.processes],
  ["WebView2 renderers", (r) => r.idle.renderers],
  ["Rust host threads", (r) => r.idle.host.threads],
  ["Rust host handles", (r) => r.idle.host.handles],
  ["all threads", (r) => r.idle.totals.threads],
  ["all handles", (r) => r.idle.totals.handles],
  ["RAM growth over the idle window, MB", (r) => +(r.idle.growth.at(-1).pwsMB - r.idle.growth[0].pwsMB).toFixed(1)],
  ["studio open/close x10: RAM change, MB", (r) => r.settingsCycles ? +(r.settingsCycles.afterPwsMB - r.settingsCycles.beforePwsMB).toFixed(1) : null],
];
console.log(`| metric | ${a.label} | ${b.label} |`);
console.log("|---|---|---|");
for (const [name, f] of rows) {
  let x, y; try { x = f(a); } catch { x = null; } try { y = f(b); } catch { y = null; }
  console.log(`| ${name} | ${x ?? "n/a"} | ${y ?? "n/a"} |`);
}
console.log(`\n${a.label}: ${a.os}, ${a.cores} logical cores, ${a.when}\n${b.label}: ${b.os}, ${b.cores} logical cores, ${b.when}`);
