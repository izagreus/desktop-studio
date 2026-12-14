// Menus, dialogs and toasts for the studio window.
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { t } from "../../core/i18n";
import { Icon, type IconName } from "../../ui/icons";
import { Button } from "./index";

export type MenuItem = { label: string; icon?: IconName; hint?: string; danger?: boolean; disabled?: boolean; onSelect: () => void } | { title: string } | "-";

/** A context menu at a point (or under a button). Arrow keys, Home/End, Enter, Escape; focus goes back where it was. */
export function Menu({ x, y, items, onClose, label }: { x: number; y: number; items: MenuItem[]; onClose: () => void; label: string }) {
  const box = useRef<HTMLDivElement>(null);
  const back = useRef<Element | null>(null);
  const [pos, setPos] = useState({ left: x, top: y });
  useLayoutEffect(() => {
    back.current = document.activeElement;
    const el = box.current; if (!el) return;
    const r = el.getBoundingClientRect();
    setPos({ left: Math.max(8, Math.min(x, innerWidth - r.width - 8)), top: Math.max(8, Math.min(y, innerHeight - r.height - 8)) });
    (el.querySelector("button:not(:disabled)") as HTMLElement | null)?.focus();
  }, [x, y]);
  useEffect(() => {
    const off = (e: PointerEvent) => { if (!box.current?.contains(e.target as Node)) onClose(); };
    const blur = () => onClose();
    window.addEventListener("pointerdown", off, true); window.addEventListener("blur", blur); window.addEventListener("resize", blur);
    return () => { window.removeEventListener("pointerdown", off, true); window.removeEventListener("blur", blur); window.removeEventListener("resize", blur); (back.current as HTMLElement | null)?.focus?.(); };
  }, [onClose]);
  const keys = (e: React.KeyboardEvent) => {
    const all = [...(box.current?.querySelectorAll<HTMLButtonElement>("button:not(:disabled)") ?? [])];
    const i = all.indexOf(document.activeElement as HTMLButtonElement);
    const j = e.key === "ArrowDown" ? i + 1 : e.key === "ArrowUp" ? i - 1 : e.key === "Home" ? 0 : e.key === "End" ? all.length - 1 : null;
    if (e.key === "Escape" || e.key === "Tab") { e.preventDefault(); e.stopPropagation(); onClose(); return; }
    if (j === null || !all.length) return;
    e.preventDefault();
    all[(j + all.length) % all.length].focus();
  };
  return (
    <div ref={box} className="ds-menu" role="menu" aria-label={label} style={pos} onKeyDown={keys} onContextMenu={(e) => e.preventDefault()}>
      {items.map((it, i) => it === "-" ? <div key={i} className="ds-menu-sep" role="separator" />
        : "title" in it ? <div key={i} className="ds-menu-title">{it.title}</div>
        : <button key={i} type="button" role="menuitem" className={`ds-menu-item ${it.danger ? "danger" : ""}`} disabled={it.disabled} onClick={() => { onClose(); it.onSelect(); }}>
            {it.icon ? <Icon name={it.icon} size={16} /> : <span style={{ width: 16 }} />}<span>{it.label}</span>{it.hint && <span className="hint">{it.hint}</span>}
          </button>)}
    </div>
  );
}

/** State for one menu at a time: open it from a right-click or from a button. */
export function useMenu() {
  const [menu, setMenu] = useState<{ x: number; y: number; items: MenuItem[]; label: string } | null>(null);
  const openAt = useCallback((e: { clientX: number; clientY: number; preventDefault?: () => void }, items: MenuItem[], label: string) => { e.preventDefault?.(); setMenu({ x: e.clientX, y: e.clientY, items, label }); }, []);
  const openUnder = useCallback((el: Element, items: MenuItem[], label: string) => { const r = el.getBoundingClientRect(); setMenu({ x: getComputedStyle(el).direction === "rtl" ? r.right - 200 : r.left, y: r.bottom + 4, items, label }); }, []);
  const close = useCallback(() => setMenu(null), []);
  return useMemo(() => ({ menu, openAt, openUnder, close }), [menu, openAt, openUnder, close]);
}

/** Modal dialog: focus stays inside, Escape cancels, focus returns to where it was. */
export function Dialog({ title, icon, danger, children, actions, onCancel, labelledBy = "ds-dialog-title" }: { title: ReactNode; icon?: IconName; danger?: boolean; children?: ReactNode; actions: ReactNode; onCancel: () => void; labelledBy?: string }) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const back = document.activeElement as HTMLElement | null;
    const first = box.current?.querySelector<HTMLElement>("[autofocus], input, button.primary, button.danger-solid, button");
    first?.focus();
    return () => back?.focus?.();
  }, []);
  const keys = (e: React.KeyboardEvent) => {
    if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); onCancel(); return; }
    if (e.key !== "Tab") return;
    const all = [...(box.current?.querySelectorAll<HTMLElement>("button, input, select, textarea, [tabindex]:not([tabindex='-1'])") ?? [])].filter((x) => !x.hasAttribute("disabled"));
    if (!all.length) return;
    const i = all.indexOf(document.activeElement as HTMLElement);
    if (e.shiftKey && i <= 0) { e.preventDefault(); all[all.length - 1].focus(); } else if (!e.shiftKey && i === all.length - 1) { e.preventDefault(); all[0].focus(); }
  };
  return (
    <div className="ds-scrim" onPointerDown={(e) => { if (e.target === e.currentTarget) onCancel(); }}>
      <div ref={box} className="ds-dialog" role="dialog" aria-modal="true" aria-labelledby={labelledBy} onKeyDown={keys}>
        <div className="ds-dialog-head">
          {icon && <span className={`ico ${danger ? "danger" : ""}`}><Icon name={icon} size={20} /></span>}
          <div style={{ display: "grid", gap: 6 }}><h2 id={labelledBy} className="ds-t-panel">{title}</h2>{children}</div>
        </div>
        <div className="ds-dialog-actions">{actions}</div>
      </div>
    </div>
  );
}

/** Ask before something big. The consequence is spelled out in `body`. */
export function ConfirmDialog({ title, body, yes, danger, onYes, onCancel }: { title: string; body: ReactNode; yes: string; danger?: boolean; onYes: () => void; onCancel: () => void }) {
  return (
    <Dialog title={title} icon={danger ? "alert" : "info"} danger={danger} onCancel={onCancel}
      actions={<><Button kind="subtle" onClick={onCancel}>{t("Cancel")}</Button><Button kind={danger ? "danger-solid" : "primary"} onClick={() => { onCancel(); onYes(); }}>{yes}</Button></>}>
      <p className="ds-t-desc">{body}</p>
    </Dialog>
  );
}

/** One "ask first" at a time: confirm.ask({...}) shows it; render {confirm.node}. */
export function useConfirm() {
  const [ask, setAsk] = useState<{ title: string; body: ReactNode; yes: string; danger?: boolean; onYes: () => void } | null>(null);
  return { ask: setAsk, node: ask && <ConfirmDialog {...ask} onCancel={() => setAsk(null)} /> };
}

export interface ToastMsg { id: string; text: ReactNode; kind?: "info" | "error"; action?: { label: string; run: () => void; disabled?: boolean }; onDismiss?: () => void; dismissLabel?: string }
/** Toasts at the bottom centre. Each one is dismissable; errors stay until dismissed. */
export function Toasts({ items }: { items: ToastMsg[] }) {
  if (!items.length) return null;
  return (
    <div className="ds-toasts" role="status" aria-live="polite">
      {items.map((m) => (
        <div key={m.id} className={`ds-toast ${m.kind ?? "info"}`}>
          <Icon name={m.kind === "error" ? "alert" : "info"} size={18} />
          <span className="msg">{m.text}</span>
          {m.action && <Button size="sm" kind="primary" disabled={m.action.disabled} onClick={m.action.run}>{m.action.label}</Button>}
          {m.onDismiss && <Button size="sm" kind="subtle" onClick={m.onDismiss}>{m.dismissLabel ?? t("Dismiss")}</Button>}
        </div>
      ))}
    </div>
  );
}
