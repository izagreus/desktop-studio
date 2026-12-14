// Switching profile moves icons on the desktop, so it asks first wherever it is offered (Profiles page, top bar).
import { t } from "../../core/i18n";
import type { Ui } from "../../app/context";

export function askSwitch(ui: Pick<Ui, "confirm">, p: { id: string; name: string }, switchTo: (id: string) => void) {
  ui.confirm({ title: t("Switch to “{name}”?", { name: p.name }), body: t("Your icons move on the desktop to this profile's groups. Undo puts them back."), yes: t("Switch"), onYes: () => switchTo(p.id) });
}
