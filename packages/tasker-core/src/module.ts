import type { ScaffoldModule } from "@scaffold/platform-core";
import { createServices, type Root, type TaskerServices } from "./container.js";
import { migrations } from "./db/migrations/index.js";
import { SpaceRepository } from "./entities/space/space.repository.js";
import { TaskActivitySubjects } from "./entities/task/task.extensions.js";
import { TaskRepository } from "./entities/task/task.repository.js";

/**
 * Tasker as a scaffold module (docs/suite/platform.md §3): its migrations (which also create the
 * platform's tables, so it is always loaded), the activity subjects it labels entries with, and its
 * composition root. Tasker needs nothing from other modules yet; when it does, the ports go into
 * its `Needs` type here and the server supplies them with `withNeeds`.
 */
export const taskerModule: ScaffoldModule<TaskerServices> = {
  name: "tasker",
  migrations,
  activitySubjects: (root) => new TaskActivitySubjects((root as Root).db, new TaskRepository(), new SpaceRepository()),
  createServices: (root, scope, _needs, platform) => createServices(root as Root, scope, platform),
};
