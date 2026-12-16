/**
 * The runner module's database type: every runner table, one line each, on top of the platform's
 * (`PlatformDB`). Table interfaces live with their entity. Dialect-neutral: text and integer
 * columns, ISO-8601 timestamps as text. Runners and their spaces are RUN-3's; runs, stages and
 * decisions RUN-4's (decisions.md D74 (2), D78).
 */
import type { PlatformDB } from "@scaffold/platform-core";
import type { RunnersTable } from "../entities/runner/runner.table.js";
import type { RunnerSpacesTable } from "../entities/runner-space/runner-space.table.js";
import type { RunsTable } from "../entities/run/run.table.js";
import type { RunStagesTable } from "../entities/run-stage/run-stage.table.js";
import type { RunDecisionsTable } from "../entities/run-decision/run-decision.table.js";
import type { SandboxDefinitionsTable } from "../entities/sandbox/sandbox.table.js";

export interface RunnerDB extends PlatformDB {
  runners: RunnersTable;
  runner_spaces: RunnerSpacesTable;
  runs: RunsTable;
  run_stages: RunStagesTable;
  run_decisions: RunDecisionsTable;
  sandbox_definitions: SandboxDefinitionsTable;
}
