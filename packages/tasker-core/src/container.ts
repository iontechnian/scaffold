import type { Clock } from "./shared/clock.js";
import type { Db } from "./shared/db.js";
import type { IdGenerator } from "./shared/ids.js";
import { ActivityLogger } from "./entities/activity/activity-logger.js";
import { ActivityService } from "./entities/activity/activity.service.js";
import type { ActorScope } from "./entities/actor/actor-scope.js";
import { ActorRepository } from "./entities/actor/actor.repository.js";
import { ActorService } from "./entities/actor/actor.service.js";
import { ChecklistDetail, ChecklistOnCreate, ChecklistSummary } from "./entities/checklist/checklist.extensions.js";
import { ChecklistRepository } from "./entities/checklist/checklist.repository.js";
import { ChecklistService } from "./entities/checklist/checklist.service.js";
import { CommentRepository } from "./entities/comment/comment.repository.js";
import { CommentService } from "./entities/comment/comment.service.js";
import { FieldValuesFilter, FieldValuesOnWrite, FieldValuesSummary, SpaceFieldsPart } from "./entities/custom-field/custom-field.extensions.js";
import { CustomFieldRepository } from "./entities/custom-field/custom-field.repository.js";
import { CustomFieldService } from "./entities/custom-field/custom-field.service.js";
import { DependencyService } from "./entities/dependency/dependency.service.js";
import { ListRepository } from "./entities/list/list.repository.js";
import { ListService } from "./entities/list/list.service.js";
import { OverviewService } from "./entities/overview/overview.service.js";
import { ReviewProcessDetail } from "./entities/playbook/playbook.extensions.js";
import { PlaybookRepository } from "./entities/playbook/playbook.repository.js";
import { PlaybookService } from "./entities/playbook/playbook.service.js";
import type { SpaceDtoPart } from "./entities/space/space-extensions.js";
import { SpaceMapper } from "./entities/space/space.mapper.js";
import { SpaceRepository } from "./entities/space/space.repository.js";
import { SpaceService } from "./entities/space/space.service.js";
import { StatusRepository } from "./entities/status/status.repository.js";
import { StatusService } from "./entities/status/status.service.js";
import { TaskClaimService } from "./entities/task/task-claim.service.js";
import type { TaskCreateHook, TaskDetailEnricher, TaskQueryExtension, TaskSummaryEnricher, TaskUpdateHook } from "./entities/task/task-extensions.js";
import { TaskHydrator } from "./entities/task/task-hydrator.js";
import { TaskQueryService } from "./entities/task/task-query.service.js";
import { TaskWriteService } from "./entities/task/task-write.service.js";
import { TaskRepository } from "./entities/task/task.repository.js";
import { TokenService } from "./entities/token/token.service.js";
import { ViewQueryFilters } from "./entities/view/view.extensions.js";
import { ViewRepository } from "./entities/view/view.repository.js";
import { ViewService } from "./entities/view/view.service.js";

/** The root scope: shared by every actor on one database. */
export interface Root {
  db: Db;
  /** Human-readable database location, shown in get_overview. */
  location: string;
  clock: Clock;
  ids: IdGenerator;
}

/**
 * The composition root. Wires every entity service for one actor scope with plain constructor
 * injection (no container library, no reflection). It runs once per scope, e.g. per HTTP request,
 * and only allocates small objects.
 *
 * To add an entity: construct its repository and service below and add it to the returned object.
 * If it takes part in task reads/writes or space DTOs, add one line to the matching extension list.
 */
export function createServices(root: Root, scope: ActorScope) {
  const { db, location, clock, ids } = root;

  // Repositories: stateless lookups that take the executor (`db` or `trx`) per call.
  const actorRepo = new ActorRepository(clock);
  const spaceRepo = new SpaceRepository();
  const statusRepo = new StatusRepository();
  const listRepo = new ListRepository(spaceRepo, clock, ids);
  const taskRepo = new TaskRepository();
  const commentRepo = new CommentRepository();
  const playbookRepo = new PlaybookRepository();
  const checklistRepo = new ChecklistRepository(ids);
  const fieldRepo = new CustomFieldRepository();
  const viewRepo = new ViewRepository();
  const activity = new ActivityLogger(scope, clock, ids);

  // Extension points: one line per contributing entity.
  const fieldValuesOnWrite = new FieldValuesOnWrite(fieldRepo);
  const spaceParts: SpaceDtoPart[] = [new SpaceFieldsPart(fieldRepo)];
  const summaryEnrichers: TaskSummaryEnricher[] = [new ChecklistSummary(), new FieldValuesSummary()];
  const detailEnrichers: TaskDetailEnricher[] = [new ChecklistDetail(checklistRepo), new ReviewProcessDetail(playbookRepo)];
  const createHooks: TaskCreateHook[] = [new ChecklistOnCreate(scope, checklistRepo), fieldValuesOnWrite];
  const updateHooks: TaskUpdateHook[] = [fieldValuesOnWrite];
  const queryExtensions: TaskQueryExtension[] = [new ViewQueryFilters(db, viewRepo, spaceRepo), new FieldValuesFilter(fieldRepo)];

  // Services.
  const hydrator = new TaskHydrator(clock, summaryEnrichers);
  const actors = new ActorService(db, scope, actorRepo, activity, clock);
  const tokens = new TokenService(db, scope, activity, clock, ids);
  const playbooks = new PlaybookService(db, scope, spaceRepo, playbookRepo, activity, clock, ids);
  const activityService = new ActivityService(db, scope, taskRepo, spaceRepo);
  const spaces = new SpaceService(db, scope, spaceRepo, new SpaceMapper(statusRepo, spaceParts), activity, clock, ids);
  const statuses = new StatusService(db, scope, spaceRepo, statusRepo, spaces, activity, clock, ids);
  const lists = new ListService(db, scope, spaceRepo, activity, clock, ids);
  const comments = new CommentService(db, scope, taskRepo, activity, clock, ids);
  const taskQuery = new TaskQueryService(db, scope, taskRepo, spaceRepo, listRepo, hydrator, commentRepo, activityService, queryExtensions, detailEnrichers, clock);
  const taskWrite = new TaskWriteService(
    db,
    scope,
    taskRepo,
    spaceRepo,
    listRepo,
    statusRepo,
    actorRepo,
    hydrator,
    taskQuery,
    comments,
    createHooks,
    updateHooks,
    activity,
    clock,
    ids,
  );
  const claims = new TaskClaimService(db, scope, taskRepo, statusRepo, actorRepo, hydrator, taskQuery, taskWrite, activity, clock);
  const dependencies = new DependencyService(db, scope, taskRepo, taskQuery, activity, clock);
  const checklists = new ChecklistService(db, scope, taskRepo, checklistRepo, activity, clock);
  const fields = new CustomFieldService(db, scope, spaceRepo, fieldRepo, activity, clock, ids);
  const views = new ViewService(db, scope, viewRepo, spaceRepo, listRepo, taskQuery, activity, clock, ids);
  const overview = new OverviewService(db, location, scope, spaces, actors, taskQuery, playbookRepo);

  return {
    actors,
    tokens,
    playbooks,
    activity: activityService,
    spaces,
    statuses,
    lists,
    tasks: taskQuery,
    taskWrites: taskWrite,
    claims,
    comments,
    dependencies,
    checklists,
    fields,
    views,
    overview,
  };
}

export type Services = ReturnType<typeof createServices>;
