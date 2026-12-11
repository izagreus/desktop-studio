// PC parts widget: processor, graphics card, memory, motherboard, drives and Windows, each with its maker.
// A click on a part copies it, and a click on the title copies the whole list. On the desktop the face is drawn by
// its own window over the widget (PinView), which takes the clicks; rows carry data-open="copy:…".
import { useEffect, useState } from "react";
import { t } from "../core/i18n";
import type { Widget } from "../core/widgets";
import { allText, partText, shortName, specs, type Part, type PartKind } from "../platform/specs";

const KIND: Record<PartKind, string> = { cpu: "CPU", gpu: "GPU", ram: "RAM", board: "Motherboard", pc: "PC", disk: "Drive", os: "Windows" };
const BRAND: Record<string, string> = {
  AMD: "#ff4d4d", Intel: "#3ea8ff", NVIDIA: "#76b900", MSI: "#ff3b3b", ASUS: "#9aa4b2", Gigabyte: "#ff8a1f", ASRock: "#5ab0ff",
  Samsung: "#4f7dff", WD: "#a7b3c2", Seagate: "#4cc38a", Kingston: "#e04545", Corsair: "#f5d000", "G.Skill": "#ff5a5a", Crucial: "#4fa3ff",
  "SK hynix": "#ff8b3d", Microsoft: "#00a4ef", Lenovo: "#ff3b3b", Dell: "#2aa7ff", HP: "#2aa7ff", Acer: "#83b81a",
};

function useSpecs() {
  const [p, setP] = useState<Part[] | null>(null);
  useEffect(() => {
    let live = true;
    const ask = () => void specs.read().then((x) => { if (live) setP(x); }).catch(() => { if (live) setP([]); });
    ask();
    const id = setInterval(ask, 10 * 60 * 1000);
    return () => { live = false; clearInterval(id); };
  }, []);
  return p;
}

/** Which copy was just made, to tick it for a moment. */
function useCopied() {
  const [done, setDone] = useState<string | null>(null);
  useEffect(() => {
    if (!("__TAURI_INTERNALS__" in window)) return;
    let off: (() => void) | undefined, gone = false, timer = 0;
    void import("@tauri-apps/api/event").then((ev) => ev.listen<{ text: string }>("specs-copied", (e) => {
      setDone(e.payload.text); clearTimeout(timer); timer = window.setTimeout(() => setDone(null), 1600);
    })).then((u) => { if (gone) u(); else off = u; });
    return () => { gone = true; off?.(); clearTimeout(timer); };
  }, []);
  return done;
}

export function SpecsFace({ w }: { w: Widget }) {
  const parts = useSpecs(), done = useCopied();
  const dir = w.lang === "ar" ? "rtl" : "ltr";
  if (!parts) return <div className="w-empty" dir={dir}>{t("Reading the PC…", undefined, w.lang)}</div>;
  if (!parts.length) return <div className="w-empty" dir={dir}>{t("The parts could not be read.", undefined, w.lang)}</div>;
  const shown = w.size === "s" ? parts.filter((p) => p.kind === "cpu" || p.kind === "gpu" || p.kind === "ram").slice(0, 3) : w.size === "m" ? parts.slice(0, 6) : parts.slice(0, 9);
  const all = allText(parts);
  const title = w.size !== "s";
  // One row is the name, its line below and the gap, about 2.9 text heights (1.9 on the small size).
  const units = shown.length * (w.size === "s" ? 1.9 : 2.9) + (title ? 1.6 : 0);
  const fs = Math.min(7.5, 84 / Math.max(1, units));
  return (
    <div className={`sp-face ${w.size}`} dir={dir} style={{ ["--fs" as string]: `${fs}cqh` }}>
      {title && <div className="sp-title" data-open={`copy:${all}`}><span>{t("This PC", undefined, w.lang)}</span><em className={done === all ? "on" : ""}>{done === all ? t("Copied ✓", undefined, w.lang) : t("Copy all", undefined, w.lang)}</em></div>}
      {shown.map((p, i) => {
        const text = partText(p), copied = done === text;
        return (
          <div className={`sp-row ${copied ? "copied" : ""}`} key={i} data-open={`copy:${text}`}>
            <div className="sp-top" dir="ltr">
              {p.brand && <span className="sp-brand" style={{ ["--b" as string]: BRAND[p.brand] ?? "rgba(255,255,255,.7)" }}>{p.brand}</span>}
              <b>{shortName(p)}</b>
            </div>
            {w.size !== "s" && <div className="sp-sub">{copied ? t("Copied ✓", undefined, w.lang) : <><span>{t(KIND[p.kind], undefined, w.lang)}</span>{p.detail && <i dir="ltr">{p.detail}</i>}</>}</div>}
          </div>
        );
      })}
    </div>
  );
}
