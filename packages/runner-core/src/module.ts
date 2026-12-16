import type { ScaffoldModule } from "@scaffold/platform-core";
import { createRunnerServices, type RunnerServices } from "./container.js";
import { migrations } from "./db/migrations/index.js";
import { RunnerLinkResolver } from "./entities/runner/runner.links.js";
import { SandboxLinkResolver } from "./entities/sandbox/sandbox.links.js";
import type { RunnerNeeds } from "./needs.js";

/**
 * Runners as a scaffold module (docs/suite/runner.md §7, decisions.md D74): the programs in
 * sandboxes that build released tasks, the spaces assigned to them and, from RUN-4, their runs.
 * Migrations `runner/...`, run after every earlier module's; the `runner://` resolver on `links`.
 * It reaches Tasker through `space://` links and, for tasks and process settings, Tasker's services
 * at call time, so Tasker doesn't know it exists. Its process setting (`RUNNER_PROCESS_SETTINGS`) is
 * passed to Tasker by the server's composition.
 */
export const runnerModule: ScaffoldModule<RunnerServices, RunnerNeeds> = {
  name: "runner",
  migrations,
  links: [new RunnerLinkResolver(), new SandboxLinkResolver()],
  createServices: (root, scope, needs, platform) => createRunnerServices(root, scope, platform, needs),
};
