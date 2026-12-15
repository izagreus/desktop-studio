// What every studio page can reach: the studio state (useStudio), updates, and navigation.
import { createContext, useContext } from "react";
import type { Studio } from "../ui/useStudio";
import type { Updates } from "../ui/useUpdate";
import type { PageId } from "./nav";
import type { MenuItem } from "../shared/ui/overlays";
import type { ReactNode } from "react";

export interface Nav {
  page: PageId;
  /** Open a page; `target` is an anchor (data-setting / data-section) it scrolls to and flashes once. */
  go: (page: PageId, target?: string) => void;
  back: () => void;
  canBack: boolean;
  target: string | null;
  consumeTarget: () => void;
}

export interface Ui {
  /** Ask before something big; the body spells out what happens. */
  confirm: (a: { title: string; body: ReactNode; yes: string; danger?: boolean; onYes: () => void }) => void;
  /** A short note at the bottom (info), gone after a few seconds. */
  note: (text: string, action?: { label: string; run: () => void }) => void;
  menuAt: (e: { clientX: number; clientY: number; preventDefault?: () => void }, items: MenuItem[], label: string) => void;
  menuUnder: (el: Element, items: MenuItem[], label: string) => void;
}

export const StudioCtx = createContext<{ s: Studio; up: Updates; nav: Nav; ui: Ui } | null>(null);
export function useApp() {
  const v = useContext(StudioCtx);
  if (!v) throw new Error("useApp outside the studio shell");
  return v;
}
