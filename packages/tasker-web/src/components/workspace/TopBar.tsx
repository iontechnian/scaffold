import type { ListDTO, SpaceDTO, ViewDTO } from "../../api";
import type { Route } from "../../route";
import { Icon } from "../../util";

interface Props {
  route: Route;
  space: SpaceDTO | undefined;
  list: ListDTO | undefined;
  activeView: ViewDTO | undefined;
  /** The filters differ from the saved view's. */
  viewModified: boolean;
  loading: boolean;
  search: string;
  onSearch: (text: string) => void;
  showSubtasks: boolean;
  onShowSubtasks: (on: boolean) => void;
  navigate: (patch: Partial<Route>) => void;
}

function pageTitle({ route, space, list, activeView }: Props) {
  if (activeView) return activeView.name;
  if (route.view === "settings") return `${space?.name ?? route.space ?? ""} settings`;
  return route.view === "mine" ? "My tasks" : route.view === "activity" ? "Activity" : route.view === "all" ? "All tasks" : space ? (list ? `${space.name} / ${list.name}` : space.name) : "…";
}

/** The header above the content: crumbs and title, then search, the subtasks toggle and the board/list switch. */
export function TopBar(props: Props) {
  const { route, space, activeView, viewModified, loading, search, onSearch, showSubtasks, onShowSubtasks, navigate } = props;
  return (
    <header className="topbar">
      <div className="crumbs">
        {(route.view === "space" || route.view === "settings") && route.space && <span className="space-key">{route.space}</span>}
        <h1>{pageTitle(props)}</h1>
        {activeView && (
          <span className="view-badge" title={viewModified ? "The filters differ from the saved view" : "Saved view, shared with everyone"}>
            <Icon name="filter" size={11} /> {viewModified ? "view · edited" : "view"}
          </span>
        )}
        {loading && <span className="spinner" aria-label="Loading" />}
      </div>
      {route.view === "settings" && space && (
        <div className="toolbar">
          <button className="btn" onClick={() => navigate({ view: "space", list: undefined })}>
            <Icon name="board" size={14} /> Back to board
          </button>
        </div>
      )}
      {route.view !== "activity" && route.view !== "settings" && (
        <div className="toolbar">
          <div className="search">
            <Icon name="search" size={14} />
            <input placeholder="Search tasks" value={search} onChange={(e) => onSearch(e.target.value)} />
          </div>
          <label className="toggle">
            <input type="checkbox" checked={showSubtasks} onChange={(e) => onShowSubtasks(e.target.checked)} />
            Subtasks
          </label>
          <div className="segmented">
            <button className={route.mode === "board" ? "on" : ""} onClick={() => navigate({ mode: "board" })}>
              <Icon name="board" size={14} /> Board
            </button>
            <button className={route.mode === "list" ? "on" : ""} onClick={() => navigate({ mode: "list" })}>
              <Icon name="list" size={14} /> List
            </button>
          </div>
        </div>
      )}
    </header>
  );
}
