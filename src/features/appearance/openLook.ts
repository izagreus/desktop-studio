// "Its own look" for one group or widget: the Appearance page opens on the per-group tab, scoped to that one.
// Every page uses this, so the scope is never left at whatever was picked last (which could restyle all groups).
import type { PageId } from "../../app/nav";

type Write = (page: PageId, key: string, value: unknown) => void;
type Go = (page: PageId, target?: string) => void;

/** `scope`: a group id, or `widgetKey(id)` for a widget. */
export function openOwnLook(write: Write, go: Go, scope: string) {
  write("appearance", "tab", "groups");
  write("appearance", "scope", scope);
  go("appearance", "look-groups");
}
