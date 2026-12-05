import type { ScaffoldModule } from "@scaffold/platform-core";
import { createServices, type Root, type TaskerServices } from "./container.js";
import { migrations } from "./db/migrations/index.js";
import { FolderLinkResolver } from "./entities/folder/folder.links.js";
import { ListLinkResolver } from "./entities/list/list.links.js";
import { BUILTIN_PERSONAS } from "./entities/playbook/builtin-personas.js";
import { SpaceLinkResolver } from "./entities/space/space.links.js";
import { SpaceRepository } from "./entities/space/space.repository.js";
import { TaskActivitySubjects } from "./entities/task/task.extensions.js";
import { TaskLinkResolver } from "./entities/task/task.links.js";
import { TaskRepository } from "./entities/task/task.repository.js";
import type { TaskerNeeds } from "./needs.js";

/**
 * Tasker as a scaffold module (docs/suite/platform.md §3): its migrations (which also create the
 * platform's tables, so it is always loaded), the resolvers for the `task://`, `space://`, `folder://` and `list://`
 * links it owns (§5), the activity subjects it labels entries with, the personas its built-in prompts
 * share (decisions.md D48), and its composition root. What it
 * takes from other modules (Docs' attachment enrichers) is `TaskerNeeds`, all optional, which the
 * server supplies with `withNeeds`.
 */
export const taskerModule: ScaffoldModule<TaskerServices, TaskerNeeds> = {
  name: "tasker",
  migrations,
  links: [new TaskLinkResolver(), new SpaceLinkResolver(), new FolderLinkResolver(), new ListLinkResolver()],
  activitySubjects: (root) => new TaskActivitySubjects((root as Root).db, new TaskRepository(), new SpaceRepository()),
  sharedPersonas: Object.values(BUILTIN_PERSONAS).map((p) => p.id),
  createServices: (root, scope, needs, platform) => createServices(root as Root, scope, platform, needs),
};
