// PC usage widget: processor, graphics card, memory, disk and network, temperatures, a minute of history and the
// busiest apps; each can be switched on or off. The figures come from the app (read every second, paused while a game
// or video fills a screen).
import { useEffect, useState } from "react";
import { t } from "../core/i18n";
import { USAGE_EVERY, usageShows, type UsagePart, type Widget } from "../core/widgets";
import { memText, speedText, usage, type Usage } from "../platform/usage";

const GPU = "#a78bfa", RAM = "#34d399", VRAM = "#f472b6", DISK = "#fbbf24", NET = "#38bdf8";

function useUsage(paused?: () => boolean, asked = 1) {
  const every = Math.min(5, Math.max(1, Number(asked) || 1)); // a damaged setting never makes a runaway timer
  const [u, setU] = useState<Usage | null>(null);
  useEffect(() => {
    let live = true;
    // Asked twice per reading so a new one shows at once; the same reading is not drawn again.
    let last = "";
    const ask = () => { if (!paused?.()) void usage.now(every * 1000).then((x) => { const k = `${x.cpu}|${x.ram}|${x.gpu}|${x.disk}|${x.net_down}|${x.paused}`; if (live && x.ready && k !== last) { last = k; setU(x); } }).catch(() => {}); };
    ask();
    const id = setInterval(ask, Math.max(125, every * 500));
    return () => { live = false; clearInterval(id); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [every]);
  return u;
}

const pct = (v: number | null | undefined) => (v == null ? "–" : `${Math.round(v)}%`);
const deg = (v: number | null | undefined) => (v == null ? null : `${Math.round(v)}°`);

function Ring({ value, color }: { value: number; color: string }) {
  const r = 40, c = 2 * Math.PI * r;
  return (
    <svg className="u-ring" viewBox="0 0 100 100" aria-hidden>
      <circle cx="50" cy="50" r={r} fill="none" stroke="rgba(255,255,255,.14)" strokeWidth="9" />
      <circle cx="50" cy="50" r={r} fill="none" stroke={color} strokeWidth="9" strokeLinecap="round"
        strokeDasharray={`${(c * Math.min(100, value)) / 100} ${c}`} transform="rotate(-90 50 50)" />
    </svg>
  );
}

interface Row { key: string; label: string; value: number | null; color: string; extra?: string | null; text?: string }

function Bar({ r }: { r: Row }) {
  return (
    <div className="u-bar">
      <span className="u-bar-top"><b>{r.label}</b>{r.extra && <i>{r.extra}</i>}<em dir="ltr">{r.text ?? pct(r.value)}</em></span>
      {r.value != null && <span className="u-track"><span style={{ transform: `scaleX(${Math.min(100, r.value) / 100})`, background: r.color }} /></span>}
    </div>
  );
}

function Graph({ u, color, gpu }: { u: Usage; color: string; gpu: boolean }) {
  const line = (pts: number[]) => pts.map((v, i) => `${(i / Math.max(1, pts.length - 1)) * 100},${40 - (Math.min(100, v) / 100) * 38}`).join(" ");
  return (
    <svg className="u-graph" viewBox="0 0 100 40" preserveAspectRatio="none" aria-hidden>
      {[10, 20, 30].map((y) => <line key={y} x1="0" x2="100" y1={y} y2={y} stroke="rgba(255,255,255,.08)" strokeWidth=".4" />)}
      {gpu && u.gpu != null && <polyline points={line(u.history.gpu)} fill="none" stroke={GPU} strokeWidth="1.3" vectorEffect="non-scaling-stroke" />}
      <polyline points={line(u.history.cpu)} fill="none" stroke={color} strokeWidth="1.6" vectorEffect="non-scaling-stroke" />
    </svg>
  );
}

export function UsageFace({ w, paused }: { w: Widget; paused?: () => boolean }) {
  const u = useUsage(paused, w.every ?? USAGE_EVERY);
  const dir = w.lang === "ar" ? "rtl" : "ltr";
  if (!u) return <div className="w-empty" dir={dir}>{t("Reading the PC…", undefined, w.lang)}</div>;
  const on = (p: UsagePart) => usageShows(w, p);
  const temps = on("temps");
  const rows: Row[] = [
    ...(on("cpu") ? [{ key: "cpu", label: "CPU", value: u.cpu, color: w.color, extra: temps ? deg(u.cpu_temp) : null }] : []),
    ...(on("gpu") && u.gpu != null ? [{ key: "gpu", label: "GPU", value: u.gpu, color: GPU, extra: temps ? deg(u.gpu_temp) : null }] : []),
    ...(on("ram") ? [{ key: "ram", label: "RAM", value: u.ram, color: RAM, extra: `${u.ram_used_gb.toFixed(1)} / ${Math.round(u.ram_total_gb)} GB` }] : []),
    ...(on("vram") && u.vram_gb != null ? [(u.vram_total_gb ? { key: "vram", label: "VRAM", value: Math.min(100, (u.vram_gb / u.vram_total_gb) * 100), color: VRAM, extra: `${u.vram_gb.toFixed(1)} / ${Math.round(u.vram_total_gb)} GB` } : { key: "vram", label: "VRAM", value: null, color: VRAM, text: `${u.vram_gb.toFixed(1)} GB` })] : []),
    ...(on("disk") && u.disk != null ? [{ key: "disk", label: t("Disk", undefined, w.lang), value: u.disk, color: DISK, extra: temps ? deg(u.disk_temp ?? null) : null }] : []),
    ...(on("net") && u.net_down != null ? [{ key: "net", label: t("Network", undefined, w.lang), value: null, color: NET, text: `↓ ${speedText(u.net_down)}  ↑ ${speedText(u.net_up ?? 0)}` }] : []),
  ];
  const note = u.paused ? <small className="u-note">{t("Paused: full screen", undefined, w.lang)}</small> : null;
  if (w.size === "s") {
    const [lead, ...rest] = rows.filter((r) => r.value != null);
    return (
      <div className="u-face s" dir={dir}>
        {lead && <div className="u-ring-box"><Ring value={lead.value!} color={lead.color} /><span><b dir="ltr">{pct(lead.value)}</b><i>{lead.label}</i></span></div>}
        <div className="u-mini" dir="ltr">{rest.slice(0, 2).map((r) => <span key={r.key} style={{ color: r.color }}>{r.label} {pct(r.value)}</span>)}</div>
        {note}
      </div>
    );
  }
  const apps = on("apps") ? u.apps.slice(0, w.size === "l" ? 3 : 2) : [];
  const graph = on("graph");
  // Everything shares the height: the more it shows, the smaller the text.
  const units = rows.reduce((n, r) => n + (r.value != null ? 2.3 : 1.5), 0) + (graph ? 3.2 : 0) + (apps.length ? apps.length * 1.3 + 0.6 : 0);
  const fs = Math.min(7, 86 / Math.max(1, units));
  return (
    <div className={`u-face ${w.size}`} dir={dir} style={{ ["--fs" as string]: `${fs}cqh` }}>
      {graph && <Graph u={u} color={w.color} gpu={on("gpu")} />}
      <div className="u-bars">{rows.map((r) => <Bar key={r.key} r={r} />)}</div>
      {apps.length > 0 && (
        <div className="u-apps">
          {apps.map((a) => <span key={a.exe}><b>{a.name}</b><em dir="ltr">{a.cpu.toFixed(a.cpu < 10 ? 1 : 0)}% · {memText(a.ram)}</em></span>)}
        </div>
      )}
      {note}
    </div>
  );
}
