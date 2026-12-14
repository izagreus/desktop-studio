// Design-system components for the studio window (the approved navigation-first design).
// Small, typed, keyboard-accessible, RTL-safe (logical CSS properties), no state beyond what each control needs.
import { useEffect, useId, useRef, type ButtonHTMLAttributes, type ReactNode } from "react";
import { t } from "../../core/i18n";
import { Icon, type IconName } from "../../ui/icons";

type Kind = "default" | "primary" | "subtle" | "danger" | "danger-solid";
const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(" ");

export function Button({ kind = "default", icon, size, children, className, ...rest }: { kind?: Kind; icon?: IconName; size?: "sm" } & ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button type="button" className={cx("ds-btn", kind !== "default" && kind, size, className)} {...rest}>
      {icon && <Icon name={icon} size={size === "sm" ? 15 : 17} />}{children}
    </button>
  );
}

/** An icon-only button always has a label (shown as its tooltip). */
export function IconButton({ icon, label, size, pressed, className, ...rest }: { icon: IconName; label: string; size?: "sm"; pressed?: boolean } & ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button type="button" className={cx("ds-icon-btn", size, className)} aria-label={label} data-tip={label} aria-pressed={pressed} {...rest}>
      <Icon name={icon} size={size === "sm" ? 16 : 19} />
    </button>
  );
}

export function Switch({ on, onChange, label, disabled, id }: { on: boolean; onChange: (v: boolean) => void; label: string; disabled?: boolean; id?: string }) {
  return <button type="button" id={id} role="switch" className="ds-switch" aria-checked={on} aria-label={label} disabled={disabled} onClick={() => onChange(!on)} />;
}

export function Checkbox({ on, onChange, label }: { on: boolean; onChange: (v: boolean) => void; label: ReactNode }) {
  return <label className="ds-check"><input type="checkbox" checked={on} onChange={(e) => onChange(e.target.checked)} />{label}</label>;
}

/** Segmented control (radio group) or tabs (role="tablist"). Arrow keys move, in the reading direction. */
export function Seg<T extends string>({ value, options, onChange, label, tabs }: { value: T; options: { id: T; label: string; icon?: IconName }[]; onChange: (v: T) => void; label: string; tabs?: boolean }) {
  const box = useRef<HTMLDivElement>(null);
  const key = (e: React.KeyboardEvent, i: number) => {
    const rtl = getComputedStyle(e.currentTarget).direction === "rtl";
    const d = e.key === "ArrowRight" ? (rtl ? -1 : 1) : e.key === "ArrowLeft" ? (rtl ? 1 : -1) : e.key === "Home" ? -i : e.key === "End" ? options.length - 1 - i : 0;
    if (!d) return;
    e.preventDefault();
    const next = options[(i + d + options.length) % options.length];
    onChange(next.id);
    (box.current?.children[(i + d + options.length) % options.length] as HTMLElement | undefined)?.focus();
  };
  return (
    <div className="ds-seg" ref={box} role={tabs ? "tablist" : "radiogroup"} aria-label={label}>
      {options.map((o, i) => {
        const on = o.id === value;
        return (
          <button key={o.id} type="button" role={tabs ? "tab" : "radio"} aria-checked={tabs ? undefined : on} aria-selected={tabs ? on : undefined} tabIndex={on ? 0 : -1}
            onClick={() => onChange(o.id)} onKeyDown={(e) => key(e, i)}>
            {o.icon && <Icon name={o.icon} size={16} />}<span>{o.label}</span>
          </button>
        );
      })}
    </div>
  );
}

/** Search box: Escape clears it (and only then lets Escape through). */
export function SearchBox({ value, onChange, label, placeholder, onKeyDown, inputRef, ...aria }: { value: string; onChange: (v: string) => void; label: string; placeholder?: string;
  onKeyDown?: (e: React.KeyboardEvent<HTMLInputElement>) => void; inputRef?: React.Ref<HTMLInputElement> } & Omit<React.InputHTMLAttributes<HTMLInputElement>, "value" | "onChange" | "onKeyDown" | "placeholder"> & { "data-test"?: string }) {
  return (
    <div className="ds-search">
      <Icon name="search" size={16} />
      <input ref={inputRef} className="ds-input" type="search" value={value} aria-label={label} placeholder={placeholder ?? label} autoComplete="off" spellCheck={false} dir="auto"
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={(e) => { if (e.key === "Escape" && value) { e.preventDefault(); e.stopPropagation(); onChange(""); return; } onKeyDown?.(e); }} {...aria} />
      {value && <IconButton className="ds-search-clear" size="sm" icon="close" label={t("Clear search")} onClick={() => onChange("")} />}
    </div>
  );
}

export function Select<T extends string>({ value, options, onChange, label }: { value: T; options: { id: T; label: string }[]; onChange: (v: T) => void; label: string }) {
  return <select className="ds-select" value={value} aria-label={label} onChange={(e) => onChange(e.target.value as T)}>{options.map((o) => <option key={o.id} value={o.id}>{o.label}</option>)}</select>;
}

export function Slider({ label, value, min, max, step, fmt, onChange }: { label: string; value: number; min: number; max: number; step: number; fmt?: (v: number) => string; onChange: (v: number) => void }) {
  const id = useId();
  return (
    <div className="ds-slider">
      <label htmlFor={id}>{label}</label><output htmlFor={id}>{fmt ? fmt(value) : value}</output>
      <input id={id} type="range" min={min} max={max} step={step} value={value} onChange={(e) => onChange(Number(e.target.value))} />
    </div>
  );
}

export const Card = ({ children, className, ...rest }: { children: ReactNode; className?: string } & React.HTMLAttributes<HTMLDivElement>) => <div className={cx("ds-card", className)} {...rest}>{children}</div>;

export function Section({ title, desc, actions, children, id }: { title?: ReactNode; desc?: ReactNode; actions?: ReactNode; children?: ReactNode; id?: string }) {
  return (
    <section className="ds-section" data-section={id}>
      {(title || actions) && <div className="ds-section-head">{title && <h3 className="ds-t-section">{title}</h3>}{actions}</div>}
      {desc && <p className="ds-t-desc">{desc}</p>}
      {children}
    </section>
  );
}

/** One setting: title, optional description, the control on the end side. `anchor` is what search jumps to. */
export function SettingRow({ title, desc, children, anchor }: { title: ReactNode; desc?: ReactNode; children?: ReactNode; anchor?: string }) {
  return (
    <div className="ds-row" data-setting={anchor} tabIndex={-1}>
      <div className="ds-row-txt"><span className="ds-row-title">{title}</span>{desc && <span className="ds-t-desc">{desc}</span>}</div>
      {children}
    </div>
  );
}

export const Badge = ({ kind, children }: { kind?: "accent" | "success" | "warning"; children: ReactNode }) => <span className={cx("ds-badge", kind)}>{children}</span>;
export const Kbd = ({ children }: { children: ReactNode }) => <kbd className="ds-kbd">{children}</kbd>;

export function Callout({ kind, icon = kind === "warn" || kind === "danger" ? "alert" : "info", children }: { kind?: "warn" | "danger"; icon?: IconName; children: ReactNode }) {
  return <div className={cx("ds-callout", kind)} role={kind === "danger" ? "alert" : undefined}><Icon name={icon} size={16} /><div>{children}</div></div>;
}

export function EmptyState({ icon = "info", title, children }: { icon?: IconName; title: ReactNode; children?: ReactNode }) {
  return <div className="ds-empty" role="status"><Icon name={icon} size={28} /><span>{title}</span>{children}</div>;
}

export const Loading = ({ label }: { label: string }) => <div className="ds-loading" role="status"><span className="ds-spinner" />{label}</div>;

export function ErrorState({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return <div className="ds-empty" role="alert"><Icon name="alert" size={28} /><span>{message}</span>{onRetry && <Button onClick={onRetry}>{t("Try again")}</Button>}</div>;
}

/** Colour picker: a row of swatches plus "any colour". */
export function ColorPicker({ value, colors, onChange, label }: { value: string; colors: string[]; onChange: (c: string) => void; label: string }) {
  return (
    <div className="ds-swatches" role="radiogroup" aria-label={label}>
      {colors.map((c) => <button key={c} type="button" role="radio" className="ds-swatch" aria-checked={c.toLowerCase() === value.toLowerCase()} aria-label={c} style={{ ["--sw" as string]: c }} onClick={() => onChange(c)} />)}
      <input type="color" value={value} aria-label={t("Any color")} onChange={(e) => onChange(e.target.value)} />
    </div>
  );
}

/** One tooltip for the whole window, from data-tip attributes (hover and keyboard focus), so buttons stay plain. */
export function TipLayer() {
  const tip = useRef<HTMLDivElement>(null);
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const hide = () => { clearTimeout(timer); if (tip.current) tip.current.hidden = true; };
    const show = (e: Event) => {
      const el = (e.target as Element | null)?.closest?.("[data-tip]") as HTMLElement | null;
      if (!el || !tip.current) return hide();
      clearTimeout(timer);
      timer = setTimeout(() => {
        const box = tip.current; if (!box || !el.isConnected) return;
        box.textContent = el.dataset.tip ?? ""; box.hidden = false;
        const r = el.getBoundingClientRect(), w = box.offsetWidth;
        const side = el.dataset.tipSide === "end";
        const rtl = getComputedStyle(el).direction === "rtl";
        box.style.top = `${side ? r.top + r.height / 2 - box.offsetHeight / 2 : r.bottom + 6}px`;
        box.style.left = `${side ? (rtl ? r.left - w - 8 : r.right + 8) : Math.max(6, Math.min(r.left + r.width / 2 - w / 2, innerWidth - w - 6))}px`;
      }, e.type === "focusin" ? 0 : 450);
    };
    document.addEventListener("pointerover", show); document.addEventListener("focusin", show);
    document.addEventListener("pointerdown", hide); document.addEventListener("click", hide, true); document.addEventListener("keydown", hide); document.addEventListener("scroll", hide, true);
    return () => { clearTimeout(timer); document.removeEventListener("pointerover", show); document.removeEventListener("focusin", show); document.removeEventListener("pointerdown", hide); document.removeEventListener("click", hide, true); document.removeEventListener("keydown", hide); document.removeEventListener("scroll", hide, true); };
  }, []);
  return <div ref={tip} className="ds-tip" role="tooltip" hidden />;
}

export { cx };
