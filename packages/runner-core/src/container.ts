import { ActivityLogger, type ActorScope, type PlatformServices, type Root as PlatformRoot } from "@scaffold/platform-core";
import type { RunnerDB } from "./db/schema.js";
import { RunnerSpaceRepository } from "./entities/runner-space/runner-space.repository.js";
import { RunnerSpaceService } from "./entities/runner-space/runner-space.service.js";
import { RunnerRepository } from "./entities/runner/runner.repository.js";
import { RunnerService } from "./entities/runner/runner.service.js";
import { RunnerView } from "./entities/runner/runner-view.js";
import { ReleasedWorkService } from "./entities/work/released-work.service.js";
import { BriefingRunsRepository } from "./entities/briefing/briefing-runs.repository.js";
import { BriefingService } from "./entities/briefing/briefing.service.js";
import { RunActivity } from "./entities/run/run-activity.js";
import { RunRepository } from "./entities/run/run.repository.js";
import { RunService } from "./entities/run/run.service.js";
import { RunSpaceCheck } from "./entities/run/run-space-check.js";
import { RunView } from "./entities/run/run-view.js";
import { RunDecisionRepository } from "./entities/run-decision/run-decision.repository.js";
import { RunDecisionService } from "./entities/run-decision/run-decision.service.js";
import { RunStageRepository } from "./entities/run-stage/run-stage.repository.js";
import { RunStageService } from "./entities/run-stage/run-stage.service.js";
import { RunQuestionService } from "./entities/run-question/run-question.service.js";
import { SandboxRepository } from "./entities/sandbox/sandbox.repository.js";
import { SandboxService } from "./entities/sandbox/sandbox.service.js";
import { SandboxView } from "./entities/sandbox/sandbox-view.js";
import { UsageRepository } from "./entities/usage/usage.repository.js";
import { UsageService } from "./entities/usage/usage.service.js";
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
 * Runners and their spaces are RUN-3's; runs, stages and decisions RUN-4's, their entries placed in
 * the task's history by `needs.subjectActivity` when the composition passes it. Briefings (RUN-8) read
 * Tasker's tasks through the services passed in at call time, as released work does.
 */
export function createRunnerServices(root: Root, scope: ActorScope, platform: PlatformServices, needs: RunnerNeeds = {}) {
  const { db, clock, ids } = root;
  const activity = new ActivityLogger(scope, clock, ids, platform.links);
  const runnerRows = new RunnerRepository();
  const runnerSpaceRows = new RunnerSpaceRepository();
  const view = new RunnerView(runnerSpaceRows, platform.links, clock);
  const runRows = new RunRepository();
  const stageRows = new RunStageRepository();
  const decisionRows = new RunDecisionRepository();
  const runView = new RunView(stageRows, decisionRows, runnerRows, platform.links);
  const runLog = new RunActivity(scope, activity, platform.links, needs.subjectActivity);
  return {
    runners: new RunnerService(db, scope, runnerRows, view, activity, clock, ids, runnerSpaceRows, runRows, platform.links),
    runnerSpaces: new RunnerSpaceService(db, scope, runnerRows, runnerSpaceRows, view, platform.links, activity, clock),
    releasedWork: new ReleasedWorkService(db, runnerRows, runnerSpaceRows, platform.links),
    runs: new RunService(db, scope, runRows, runnerRows, stageRows, new RunSpaceCheck(runnerSpaceRows), runView, runLog, platform.links, clock, ids),
    runStages: new RunStageService(db, scope, runRows, runnerRows, stageRows, runLog, clock, ids),
    runDecisions: new RunDecisionService(db, scope, runRows, runnerRows, decisionRows, runLog, clock, ids),
    runQuestions: new RunQuestionService(db, runnerRows, runRows, runView),
    briefings: new BriefingService(db, new BriefingRunsRepository(), platform.links),
    usage: new UsageService(db, runnerRows, runRows, new UsageRepository(), clock),
    sandboxes: new SandboxService(db, scope, new SandboxRepository(), new SandboxView(), activity, clock, ids, platform.links),
  };
}

/** The runner module's own services, as its module contributes them. */
export type RunnerServices = ReturnType<typeof createRunnerServices>;
/** `svc.services` as the runner module's adapters see it: the platform's services plus its own. */
export type Services = PlatformServices & RunnerServices;
