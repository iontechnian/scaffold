/**
 * @scaffold/runner-core: runners as a scaffold module (docs/suite/runner.md). One export line per
 * unit; table interfaces stay internal.
 */
export { runnerModule } from "./module.js";
export type { RunnerNeeds } from "./needs.js";
export { createRunnerServices, type RunnerServices, type Services } from "./container.js";
export { migrations as runnerMigrations } from "./db/migrations/index.js";
export * from "./entities/runner/index.js";
export * from "./entities/runner-space/index.js";
export * from "./entities/work/index.js";
export * from "./entities/merge-mode/index.js";
export * from "./entities/run/index.js";
export * from "./entities/run-stage/index.js";
export * from "./entities/run-decision/index.js";
export * from "./entities/run-question/index.js";
export * from "./entities/briefing/index.js";
export * from "./entities/sandbox/index.js";
export * from "./entities/usage/index.js";
export type { SubjectActivityPort, SubjectActivityColumns } from "./subject-activity.port.js";
