import type { RunnerStatus } from "./runner-status.js";

/** A space assigned to a runner, as `RunnerDTO.spaces` lists it. */
export interface RunnerSpaceDTO {
  /** The space's key. */
  key: string;
  name: string;
  /** True when the space is archived: it stays assigned, and its tasks aren't listed as work. */
  archived: boolean;
}

/**
 * A runner (docs/suite/runner.md §7): `GET /api/runners`, `GET /api/runners/:runner`, what
 * registering, heartbeats and assigning answer, and `scaffold-admin runner list|show`.
 */
export interface RunnerDTO {
  /** `rnr_...` */
  id: string;
  name: string;
  /** `runner://<name>` */
  link: string;
  version: string;
  sandbox: string | null;
  /** The version of its sandbox definition it was made from, as it reported it; null when not reported. */
  sandbox_version: number | null;
  /** The budget per run it enforces, in USD, as it reported it when it registered (RUN-12, D85); null when it has none. */
  run_budget_usd: number | null;
  /** The budget per task (the sum over the task's runs) it enforces, in USD; null when it has none. */
  task_budget_usd: number | null;
  /** The actor whose token registered it; only it may send heartbeats. */
  actor: string;
  /** From `last_heartbeat_at`: online while it is at most 90 seconds old. */
  status: RunnerStatus;
  last_heartbeat_at: string;
  registered_at: string;
  updated_at: string;
  /** Its spaces, by key. */
  spaces: RunnerSpaceDTO[];
}
