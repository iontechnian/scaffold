import { requireAdmin, type ActivityLogger, type ActorScope, type Clock, type LinkRegistry } from "@scaffold/platform-core";
import type { Db } from "../../shared/db.js";
import type { RunnerDTO } from "../runner/runner.dto.js";
import { lockRunner, resolveRunner } from "../runner/runner-ref.js";
import type { RunnerRepository } from "../runner/runner.repository.js";
import type { RunnerView } from "../runner/runner-view.js";
import type { RunnerSpaceRepository } from "./runner-space.repository.js";
import { resolveSpace } from "./space-ref.js";

const ASSIGN_CLI = "scaffold-admin runner assign <RUNNER> <SPACE>";
const UNASSIGN_CLI = "scaffold-admin runner unassign <RUNNER> <SPACE>";

/**
 * Which spaces a runner works in (docs/suite/runner.md §4, decisions.md D74): admin-only, over HTTP
 * and the CLI, not MCP (as D50 does for tokens). Assigning a space it already has, or unassigning
 * one it doesn't, changes nothing and logs nothing; every change is logged under the runner's
 * `runner://rnr_...` subject, with the space's id so it shows in the space's history too.
 */
export class RunnerSpaceService {
  constructor(
    private readonly db: Db,
    private readonly scope: ActorScope,
    private readonly runners: RunnerRepository,
    private readonly rows: RunnerSpaceRepository,
    private readonly view: RunnerView,
    private readonly links: LinkRegistry,
    private readonly activity: ActivityLogger,
    private readonly clock: Clock,
  ) {}

  /** Assigns a space to a runner, so its released tasks are the runner's work. */
  async assign(runner: string, space: string): Promise<RunnerDTO> {
    requireAdmin(this.scope, "Assigning a space to a runner", ASSIGN_CLI);
    return this.db.transaction().execute(async (trx) => {
      // Locked, so a removal (D79) can't leave an assignment behind for a runner that is gone.
      const r = await lockRunner(this.runners, trx, await resolveRunner(this.runners, trx, runner));
      const s = await resolveSpace(this.links, trx, space);
      const added = await this.rows.insert(trx, { runner_id: r.id, space_id: s.id, assigned_by: this.scope.actor.id, assigned_at: this.clock.now() });
      if (added) {
        await this.activity.log(trx, {
          space_id: s.id,
          subject: `runner://${r.id}`,
          action: "runner_space_assigned",
          summary: `${this.scope.who} assigned ${s.key} to runner ${r.name}`,
          changes: { runner_space: [null, s.key] },
        });
      }
      return this.view.one(trx, r);
    });
  }

  /** Takes a space off a runner; the runner stops listing its tasks. */
  async unassign(runner: string, space: string): Promise<RunnerDTO> {
    requireAdmin(this.scope, "Unassigning a space from a runner", UNASSIGN_CLI);
    return this.db.transaction().execute(async (trx) => {
      // Locked, so a removal (D79) can't leave an assignment behind for a runner that is gone.
      const r = await lockRunner(this.runners, trx, await resolveRunner(this.runners, trx, runner));
      const s = await resolveSpace(this.links, trx, space);
      if (await this.rows.delete(trx, r.id, s.id)) {
        await this.activity.log(trx, {
          space_id: s.id,
          subject: `runner://${r.id}`,
          action: "runner_space_unassigned",
          summary: `${this.scope.who} unassigned ${s.key} from runner ${r.name}`,
          changes: { runner_space: [s.key, null] },
        });
      }
      return this.view.one(trx, r);
    });
  }
}
