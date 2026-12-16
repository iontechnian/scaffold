import type { Overview, SpaceDTO, TaskSummary } from "../../api";
import type { Route } from "../../route";
import { allLists } from "../../space-lists";
import { Icon } from "../../util";
import { ActivityFeed } from "../ActivityFeed";
import { Board } from "../Board";
import { ListView } from "../ListView";
import { MilestoneHeader } from "../milestone/MilestoneHeader";
import { SpaceSettings } from "../SpaceSettings";

interface Props {
  route: Route;
  overview: Overview | null;
  /** The space on screen, when the route shows one. */
  space: SpaceDTO | undefined;
  tasks: TaskSummary[];
  tick: number;
  refresh: () => void;
  onAuthRequired: () => void;
  onCreateSpace: () => void;
  openTask: (ref: string) => void;
  moveTask: Parameters<typeof Board>[0]["onMove"];
}

/** The Tasks section's content below the filters: space settings, the empty state, the activity feed, or the board or list. */
export function TaskContent({ route, overview, space, tasks, tick, refresh, onAuthRequired, onCreateSpace, openTask, moveTask }: Props) {
  const actors = overview?.actors ?? [];
  if (route.view === "settings" && route.space) return <SpaceSettings spaceKey={route.space} tick={tick} onChanged={refresh} onAuthRequired={onAuthRequired} admin={overview?.you.role === "admin"} you={overview?.you} />;
  if (overview && overview.spaces.length === 0 && route.view !== "activity") {
    return (
      <div className="empty">
        <h2>No spaces yet</h2>
        <p>Spaces group related work (a project, a product, an area). Agents can create them too.</p>
        <button className="btn primary" onClick={onCreateSpace}>
          <Icon name="plus" size={14} /> Create a space
        </button>
      </div>
    );
  }
  if (route.view === "activity") return <ActivityFeed tick={tick} actors={actors} openTask={openTask} />;
  const milestone = route.list ? allLists(space).find((l) => l.id === route.list && l.milestone) : undefined;
  const header = milestone && <MilestoneHeader key={milestone.id} list={milestone} tick={tick} onChanged={refresh} />;
  if (route.mode === "board") return <>{header}<Board tasks={tasks} space={space} actors={actors} onOpen={openTask} onMove={moveTask} /></>;
  return <>{header}<ListView tasks={tasks} space={space} actors={actors} onOpen={openTask} /></>;
}
