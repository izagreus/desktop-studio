// Page frame for the studio: title, description, actions; and the jump-to-a-setting behaviour.
import { useEffect, useRef, useState, type ReactNode } from "react";
import { useApp } from "../../app/context";
import type { DesktopItem } from "../../core/types";
import { Icon, type IconName } from "../../ui/icons";
import { iconOf, loadIcons } from "../../ui/shellIcons";

export function PageHead({ title, desc, actions }: { title: string; desc?: ReactNode; actions?: ReactNode }) {
  return (
    <div className="sh-head">
      <div className="sh-head-txt"><h1 className="ds-t-page" tabIndex={-1}>{title}</h1>{desc && <p className="ds-t-desc">{desc}</p>}</div>
      {actions && <div className="sh-head-actions">{actions}</div>}
    </div>
  );
}

/** Scrolls to the anchor a jump asked for (settings search, "Edit group"…), flashes it and moves focus to its control. */
export function flashAnchor(target: string) {
  const sel = `[data-setting="${CSS.escape(target)}"], [data-section="${CSS.escape(target)}"]`;
  const el = document.querySelector<HTMLElement>(sel);
  if (!el) return false;
  const still = matchMedia("(prefers-reduced-motion: reduce)").matches || document.querySelector(".shell[data-motion='off']");
  el.scrollIntoView({ block: "center", behavior: still ? "auto" : "smooth" });
  el.classList.remove("is-flash"); void el.offsetWidth; el.classList.add("is-flash");
  setTimeout(() => el.classList.remove("is-flash"), 1700);
  (el.querySelector<HTMLElement>("button:not(:disabled), input, select, textarea") ?? el).focus({ preventScroll: true });
  return true;
}

/** Back to the top of the page (after switching a tab inside it, so its header is in view). */
export const toTop = () => document.getElementById("studio-main")?.scrollTo({ top: 0 });

/** Call in a page: when the shell has a jump target, show it once the page has drawn it. */
export function useJumpTarget(ready = true) {
  const { nav } = useApp();
  const { target, consumeTarget } = nav;
  useEffect(() => {
    if (!target || !ready) return;
    let tries = 0, timer: ReturnType<typeof setTimeout>;
    const tryIt = () => { if (flashAnchor(target) || ++tries > 20) consumeTarget(); else timer = setTimeout(tryIt, 50); };
    timer = setTimeout(tryIt, 0);
    return () => clearTimeout(timer);
  }, [target, ready, consumeTarget]);
}

const KIND_ICON: Record<DesktopItem["kind"], IconName> = { system: "monitor", shortcut: "arrow", internetShortcut: "search", application: "widget", folder: "folder", file: "note" };

/**
 * The real Windows icon of a desktop item (from item_icons, cached and bounded in shellIcons.ts). While it loads, or
 * outside the app, a neutral line icon for its kind: never a coloured square.
 */
export function AppIcon({ item, size = 24 }: { item: Pick<DesktopItem, "parsingPath" | "kind" | "name">; size?: number }) {
  const [src, setSrc] = useState(() => iconOf(item.parsingPath));
  const path = useRef(item.parsingPath);
  useEffect(() => {
    path.current = item.parsingPath;
    const have = iconOf(item.parsingPath);
    setSrc(have);
    if (have) return;
    let live = true;
    void loadIcons([item.parsingPath], 32).then(() => { if (live && path.current === item.parsingPath) setSrc(iconOf(item.parsingPath)); });
    return () => { live = false; };
  }, [item.parsingPath]);
  return src
    ? <img className="sh-app-ico" src={src} width={size} height={size} alt="" draggable={false} />
    : <span className="sh-app-ico sh-app-fallback" style={{ width: size, height: size }} aria-hidden><Icon name={KIND_ICON[item.kind] ?? "note"} size={Math.round(size * 0.72)} /></span>;
}
