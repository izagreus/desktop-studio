import { useState } from "react";
import { CATEGORIES, suggestCategory } from "../core/categorize";
import { glassWarnings } from "./glassService";
import { StylePanel } from "./StylePanel";
import type { Studio } from "./useStudio";

type Tab = "plan" | "style" | "snapshots" | "changes" | "item";

const STATUS_TEXT: Record<string, string> = {
  applied: "Applied and verified",
  blocked: "Blocked",
  stale: "Plan is out of date",
  "rolled-back": "Failed and rolled back",
  "rollback-failed": "Rollback incomplete",
};

/** Per-action confirmation for every real desktop write. Nothing happens until the box is ticked and confirmed. */
function ConfirmDialog(p: {
  action: "Apply" | "Undo" | "Redo"; moves: number; warnings: string[]; monitor: string; restoreName?: string;
  glass?: boolean; glassActive?: boolean;
  onCancel: () => void; onConfirm: () => void;
}) {
  const [ok, setOk] = useState(false);
  const title = p.action === "Apply"
    ? p.restoreName ? `Restore “${p.restoreName}” on your desktop?` : `Move ${p.moves} icon${p.moves === 1 ? "" : "s"} on your desktop?`
    : p.action === "Undo" ? "Undo the last desktop change?" : "Redo the desktop change?";
  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true" aria-labelledby="confirm-title" onKeyDown={(e) => e.key === "Escape" && p.onCancel()}>
      <div className="modal">
        <h2 id="confirm-title">{title}</h2>
        <ul className="facts">
          {p.action === "Apply" && <li>Target: monitor {p.monitor}. Only icon positions change.</li>}
          {p.action !== "Apply" && <li>Icons go back to the positions saved in the restore point.</li>}
          <li>A restore point is saved first. If any icon does not land where planned, everything is put back automatically.</li>
          {p.glass && <li>Then sets a new wallpaper with glass panels and group names. Your original wallpaper is backed up; “Restore original wallpaper” puts it back.</li>}
          {p.action === "Undo" && p.glassActive && <li>Your original wallpaper comes back too, because the panels would no longer match.</li>}
          <li>No file is moved, renamed, deleted or edited{p.glass ? "" : ", and desktop settings stay as they are"}.</li>
        </ul>
        {p.warnings.map((w, i) => <div key={i} className="note subtle">{w}</div>)}
        <label className="check">
          <input type="checkbox" checked={ok} onChange={(e) => setOk(e.target.checked)} autoFocus />
          I understand this changes {p.glass ? "my icon positions and wallpaper" : "where icons sit on my real desktop"}.
        </label>
        <div className="modal-actions">
          <button className="btn" onClick={p.onCancel}>Cancel</button>
          <button className="btn danger" disabled={!ok} onClick={p.onConfirm}>
            {p.action === "Apply" ? (p.restoreName ? "Restore" : `Move ${p.moves} icons`) : p.action}
          </button>
        </div>
      </div>
    </div>
  );
}

export function SidePanel({ s, selected }: { s: Studio; selected: string | null }) {
  const [tab, setTab] = useState<Tab>("plan");
  const [snapName, setSnapName] = useState("");
  const [confirmLive, setConfirmLive] = useState<null | "Apply" | "Undo" | "Redo">(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [previewBusy, setPreviewBusy] = useState(false);
  const wantGlass = s.glassAvailable && s.glassOn && !s.widgetsOn && s.opts.kind === "panels" && !s.restoreFrom;
  const glassNotes = s.glassOn && s.opts.kind === "panels" ? glassWarnings(s.wallInfo) : [];
  const plan = s.plan;
  const ch = s.changes;
  const changeCount = ch ? ch.added.length + ch.removed.length + ch.possibleRenames.length : 0;
  const item = selected ? s.current?.items.find((i) => i.id === selected) : undefined;
  const effectiveTab: Tab = tab === "item" && !item ? "plan" : tab;

  return (
    <aside className="side">
      <nav className="tabs" role="tablist">
        {(["plan", "style", "snapshots", "changes", "item"] as Tab[]).map((t) => (
          <button key={t} role="tab" aria-selected={effectiveTab === t} className={effectiveTab === t ? "on" : ""} onClick={() => setTab(t)} disabled={t === "item" && !item}>
            {t === "plan" ? "Apply" : t === "style" ? "Style" : t === "snapshots" ? "Snapshots" : t === "changes" ? "Changes" : "Item"}
            {t === "changes" && changeCount > 0 && <span className="badge">{changeCount}</span>}
          </button>
        ))}
      </nav>

      {effectiveTab === "plan" && plan && (
        <div className="panel-body">
          {s.restoreFrom && (
            <div className="note info">
              Previewing restore of <b>{s.restoreFrom.name}</b>.
              <button className="link" onClick={() => s.setRestoreFrom(null)}>Back to layout</button>
            </div>
          )}
          <div className="stats">
            <div><b>{plan.moves.length}</b><span>to move</span></div>
            <div><b>{plan.unchanged.length}</b><span>in place</span></div>
            <div><b>{s.layout?.overflow.length ?? 0}</b><span>overflow</span></div>
          </div>
          {plan.blockers.map((b) => <div key={b.code} className={`note ${b.code === "adapter-read-only" || b.code === "no-moves" ? "info" : "warn"}`}>{b.message}</div>)}
          {[...plan.warnings, ...(s.current?.warnings ?? [])].map((w, i) => <div key={i} className="note subtle">{w}</div>)}

          <div className="actions">
            <button className="btn primary" disabled={s.busy || !plan.moves.length || s.current?.view.autoArrange} onClick={s.simulate}
              title="Runs the full apply → verify → rollback pipeline against an in-memory copy of the desktop">
              Simulate apply
            </button>
            <button className="btn" disabled={!s.sim?.history.canUndo} onClick={s.simUndo}>Undo</button>
            <button className="btn" disabled={!s.sim?.history.canRedo} onClick={s.simRedo}>Redo</button>
          </div>
          {s.sim && (
            <div className={`result ${s.sim.last?.status ?? ""}`}>
              <div className="result-head">
                <b>Simulated {s.sim.action.toLowerCase()}{s.sim.last ? ` · ${STATUS_TEXT[s.sim.last.status]}` : ""}</b>
                <button className="link" onClick={s.endSimulation}>End simulation</button>
              </div>
              {s.sim.last?.log.map((l, i) => <div key={i} className="log">{l}</div>)}
              <p className="hint">The preview now shows the simulated desktop. Your real desktop has not changed.</p>
            </div>
          )}

          <div className="live">
            <h3>Real desktop</h3>
            {!s.isLiveSource ? (
              <p className="hint">Choose “This PC · Explorer desktop” as the source to apply for real. Samples are read-only.</p>
            ) : s.sim ? (
              <p className="hint">End the simulation first. Live apply always starts from a fresh scan of your desktop.</p>
            ) : null}
            <div className="actions">
              <button className="btn danger" disabled={!s.isLiveSource || !!s.sim || s.busy || plan.blockers.length > 0}
                onClick={() => setConfirmLive("Apply")}>
                {s.restoreFrom ? "Restore on desktop…" : `Apply to desktop…`}
              </button>
              <button className="btn" disabled={!s.liveCanUndo || s.busy} onClick={() => setConfirmLive("Undo")}>Undo</button>
              <button className="btn" disabled={!s.liveCanRedo || s.busy} onClick={() => setConfirmLive("Redo")}>Redo</button>
            </div>
            <div className="glass-box">
              {s.widgetsAvailable && (
                <>
                  <label className="check">
                    <input type="checkbox" checked={s.widgetsOn} disabled={!s.isLiveSource || s.busy} onChange={(e) => void s.setWidgetsOn(e.target.checked)} />
                    <span><b>Live widgets behind the icons</b> <span className="tag">Experimental</span><br />
                      <span className="hint">Panels drawn live on the desktop; style changes show instantly. Uses an undocumented Windows layer, falls back to the wallpaper if it fails.</span></span>
                  </label>
                  {s.widgetError && <div className="note warn">{s.widgetError}</div>}
                  <button className="btn primary" disabled={!s.isLiveSource || s.busy || !!s.sim} onClick={() => void (s.editing ? s.closeEdit() : s.openEdit())}
                    title="Shows handles over your real desktop: drag a group by its name, stretch it from the edge. Shortcut Ctrl+Alt+E.">
                    {s.editing ? "Finish editing" : "Edit on desktop (Ctrl+Alt+E)"}
                  </button>
                </>
              )}
              <label className="check">
                <input type="checkbox" checked={s.glassOn && !s.widgetsOn} onChange={(e) => s.setGlassOn(e.target.checked)} disabled={s.opts.kind !== "panels" || s.widgetsOn} />
                <span><b>{s.widgetsOn ? "Glass wallpaper (not needed while widgets are on)" : "Glass panels with group names"}</b><br /><span className="hint">Drawn into a new wallpaper behind the icons{s.opts.kind !== "panels" ? " (Panels layout only)" : ""}.</span></span>
              </label>
              <div className="actions">
                <button className="btn" disabled={s.busy || s.opts.kind !== "panels" || !!s.restoreFrom} onClick={async () => {
                  setPreviewBusy(true);
                  try { const b = await s.renderWallpaperPreview(); if (b) setPreviewUrl(URL.createObjectURL(b)); } finally { setPreviewBusy(false); }
                }}>{previewBusy ? "Rendering…" : "Preview wallpaper"}</button>
                {s.wallInfo?.glassActive && <button className="btn" disabled={s.busy} onClick={s.restoreWallpaper}>Restore original wallpaper</button>}
              </div>
              {glassNotes.map((w, i) => <div key={i} className="note warn">{w}</div>)}
            </div>
            {s.autostart !== null && (
              <label className="check app-setting">
                <input type="checkbox" checked={!!s.autostart} onChange={(e) => void s.setAutostart(e.target.checked)} />
                <span><b>Start with Windows</b><br /><span className="hint">Starts hidden in the tray and brings your widgets back. Closing this window keeps it running there; quit from the tray icon.</span></span>
              </label>
            )}
            {s.live && (
              <div className={`result ${s.live.last.status}`}>
                <div className="result-head"><b>Desktop {s.live.action.toLowerCase()} · {STATUS_TEXT[s.live.last.status]}</b></div>
                {s.live.last.log.map((l, i) => <div key={i} className="log">{l}</div>)}
              </div>
            )}
          </div>
        </div>
      )}

      {confirmLive && plan && (
        <ConfirmDialog
          action={confirmLive}
          moves={plan.moves.length}
          warnings={confirmLive === "Apply" ? plan.warnings : []}
          monitor={s.monitor ? `${s.monitor.bounds.w}×${s.monitor.bounds.h}${s.monitor.primary ? " (primary)" : ""}` : ""}
          glass={confirmLive !== "Undo" && wantGlass}
          glassActive={s.wallInfo?.glassActive}
          restoreName={s.restoreFrom?.name}
          onCancel={() => setConfirmLive(null)}
          onConfirm={() => { const a = confirmLive; setConfirmLive(null); void s.liveRun(a, a !== "Undo" && wantGlass); }}
        />
      )}

      {effectiveTab === "style" && <StylePanel s={s} />}

      {effectiveTab === "snapshots" && (
        <div className="panel-body">
          <form className="row" onSubmit={(e) => { e.preventDefault(); void s.saveSnapshot(snapName); setSnapName(""); }}>
            <input value={snapName} onChange={(e) => setSnapName(e.target.value)} placeholder="Snapshot name" aria-label="Snapshot name" />
            <button className="btn primary" type="submit">Save current</button>
          </form>
          <p className="hint">Snapshots record icon positions and your groups. Restoring shows a preview first.</p>
          <ul className="snap-list">
            {s.snapshots.map((sn) => (
              <li key={sn.id} className={s.restoreFrom?.id === sn.id ? "on" : ""}>
                <div>
                  <b>{sn.name}</b>
                  <span>{new Date(sn.createdAt).toLocaleString()} · {Object.keys(sn.positions).length} items{sn.kind !== "manual" ? ` · ${sn.kind}` : ""}</span>
                </div>
                <button className="btn subtle" onClick={() => { s.setRestoreFrom(sn); setTab("plan"); }}>Preview restore</button>
                <button className="icon-btn" title="Delete this snapshot record (desktop files are never touched)" onClick={() => s.deleteSnapshot(sn.id)}>✕</button>
              </li>
            ))}
            {!s.snapshots.length && <li className="hint">No snapshots yet.</li>}
          </ul>
        </div>
      )}

      {effectiveTab === "changes" && (
        <div className="panel-body">
          {!s.baseline && <p className="hint">No baseline yet. Mark the current scan as seen; later scans will list new, removed and renamed items here.</p>}
          {ch && !changeCount && <p className="hint">No new or removed items since the baseline.</p>}
          {ch?.added.map(({ item: it, suggestion }) => {
            const cat = CATEGORIES.find((c) => c.id === suggestion.categoryId)!;
            const inGroup = s.workspace?.assignments[it.id];
            return (
              <div key={it.id} className="change">
                <span className="tag new">New</span>
                <div className="grow"><b>{it.name}</b><span>Suggested: {cat.name} · {suggestion.reason} · {Math.round(suggestion.confidence * 100)}%</span></div>
                <button className="btn subtle" onClick={() => { s.addSuggestedGroup(cat.id); s.assignItem(it.id, cat.id); }} disabled={inGroup === cat.id}>
                  {inGroup === cat.id ? "Added" : "Accept"}
                </button>
              </div>
            );
          })}
          {ch?.possibleRenames.map((r) => (
            <div key={r.fromId} className="change"><span className="tag">Renamed?</span><div className="grow"><b>{r.fromName} → {r.to.name}</b></div></div>
          ))}
          {ch?.removed.map((r) => (
            <div key={r.id} className="change"><span className="tag gone">Gone</span><div className="grow"><b>{r.name}</b><span>Skipped on restore</span></div></div>
          ))}
          {ch && ch.movedOutside.length > 0 && <p className="hint">{ch.movedOutside.length} item(s) were moved outside Desktop Studio.</p>}
          <button className="btn" onClick={s.acknowledgeChanges}>Mark current scan as seen</button>
        </div>
      )}

      {effectiveTab === "item" && item && (
        <div className="panel-body inspector">
          <h3>{item.name}</h3>
          <dl>
            <dt>Path</dt><dd className="mono">{item.parsingPath}</dd>
            <dt>Kind</dt><dd>{item.kind}{item.hidden ? " · hidden" : ""}</dd>
            <dt>Location</dt><dd>{item.source === "public" ? "Public desktop (all users)" : item.source === "user" ? "Your desktop folder" : item.source === "virtual" ? "Windows virtual item" : "Other"}</dd>
            <dt>Position</dt><dd>{item.position.x}, {item.position.y}{s.targetPositions[item.id] && (s.targetPositions[item.id].x !== item.position.x || s.targetPositions[item.id].y !== item.position.y) ? ` → ${s.targetPositions[item.id].x}, ${s.targetPositions[item.id].y}` : ""}</dd>
            <dt>Suggestion</dt><dd>{(() => { const sg = suggestCategory(item); return `${CATEGORIES.find((c) => c.id === sg.categoryId)?.name} (${sg.reason})`; })()}</dd>
          </dl>
          <label className="field">
            Group
            <select value={s.workspace?.assignments[item.id] ?? ""} onChange={(e) => s.assignItem(item.id, e.target.value)}>
              {s.workspace?.groups.map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}
              <option value="__unsorted">Unsorted</option>
            </select>
          </label>
          <p className="hint">Desktop Studio never renames, moves or deletes the file itself; it only plans icon positions.</p>
        </div>
      )}
      {previewUrl && (
        <div className="modal-backdrop" role="dialog" aria-modal="true" onClick={() => { URL.revokeObjectURL(previewUrl); setPreviewUrl(null); }}>
          <div className="modal wide" onClick={(e) => e.stopPropagation()}>
            <h2>Wallpaper preview</h2>
            <p className="hint">This is the exact image that would be set behind your icons. Nothing has been applied.</p>
            <img className="wall-preview" src={previewUrl} alt="Glass panels wallpaper preview" />
            <div className="modal-actions"><button className="btn" onClick={() => { URL.revokeObjectURL(previewUrl); setPreviewUrl(null); }}>Close</button></div>
          </div>
        </div>
      )}
    </aside>
  );
}
