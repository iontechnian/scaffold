import { completable } from "@modelcontextprotocol/sdk/server/completable.js";
import { McpServer, ResourceTemplate } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import {
  TaskerError,
  TaskerService,
  addCommentShape,
  claimTaskShape,
  createListShape,
  createSpaceShape,
  createTasksShape,
  getActivityShape,
  getTaskShape,
  queryTasksShape,
  releaseTaskShape,
  setDependencyShape,
  updateTaskShape,
  actingAsShape,
  registerAgentShape,
  editChecklistShape,
  createFieldShape,
  updateFieldShape,
} from "@scaffold/tasker-core";

export const INSTRUCTIONS = `scaffold-tasker is a shared task manager used by humans and AI agents. A human watches the same data in a web UI, so keep it accurate and informative.

Model: Space (key like "WEB") > List > Task > Subtasks. Tasks are referenced as KEY-NUMBER (e.g. "WEB-12").
Every status maps to a category: backlog | todo | in_progress | review | done | cancelled. Anywhere a status is accepted you may pass either the status name or its category.
Spaces and statuses may have a "description" saying what they are for (e.g. which statuses only humans move tasks out of). Read them in get_overview or space://KEY and respect them when choosing a space or a status.
Custom fields: a space can define typed fields (text, number, select, date); get_overview lists them per space. Set values with \`fields\` on create_tasks / update_task (null clears) and filter with query_tasks \`fields\` (a value, or an array for any-of). Define new ones with create_field.

Recommended workflow:
1. get_overview once to orient yourself (spaces, lists, statuses, your open tasks).
2. To pick up work: claim_task (no args = best ready task for you). Claiming leases the task to you, assigns you and moves it to in_progress so other agents skip it. Claim again to renew a long-running lease.
3. While working, log meaningful progress with add_comment (kind "progress"); record important choices with kind "decision"; if you need a human, use kind "question" and move the task to review. If the task has a checklist, tick items with edit_checklist as you finish them.
4. When finished: update_task with status "done" (or "review" if a human should check) and a comment (kind "result") summarising what changed. Store machine-readable outputs (branch, PR URL, files) in metadata.
5. When planning, create_tasks with nested subtasks and depends_on so work can be parallelised; ready tasks are those with no open dependencies and no open subtasks.

Identity: every tool accepts an optional "actor". If you are a specialised agent (planner, reviewer, ...), pass your persona id on EVERY call so your comments, claims and changes are attributed to you; the human sees your display name. Personas must be registered once with register_agent (get_overview lists known agents). Without "actor" you act as this connection's default identity.

Team conventions: when a team has customised its process, get_overview shows it as "process" (instance-wide, and per space) and get_task shows the task's review conventions as "process". Follow them; they override generic habits. The plan_goal and review_task prompts include them too.

Resources: every task is also readable as task://REF (same content as get_task) and every space as space://KEY, so clients can attach them as context.

Use get_activity with the returned cursor to catch up on what others changed since you last looked. Errors include a "hint" explaining how to fix the call.`;

/**
 * Builds the scaffold-tasker MCP server bound to one connection identity (`svc`).
 * Transport-agnostic: the stdio entry point and the HTTP server (/mcp) both use it.
 */
export function createMcpServer(svc: TaskerService): McpServer {
  const server = new McpServer({ name: "scaffold-tasker", version: "0.2.0" }, { instructions: INSTRUCTIONS });

  /** Drop nulls to keep responses compact; agents treat a missing field as empty. */
  function serialize(value: unknown): string {
    return JSON.stringify(value, (_k, v) => (v === null ? undefined : v));
  }

  /** Resolves the optional per-call `actor` persona, then runs the handler as that identity. */
  function run<A extends { actor?: string }>(fn: (s: TaskerService, args: Omit<A, "actor">) => Promise<unknown>) {
    return async (args: A) => {
      try {
        const { actor, ...rest } = args;
        const result = await fn(await svc.actingAs(actor), rest);
        return { content: [{ type: "text" as const, text: serialize(result) }] };
      } catch (err) {
        const payload =
          err instanceof TaskerError
            ? err.toJSON()
            : { error: "INTERNAL", message: err instanceof Error ? err.message : String(err) };
        return { isError: true, content: [{ type: "text" as const, text: serialize(payload) }] };
      }
    };
  }

  const read = { readOnlyHint: true, openWorldHint: false } as const;
  const write = { readOnlyHint: false, destructiveHint: false, openWorldHint: false } as const;

  server.registerTool(
    "get_overview",
    {
      title: "Workspace overview",
      description:
        "Start here. Returns who you are, all spaces (with descriptions) with their lists, statuses (name, category and description, if any) and task counts, known actors, your open tasks, and how many tasks are ready to start. Archived spaces are left out.",
      inputSchema: actingAsShape,
      annotations: read,
    },
    run((s) => s.getOverview()),
  );

  server.registerTool(
    "query_tasks",
    {
      title: "Search tasks",
      description:
        "Find tasks with filters. Returns compact summaries (ref, title, status, priority, assignees, tags, blocked, subtask counts, current lease owner). Closed tasks are excluded unless include_closed or an explicit closed status is requested. Use get_task for full details.",
      inputSchema: { ...queryTasksShape, ...actingAsShape },
      annotations: read,
    },
    run((s, a) => s.queryTasks(a)),
  );

  server.registerTool(
    "get_task",
    {
      title: "Get task details",
      description:
        "Full context for one task: description, metadata, parent, subtasks, dependencies (depends_on / blocking), comments and recent activity. Read this before starting work on a task.",
      inputSchema: { ...getTaskShape, ...actingAsShape },
      annotations: read,
    },
    run((s, a) => s.getTask(a)),
  );

  server.registerTool(
    "create_tasks",
    {
      title: "Create tasks",
      description:
        "Create one or more tasks, each optionally with nested subtasks and dependencies on existing tasks. Use this to break a goal into a plan. Returns the created tasks with their refs.",
      inputSchema: { ...createTasksShape, ...actingAsShape },
      annotations: write,
    },
    run((s, a) => s.createTasks(a)),
  );

  server.registerTool(
    "update_task",
    {
      title: "Update a task",
      description:
        "Change any task field: status, title, description (replace or append), priority, assignees/tags (replace, add or remove), dates, list, parent, metadata (merged), archive. Optionally attach a comment explaining the change. Pass expected_version to avoid overwriting someone else's concurrent edit.",
      inputSchema: { ...updateTaskShape, ...actingAsShape },
      annotations: { ...write, idempotentHint: true },
    },
    run((s, a) => s.updateTask(a)),
  );

  server.registerTool(
    "claim_task",
    {
      title: "Claim a task to work on",
      description:
        "Atomically take a task: leases it to you, assigns you, and moves it from backlog/todo into in_progress. With no `task`, picks the best ready task (assigned to you first, then unassigned, by priority and due date), optionally filtered by space/list/tags. Returns the full task, or claimed: null if nothing is available.",
      inputSchema: { ...claimTaskShape, ...actingAsShape },
      annotations: write,
    },
    run((s, a) => s.claimTask(a)),
  );

  server.registerTool(
    "release_task",
    {
      title: "Release a claimed task",
      description:
        "Give up your lease on a task, optionally moving it to another status and leaving a hand-off note. Use when you stop working on a task without finishing it, or to hand it to a human for review.",
      inputSchema: { ...releaseTaskShape, ...actingAsShape },
      annotations: write,
    },
    run((s, a) => s.releaseTask(a)),
  );

  server.registerTool(
    "add_comment",
    {
      title: "Comment on a task",
      description:
        "Add a markdown comment to a task. Use kind to signal intent: progress (work log), question (needs a human answer), decision (a choice and its rationale), result (final outcome).",
      inputSchema: { ...addCommentShape, ...actingAsShape },
      annotations: write,
    },
    run((s, a) => s.addComment(a)),
  );

  server.registerTool(
    "set_dependency",
    {
      title: "Add or remove a dependency",
      description:
        "Declare that `task` cannot start until `depends_on` is done (or remove that link). Blocked tasks are excluded from ready work. Cycles are rejected.",
      inputSchema: { ...setDependencyShape, ...actingAsShape },
      annotations: { ...write, idempotentHint: true },
    },
    run((s, a) => s.setDependency(a)),
  );

  server.registerTool(
    "get_activity",
    {
      title: "Activity log",
      description:
        "Chronological audit log of who changed what. Filter by task, space or actor. Pass the returned `cursor` as `since` next time to fetch only new events.",
      inputSchema: { ...getActivityShape, ...actingAsShape },
      annotations: read,
    },
    run((s, a) => s.getActivity(a)),
  );

  server.registerTool(
    "create_space",
    {
      title: "Create a space",
      description:
        "Create a top-level space (a project or area) with its own task key prefix, workflow statuses and lists. Only create a space when the work doesn't belong to an existing one.",
      inputSchema: { ...createSpaceShape, ...actingAsShape },
      annotations: write,
    },
    run((s, a) => s.createSpace(a)),
  );

  server.registerTool(
    "create_list",
    {
      title: "Create a list",
      description: "Create a list inside a space to group related tasks (e.g. a feature, sprint or area).",
      inputSchema: { ...createListShape, ...actingAsShape },
      annotations: write,
    },
    run((s, a) => s.createList(a)),
  );

  server.registerTool(
    "register_agent",
    {
      title: "Register an agent persona",
      description:
        "Create or update an agent persona (id, display name, role description) that tools can act as via the `actor` parameter. Use this once per specialised agent, e.g. { id: \"reviewer\", display_name: \"Reviewer\", description: \"Reviews completed tasks\" }. Idempotent.",
      inputSchema: registerAgentShape,
      annotations: { ...write, idempotentHint: true },
    },
    async (args) => {
      try {
        return { content: [{ type: "text" as const, text: serialize(await svc.registerAgent(args)) }] };
      } catch (err) {
        const payload = err instanceof TaskerError ? err.toJSON() : { error: "INTERNAL", message: String(err) };
        return { isError: true, content: [{ type: "text" as const, text: serialize(payload) }] };
      }
    },
  );

  // Checklists (TASKER-13)
  server.registerTool(
    "edit_checklist",
    {
      title: "Edit a task's checklist",
      description:
        "Add, tick, untick, rename, reorder or remove checklist items on a task, all in one call. Refer to items by their 1-based index from get_task (easiest), their exact text, or their id. Indexes refer to the checklist as it was before this call. Returns the updated checklist with done/total.",
      inputSchema: { ...editChecklistShape, ...actingAsShape },
      annotations: { ...write, idempotentHint: true },
    },
    run((s, a) => s.editChecklist(a)),
  );

  // --- Custom fields (TASKER-14) ---

  server.registerTool(
    "create_field",
    {
      title: "Define a custom field",
      description:
        "Add a typed custom field (text, number, select or date) to a space, e.g. Effort (number) or Area (select). Tasks then take values via `fields` on create_tasks / update_task, and query_tasks can filter on it. get_overview lists each space's fields; reuse an existing field rather than creating near-duplicates.",
      inputSchema: { ...createFieldShape, ...actingAsShape },
      annotations: write,
    },
    run((s, a) => s.createField(a)),
  );

  server.registerTool(
    "update_field",
    {
      title: "Change a custom field",
      description:
        "Rename a custom field, edit its description, position or select options, or archive / restore it. The type can't change. Removing a select option that tasks still use fails; archiving hides the field but keeps its values.",
      inputSchema: { ...updateFieldShape, ...actingAsShape },
      annotations: { ...write, idempotentHint: true },
    },
    run((s, a) => s.updateField(a)),
  );

  // --- Resources: attachable context for clients (read-only, as this connection's identity) ---

  /** Resource reads have no isError channel, so surface the recovery hint in the thrown message. */
  const readJson = async (uri: URL, load: () => Promise<unknown>) => {
    try {
      return { contents: [{ uri: uri.href, mimeType: "application/json", text: serialize(await load()) }] };
    } catch (err) {
      if (err instanceof TaskerError) throw new Error(`${err.code}: ${err.message}${err.hint ? ` ${err.hint}` : ""}`);
      throw err;
    }
  };
  const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? "";

  server.registerResource(
    "task",
    new ResourceTemplate("task://{ref}", {
      // Listing every task could be huge; list the most recently updated open ones.
      list: async () => ({
        resources: (await svc.queryTasks({ sort: "updated", limit: 100 })).tasks.map((t) => ({
          uri: `task://${t.ref}`,
          name: `${t.ref} ${t.title}`,
          description: `${t.status} · ${t.space}/${t.list}${t.assignees.length ? ` · ${t.assignees.join(", ")}` : ""}`,
          mimeType: "application/json",
        })),
      }),
      complete: {
        // Prefix-match refs of recently updated open tasks ("TASK" -> TASKER-1, ...); otherwise search titles.
        ref: async (value) => {
          const v = value.trim().toLowerCase();
          const recent = (await svc.queryTasks({ sort: "updated", limit: 200 })).tasks.map((t) => t.ref);
          const byRef = recent.filter((r) => r.toLowerCase().startsWith(v));
          if (byRef.length || !v) return byRef.slice(0, 50);
          return (await svc.queryTasks({ text: v, sort: "updated", limit: 20 })).tasks.map((t) => t.ref);
        },
      },
    }),
    {
      title: "Task",
      description: "One task with full context (description, metadata, subtasks, dependencies, comments, recent activity); identical to get_task.",
      mimeType: "application/json",
    },
    (uri, vars) => readJson(uri, () => svc.getTask({ task: decodeURIComponent(one(vars.ref)) })),
  );

  server.registerResource(
    "space",
    new ResourceTemplate("space://{key}", {
      list: async () => ({
        resources: (await svc.listSpaces()).map((sp) => ({
          uri: `space://${sp.key}`,
          name: `${sp.key} ${sp.name}`,
          description: sp.description ?? undefined,
          mimeType: "application/json",
        })),
      }),
      complete: { key: async (value) => (await svc.listSpaces()).map((sp) => sp.key).filter((k) => k.toLowerCase().startsWith(value.trim().toLowerCase())) },
    }),
    {
      title: "Space",
      description: "A space with its description, statuses (with descriptions), lists and custom fields, plus its open top-level tasks.",
      mimeType: "application/json",
    },
    (uri, vars) =>
      readJson(uri, async () => {
        const key = decodeURIComponent(one(vars.key));
        const space = await svc.getSpace(key);
        const open = await svc.queryTasks({ space: space.key, parent: "none", sort: "position", limit: 200 });
        return { ...space, open_tasks: open.tasks, open_tasks_total: open.total };
      }),
  );

  // --- Prompts: fixed mechanics + the user's editable process (playbook), resolved per call ---

  const completeSpace = async (value: string | undefined) =>
    (await svc.listSpaces()).map((sp) => sp.key).filter((k) => k.toLowerCase().startsWith((value ?? "").trim().toLowerCase()));
  const completeTask = async (value: string) => {
    const v = value.trim().toLowerCase();
    return (await svc.queryTasks({ sort: "updated", limit: 200 })).tasks.map((t) => t.ref).filter((r) => r.toLowerCase().startsWith(v)).slice(0, 50);
  };

  /** Make sure the persona a prompt asks the agent to use exists, so its first call doesn't fail. */
  const ensurePersona = async (id: string, display_name: string, description: string) => {
    if ((await svc.listActors()).some((a) => a.id === id)) return;
    await svc.registerAgent({ id, display_name, description }).catch(() => {});
  };

  const promptError = (err: unknown): never => {
    if (err instanceof TaskerError) throw new Error(`${err.code}: ${err.message}${err.hint ? ` ${err.hint}` : ""}`);
    throw err;
  };

  const userMessage = (text: string) => ({ messages: [{ role: "user" as const, content: { type: "text" as const, text } }] });

  server.registerPrompt(
    "plan_goal",
    {
      title: "Plan a goal into tasks",
      description: "Break a goal into tasks, subtasks and dependencies in scaffold-tasker, following this space's planning conventions. Runs as the Planner persona.",
      argsSchema: {
        goal: z.string().describe("What should be achieved, in your own words."),
        space: completable(z.string().optional().describe("Space key to plan in (e.g. WEB). Omit to let the agent pick."), completeSpace),
        list: z.string().optional().describe("List to put the tasks in (optional)."),
      },
    },
    async ({ goal, space, list }) => {
      try {
        const playbook = await svc.getPlaybook("plan", space || null);
        const sp = space ? await svc.getSpace(space) : null;
        await ensurePersona("planner", "Planner", "Breaks goals into tasks");
        const where = sp ? `space ${sp.key} (${sp.name})${list ? `, list "${list}"` : ""}` : "the most fitting existing space (ask the user before creating a new space)";
        return userMessage(`Plan the following goal in scaffold-tasker, acting as the Planner.

## Goal
${goal}

## Where
${where}

## How (tasker mechanics)
1. Pass \`actor: "planner"\` on EVERY scaffold-tasker tool call so the plan is attributed to the Planner.
2. Orient first: read ${sp ? `space://${sp.key}` : "get_overview"} for lists, statuses and open work, and search with query_tasks (text) for tasks that already cover this goal.
3. Create the plan with create_tasks (nested \`subtasks\` for breakdowns). Then add ordering with set_dependency using the refs it returned, so ready work is accurate.
4. Finish with a short summary for the user: the refs created, how they depend on each other, and which tasks are ready to start now.

## Process (this team's conventions; follow them)
${playbook.body}`);
      } catch (err) {
        return promptError(err);
      }
    },
  );

  server.registerPrompt(
    "review_task",
    {
      title: "Review a task",
      description: "Review finished work on a task against its acceptance criteria and this space's review conventions, then record the outcome. Runs as the Reviewer persona.",
      argsSchema: {
        task: completable(z.string().describe("Task ref to review, e.g. WEB-12."), completeTask),
      },
    },
    async ({ task }) => {
      try {
        const t = await svc.getTask({ task, comment_limit: 0, activity_limit: 0 });
        const playbook = await svc.getPlaybook("review", t.space);
        await ensurePersona("reviewer", "Reviewer", "Reviews finished work");
        return userMessage(`Review ${t.ref} "${t.title}" in scaffold-tasker, acting as the Reviewer.

## How (tasker mechanics)
1. Pass \`actor: "reviewer"\` on EVERY scaffold-tasker tool call so the review is attributed to the Reviewer.
2. Read the full task with get_task (or task://${t.ref}): description and its acceptance criteria, metadata (files, branch, PR), subtasks, dependencies and comments.
3. Inspect the actual work (files, diff, tests) as far as you can from this environment.
4. Record the outcome in ONE update_task call: the new \`status\`, a \`comment\` explaining the verdict, and a \`comment_kind\` ("result" when accepted, "question" when changes or a human decision are needed).
5. Tell the user the verdict in one or two sentences.

## Process (this team's conventions; follow them)
${playbook.body}`);
      } catch (err) {
        return promptError(err);
      }
    },
  );

  return server;
}
