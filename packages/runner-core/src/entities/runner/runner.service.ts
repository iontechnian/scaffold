import { ScaffoldError, type ActivityLogger, type ActorScope, type Clock, type IdGenerator } from "@scaffold/platform-core";
import type { Db } from "../../shared/db.js";
import { runnerName } from "./runner-name.js";
import { resolveRunner } from "./runner-ref.js";
import type { RunnerDTO } from "./runner.dto.js";
import type { RunnerRepository } from "./runner.repository.js";
import type { RegisterRunnerInput } from "./runner.shapes.js";
import type { RunnersTable } from "./runner.table.js";
import type { RunnerView } from "./runner-view.js";

/**
 * Runners (docs/suite/runner.md §7, decisions.md D74, D77): a runner registers with its agent token,
 * sends heartbeats, and is shown online or offline from the last one. Anyone signed in reads them.
 * A runner belongs to the actor that registered it: registering its name again from another actor
 * is refused, and so are another actor's heartbeats. Registering is logged (again only when its
 * version or sandbox changed); heartbeats are bookkeeping and write no activity (D77 (1)).
 */
export class RunnerService {
  constructor(
    private readonly db: Db,
    private readonly scope: ActorScope,
    private readonly rows: RunnerRepository,
    private readonly view: RunnerView,
    private readonly activity: ActivityLogger,
    private readonly clock: Clock,
    private readonly ids: IdGenerator,
  ) {}

  /** Every runner, by name. */
  async list(): Promise<RunnerDTO[]> {
    return this.view.many(this.db, await this.rows.all(this.db));
  }

  /** One runner, by name, id or `runner://` link. */
  async get(runner: string): Promise<RunnerDTO> {
    return this.view.one(this.db, await resolveRunner(this.rows, this.db, runner));
  }

  /**
   * Registers a runner, or registers it again (after a restart or an upgrade): either way its
   * heartbeat moves to now. CONFLICT when another actor registered the name.
   */
  async register(input: RegisterRunnerInput): Promise<RunnerDTO> {
    const name = runnerName(input.name);
    const sandbox = input.sandbox ?? null;
    const now = this.clock.now();
    const me = this.scope.actor.id;
    return this.db.transaction().execute(async (trx) => {
      let before = await this.rows.byName(trx, name);
      if (!before) {
        const row: RunnersTable = { id: this.ids.newId("rnr"), name, version: input.version, sandbox, actor_id: me, registered_at: now, updated_at: now, last_heartbeat_at: now };
        if (await this.rows.insert(trx, row)) {
          await this.activity.log(trx, {
            subject: `runner://${row.id}`,
            action: "runner_registered",
            summary: `${this.scope.who} registered runner ${name} (version ${row.version}${sandbox ? `, sandbox ${sandbox}` : ""})`,
          });
          return this.view.one(trx, row);
        }
        // Registered meanwhile (a retried request, or another actor): carry on as registering again.
        before = await this.rows.byName(trx, name);
        if (!before) throw new ScaffoldError("CONFLICT", `Runner "${name}" couldn't be registered just now.`, "Register again.");
      }
      if (before.actor_id !== me) {
        throw new ScaffoldError(
          "CONFLICT",
          `Runner "${name}" is registered by ${before.actor_id}, not ${me}.`,
          `Register with ${before.actor_id}'s token (each runner has its own agent token), or choose another name.`,
        );
      }
      const changes: Record<string, [unknown, unknown]> = {};
      if (before.version !== input.version) changes.version = [before.version, input.version];
      if (before.sandbox !== sandbox) changes.sandbox = [before.sandbox, sandbox];
      const changed = Object.keys(changes).length > 0;
      await this.rows.update(trx, before.id, { last_heartbeat_at: now, ...(changed ? { version: input.version, sandbox, updated_at: now } : {}) });
      if (changed) {
        const what = Object.entries(changes).map(([k, [from, to]]) => `${k} ${from ?? "none"} -> ${to ?? "none"}`).join(", ");
        await this.activity.log(trx, { subject: `runner://${before.id}`, action: "runner_registered", summary: `${this.scope.who} registered runner ${name} again (${what})`, changes });
      }
      return this.view.one(trx, { ...before, last_heartbeat_at: now, ...(changed ? { version: input.version, sandbox, updated_at: now } : {}) });
    });
  }

  /** Records that the runner is alive. Only the actor that registered it may; no activity entry (D77 (1)). */
  async heartbeat(runner: string): Promise<RunnerDTO> {
    const row = await resolveRunner(this.rows, this.db, runner);
    const now = this.clock.now();
    if (!(await this.rows.beat(this.db, row.id, this.scope.actor.id, now))) {
      throw new ScaffoldError("FORBIDDEN", `Runner "${row.name}" is registered by ${row.actor_id}; ${this.scope.actor.id} may not send its heartbeats.`, `Send heartbeats with the token the runner registered with (${row.actor_id}'s).`);
    }
    return this.view.one(this.db, { ...row, last_heartbeat_at: now });
  }
}
