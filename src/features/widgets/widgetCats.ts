// Gallery categories (Prototype B): every widget kind belongs to one.
import type { WidgetKind } from "../../core/widgets";

export const CATS = [["all", "All"], ["time", "Time"], ["info", "Info"], ["files", "Files"], ["productivity", "Productivity"], ["system", "System"], ["media", "Media"]] as const;
export type Cat = (typeof CATS)[number][0];
export const CAT_OF: Record<WidgetKind, Exclude<Cat, "all">> = {
  clock: "time", calendar: "time", weather: "info", folder: "files", note: "productivity", usage: "system", specs: "system", mixer: "media",
};
