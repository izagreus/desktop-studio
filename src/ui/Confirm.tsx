// One question before an option that moves icons or loses something: the button turns into the question with a
// "yes" and a Cancel. Everything else in the app changes at once (Undo puts it back).
import { useState, type ReactNode } from "react";
import { t } from "../core/i18n";

export function Confirm({ ask, yes, onYes, children }: {
  /** The question: what will happen, in plain words. */
  ask: string;
  /** The word on the "yes" button. */
  yes: string;
  onYes: () => void;
  /** The option's own button; call `open` from its click. */
  children: (open: () => void) => ReactNode;
}) {
  const [asking, setAsking] = useState(false);
  if (!asking) return <>{children(() => setAsking(true))}</>;
  return (
    <div className="confirm-row" role="alertdialog" aria-label={ask}>
      <span>{ask}</span>
      <button className="btn small danger" autoFocus onClick={() => { setAsking(false); onYes(); }}>{yes}</button>
      <button className="btn small ghost" onClick={() => setAsking(false)}>{t("Cancel")}</button>
    </div>
  );
}
