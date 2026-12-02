import { actingAsShape, createTasksShape, getTaskShape, queryTasksShape, taskResponseShape, updateTaskShape } from "@scaffold/tasker-core";
import { read, write, type McpContext } from "../context.js";

export function registerTaskTools({ server, run }: McpContext) {
  server.registerTool(
    "query_tasks",
    {
      title: "Search tasks",
      description:
        "Find tasks with filters. Returns compact summaries (ref, title, status, priority, assignees, tags, blocked, subtask counts, current lease owner). Closed tasks are excluded unless include_closed or an explicit closed status is requested. Use get_task for full details.",
      inputSchema: { ...queryTasksShape, ...actingAsShape },
      annotations: read,
    },
    run((s, a) => s.services.tasks.queryTasks(a)),
  );

  server.registerTool(
    "get_task",
    {
      title: "Get task details",
      description:
        "Full context for one task: description, metadata, parent, subtasks, dependencies (depends_on / blocking), comments and recent activity, and, when Docs is loaded, attachments (each with uri, kind: the doc's kind or asset; a target that no longer exists has missing: true and kind doc, asset or unknown). Read this before starting work on a task. To re-check a task you already know, trim it with comments (\"none\" or \"last:N\") and activity: false.",
      inputSchema: { ...getTaskShape, ...actingAsShape },
      annotations: read,
    },
    run((s, a) => s.services.tasks.getTask(a)),
  );

  server.registerTool(
    "create_tasks",
    {
      title: "Create tasks",
      description:
        "Create one or more tasks, each optionally with nested subtasks and dependencies on existing tasks. Use this to break a goal into a plan. Returns the created tasks (subtasks included, with parent_ref) in compact form; pass detail: \"full\" for full summaries.",
      inputSchema: { ...createTasksShape, ...taskResponseShape, ...actingAsShape },
      annotations: write,
    },
    run((s, a) => s.services.taskWrites.createTasks(a)),
  );

  server.registerTool(
    "update_task",
    {
      title: "Update a task",
      description:
        "Change any task field: status, title, description (replace or append), priority, assignees/tags (replace, add or remove), dates, list, parent, metadata (merged), archive. Optionally attach a comment explaining the change. Pass expected_version to avoid overwriting someone else's concurrent edit. Returns the task in compact form (ref, status, assignees, version, ...); pass detail: \"full\" for the whole task.",
      inputSchema: { ...updateTaskShape, ...taskResponseShape, ...actingAsShape },
      annotations: { ...write, idempotentHint: true },
    },
    run((s, a) => s.services.taskWrites.updateTask(a)),
  );
}
