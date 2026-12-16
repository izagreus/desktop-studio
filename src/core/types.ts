// Shared domain model. Coordinates are Explorer desktop-view client pixels (physical) unless noted.

export interface Point { x: number; y: number }
export interface Rect { x: number; y: number; w: number; h: number }
export interface Cell { col: number; row: number }

export type ItemKind = "shortcut" | "internetShortcut" | "application" | "folder" | "file" | "system";
export type ItemSource = "user" | "public" | "virtual" | "other";

export interface DesktopItem {
  /** Stable identity: normalized parsing path (see identity.ts). */
  id: string;
  name: string;
  parsingPath: string;
  kind: ItemKind;
  ext: string | null;
  source: ItemSource;
  hidden: boolean;
  position: Point;
  /** Resolved .lnk target when the adapter knows it (Stage 2). */
  target?: string | null;
}

export interface Monitor {
  id: string;
  primary: boolean;
  /** Virtual-screen coordinates. */
  bounds: Rect;
  work: Rect;
  dpi: number;
}

export interface ViewInfo {
  /** View window origin in virtual-screen coords; item positions are relative to it. */
  origin: Point;
  autoArrange: boolean;
  snapToGrid: boolean;
  iconSize: number;
  /** The grid Explorer really uses, physical px (coords.ts resolveGrid). */
  spacing: Point;
  viewMode: number;
  /** What GetSpacing said (it is expressed for the system dpi), when that differs from `spacing`. */
  reportedSpacing?: Point;
  /** How `spacing` was found. */
  spacingSource?: import("./coords").SpacingSource;
  /** Dpi the shared spacing is drawn at (the main screen's); other screens scale from it (displays.ts sideGrid). */
  spacingDpi?: number;
  /** Windows' system dpi (fixed until sign-out). */
  systemDpi?: number;
}

export interface DesktopState {
  capturedAt: string;
  source: "explorer" | "fixture" | "mock";
  monitors: Monitor[];
  view: ViewInfo;
  items: DesktopItem[];
  warnings: string[];
}

export interface Group {
  id: string;
  name: string;
  color: string;
  /** Lower = earlier in layout order. */
  order: number;
  /** Manual item order inside the group (ids). Items not listed are appended by sort. */
  itemOrder: string[];
  /** Panels layout: top-left cell (label row) the user dragged this group to, monitor-local. Unset = automatic. */
  pin?: Cell;
  /** Own look for this group; missing fields follow the shared style (see style.ts groupStyle). */
  style?: import("./style").GroupStyle;
  /** Panels layout: icons per row the user resized this group to (1 = single column). Unset = layout default. */
  width?: number;
  /** Icon beside the name (see groupIcons.ts): unset = suggested from the name, "none" = the plain dot. */
  icon?: string;
  /** Colour of that icon (or dot): unset = the group's colour. */
  iconColor?: string;
  /** Sorting rules (see categorize.ts parseRules): new icons that fit one come to this group. */
  rules?: string[];
  /** Stays where it is when the whole desktop is arranged (see arrangeDesktop.ts). */
  locked?: boolean;
  /** Smart group: NEW icons that fit it (its kinds, its sorting rules) come here on their own. Icons already on the
   *  desktop are never moved by it. Unset only in settings from before smart groups (see smart.ts isSmart). */
  auto?: boolean;
  /** Kinds of icons a smart group receives (ids of categorize.ts CATEGORIES, e.g. "games"). Tied to the group's id,
   *  never to its name. */
  categories?: string[];
}

export interface Workspace {
  groups: Group[];
  /** Where the user dragged the groups the app makes itself (Unsorted, Duplicates, Temporary files) and how wide they
   *  were made; they are not in `groups`. Unset = automatic. */
  builtIns?: Record<string, Pick<Group, "pin" | "width">>;
  /** Panel look (see style.ts); missing fields fall back to defaults. */
  style?: Partial<import("./style").PanelStyle>;
  /** Clock, calendar, weather (see widgets.ts). */
  widgets?: import("./widgets").Widget[];
  /** The groups' own colours from before a look with a palette recoloured them (groupId -> colour); picking a look
   *  without a palette puts them back. */
  colorsBefore?: Record<string, string>;
  /** itemId -> groupId. Its keys are also the inventory of every icon the app has seen: an icon not listed is new. */
  assignments: Record<string, string>;
  /** Icons the user put in a group (or in Unsorted) by hand: sorting never moves them again. */
  manual?: Record<string, true>;
  /** Ids of groups the user deleted: sorting never makes them again. */
  deleted?: string[];
  /** New icons sorted a moment ago and not placed on the desktop yet (see smart.ts settleIncoming). */
  incoming?: string[];
  /** New icons that had no safe place in their group: they wait in the free corner, so nothing else moves, until the
   *  next change the user makes arranges the desktop again. */
  parked?: string[];
  /** Version of the smart-groups settings (see smart.ts migrateSmart). */
  smart?: number;
}

export type LayoutKind = "panels" | "columns" | "zones" | "dock";
export type SortMode = "manual" | "name" | "kind";

export interface LayoutOptions {
  kind: LayoutKind;
  monitorId: string;
  sort: SortMode;
  /** Empty cells between groups. */
  groupGap: number;
  /** Icons per row in "panels" layout. */
  panelWidth: number;
  /** Panels layout: empty columns kept at the left and right screen edges (default 1). */
  edgeMargin?: number;
  /** Panels layout: how groups are arranged on the screen. */
  panelArrange?: "stack" | "spread" | "board" | "center" | "edges";
  /** Panels layout: space between panels. */
  panelSpacing?: "compact" | "comfortable" | "airy";
  /** Columns each group starts with in "columns" layout. */
  columnsPerGroup: number;
  /** Which side of the monitor the layout grows from. */
  anchor: "left" | "right";
  /** Dock-style row placement. */
  dockEdge: "bottom" | "top";
  /** Extra cell spacing multiplier preview only (Explorer spacing is a system setting). */
  includeHidden: boolean;
}

export interface GroupFrame { groupId: string; name: string; color: string; icon?: string | null; iconColor?: string; cells: Rect /* in cells */ }

export interface LayoutResult {
  placements: Record<string, Cell>;
  frames: GroupFrame[];
  overflow: string[];
  warnings: string[];
  /** Widgets and the cells they reserve (panels layout). */
  widgets?: import("./widgets").WidgetFrame[];
}

export interface Snapshot {
  id: string;
  name: string;
  createdAt: string;
  /** original: the desktop as it was on Desktop Studio's first run, kept forever (Restore my original desktop). */
  kind: "manual" | "before-apply" | "scan" | "original";
  monitorSignature: string;
  spacing: Point;
  gridOrigin: Point;
  positions: Record<string, Point>;
  names: Record<string, string>;
  workspace?: Workspace;
  /** The user's own icon settings when it was taken (older snapshots have none). */
  view?: { autoArrange: boolean; snapToGrid: boolean; iconSize: number };
}

export interface Move { id: string; from: Point; to: Point }

export type BlockerCode =
  | "auto-arrange-on"
  | "adapter-read-only"
  | "monitor-missing"
  | "no-moves";

export interface Plan {
  createdAt: string;
  monitorSignature: string;
  moves: Move[];
  unchanged: string[];
  missing: string[];
  blockers: { code: BlockerCode; message: string }[];
  warnings: string[];
}
