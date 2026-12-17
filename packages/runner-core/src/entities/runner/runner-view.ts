import type { Clock, LinkRegistry } from "@scaffold/platform-core";
import type { Db } from "../../shared/db.js";
import type { RunnerSpaceRepository } from "../runner-space/runner-space.repository.js";
import type { RunnerDTO, RunnerSpaceDTO } from "./runner.dto.js";
import { runnerStatus } from "./runner-status.js";
import { microsToUsd } from "./runner-budget.js";
import type { RunnersTable } from "./runner.table.js";

/**
 * Runner rows to `RunnerDTO`s: their spaces (one query for every runner, then the spaces described
 * through the `space://` resolver in one batch, so runner-core never reads Tasker's tables) and
 * their status from the clock.
 */
export class RunnerView {
  constructor(
    private readonly spaceRows: RunnerSpaceRepository,
    private readonly links: LinkRegistry,
    private readonly clock: Clock,
  ) {}

  async one(db: Db, row: RunnersTable): Promise<RunnerDTO> {
    return (await this.many(db, [row]))[0]!;
  }

  async many(db: Db, rows: readonly RunnersTable[]): Promise<RunnerDTO[]> {
    const assigned = await this.spaceRows.ofRunners(db, rows.map((r) => r.id));
    const uris = [...new Set(assigned.map((a) => `space://${a.space_id}`))];
    const described = uris.length ? await this.links.describe(uris, db) : new Map();
    const now = this.clock.now();
    return rows.map((row) => {
      const spaces: RunnerSpaceDTO[] = assigned
        .filter((a) => a.runner_id === row.id)
        .map((a) => {
          const d = described.get(`space://${a.space_id}`);
          const key = d?.exists && d.readable ? d.readable.slice("space://".length) : null;
          return key ? { key, name: d!.title ?? key, archived: d!.archived === true } : { key: a.space_id, name: a.space_id, archived: false };
        })
        .sort((a, b) => a.key.localeCompare(b.key));
      return {
        id: row.id,
        name: row.name,
        link: `runner://${row.name}`,
        version: row.version,
        sandbox: row.sandbox,
        sandbox_version: row.sandbox_version,
        run_budget_usd: microsToUsd(row.run_budget_micros),
        task_budget_usd: microsToUsd(row.task_budget_micros),
        actor: row.actor_id,
        status: runnerStatus(row.last_heartbeat_at, now),
        last_heartbeat_at: row.last_heartbeat_at,
        registered_at: row.registered_at,
        updated_at: row.updated_at,
        spaces,
      };
    });
  }
}
