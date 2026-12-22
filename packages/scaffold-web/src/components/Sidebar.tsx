import { useState, type ReactNode } from "react";
import type { Overview } from "../api";
import type { Route } from "../route";
import { Avatar, Icon } from "../util";
import { AccountActions } from "./account/AccountActions";
import { canManageGitHub } from "./github/can-manage-github";
import { SectionNav } from "./sidebar/SectionNav";
import { canManageUsers } from "./users/can-manage-users";

interface Props {
  overview: Overview | null;
  route: Route;
  navigate: (r: Partial<Route>) => void;
  /** Present when signed in with the session cookie: Sign out and Change password show (PLAT-17). */
  onSignOut?: () => Promise<void>;
  onAuthRequired: () => void;
  /** The open section's own navigation (`TasksNav`: spaces with their lists and collections). */
  children: ReactNode;
}

/** The sidebar: brand, the sections (one per tool), the open section's navigation, and who is signed in (with their access tokens, TASKER-7; users for admins, Change password and Sign out, PLAT-17). */
export function Sidebar({ overview, route, navigate, onSignOut, onAuthRequired, children }: Props) {
  const [footError, setFootError] = useState<string | null>(null);
  return (
    <aside className="sidebar">
      <div className="brand">
        <span className="logo">
          <Icon name="check" size={14} />
        </span>
        <span>scaffold</span>
      </div>

      <SectionNav route={route} navigate={navigate} />

      {children}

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
            <span className="whoami-actions">
              {overview.you.kind === "human" && !overview.you.via && (
                <button className={`icon-btn${route.view === "tokens" ? " on" : ""}`} title="Access tokens" aria-label="Access tokens" onClick={() => navigate({ view: "tokens", task: undefined })}>
                  <Icon name="lock" size={14} />
                </button>
              )}
              {canManageUsers(overview.you) && (
                <button className={`icon-btn${route.view === "users" ? " on" : ""}`} title="Users" aria-label="Users" onClick={() => navigate({ view: "users", task: undefined })}>
                  <Icon name="users" size={14} />
                </button>
              )}
              {canManageGitHub(overview.you) && (
                <button className={`icon-btn${route.view === "github" ? " on" : ""}`} title="GitHub" aria-label="GitHub" onClick={() => navigate({ view: "github", task: undefined })}>
                  <Icon name="github" size={14} />
                </button>
              )}
              <button className={`icon-btn${route.view === "runners" ? " on" : ""}`} title="Runners" aria-label="Runners" onClick={() => navigate({ view: "runners", task: undefined })}>
                <Icon name="bot" size={14} />
              </button>
              {onSignOut && <AccountActions onSignOut={onSignOut} onAuthRequired={onAuthRequired} onError={setFootError} />}
            </span>
          </div>
          {footError && (
            <div className="banner error small" role="alert" onClick={() => setFootError(null)}>
              {footError}
            </div>
          )}
        </div>
      )}
    </aside>
  );
}
