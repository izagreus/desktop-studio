// Pieces of the shell moved from the old App.tsx: the arrange switch / status, and the first-run consent dialog.
import { useEffect, useState } from "react";
import { t } from "../core/i18n";
import { settingsSaver } from "../platform/api";
import type { SaveState } from "../platform/saveQueue";
import { Icon } from "../ui/icons";
import type { Studio } from "../ui/useStudio";
import { Button } from "../shared/ui";
import { Dialog } from "../shared/ui/overlays";

/** Arranging on or off, as one switch; other states (reading, icons out of place) show as a small status. */
export function StatusControl({ s }: { s: Studio }) {
  if (s.isLive && ["live", "paused"].includes(s.status)) {
    return (
      <button type="button" className={`sh-arrange ${s.paused ? "" : "on"}`} role="switch" aria-checked={!s.paused} data-tip={t("Off = your icons stay where you put them")} onClick={() => s.setPaused(!s.paused)}>
        <i /><span>{t("Arrange icons")}</span>
      </button>
    );
  }
  const text: Record<Studio["status"], string> = {
    loading: t("Reading your desktop…"),
    error: t("Can't read the desktop"),
    preview: t("Preview with sample icons"),
    applying: t("Arranging…"),
    live: t("Live on your desktop"),
    paused: t("Not arranging icons"),
    "needs-arrange": t("{n} icons out of place", { n: s.outOfPlace }),
  };
  return (
    <div className={`sh-status ${s.status}`} role="status">
      <span className="dot" /><span>{text[s.status]}</span>
      {s.status === "paused" && <Button size="sm" kind="subtle" onClick={() => s.setPaused(false)}>{t("Turn on")}</Button>}
      {s.status === "needs-arrange" && !s.blocker && <Button size="sm" kind="subtle" onClick={s.arrange}>{t("Arrange")}</Button>}
    </div>
  );
}

/** "All changes saved" (Prototype B): changes are written up to 2 s later, so the user can see when they are on disk. */
export function SaveIndicator() {
  const [state, setState] = useState<SaveState>(settingsSaver.state);
  useEffect(() => settingsSaver.subscribe(setState), []);
  const text = { saving: t("Saving…"), saved: t("All changes saved"), failed: t("Not saved yet. Trying again…") }[state];
  return (
    <span className={`sh-saved ${state}`} role="status" aria-live="polite" data-test="save-state">
      <Icon name={state === "failed" ? "alert" : state === "saved" ? "check" : "refresh"} size={14} /><span>{text}</span>
    </span>
  );
}

export function ConsentDialog({ s }: { s: Studio }) {
  return (
    <Dialog title={t("Let Desktop Studio arrange your desktop?")} icon="monitor" onCancel={s.notNow}
      actions={<><Button kind="subtle" onClick={s.notNow}>{t("Not now")}</Button><Button kind="primary" autoFocus onClick={s.allow}>{t("Allow")}</Button></>}>
      <p className="ds-t-desc">{t("From now on, changes you make here move your desktop icons right away. You only need to allow this once.")}</p>
      <ul className="ds-t-desc" style={{ margin: 0, paddingInlineStart: 18, display: "grid", gap: 4 }}>
        <li>{t("Only icon positions change. Files are never moved, renamed or deleted.")}</li>
        <li>{t("Every change can be undone, and a restore point is saved first.")}</li>
        <li>{t("You can pause this anytime in Settings.")}</li>
      </ul>
    </Dialog>
  );
}
