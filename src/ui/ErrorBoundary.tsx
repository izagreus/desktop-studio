import { Component, type ErrorInfo, type ReactNode } from "react";
import { t } from "../core/i18n";
import { log } from "../platform/log";

/** Tries again by itself after these waits (a widget on the desktop can't be clicked); then it stops. */
const AUTO_RETRY_MS = [3_000, 30_000, 120_000];
/** Hand retries plus automatic ones; after this many failures the part stays off until the app restarts. */
const MAX_TRIES = 5;

interface Props {
  /** What this protects, for the log: "studio", "layer:panels", "widget:folder"... */
  name: string;
  /** window: fills the window. part: sized by its box (a widget, a panel). */
  kind?: "window" | "part";
  /** A new value (e.g. the widget's settings changed) clears the failure and draws again. */
  resetKey?: unknown;
  children: ReactNode;
}
interface State { error: Error | null; tries: number }

/**
 * Keeps one broken part from taking the rest down with it: a widget that throws while drawing shows a small notice
 * in its own box, and the other widgets, groups and windows keep working. Settings are never touched here.
 * Errors in clicks, timers and promises don't reach React: platform/log.ts catches those for the log.
 */
export class ErrorBoundary extends Component<Props, State> {
  state: State = { error: null, tries: 0 };
  private timer: ReturnType<typeof setTimeout> | null = null;

  static getDerivedStateFromError(error: Error): Partial<State> {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    log.error(`ui:${this.props.name}`, `${error.name}: ${error.message}\n${(error.stack ?? "").split("\n").slice(1, 6).join("\n")}\n${(info.componentStack ?? "").split("\n").slice(1, 6).join("\n")}`);
    const wait = AUTO_RETRY_MS[this.state.tries];
    if (wait !== undefined && this.state.tries < MAX_TRIES) this.later(wait);
  }

  componentDidUpdate(prev: Props) {
    if (this.state.error && prev.resetKey !== this.props.resetKey) this.retry();
  }

  componentWillUnmount() {
    if (this.timer) clearTimeout(this.timer);
  }

  private later(ms: number) {
    if (this.timer) clearTimeout(this.timer);
    this.timer = setTimeout(() => { this.timer = null; this.retry(); }, ms);
  }

  retry = () => {
    if (this.state.tries >= MAX_TRIES) return;
    if (this.timer) { clearTimeout(this.timer); this.timer = null; }
    this.setState((s) => ({ error: null, tries: s.tries + 1 }));
  };

  render() {
    if (!this.state.error) return this.props.children;
    const done = this.state.tries >= MAX_TRIES;
    return (
      <div className={`ds-fail ${this.props.kind ?? "part"}`} role="alert">
        <span>{done ? t("This part keeps failing. Restart Desktop Studio to try again.") : t("Something went wrong here.")}</span>
        {!done && <button type="button" onClick={this.retry} onDoubleClick={(e) => e.stopPropagation()}>{t("Try again")}</button>}
      </div>
    );
  }
}
