import { ActivityLogger, type ActorScope, ActorRepository, type PlatformServices, type Root as PlatformRoot } from "@scaffold/platform-core";
import type { DB } from "./db/schema.js";
import { ChecklistDetail, ChecklistOnCreate, ChecklistSummary } from "./entities/checklist/checklist.extensions.js";
import { ChecklistRepository } from "./entities/checklist/checklist.repository.js";
import { ChecklistService } from "./entities/checklist/checklist.service.js";
import { CommentRepository } from "./entities/comment/comment.repository.js";
import { CommentService } from "./entities/comment/comment.service.js";
import { FieldValuesFilter, FieldValuesOnWrite, FieldValuesSummary, SpaceFieldsPart } from "./entities/custom-field/custom-field.extensions.js";
import { CustomFieldRepository } from "./entities/custom-field/custom-field.repository.js";
import { CustomFieldService } from "./entities/custom-field/custom-field.service.js";
import { CustomPromptRepository } from "./entities/custom-prompt/custom-prompt.repository.js";
import { CustomPromptService } from "./entities/custom-prompt/custom-prompt.service.js";
import { DependencyService } from "./entities/dependency/dependency.service.js";
import { EvidenceDetail, EvidenceReviewGate, EvidenceSummary } from "./entities/evidence/evidence.extensions.js";
import { EvidenceRepository } from "./entities/evidence/evidence.repository.js";
import { EvidenceService } from "./entities/evidence/evidence.service.js";
import { EvidenceViews } from "./entities/evidence/evidence-views.js";
import { FolderQueryFilter, FoldersSpacePart } from "./entities/folder/folder.extensions.js";
import { ArchivedListsSpacePart, MilestoneProgressSpacePart } from "./entities/list/list.extensions.js";
import { FolderRepository } from "./entities/folder/folder.repository.js";
import { FolderService } from "./entities/folder/folder.service.js";
import { ListRepository } from "./entities/list/list.repository.js";
import { ListService } from "./entities/list/list.service.js";
import { OverviewService } from "./entities/overview/overview.service.js";
import { ReviewProcessDetail } from "./entities/playbook/playbook.extensions.js";
import { PlaybookRepository } from "./entities/playbook/playbook.repository.js";
import { PlaybookService } from "./entities/playbook/playbook.service.js";
import { ProcessSettingRegistry } from "./entities/playbook/process-setting-registry.js";
import { ProcessSettingRepository } from "./entities/playbook/process-setting.repository.js";
import { TASKER_PROCESS_SETTINGS } from "./entities/playbook/process-settings.js";
import { ProcessSettingService } from "./entities/playbook/process-setting.service.js";
import type { SpaceDtoPart } from "./entities/space/space-extensions.js";
import { SpaceMapper } from "./entities/space/space.mapper.js";
import { SpaceRepository } from "./entities/space/space.repository.js";
import { SpaceService } from "./entities/space/space.service.js";
import { StatusRepository } from "./entities/status/status.repository.js";
import { StatusService } from "./entities/status/status.service.js";
import { taskerActivitySubject } from "./entities/task/task-activity-subject.js";
import { TaskClaimService } from "./entities/task/task-claim.service.js";
import type { TaskCreateHook, TaskDetailEnricher, TaskQueryExtension, TaskSummaryEnricher, TaskUpdateHook } from "./entities/task/task-extensions.js";
import { TaskHydrator } from "./entities/task/task-hydrator.js";
import { TaskQueryService } from "./entities/task/task-query.service.js";
import { TaskListService } from "./entities/task/task-list.service.js";
import { TaskWriteService } from "./entities/task/task-write.service.js";
import { TaskRepository } from "./entities/task/task.repository.js";
import { ViewQueryFilters } from "./entities/view/view.extensions.js";
import { ViewRepository } from "./entities/view/view.repository.js";
import { ViewService } from "./entities/view/view.service.js";
import type { TaskerNeeds } from "./needs.js";

/** The root scope (platform-core's `Root`) seen through Tasker's tables: shared by every actor on one database. */
export type Root = PlatformRoot<DB>;

/**
 * The composition root. Wires every entity service for one actor scope with plain constructor
 * injection (no container library, no reflection). It runs once per scope, e.g. per HTTP request,
 * and only allocates small objects. `Scaffold` calls it through `taskerModule` (module.ts) and
 * merges the result with the platform's services (`actors`, `tokens`, `tokenAccess`, `activity`), which arrive
 * here as `platform` so Tasker's services can depend on them.
 *
 * To add an entity: construct its repository and service below and add it to the returned object.
 * If it takes part in task reads/writes or space DTOs, add one line to the matching extension list.
 * Other modules' extensions arrive in `needs` (TaskerNeeds, supplied by the server's composition).
 */
export function createServices(root: Root, scope: ActorScope, platform: PlatformServices, needs: TaskerNeeds = {}) {
  const { db, location, clock, ids } = root;

  // Repositories: stateless lookups that take the executor (`db` or `trx`) per call.
  const actorRepo = new ActorRepository(clock);
  const spaceRepo = new SpaceRepository();
  const statusRepo = new StatusRepository();
  const listRepo = new ListRepository(spaceRepo, clock, ids);
  const folderRepo = new FolderRepository(spaceRepo);
  const taskRepo = new TaskRepository();
  const commentRepo = new CommentRepository();
  const playbookRepo = new PlaybookRepository();
  const processSettingRegistry = new ProcessSettingRegistry([...TASKER_PROCESS_SETTINGS, ...(needs.processSettings ?? [])]);
  const processSettingRepo = new ProcessSettingRepository(processSettingRegistry);
  const checklistRepo = new ChecklistRepository(ids);
  const fieldRepo = new CustomFieldRepository();
  const viewRepo = new ViewRepository();
  const evidenceRepo = new EvidenceRepository(ids);
  const evidenceViews = new EvidenceViews(evidenceRepo, platform.links, needs.assets);
  const activity = new ActivityLogger(scope, clock, ids, platform.links, taskerActivitySubject);

  // Extension points: one line per contributing entity.
  const fieldValuesOnWrite = new FieldValuesOnWrite(fieldRepo);
  const spaceParts: SpaceDtoPart[] = [new SpaceFieldsPart(fieldRepo), new MilestoneProgressSpacePart(), new FoldersSpacePart(folderRepo), new ArchivedListsSpacePart(listRepo), ...(needs.spaceParts ?? [])];
  const summaryEnrichers: TaskSummaryEnricher[] = [new ChecklistSummary(), new FieldValuesSummary(), new EvidenceSummary(evidenceRepo), ...(needs.summaryEnrichers ?? [])];
  const detailEnrichers: TaskDetailEnricher[] = [new ChecklistDetail(checklistRepo), new ReviewProcessDetail(playbookRepo, processSettingRepo, statusRepo), new EvidenceDetail(evidenceRepo, evidenceViews), ...(needs.detailEnrichers ?? [])];
  const reviewGate = new EvidenceReviewGate(scope, statusRepo, processSettingRepo, evidenceRepo, needs.assets, activity);
  const createHooks: TaskCreateHook[] = [new ChecklistOnCreate(scope, checklistRepo), fieldValuesOnWrite, reviewGate];
  const updateHooks: TaskUpdateHook[] = [fieldValuesOnWrite, reviewGate];
  const queryExtensions: TaskQueryExtension[] = [new ViewQueryFilters(db, viewRepo, spaceRepo), new FieldValuesFilter(fieldRepo), new FolderQueryFilter(folderRepo)];

  // Services.
  const hydrator = new TaskHydrator(clock, summaryEnrichers);
  const { actors, activity: activityService } = platform;
  const playbooks = new PlaybookService(db, scope, spaceRepo, playbookRepo, activity, clock, ids);
  const processSettings = new ProcessSettingService(db, scope, spaceRepo, processSettingRepo, processSettingRegistry, activity, clock, ids);
  const spaces = new SpaceService(db, scope, spaceRepo, new SpaceMapper(statusRepo, spaceParts), activity, clock, ids, needs.spaceUnarchiveHooks);
  const statuses = new StatusService(db, scope, spaceRepo, statusRepo, spaces, activity, clock, ids);
  const lists = new ListService(db, scope, spaceRepo, listRepo, folderRepo, activity, clock, ids);
  const folders = new FolderService(db, scope, spaceRepo, folderRepo, listRepo, activity, clock, ids);
  const comments = new CommentService(db, scope, taskRepo, activity, clock, ids);
  const taskQuery = new TaskQueryService(db, scope, taskRepo, spaceRepo, listRepo, hydrator, commentRepo, activityService, queryExtensions, detailEnrichers, clock);
  const taskLists = new TaskListService(db, taskQuery, taskRepo, spaceRepo, statusRepo, hydrator);
  const taskWrite = new TaskWriteService(
    db,
    scope,
    taskRepo,
    spaceRepo,
    listRepo,
    statusRepo,
    processSettingRepo,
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
  const views = new ViewService(db, scope, viewRepo, spaceRepo, listRepo, folderRepo, taskQuery, activity, clock, ids);
  const evidence = new EvidenceService(db, scope, taskRepo, evidenceRepo, evidenceViews, platform.links, needs.assets, activity, clock, ids);
  const customPrompts = new CustomPromptService(db, scope, new CustomPromptRepository(), activity, clock, ids);
  const overview = new OverviewService(db, location, scope, spaces, actors, taskQuery, playbookRepo, processSettingRepo);

  return {
    playbooks,
    processSettings,
    customPrompts,
    spaces,
    statuses,
    lists,
    folders,
    tasks: taskQuery,
    taskLists,
    taskWrites: taskWrite,
    claims,
    comments,
    dependencies,
    checklists,
    fields,
    views,
    evidence,
    overview,
  };
}

/** Tasker's own services, as its module contributes them. */
export type TaskerServices = ReturnType<typeof createServices>;
/** `svc.services` of a Tasker handle: the platform's services plus Tasker's. */
export type Services = PlatformServices & TaskerServices;
