import type { Overview } from "../../api";
import { Icon } from "../../util";
import { AddMenu } from "./AddMenu";

interface Props {
  space: Overview["spaces"][number];
  /** The space board is shown. */
  active: boolean;
  /** Its settings are shown. */
  settings: boolean;
  collapsed: boolean;
  /** It has lists, folders or views to hide (or is the open space); without any, no chevron is shown. */
  collapsible: boolean;
  onToggle: () => void;
  onOpen: () => void;
  onNewList: () => void;
  onNewFolder: () => void;
  onNewCollection: () => void;
  onSettings: () => void;
}

/** A space's row in the sidebar: its collapse chevron (SCAFF-1), badge and name (opening the board), open-task count, its add menu (list, collection, folder; SCAFF-6) and settings. */
export function SpaceRow({ space: s, active, settings, collapsed, collapsible, onToggle, onOpen, onNewList, onNewFolder, onNewCollection, onSettings }: Props) {
  const open = Object.entries(s.task_counts)
    .filter(([c]) => c !== "done" && c !== "cancelled")
    .reduce((n, [, v]) => n + (v ?? 0), 0);
  return (
    <div className={`nav-item space ${active ? "active" : ""} ${collapsed ? "" : "open"}`}>
      {collapsible && (
        <button
          className="space-chevron"
          onClick={onToggle}
          aria-expanded={!collapsed}
          title={collapsed ? "Expand space" : "Collapse space"}
          aria-label={`${collapsed ? "Expand" : "Collapse"} ${s.name}`}
        >
          <span className="folder-chevron">
            <Icon name="chevron" size={12} />
          </span>
        </button>
      )}
      <button className="space-link" onClick={onOpen}>
        <span className="space-badge">{s.key.slice(0, 2)}</span>
        <span className="truncate">{s.name}</span>
      </button>
      {open > 0 && <span className="count">{open}</span>}
      <AddMenu
        title={`Add to ${s.name}`}
        items={[
          { label: "New list", icon: "list", onClick: onNewList },
          { label: "New collection", icon: "book", onClick: onNewCollection },
          { label: "New folder", icon: "folder", onClick: onNewFolder },
        ]}
      />
      <button className={`icon-btn ${settings ? "on" : "reveal"}`} title="Space settings" onClick={onSettings}>
        <Icon name="gear" size={13} />
      </button>
    </div>
  );
}
