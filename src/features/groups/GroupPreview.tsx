// The group as it sits on the desktop, for the Groups page's Live Preview: the same glass (panelCss with the group's own
// style), the same title row and glyph as the desktop layer (.dl-panel / .dl-fhead), and its icons in the cells the
// layout gives them. On the desktop the icons themselves are Windows' own; here they are drawn from the same files.
import { useApp } from "../../app/context";
import type { DesktopItem, Group } from "../../core/types";
import { panelColor, panelCss } from "../../core/style";
import { t } from "../../core/i18n";
import { AppIcon } from "../../shared/ui/page";
import { LivePreview } from "../../shared/ui/preview";
import { GroupGlyph } from "../../ui/icons";
import { groupIconOf } from "../../core/groupIcons";
import { useHeroShot } from "../wallpapers/useHeroShot";

const PAD = 14;

export function GroupLive({ g, members }: { g: Group; members: DesktopItem[] }) {
  const { s } = useApp();
  const shot = useHeroShot(s.wallpaper, s.weActive);
  const frame = s.layout?.frames.find((f) => f.groupId === g.id);
  const sp = s.grid?.spacing ?? { x: 76, y: 96 };
  const fallbackCols = Math.max(2, Math.min(5, Math.ceil(Math.sqrt(Math.max(1, members.length)))));
  const cols = Math.max(1, frame?.cells.w ?? fallbackCols);
  const rows = Math.max(1, frame?.cells.h ?? Math.ceil(Math.max(1, members.length) / cols));
  const ps = s.styleFor(g.id);
  const head = ps.folder ? Math.round(sp.y * 0.42) : 0;
  const w = cols * sp.x, h = rows * sp.y + head;
  const at = (it: DesktopItem, i: number) => {
    const c = s.layout?.placements[it.id];
    if (frame && c) return { x: (c.col - frame.cells.x) * sp.x, y: head + (c.row - frame.cells.y) * sp.y };
    return { x: (i % cols) * sp.x, y: head + Math.floor(i / cols) * sp.y };
  };
  const node = (
    <div className="gp-pv" style={{ width: w + PAD * 2, height: h + PAD * 2 }}>
      <div className={`dl-panel ${head ? "folder" : ""}`} style={{ left: PAD, top: PAD, width: w, height: h, ["--c" as string]: panelColor(ps, g.color),
        ...(g.iconColor ? { ["--gc" as string]: g.iconColor } : {}), ...panelCss(ps, g.color, 1, { w, h }) }}>
        {head > 0 && <div className="dl-fhead" style={{ height: head, fontSize: Math.round(head * 0.34) }}><GroupGlyph icon={groupIconOf(g)} /><b dir="auto">{g.name}</b><span>{members.length}</span></div>}
      </div>
      {members.map((it, i) => {
        const p = at(it, i);
        return (
          <div key={it.id} className="gp-pv-icon" style={{ left: PAD + p.x, top: PAD + p.y, width: sp.x, height: sp.y }} title={it.name}>
            <AppIcon item={it} size={Math.round(sp.x * 0.5)} /><span dir="auto">{it.name}</span>
          </div>
        );
      })}
      {!members.length && <div className="gp-pv-empty" style={{ left: PAD, top: PAD + head, width: w, height: h - head }}>{t("Drop icons here")}</div>}
    </div>
  );
  return (
    <LivePreview page="groups" natural={{ w: w + PAD * 2, h: h + PAD * 2 }} label={t("Preview")}
      background={shot?.kind === "image" ? { backgroundImage: `url("${shot.url}")` } : undefined} video={shot?.kind === "video" ? shot.url : undefined}>
      <div {...{ inert: "" }}>{node}</div>
    </LivePreview>
  );
}
