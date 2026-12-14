/**
 * One logger for every window. Lines go to the Rust log file (logs\desktop-studio.log in the data folder), batched,
 * with repeats folded into a count, so a widget failing every second costs one line a minute, not sixty IPC calls.
 * Nothing leaves the PC. Only messages and stacks are logged, never note text, clipboard or file contents; user
 * folder names in paths are hidden here and again in Rust.
 */
import { isTauri } from "@tauri-apps/api/core";

export type LogLevel = "error" | "warn" | "info";
export interface LogLine { level: LogLevel; scope: string; message: string; count: number }

const MAX_MESSAGE = 1500;
const BATCH_MS = 2000;
const REPEAT_MS = 60_000; // the same line again within a minute is only counted
const PER_MINUTE = 30; // at most this many lines a minute leave a window

/** `C:\Users\<name>\...` becomes `C:\Users\<user>\...`. */
export function redact(s: string): string {
  return s.replace(/([\\/]users[\\/])([^\\/"'\s]+)/gi, (m, pre: string, name: string) => (/^(public|default|<user>)$/i.test(name) ? m : `${pre}<user>`));
}

export function describe(e: unknown): string {
  if (e instanceof Error) return `${e.name}: ${e.message}${e.stack ? `\n${e.stack.split("\n").slice(1, 8).join("\n")}` : ""}`;
  if (typeof e === "string") return e;
  try { return JSON.stringify(e) ?? String(e); } catch { return String(e); }
}

export class Logger {
  private queue: LogLine[] = [];
  private seen = new Map<string, { at: number; extra: number }>();
  private sentThisMinute = 0;
  private minuteStart = 0;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private sending = false;

  constructor(private send: (lines: LogLine[]) => Promise<unknown>, private now: () => number = Date.now, private batchMs = BATCH_MS) {}

  write(level: LogLevel, scope: string, message: unknown) {
    try {
      const text = redact(typeof message === "string" ? message : describe(message)).slice(0, MAX_MESSAGE);
      const t = this.now();
      const key = `${level}|${scope}|${text.slice(0, 200)}`;
      const last = this.seen.get(key);
      if (last && t - last.at < REPEAT_MS) { last.extra++; return; }
      const count = 1 + (last?.extra ?? 0);
      this.seen.set(key, { at: t, extra: 0 });
      if (this.seen.size > 500) this.seen.clear();
      if (t - this.minuteStart >= 60_000) { this.minuteStart = t; this.sentThisMinute = 0; }
      if (this.sentThisMinute >= PER_MINUTE) return;
      this.sentThisMinute++;
      this.queue.push({ level, scope: scope.slice(0, 60), message: text, count });
      if (!this.timer) this.timer = setTimeout(() => void this.flush(), level === "error" ? 0 : this.batchMs);
    } catch {
      /* logging must never throw */
    }
  }

  async flush() {
    if (this.timer) { clearTimeout(this.timer); this.timer = null; }
    if (this.sending || !this.queue.length) return;
    const lines = this.queue.splice(0, 20);
    this.sending = true;
    try { await this.send(lines); } catch { /* the log itself failed: drop the lines, never log about it */ }
    finally { this.sending = false; }
    if (this.queue.length && !this.timer) this.timer = setTimeout(() => void this.flush(), this.batchMs);
  }
}

async function toRust(lines: LogLine[]) {
  if (!isTauri()) { for (const l of lines) (l.level === "error" ? console.error : console.warn)(`[${l.scope}]`, l.message); return; }
  const { invoke } = await import("@tauri-apps/api/core");
  await invoke("log_write", { lines });
}

const logger = new Logger(toRust);

export const log = {
  error: (scope: string, e: unknown) => logger.write("error", scope, e),
  warn: (scope: string, e: unknown) => logger.write("warn", scope, e),
  info: (scope: string, e: unknown) => logger.write("info", scope, e),
  flush: () => logger.flush(),
};

/** Errors no one caught: thrown in event handlers and timers, and promises rejected without a catch. */
export function catchUnhandled(view: string) {
  window.addEventListener("error", (e) => log.error(`${view}:uncaught`, e.error ?? `${e.message} (${e.filename}:${e.lineno})`));
  window.addEventListener("unhandledrejection", (e) => log.error(`${view}:promise`, e.reason));
}
