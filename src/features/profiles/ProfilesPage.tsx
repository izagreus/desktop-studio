// Profiles page: every saved set-up as a card. Switch (moves real icons, so it asks first), rename, a daily switch
// time, remove (asks first), and a new profile that starts as a copy of the desktop now.
import { useState } from "react";
import { useApp } from "../../app/context";
import { t } from "../../core/i18n";
import { Badge, Button, EmptyState, IconButton } from "../../shared/ui";
import { PageHead, useJumpTarget } from "../../shared/ui/page";
import "../pages.css";

export default function ProfilesPage() {
  const { s, ui } = useApp();
  const [name, setName] = useState("");
  useJumpTarget();
  const { active, list } = s.profiles;
  const stuck = s.busy || s.editing;
  const create = () => { if (!name.trim() || stuck) return; s.addProfile(name); setName(""); ui.note(t("Profile created. It starts as a copy of your desktop now.")); };
  const shown = list.length ? list : [{ id: "main", name: t("Main"), data: null }];
  return (
    <div className="sh-page">
      <PageHead title={t("Profiles")} desc={t("Save different set-ups, for example Gaming and Work. Each keeps its own groups, widgets, look, wallpaper and island.")} />
      <section className="ds-section" data-section="profiles-list">
        <div className="pf-grid">
          {shown.map((p) => {
            const on = p.id === active || !list.length;
            const at = "at" in p ? p.at : undefined;
            return (
              <article key={p.id} className={`pf-card ${on ? "is-on" : ""}`}>
                <div className="pf-top">
                  {on ? <input key={p.name} className="sh-name" dir="auto" aria-label={t("Profile name")} maxLength={30} defaultValue={p.name} disabled={!list.length}
                    onBlur={(e) => s.renameProfile(p.id, e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); }} />
                    : <h3 className="ds-t-section" dir="auto">{p.name}</h3>}
                  {on && <Badge kind="success">{t("Active")}</Badge>}
                </div>
                {list.length > 1 && (
                  <label className="pf-time">{t("Switch at")}
                    <input type="time" className="ds-input" value={at ?? ""} aria-label={t("Switch at")} onChange={(e) => s.setProfileTime(p.id, e.target.value)} />
                  </label>
                )}
                <div className="pf-actions">
                  {!on && <Button kind="primary" disabled={stuck} onClick={() => ui.confirm({ title: t("Switch to “{name}”?", { name: p.name }), body: t("Your icons move on the desktop to this profile's groups. Undo puts them back."), yes: t("Switch"), onYes: () => s.switchProfile(p.id) })}>{t("Switch")}</Button>}
                  {!on && <IconButton icon="trash" label={t("Remove")} onClick={() => ui.confirm({ title: t("Remove “{name}”?", { name: p.name }), body: t("Your desktop and files stay as they are."), yes: t("Remove"), danger: true, onYes: () => s.removeProfile(p.id) })} />}
                </div>
              </article>
            );
          })}
        </div>
        {list.length > 1 && <p className="ds-t-desc">{t("Set a time and the desktop switches to that profile by itself every day. It waits while a game or other full-screen app is open.")}</p>}
      </section>
      <section className="ds-section" data-section="profiles-new">
        <h2 className="ds-t-section">{t("New profile")}</h2>
        <form className="pf-new" onSubmit={(e) => { e.preventDefault(); create(); }}>
          <input className="ds-input" dir="auto" aria-label={t("New profile name")} placeholder={t("Name, e.g. Gaming")} maxLength={30} value={name} onChange={(e) => setName(e.target.value)} />
          <Button kind="primary" icon="plus" type="submit" disabled={!name.trim() || stuck}>{t("Create")}</Button>
        </form>
        {!list.length && <EmptyState icon="profiles" title={t("Starts as a copy of your desktop now")} />}
      </section>
    </div>
  );
}
