import type { ReleasedTaskSource } from "./work-services.port.js";

/** A released task: one the runner may claim (ready, in the `todo` category, D73). */
export type ReleasedTaskDTO = ReleasedTaskSource;

/** One assigned space's released work. */
export interface SpaceWorkDTO {
  /** The space's key. */
  space: string;
  name: string;
  /** The space's `runner_merges_prs` (D75): true when the runner merges, false when it hands the PR to the person. */
  runner_merges_prs: boolean;
  /** Its ready `todo` tasks, in Tasker's order (priority, then due date), at most `limit`. */
  tasks: ReleasedTaskDTO[];
  /** How many there are in all; exact while the space has at most 5000 tasks in a `todo` status (Tasker's query cap), undercounted past that. */
  total: number;
  has_more: boolean;
}

/** `GET /api/runners/:runner/work`: the released work of a runner's non-archived spaces, by space key. */
export interface RunnerWorkDTO {
  runner: string;
  spaces: SpaceWorkDTO[];
}
