import { ActivityLogger, type ActorScope, type PlatformServices, type Root as PlatformRoot } from "@scaffold/platform-core";
import type { RunnerDB } from "./db/schema.js";
import { RunnerSpaceRepository } from "./entities/runner-space/runner-space.repository.js";
import { RunnerSpaceService } from "./entities/runner-space/runner-space.service.js";
import { RunnerRepository } from "./entities/runner/runner.repository.js";
import { RunnerService } from "./entities/runner/runner.service.js";
import { RunnerView } from "./entities/runner/runner-view.js";
import { ReleasedWorkService } from "./entities/work/released-work.service.js";
import type { RunnerNeeds } from "./needs.js";

/** The root scope (platform-core's `Root`) seen through the runner module's tables. */
export type Root = PlatformRoot<RunnerDB>;

/**
 * The runner module's composition root, like GitHub's `container.ts`: wires every repository and
 * service for one actor scope with plain constructor injection. Runs once per scope (per HTTP
 * request), so it only allocates small objects. Tasker's spaces are reached through the link
 * registry (`space://`) and its tasks through the services the adapters pass in at call time
 * (`releasedWork.list(svc.services, ...)`), never by importing tasker-core (decisions.md D74).
 *
 * Runners and their spaces are RUN-3's; runs, stages and decisions (RUN-4) add their repositories
 * and services here, one line each.
 */
export function createRunnerServices(root: Root, scope: ActorScope, platform: PlatformServices, _needs: RunnerNeeds = {}) {
  const { db, clock, ids } = root;
  const activity = new ActivityLogger(scope, clock, ids, platform.links);
  const runnerRows = new RunnerRepository();
  const runnerSpaceRows = new RunnerSpaceRepository();
  const view = new RunnerView(runnerSpaceRows, platform.links, clock);
  return {
    runners: new RunnerService(db, scope, runnerRows, view, activity, clock, ids),
    runnerSpaces: new RunnerSpaceService(db, scope, runnerRows, runnerSpaceRows, view, platform.links, activity, clock),
    releasedWork: new ReleasedWorkService(db, runnerRows, runnerSpaceRows, platform.links),
  };
}

/** The runner module's own services, as its module contributes them. */
export type RunnerServices = ReturnType<typeof createRunnerServices>;
/** `svc.services` as the runner module's adapters see it: the platform's services plus its own. */
export type Services = PlatformServices & RunnerServices;
