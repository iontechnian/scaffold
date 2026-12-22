import type { ActivityDTO } from "@scaffold/platform-core";
import type { ChecklistDetailPart, ChecklistSummaryPart } from "../checklist/checklist.dto.js";
import type { CommentDTO } from "../comment/comment.dto.js";
import type { FieldsSummaryPart } from "../custom-field/custom-field.dto.js";
import type { EvidenceDetailPart, EvidenceSummaryPart } from "../evidence/evidence.dto.js";
import type { StatusCategory } from "../status/status-category.js";
import type { Priority } from "./priority.js";
import type { AttachmentsDetailPart, AttachmentsSummaryPart } from "./task-attachment.dto.js";
import type { PullRequestsDetailPart, PullRequestsSummaryPart } from "./task-pull-request.dto.js";

/** The task's own summary fields. Other entities add theirs through the *Part interfaces below. */
export interface TaskSummaryBase {
  ref: string;
  id: string;
  title: string;
  space: string;
  list: string;
  list_id: string;
  status: string;
  status_category: StatusCategory;
  priority: Priority | null;
  assignees: string[];
  tags: string[];
  due_at: string | null;
  parent_ref: string | null;
  subtasks_open: number;
  subtasks_total: number;
  blocked: boolean;
  lease_owner: string | null;
  position: number;
  updated_at: string;
}

/**
 * A task in query results and on boards. Entities that add to it declare a `*SummaryPart`
 * in their own folder and get one line here.
 */
export interface TaskSummary extends TaskSummaryBase, ChecklistSummaryPart, FieldsSummaryPart, AttachmentsSummaryPart, EvidenceSummaryPart, PullRequestsSummaryPart {}

/** What update_task, create_tasks, release_task and set_dependency return to agents by default (detail: "compact", decisions.md D94). */
export interface TaskCompact {
  ref: string;
  id: string;
  title: string;
  status: string;
  status_category: StatusCategory;
  assignees: string[];
  parent_ref: string | null;
  updated_at: string;
  version: number;
  /** The active lease, if anyone holds one (an expired lease reads as none). */
  lease: { owner: string; expires_at: string } | null;
}

/**
 * What claim_task returns to agents by default: the compact form plus what an agent starting the
 * task needs, the description and the checklist's open items (present only when the task has a checklist).
 */
export interface TaskClaimCompact extends TaskCompact {
  description: string | null;
  checklist?: { done: number; total: number; open: { index: number; text: string }[] };
}

export interface TaskLink {
  ref: string;
  title: string;
  status: string;
  status_category: StatusCategory;
}

export interface TaskDetail
  extends TaskSummaryBase,
    FieldsSummaryPart,
    ChecklistDetailPart,
    AttachmentsSummaryPart,
    AttachmentsDetailPart,
    EvidenceSummaryPart,
    EvidenceDetailPart,
    PullRequestsSummaryPart,
    PullRequestsDetailPart {
  description: string | null;
  start_at: string | null;
  estimate_minutes: number | null;
  metadata: Record<string, unknown> | null;
  created_by: string;
  created_at: string;
  completed_at: string | null;
  archived: boolean;
  version: number;
  lease: { owner: string; expires_at: string } | null;
  parent: TaskLink | null;
  subtasks: TaskLink[];
  depends_on: TaskLink[];
  blocking: TaskLink[];
  comments: CommentDTO[];
  recent_activity: ActivityDTO[];
  /**
   * The space's customised process: its review conventions (`review`, with their `source`) when
   * someone customised them, and each process setting someone set for the space or the instance,
   * with the value that applies (false included, as get_overview shows a stored false):
   * `evidence_required_for_review` (moving the task to review needs evidence) and
   * `new_tasks_start_in_backlog` (tasks created without a status start in the first backlog status;
   * left out in a space without a backlog status, where it has no effect). Absent when the built-in
   * defaults apply.
   */
  process?: { review?: string; source?: "space" | "instance"; evidence_required_for_review?: boolean; new_tasks_start_in_backlog?: boolean };
}
