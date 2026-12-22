// Story fixtures: a task as get_task returns it (the drawer's TaskDetail), with its comments, activity and checklist.
import type { ActivityDTO, ChecklistItemDTO, CommentDTO, TaskDetail } from "../../api";
import { tasks } from "./tasks";

export function comment(patch: Partial<CommentDTO> & Pick<CommentDTO, "body">): CommentDTO {
  return { id: `cmt_${patch.body.length}`, task_ref: "WEB-2", author: "sam", author_kind: "human", via: null, kind: "comment", created_at: "2026-12-07T10:00:00.000Z", ...patch };
}

export function activityEntry(patch: Partial<ActivityDTO> & Pick<ActivityDTO, "summary">): ActivityDTO {
  return { id: `act_${patch.summary.length}`, task_ref: "WEB-2", space: "WEB", subject: "task://tsk_2", actor: "sam", via: null, action: "task.updated", changes: null, created_at: "2026-12-07T10:00:00.000Z", ...patch };
}

export function checklistItem(patch: Partial<ChecklistItemDTO> & Pick<ChecklistItemDTO, "index" | "text">): ChecklistItemDTO {
  return { id: `chk_${patch.index}`, checked: false, checked_by: null, checked_at: null, ...patch };
}

export const comments: CommentDTO[] = [
  comment({ id: "cmt_1", body: "Should the link expire after **15 minutes** or an hour?", kind: "question", created_at: "2026-12-06T09:00:00.000Z" }),
  comment({ id: "cmt_2", author: "claude-code", author_kind: "agent", via: "sam", kind: "progress", body: "Token endpoint done; the email template is next.", created_at: "2026-12-07T09:30:00.000Z" }),
  comment({ id: "cmt_3", author: "claude-code", author_kind: "agent", kind: "decision", body: "Links expire after 15 minutes: short enough to be safe, long enough for slow mail.", created_at: "2026-12-07T10:00:00.000Z" }),
];

export const activityEntries: ActivityDTO[] = [
  activityEntry({ id: "act_1", action: "task.created", summary: "created WEB-2 Sign-in with magic link", created_at: "2026-12-05T08:00:00.000Z" }),
  activityEntry({ id: "act_2", actor: "claude-code", via: "sam", action: "task.claimed", summary: "claimed WEB-2", created_at: "2026-12-06T08:00:00.000Z" }),
  activityEntry({ id: "act_3", actor: "claude-code", summary: "moved WEB-2 from To Do to In Progress", changes: { status: ["To Do", "In Progress"] }, created_at: "2026-12-06T08:00:01.000Z" }),
  activityEntry({ id: "act_4", task_ref: "WEB-6", subject: "task://tsk_6", actor: "reviewer", summary: "commented on WEB-6 Dark mode colours", created_at: "2026-12-07T11:00:00.000Z" }),
];

export const checklistItems: ChecklistItemDTO[] = [
  checklistItem({ index: 1, text: "Token endpoint", checked: true, checked_by: "claude-code", checked_at: "2026-12-07T09:30:00.000Z" }),
  checklistItem({ index: 2, text: "Email template" }),
  checklistItem({ index: 3, text: "Sign-in form" }),
];

/** WEB-2 in full: a description, a checklist, a parent-less task with a subtask, a dependency, comments and activity. */
export function taskDetail(patch: Partial<TaskDetail> = {}): TaskDetail {
  const summary = tasks.find((t) => t.ref === (patch.ref ?? "WEB-2")) ?? tasks[1]!;
  const { checklist: _progress, ...base } = summary;
  return {
    ...base,
    description: "Let people sign in with a link sent by email.\n\n- One-time links\n- See `task://WEB-3` for the flaky test",
    start_at: null,
    estimate_minutes: null,
    metadata: null,
    created_by: "sam",
    created_at: "2026-12-05T08:00:00.000Z",
    completed_at: null,
    archived: false,
    version: 4,
    lease: null,
    parent: null,
    subtasks: [{ ref: "WEB-9", title: "Email template", status: "To Do", status_category: "todo" }],
    depends_on: [{ ref: "WEB-3", title: "Fix the flaky upload test", status: "To Do", status_category: "todo" }],
    blocking: [],
    comments,
    recent_activity: activityEntries.filter((a) => a.task_ref === "WEB-2"),
    checklist: checklistItems,
    attachments: [],
    evidence: [],
    evidence_history: [],
    ...patch,
  };
}
