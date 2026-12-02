import { useEffect, useState } from "react";
import { api, type Overview, type SpaceDTO, type ViewDTO } from "../api";
import type { Route } from "../route";
import { Avatar, Icon } from "../util";
import { SectionNav } from "./sidebar/SectionNav";

interface Props {
  overview: Overview | null;
  route: Route;
  navigate: (r: Partial<Route>) => void;
  onNewSpace: () => void;
  onNewList: (spaceKey: string) => void;
  /** Present when signed in with an access token. */
  onSignOut?: () => void;
  /** Saved views (TASKER-6), shared by everyone on the instance. */
  views: ViewDTO[];
  onOpenView: (view: ViewDTO) => void;
  onRenameView: (view: ViewDTO) => void;
  onDeleteView: (view: ViewDTO) => void;
}

export function Sidebar({ overview, route, navigate, onNewSpace, onNewList, onSignOut, views, onOpenView, onRenameView, onDeleteView }: Props) {
  const [showArchived, setShowArchived] = useState(false);
  const [archived, setArchived] = useState<SpaceDTO[]>([]);
  useEffect(() => {
    if (showArchived) api.spaces(true).then((all) => setArchived(all.filter((s) => s.archived)), () => setArchived([]));
  }, [showArchived, overview]);
  const active = (v: Route["view"], space?: string, list?: string) =>
    !route.saved && route.view === v && (v !== "space" || (route.space === space && route.list === list)) ? "active" : "";
  const viewItem = (v: ViewDTO) => (
    <div key={v.id} className={`nav-item view ${route.saved === v.id ? "active" : ""}`}>
      <button className="space-link" onClick={() => onOpenView(v)} title={`Saved view: ${v.name}`}>
        <Icon name="filter" size={13} />
        <span className="truncate">{v.name}</span>
      </button>
      <button className="icon-btn reveal" title="Rename view" aria-label={`Rename view ${v.name}`} onClick={() => onRenameView(v)}>
        <Icon name="edit" size={13} />
      </button>
      <button className="icon-btn reveal" title="Delete view" aria-label={`Delete view ${v.name}`} onClick={() => onDeleteView(v)}>
        <Icon name="trash" size={13} />
      </button>
    </div>
  );
  const instanceViews = views.filter((v) => !v.space);

  return (
    <aside className="sidebar">
      <div className="brand">
        <span className="logo">
          <Icon name="check" size={14} />
        </span>
        <span>scaffold</span>
        <span className="brand-sub">tasker</span>
      </div>

      <SectionNav route={route} navigate={navigate} />

      <nav className="nav">
        <button className={`nav-item ${active("all")}`} onClick={() => navigate({ view: "all", space: undefined, list: undefined })}>
          <Icon name="grid" /> All tasks
        </button>
        <button className={`nav-item ${active("mine")}`} onClick={() => navigate({ view: "mine", space: undefined, list: undefined })}>
          <Icon name="user" /> My tasks
          {!!overview?.your_open_tasks.length && <span className="count">{overview.your_open_tasks.length}</span>}
        </button>
        <button className={`nav-item ${active("activity")}`} onClick={() => navigate({ view: "activity", space: undefined, list: undefined })}>
          <Icon name="activity" /> Activity
        </button>
      </nav>

      {instanceViews.length > 0 && (
        <>
          <div className="nav-heading">
            <span>Views</span>
          </div>
          <nav className="nav views">{instanceViews.map(viewItem)}</nav>
        </>
      )}

      <div className="nav-heading">
        <span>Spaces</span>
        <button className="icon-btn" title="New space" onClick={onNewSpace}>
          <Icon name="plus" size={14} />
        </button>
      </div>
      <nav className="nav spaces">
        {overview?.spaces.map((s) => {
          const open = Object.entries(s.task_counts)
            .filter(([c]) => c !== "done" && c !== "cancelled")
            .reduce((n, [, v]) => n + (v ?? 0), 0);
          return (
            <div key={s.id} className="space-group">
              <div className={`nav-item space ${active("space", s.key, undefined)}`}>
                <button className="space-link" onClick={() => navigate({ view: "space", space: s.key, list: undefined })}>
                  <span className="space-badge">{s.key.slice(0, 2)}</span>
                  <span className="truncate">{s.name}</span>
                </button>
                {open > 0 && <span className="count">{open}</span>}
                <button className="icon-btn reveal" title="New list" onClick={() => onNewList(s.key)}>
                  <Icon name="plus" size={13} />
                </button>
                <button
                  className={`icon-btn ${route.view === "settings" && route.space === s.key ? "on" : "reveal"}`}
                  title="Space settings"
                  onClick={() => navigate({ view: "settings", space: s.key, list: undefined })}
                >
                  <Icon name="gear" size={13} />
                </button>
              </div>
              {(route.space === s.key || s.lists.length > 1) &&
                s.lists.map((l) => (
                  <button key={l.id} className={`nav-item list ${active("space", s.key, l.id)}`} onClick={() => navigate({ view: "space", space: s.key, list: l.id })}>
                    <span className="truncate">{l.name}</span>
                    {!!l.open_tasks && <span className="count">{l.open_tasks}</span>}
                  </button>
                ))}
              {views.filter((v) => v.space === s.key).map(viewItem)}
            </div>
          );
        })}
        <button className="nav-item archived-toggle" onClick={() => setShowArchived((v) => !v)}>
          <Icon name="archive" size={13} /> {showArchived ? "Hide archived" : "Archived spaces"}
        </button>
        {showArchived &&
          (archived.length ? (
            archived.map((s) => (
              <button
                key={s.id}
                className={`nav-item list ${route.view === "settings" && route.space === s.key ? "active" : ""}`}
                title="Open settings to unarchive"
                onClick={() => navigate({ view: "settings", space: s.key, list: undefined })}
              >
                <span className="truncate">
                  {s.key} · {s.name}
                </span>
              </button>
            ))
          ) : (
            <div className="nav-item list muted">None</div>
          ))}
      </nav>

      {overview && (
        <div className="sidebar-foot">
          <div className="actors">
            {overview.actors.map((a) => (
              <Avatar key={a.id} id={a.id} kind={a.kind} name={a.display_name} size={20} />
            ))}
          </div>
          <div className="whoami" title={overview.database}>
            <span className="truncate">
              Signed in as <b>{overview.you.display_name || overview.you.id}</b>
            </span>
            {onSignOut && (
              <button className="btn ghost small" onClick={onSignOut}>
                Sign out
              </button>
            )}
          </div>
        </div>
      )}
    </aside>
  );
}
