// Line icons for the app window, drawn on a 24 px grid. One look everywhere instead of font symbols.
import type { ReactNode } from "react";
import { GROUP_ICONS, isGroupIcon } from "../core/groupIcons";

const PATHS = {
  undo: <path d="M8.5 5 4.5 9l4 4M5 9h9a5 5 0 0 1 0 10h-3.5" />,
  settings: <><path d="M4 7.500h8M17 7.500h3M4 16.500h3M12 16.500h8" /><circle cx="14.5" cy="7.5" r="2.5" /><circle cx="9.5" cy="16.5" r="2.5" /></>,
  close: <path d="m6.5 6.5 11 11M17.5 6.500l-11 11" />,
  plus: <path d="M12 5.500v13M5.5 12h13" />,
  down: <path d="m7 10 5 5 5-5" />,
  check: <path d="m5.5 12.5 4.5 4.5 8.5-9.5" />,
  more: <><circle cx="6" cy="12" r=".9" /><circle cx="12" cy="12" r=".9" /><circle cx="18" cy="12" r=".9" /></>,
  edit: <><rect x="3.5" y="4.5" width="17" height="12" rx="2.5" /><path d="M9 20h6M12 16.500V20" /></>,
  sliders: <path d="M5.5 4.500v6M5.5 15v4.500M12 4.500V8M12 12.500v7M18.5 4.500v8M18.5 17v2.500M3.5 12.500h4M10 10h4M16.5 14.500h4" />,
  notch: <><rect x="3" y="5" width="18" height="14" rx="2.5" /><path d="M9 5.2h6v1.3a1.5 1.5 0 0 1-1.5 1.5h-3A1.5 1.5 0 0 1 9 6.5Z" fill="currentColor" /></>,
  image: <><rect x="3.5" y="5" width="17" height="14" rx="2.5" /><circle cx="9" cy="10" r="1.5" /><path d="m4 17 5-4 3.5 2.500L16 12l4.5 4" /></>,
  profiles: <><path d="m12 4 8.5 4.500L12 13 3.5 8.5 12 4Z" /><path d="m4.5 12.5 7.5 4 7.5-4M4.5 16.500l7.5 4 7.5-4" /></>,
  clock: <><circle cx="12" cy="12" r="8.5" /><path d="M12 7.500V12l3 2" /></>,
  folder: <path d="M3.5 7.5a2 2 0 0 1 2-2h3.8l2 2.2h7.2a2 2 0 0 1 2 2V17a2 2 0 0 1-2 2h-13a2 2 0 0 1-2-2Z" />,
  search: <><circle cx="11" cy="11" r="6.5" /><path d="m20 20-4.2-4.2" /></>,
  mixer: <><path d="M6 4v16M12 4v16M18 4v16" /><rect x="4" y="13" width="4" height="3" rx="1" fill="currentColor" /><rect x="10" y="7" width="4" height="3" rx="1" fill="currentColor" /><rect x="16" y="11" width="4" height="3" rx="1" fill="currentColor" /></>,
  usage: <><path d="M3.5 18.5h17" /><path d="M4 15l4-5 3.5 3 4.5-7 4 5" /></>,
  specs: <><rect x="6" y="6" width="12" height="12" rx="2" /><rect x="9.5" y="9.5" width="5" height="5" rx="1" /><path d="M9 3.5V6M15 3.5V6M9 18v2.5M15 18v2.5M3.5 9H6M3.5 15H6M18 9h2.5M18 15h2.5" /></>,
  note: <><path d="M5.5 4h13a1.5 1.5 0 0 1 1.5 1.5V14l-6 6H5.5A1.5 1.5 0 0 1 4 18.5v-13A1.5 1.5 0 0 1 5.5 4Z" /><path d="M14 20v-4.5a1.5 1.5 0 0 1 1.5-1.5H20M8 9h8M8 12.5h4" /></>,
  tidy: <><path d="M12 3.5 13.6 8 18 9.5 13.6 11 12 15.5 10.4 11 6 9.5 10.4 8Z" /><path d="M18.5 14.5 19.3 16.700 21.5 17.500 19.3 18.300 18.5 20.500 17.7 18.300 15.5 17.500 17.7 16.700Z" /></>,
  group: <><rect x="4" y="4" width="7" height="7" rx="1.8" /><rect x="13" y="4" width="7" height="7" rx="1.8" /><rect x="4" y="13" width="7" height="7" rx="1.8" /><rect x="13" y="13" width="7" height="7" rx="1.8" /></>,
  calendar: <><rect x="4" y="5.5" width="16" height="14.5" rx="2.5" /><path d="M4 10h16M8.5 3.500v4M15.5 3.500v4" /></>,
  weather: <><path d="M8 19h8.500a3.8 3.8 0 0 0 .4-7.600A5.6 5.6 0 0 0 6.2 12.6 3.3 3.3 0 0 0 8 19Z" /><path d="M9.5 4.500v-1M5.2 6.300l-.7-.7M3.5 10.500h-1" /></>,
  // Studio shell (navigation-first design)
  monitor: <><rect x="3" y="4.5" width="18" height="12" rx="2" /><path d="M8.5 20h7M12 16.500V20" /></>,
  widget: <><rect x="4" y="4" width="7" height="9" rx="1.8" /><rect x="13" y="4" width="7" height="5" rx="1.8" /><rect x="13" y="11" width="7" height="9" rx="1.8" /><rect x="4" y="15" width="7" height="5" rx="1.8" /></>,
  palette: <><path d="M12 3.5a8.5 8.5 0 1 0 0 17c1.2 0 1.8-.8 1.8-1.700 0-1.100-.9-1.400-.9-2.500 0-1 .8-1.800 1.800-1.800H17a3.5 3.5 0 0 0 3.5-3.500C20.5 7 16.700 3.500 12 3.500Z" /><circle cx="7.5" cy="11.5" r="1" /><circle cx="10" cy="7.5" r="1" /><circle cx="14.5" cy="7.5" r="1" /></>,
  panel: <><rect x="3.5" y="4.5" width="17" height="15" rx="2.5" /><path d="M9.5 4.500v15" /></>,
  zoomIn: <><circle cx="11" cy="11" r="6.5" /><path d="m20 20-4.2-4.2M8.5 11h5M11 8.500v5" /></>,
  zoomOut: <><circle cx="11" cy="11" r="6.5" /><path d="m20 20-4.2-4.2M8.5 11h5" /></>,
  fit: <path d="M4 9V5.500A1.500 1.500 0 0 1 5.500 4H9M15 4h3.500A1.500 1.500 0 0 1 20 5.500V9M20 15v3.500a1.500 1.500 0 0 1-1.500 1.500H15M9 20H5.500A1.500 1.500 0 0 1 4 18.500V15" />,
  trash: <path d="M4.5 7h15M9.5 7V4.500h5V7M6.5 7l1 12.500h9l1-12.500M10.500 10.500v6M13.500 10.500v6" />,
  pencil: <path d="M14.500 5.500 18.500 9.500M4.500 19.500l1-4.500L15.800 4.700a1.400 1.400 0 0 1 2 0l1.500 1.500a1.400 1.400 0 0 1 0 2L9 18.500Z" />,
  arrow: <path d="M5 12h14M13 6l6 6-6 6" />,
  back: <path d="M19 12H5M11 6l-6 6 6 6" />,
  info: <><circle cx="12" cy="12" r="8.5" /><path d="M12 11v5.500M12 7.700v.1" /></>,
  alert: <><path d="M12 4 21 19.500H3Z" /><path d="M12 10v4.500M12 17.200v.1" /></>,
  keyboard: <><rect x="3" y="6" width="18" height="12" rx="2" /><path d="M7 10h.01M10.500 10h.01M14 10h.01M17 10h.01M8 14.500h8" /></>,
  gauge: <><path d="M4.500 17a8.500 8.500 0 1 1 15 0" /><path d="m12 13 3.500-4" /></>,
  download: <path d="M12 4v11M7.500 10.500 12 15l4.500-4.500M5 19.500h14" />,
  refresh: <path d="M19.500 11A7.500 7.500 0 0 0 6 7.200L4.500 9M4.500 4.500V9H9M4.500 13a7.500 7.500 0 0 0 13.500 3.800L19.500 15M19.500 19.500V15H15" />,
  activity: <path d="M3.500 12h4l2.500-6 4 12 2.500-6h4" />,
  lifebuoy: <><circle cx="12" cy="12" r="8.5" /><circle cx="12" cy="12" r="3.500" /><path d="m6 6 3.500 3.500M18 6l-3.500 3.500M6 18l3.500-3.500M18 18l-3.500-3.500" /></>,
  grip: <><circle cx="9" cy="7" r=".9" /><circle cx="15" cy="7" r=".9" /><circle cx="9" cy="12" r=".9" /><circle cx="15" cy="12" r=".9" /><circle cx="9" cy="17" r=".9" /><circle cx="15" cy="17" r=".9" /></>,
  redo: <path d="M15.500 5 19.500 9l-4 4M19 9h-9a5 5 0 0 0 0 10h3.500" />,
  pointer: <path d="m5 4 5.500 15 2.200-6.300L19 10.500Z" />,
  copy: <><rect x="8" y="8" width="12" height="12" rx="2" /><path d="M16 8V5.500A1.500 1.500 0 0 0 14.500 4h-9A1.500 1.500 0 0 0 4 5.500v9A1.500 1.500 0 0 0 5.500 16H8" /></>,
  upload: <path d="M12 15V4M7.500 8.500 12 4l4.500 4.500M5 19.500h14" />,
  wand: <path d="m4 20 11-11M14 4v3M18.500 5.500l-2 2M20 10h-3M12 6.500 13.500 8" />,
  hand: <path d="M8 12V6.500a1.500 1.500 0 0 1 3 0V11M11 10V4.500a1.500 1.500 0 0 1 3 0V11M14 10.500V6a1.500 1.500 0 0 1 3 0v7c0 4-2.500 7-6 7-2.500 0-4-1.500-5.500-4l-2-3.500a1.500 1.500 0 0 1 2.500-1.500L8 13" />,
} satisfies Record<string, ReactNode>;
export type IconName = keyof typeof PATHS;

export function Icon({ name, size = 18 }: { name: keyof typeof PATHS; size?: number }) {
  return (
    <svg viewBox="0 0 24 24" width={size} height={size} fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden>{PATHS[name]}</svg>
  );
}

/** The app icon: a 3 x 3 grid of icons. */
export function Logo({ size }: { size: number }) {
  return (
    <svg className="logo" viewBox="0 0 24 24" width={size} height={size} aria-hidden>
      <defs><linearGradient id="logo-g" x1="0" y1="0" x2="1" y2="1"><stop stopColor="#5aa0ff" /><stop offset="1" stopColor="#1f5fe0" /></linearGradient></defs>
      <rect width="24" height="24" rx="7" fill="url(#logo-g)" />
      {[0, 1, 2].flatMap((y) => [0, 1, 2].map((x) => <rect key={`${x}${y}`} x={5.4 + x * 4.8} y={5.4 + y * 4.8} width="3.6" height="3.6" rx="1.1" fill="#fff" opacity={x + y === 4 ? 0.55 : 1} />))}
    </svg>
  );
}

type Box = [x: number, y: number, w: number, h: number];
const row = (xs: number[], y: number): Box[] => xs.map((x) => [x, y, 5, 5]);
const MINI: Record<string, Box[]> = {
  left: [...row([3, 10], 3), ...row([3, 10], 10)],
  right: [...row([17, 24], 3), ...row([17, 24], 10)],
  spread: [...row([3, 13.5, 24], 3), ...row([3, 13.5, 24], 10)],
  board: row([3.5, 10.2, 16.9, 23.6], 3),
  center: [...row([10, 17], 3.5), ...row([10, 17], 10)],
  edges: [...row([3, 24], 3), ...row([3, 24], 10)],
  compact: [[9.5, 3, 6, 6], [16.5, 3, 6, 6], [9.5, 10, 6, 6], [16.5, 10, 6, 6]].map((b) => b as Box),
  comfortable: [[8, 2.5, 5.5, 5.5], [18, 2.5, 5.5, 5.5], [8, 10.5, 5.5, 5.5], [18, 10.5, 5.5, 5.5]].map((b) => b as Box),
  airy: [[5, 2.5, 4.5, 4.5], [22, 2.5, 4.5, 4.5], [5, 11.5, 4.5, 4.5], [22, 11.5, 4.5, 4.5]].map((b) => b as Box),
};

/** A tiny screen showing where the groups go. */
export function Mini({ id }: { id: string }) {
  return (
    <svg className="mini" viewBox="0 0 32 18.5" width="32" height="18.5" aria-hidden>
      <rect x=".6" y=".6" width="30.8" height="17.3" rx="3" fill="none" stroke="currentColor" strokeWidth="1.2" opacity=".45" />
      {MINI[id]?.map(([x, y, w, h], i) => <rect key={i} x={x} y={y} width={w} height={h} rx="1.2" fill="currentColor" />)}
    </svg>
  );
}

/** A group’s own icon (groupIcons.ts), drawn in the text colour. Nothing for an unknown id. */
export function GroupGlyph({ icon, size = "1em" }: { icon?: string | null; size?: number | string }) {
  if (!isGroupIcon(icon)) return null;
  return (
    <svg className="g-glyph" viewBox="0 0 24 24" width={size} height={size} fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d={GROUP_ICONS[icon]} /></svg>
  );
}
