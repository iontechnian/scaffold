// Default answers of the stubbed `api` (api-stub.ts) for the reads many components share, built from
// the fixtures. A story overrides any of them, or answers another call, with `parameters.api`.
import type { ApiHandlers } from "./api-stub";
import { activityEntries, overview, resolveAs, space, taskDetail, tasks } from "./fixtures";

export const apiDefaults: ApiHandlers = {
  overview: () => overview(),
  spaces: () => [space()],
  space: () => space(),
  lists: () => space().lists,
  folders: () => space().folders ?? [],
  listFields: () => space().fields,
  views: () => [],
  task: (ref) => taskDetail({ ref }),
  queryTasks: () => ({ tasks, total: tasks.length, has_more: false }),
  activity: ({ task }) => ({ entries: task ? activityEntries.filter((a) => a.task_ref === task) : activityEntries, cursor: null }),
  collections: () => [],
  describeLinks: () => ({}),
  resolveBlocks: resolveAs(),
};
