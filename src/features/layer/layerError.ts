// What the live layer (panels and widgets behind the icons) reports when it fails, as data: the text is made where it
// is shown, in the app's language, and each failure is logged once (diag log), never on every render.
import { t } from "../../core/i18n";
import { log } from "../../platform/log";

export type LayerError = { kind: "unsupported" | "lost"; detail: string };

export function layerError(kind: LayerError["kind"], detail: unknown): LayerError {
  const e = { kind, detail: String(detail ?? "").slice(0, 300) };
  log.warn("layer", `${kind}: ${e.detail}`);
  return e;
}

export function layerErrorText(e: LayerError): string {
  return e.kind === "unsupported"
    ? t("The live layer could not start on this Windows build ({detail}). Groups are drawn into the wallpaper instead, so they still show.", { detail: e.detail })
    : t("The live layer stopped after Explorer restarted ({detail}). Groups and widgets are hidden until it starts again.", { detail: e.detail });
}

/** A key for "this failure was already shown": the same failure again shows no new message. */
export const layerErrorKey = (e: LayerError | null) => (e ? `${e.kind}|${e.detail}` : "");
