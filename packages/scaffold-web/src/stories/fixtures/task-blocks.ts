// Story fixtures: tasks blocks in pages (DOCS-21), as `api.resolveBlocks` answers them.
import type { BlockDTO, TaskListItem } from "../../api";
import { taskBlockView, type TaskBlockView } from "../../task-blocks";

export function taskListItem(patch: Partial<TaskListItem> & Pick<TaskListItem, "ref" | "title">): TaskListItem {
  return { status: "In progress", status_category: "in_progress", assignees: [], priority: null, ...patch };
}

export const taskListItems: TaskListItem[] = [
  taskListItem({ ref: "WEB-12", title: "Sign-in page", assignees: ["alice"], priority: "high" }),
  taskListItem({ ref: "WEB-14", title: "Board drag and drop", status: "Review", status_category: "review", assignees: ["claude-dev", "alice"] }),
  taskListItem({ ref: "WEB-15", title: "Dark mode", status: "Todo", status_category: "todo", priority: "low" }),
  taskListItem({ ref: "WEB-9", title: "Settings screen", status: "Done", status_category: "done", assignees: ["bob"], priority: "normal" }),
];

/** A resolved filter block: `space: WEB` with a title, all four tasks. */
export function filterBlock(patch: Partial<BlockDTO> = {}): BlockDTO {
  return { id: "ui-work", kind: "tasks", section: null, line: 3, title: "UI work", filter: { space: "WEB", tags: ["ui"] }, total: taskListItems.length, tasks: taskListItems, ...patch };
}

/** A resolved `ids` block: two found (one archived), one missing. */
export function idsBlock(patch: Partial<BlockDTO> = {}): BlockDTO {
  return {
    id: "picked",
    kind: "tasks",
    section: null,
    line: 3,
    ids: ["WEB-12", "WEB-3", "WEB-404"],
    total: 2,
    tasks: [taskListItems[0]!, taskListItem({ ref: "WEB-3", title: "Old landing page", status: "Done", status_category: "done", archived: true })],
    missing: ["WEB-404"],
    ...patch,
  };
}

/** A block whose filter fails on the server. */
export function failedBlock(): BlockDTO {
  return { id: null, kind: "tasks", section: null, line: 3, filter: { space: "NOPE" }, error: { code: "NOT_FOUND", message: "No space with key NOPE.", hint: "Valid spaces: WEB, OPS." } };
}

export const blockView = (block: BlockDTO): TaskBlockView => taskBlockView(block);

/** `api.resolveBlocks` answering every block as `answer` (by default the filter block). */
export const resolveAs =
  (answer: (source: string) => BlockDTO = () => filterBlock()) =>
  (blocks: { kind: string; source: string }[]) => ({ blocks: blocks.map((b) => answer(b.source)) });
