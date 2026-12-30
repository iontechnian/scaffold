import type { AssetDTO, DocDTO, OutlineEntry } from "@scaffold/docs-core";
import type { EditChecklistInput, TaskerService } from "@scaffold/tasker-core";

/** DTO types the UI uses, re-exported from tasker-core so components import them from one place. */
export type {
  AccessTokenDTO,
  ActivityDTO,
  ActorKind,
  AddEvidenceInput,
  ChecklistItemDTO,
  CommentDTO,
  CommentKind,
  CreateAgentTokenInput,
  CreateCliTokenInput,
  EvidenceAssetDTO,
  EvidenceDTO,
  EvidenceLineDTO,
  EvidenceSectionDTO,
  FieldDTO,
  FieldType,
  FieldValue,
  FolderDTO,
  IssueTokenInput,
  ListDTO,
  MilestoneProgress,
  PlaybookDTO,
  PlaybooksDTO,
  PlaybookVersionDTO,
  Priority,
  ProcessSettingDTO,
  ProcessSettingsDTO,
  QueryTasksInput,
  Role,
  SpaceDTO,
  StatusCategory,
  StatusDTO,
  TaskAttachment,
  TaskDetail,
  TaskLink,
  TaskPrSummary,
  TaskPullRequest,
  TaskSummary,
  UpdateListInput,
  ViewDTO,
  ViewFilters,
} from "@scaffold/tasker-core";

export type Overview = Awaited<ReturnType<TaskerService["getOverview"]>>;
export type EditChecklistOps = Omit<EditChecklistInput, "task">;

/** Docs' DTO types, from docs-core. */
export type { AssetDTO, AttachmentDTO, BlockDTO, CollectionDTO, DeleteDocResultDTO, DocDTO, DocNode, DocSearchHit, DocTreeDTO, OutlineEntry, RequestUploadsDTO, TaskListItem, UploadTicketDTO } from "@scaffold/docs-core";

/**
 * A doc as the web reads it (`full=true`): markdown pages carry `content` and `outline` (their
 * headings), file docs `asset`, diagrams `document` and `outline` (the text agents read, a string).
 */
export type DocPage = DocDTO & { content?: string; outline?: OutlineEntry[] | string; asset?: AssetDTO | null; document?: unknown };

/** GitHub's DTO types, from github-core. */
export type { GitHubConnectionDTO, GitHubConnectionStatus, GitHubConnectionSummaryDTO } from "@scaffold/github-core";

/** The runner module's DTO types, from runner-core (RUN-7). */
export type { RunDecisionDTO, RunDTO, RunnerDTO, RunnerSpaceDTO, RunnerStatus, RunQuestionDTO, RunStageDTO, RunStageKind, RunStageStatus, RunStatus, UsageDTO, UsageSummaryDTO, RunnerUsageDTO, OpenRunUsageDTO } from "@scaffold/runner-core";

/** Users and sessions (PLAT-16/PLAT-17, decisions.md D87), from platform-core. */
export type { ChangePasswordInput, CreateUserInput, ResetPasswordInput, SessionDTO, SignInInput, UserDTO } from "@scaffold/platform-core";

/** The CLI's browser sign-in (PLAT-22, decisions.md D97), from platform-core. */
export type { ApproveCliLoginInput, CliLoginDTO } from "@scaffold/platform-core";
