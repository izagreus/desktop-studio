// Median and range of several measure.ps1 runs per build:
//   node tools/perf/summary.mjs "base=.local/perf/p5-base-*.json" "final=.local/perf/p5-final-*.json"
import { readFileSync, readdirSync } from "node:fs";
import { basename, dirname, join } from "node:path";

// measure.ps1 writes UTF-16 from Windows PowerShell 5.1 (and UTF-8 elsewhere).
const load = (f) => { const b = readFileSync(f); const t = b[0] === 0xff && b[1] === 0xfe ? b.toString("utf16le") : b.toString("utf8"); return JSON.parse(t.replace(/^\uFEFF/, "")); };
const glob = (pat) => { const dir = dirname(pat), re = new RegExp("^" + basename(pat).replace(/[.+^${}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*") + "$"); return readdirSync(dir).filter((f) => re.test(f)).sort().map((f) => join(dir, f)); };
const med = (xs) => { const s = [...xs].sort((x, y) => x - y); return s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2; };
const metrics = [
  ["startup: first window, ms", (r) => med(r.startup.map((s) => s.firstWindowMs))],
  ["startup: all windows up (first time), ms", (r) => med(r.startup.map((s) => s.allWindowsFirstMs ?? NaN))],
  ["startup: window count steady, ms", (r) => med(r.startup.map((s) => s.allWindowsMs))],
  ["idle CPU, % of all cores", (r) => r.idle.cpuPct],
  ["private working set, MB", (r) => r.idle.totals.pwsMB],
  ["  WebView2, MB", (r) => r.idle.webview.pwsMB],
  ["  Rust host, MB", (r) => r.idle.host.pwsMB],
  ["private bytes, MB", (r) => r.idle.totals.privMB],
  ["processes", (r) => r.idle.processes],
  ["WebView2 renderers", (r) => r.idle.renderers],
  ["RAM growth over idle, MB", (r) => r.idle.growth.at(-1).pwsMB - r.idle.growth[0].pwsMB],
  ["studio open/close x10: RAM change, MB", (r) => (r.settingsCycles ? r.settingsCycles.afterPwsMB - r.settingsCycles.beforePwsMB : NaN)],
];
const sets = process.argv.slice(2).map((a) => { const [label, pat] = a.split("="); return { label, runs: glob(pat).map(load) }; });
const fmt = (xs) => { const v = xs.filter((x) => Number.isFinite(x)); if (!v.length) return "n/a"; const m = med(v), lo = Math.min(...v), hi = Math.max(...v); return `${+m.toFixed(2)} (${+lo.toFixed(2)}–${+hi.toFixed(2)})`; };
console.log(`| metric | ${sets.map((s) => `${s.label} (n=${s.runs.length})`).join(" | ")} |`);
console.log(`|---|${sets.map(() => "---").join("|")}|`);
for (const [name, f] of metrics) console.log(`| ${name} | ${sets.map((s) => fmt(s.runs.map((r) => { try { return f(r); } catch { return NaN; } }))).join(" | ")} |`);
