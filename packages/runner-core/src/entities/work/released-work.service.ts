import type { LinkRegistry } from "@scaffold/platform-core";
import type { Db } from "../../shared/db.js";
import { RUNNER_MERGES_PRS } from "../merge-mode/merge-mode-settings.js";
import type { RunnerSpaceRepository } from "../runner-space/runner-space.repository.js";
import { resolveRunner } from "../runner/runner-ref.js";
import type { RunnerRepository } from "../runner/runner.repository.js";
import type { RunnerWorkDTO, SpaceWorkDTO } from "./work.dto.js";
import type { ListWorkInput } from "./work.shapes.js";
import type { WorkTaskerServices } from "./work-services.port.js";

const DEFAULT_LIMIT = 50;
/**
 * Ask for every ready todo task of a space in one query (as GitHub's backfill reads a space's tasks),
 * so the category filter below runs over all of them. Tasker's `queryTasks` itself reads at most 5000
 * rows matching the status filter, before its ready filter, so `total` is exact only while a space has
 * no more than 5000 tasks in a status named or categorised `todo`; past that the list is cut short and
 * `total` undercounts.
 */
const QUERY_CAP = 5000;

/**
 * A runner's released work (docs/suite/runner.md §4, decisions.md D73): release is a status, so
 * there is no release data here. For each of the runner's spaces that isn't archived, its ready
 * tasks in the `todo` category and its `runner_merges_prs`, read through Tasker's services, which
 * the adapter passes in at call time (`svc.services.releasedWork.list(svc.services, runner)`), as
 * GitHub's backfill does. Read-only, for anyone signed in.
 */
export class ReleasedWorkService {
  constructor(
    private readonly db: Db,
    private readonly runners: RunnerRepository,
    private readonly spaceRows: RunnerSpaceRepository,
    private readonly links: LinkRegistry,
  ) {}

  async list(tasker: WorkTaskerServices, runner: string, input: ListWorkInput = {}): Promise<RunnerWorkDTO> {
    const limit = input.limit ?? DEFAULT_LIMIT;
    const r = await resolveRunner(this.runners, this.db, runner);
    const assigned = await this.spaceRows.ofRunners(this.db, [r.id]);
    const uris = assigned.map((a) => `space://${a.space_id}`);
    const described = uris.length ? await this.links.describe(uris, this.db) : new Map();
    const live = uris
      .map((uri) => described.get(uri))
      .filter((d) => d?.exists && d.readable && d.archived !== true)
      .map((d) => ({ key: d!.readable!.slice("space://".length), name: d!.title ?? "" }))
      .sort((a, b) => a.key.localeCompare(b.key));
    const spaces: SpaceWorkDTO[] = [];
    for (const s of live) {
      // Tasker's status filter matches names too, so a status named "Todo" in another category would
      // come back as well; only the category releases a task (D73), so they are filtered out here.
      const found = await tasker.tasks.queryTasks({ space: s.key, status: ["todo"], ready_only: true, limit: QUERY_CAP });
      const released = found.tasks.filter((t) => t.status_category === "todo");
      const settings = await tasker.processSettings.getProcessSettings({ space: s.key });
      spaces.push({
        space: s.key,
        name: s.name,
        runner_merges_prs: settings.settings.find((x) => x.name === RUNNER_MERGES_PRS)?.value ?? false,
        tasks: released.slice(0, limit).map((t) => ({
          ref: t.ref,
          id: t.id,
          title: t.title,
          status: t.status,
          priority: t.priority,
          due_at: t.due_at,
          assignees: t.assignees,
          parent_ref: t.parent_ref,
          lease_owner: t.lease_owner,
          updated_at: t.updated_at,
        })),
        total: released.length,
        has_more: released.length > limit,
      });
    }
    return { runner: r.name, spaces };
  }
}
