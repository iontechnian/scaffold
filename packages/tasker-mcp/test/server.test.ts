import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { PREAMBLE, createMcpServer as composeMcpServer } from "@scaffold/platform-mcp";
import { Scaffold } from "@scaffold/platform-core";
import { TaskerService, taskerModule } from "@scaffold/tasker-core";
import { afterEach, describe, expect, it } from "vitest";
import { INSTRUCTIONS, TASKER_INSTRUCTIONS, createMcpServer, taskerMcp } from "../src/server.js";
import { testDatabaseUrl } from "../../tasker-core/test/db.js";

/**
 * The server instructions exactly as agents read them before PLAT-6 split them into platform-mcp's
 * preamble and Tasker's section (copied byte for byte from tasker-mcp/src/instructions.ts at
 * 0e44819). Frozen on purpose: the split may move paragraphs, never change their wording. The two
 * edits since: DOCS-11 renamed the server to `scaffold`, so the first sentence names Tasker instead,
 * and TASKER-37 rewrote workflow step 4 to add evidence before moving a task to review.
 * Later paragraphs (TASKER-38's evidence gate, ...) are listed in ADDED_AFTER_SPLIT below.
 */
const BEFORE_SPLIT = `Tasker is the shared task manager used by humans and AI agents. A human watches the same data in a web UI, so keep it accurate and informative.

Model: Space (key like "WEB") > List > Task > Subtasks. Tasks are referenced as KEY-NUMBER (e.g. "WEB-12").
Every status maps to a category: backlog | todo | in_progress | review | done | cancelled. Anywhere a status is accepted you may pass either the status name or its category.
Spaces and statuses may have a "description" saying what they are for (e.g. which statuses only humans move tasks out of). Read them in get_overview or space://KEY and respect them when choosing a space or a status.
Custom fields: a space can define typed fields (text, number, select, date); get_overview lists them per space. Set values with \`fields\` on create_tasks / update_task (null clears) and filter with query_tasks \`fields\` (a value, or an array for any-of). Define new ones with create_field.

Recommended workflow:
1. get_overview once to orient yourself (spaces, lists, statuses, your open tasks).
2. To pick up work: claim_task (no args = best ready task for you). Claiming leases the task to you, assigns you and moves it to in_progress so other agents skip it. Claim again to renew a long-running lease.
3. While working, log meaningful progress with add_comment (kind "progress"); record important choices with kind "decision"; if you need a human, use kind "question" and move the task to review. If the task has a checklist, tick items with edit_checklist as you finish them.
4. When finished: add evidence for what you changed with add_evidence (screenshots before/after, test runs, notes, links; upload screenshots with request_upload first), then update_task with status "review" if a human should check (or "done") and a comment (kind "result") that summarises what changed and points at the evidence. The result comment is the narrative; evidence is the proof. Store machine-readable outputs (branch, PR URL, files) in metadata; a PR that get_task lists under pull_requests needn't be stored again.
5. When planning, create_tasks with nested subtasks and depends_on so work can be parallelised; ready tasks are those with no open dependencies and no open subtasks.

Identity: every tool accepts an optional "actor". If you are a specialised agent (planner, reviewer, ...), pass your persona id on EVERY call so your comments, claims and changes are attributed to you; the human sees your display name. Personas must be registered once with register_agent (get_overview lists known agents, with each one's owner); a persona belongs to the connection that registered it (an agent token created for a human shares that human's personas; get_overview's you.works_for names them), so pick an id specific to you, and act only as your own personas or shared ones (the built-in planner and reviewer). Without "actor" you act as this connection's default identity.

Team conventions: when a team has customised its process, get_overview shows it as "process" (instance-wide, and per space) and get_task shows the task's review conventions as "process". Follow them; they override generic habits. The plan_goal and review_task prompts include them too.

Resources: every task is also readable as task://REF (same content as get_task) and every space as space://KEY, so clients can attach them as context.

Use get_activity with the returned cursor to catch up on what others changed since you last looked. Errors include a "hint" explaining how to fix the call.`;

/** The tools, resource templates and prompts the server lists, in client order (as before the split, plus later tools). */
const TOOLS = [
  "get_overview", "query_tasks", "get_task", "create_tasks", "update_task", "claim_task", "release_task", "add_comment",
  "set_dependency", "get_activity", "create_space", "create_list",
  // Added with folders (TASKER-15), next to the list tools.
  "update_list", "create_folder", "update_folder",
  "register_agent", "edit_checklist", "create_field", "update_field",
  // Added after the split (TASKER-37).
  "add_evidence", "update_evidence", "withdraw_evidence",
  // Added with playbook editing (TASKER-22).
  "get_playbook", "set_playbook", "reset_playbook",
];
const TEMPLATES = ["task://{ref}", "space://{key}"];
const PROMPTS = ["plan_goal", "review_task"];

/**
 * Paragraphs Tasker's section gained after the split, each with the paragraph it follows. The
 * split checks below compare the text without them, so they keep guarding the split itself.
 */
const ADDED_AFTER_SPLIT: { after: string; text: string }[] = [
  {
    after: "Model: ",
    text: "Folders: a space with many lists may group them into folders (Space > Folder > List); lists can also sit directly in the space. get_overview shows each space's folders under `folders` (its `lists` then holds only the lists outside a folder). query_tasks and claim_task take a `folder` filter; create_folder / update_folder manage folders, and update_list moves a list into a folder or out of it (`folder: null`).",
  },
  {
    // SCAFF-3.
    after: "Folders: ",
    text: "Milestones: a list can be a milestone, a goal with a description, a due date and progress. In get_overview such lists have `milestone: true`, `due_at` and `progress` ({ done, total } over the list's top-level tasks; cancelled tasks count in neither). Make one, or a plain list again, with update_list `milestone`, and set its date with `due_at` (null clears).",
  },
  {
    after: "Recommended workflow:",
    // TASKER-42/43; SCAFF-22 added the lease, claim_task's open checklist items and add_comment.
    text: `Response size: update_task, create_tasks, release_task and set_dependency return a compact result by default (ref, id, title, status, assignees, parent_ref, updated_at, version and the active lease; null fields such as a top-level task's parent_ref or a missing lease are omitted), and claim_task's compact result adds the description and, when the task has a checklist, its open items (read the comments with get_task); pass detail: "full" to get the whole task instead. add_comment returns the comment's id, task_ref, kind and created_at (detail: "full" adds the body and author). get_task includes comments and recent activity; when you only need the task's fields, trim them with comments: "none" (or "last:N") and activity: false.`,
  },
  {
    after: "Team conventions:",
    text: `Evidence gate: when evidence_required_for_review is true for a space (get_task's "process" shows the value that applies; in get_overview, the space's own value, else the instance-wide one at the top), moving a task to a review status (update_task, release_task) fails with BLOCKED until it has at least one current evidence record whose uploads have all finished, and so does creating a task in a review status. Add the evidence with add_evidence (and finish its uploads), then move it again; only a human can move it anyway (override_evidence).`,
  },
  {
    // SCAFF-4.
    after: "Evidence gate:",
    text: `New tasks in Backlog: when new_tasks_start_in_backlog is true for a space (read as for the evidence gate), tasks created there without a status (create_tasks, subtasks included) start in the space's first backlog status instead of its first todo status. Pass status to start a task elsewhere. It does nothing in a space without a backlog status, so get_task and that space's get_overview entry leave it out there (an instance-wide value still shows at the top of get_overview). claim_task picks up backlog tasks as before.`,
  },
  {
    // SCAFF-8.
    after: "New tasks in Backlog:",
    text: `Process settings in "process": a setting appears wherever someone set it, false included. get_overview lists the instance-wide values at the top and each space's own values on the space; a space without its own value takes the instance-wide one, and a setting set at neither level is off. get_task shows the values that apply to the task's space, so read it to know what applies to a task.`,
  },
];

const paragraphs = (text: string) => text.split("\n\n");
const withoutAdded = (text: string) => paragraphs(text).filter((p) => !ADDED_AFTER_SPLIT.some((a) => a.text === p)).join("\n\n");

describe("instructions split", () => {
  it("is today's text with the identity and activity/errors paragraphs moved into the preamble, word for word", () => {
    const before = paragraphs(BEFORE_SPLIT);
    const toPreamble = before.filter((p) => p.startsWith("Identity: ") || p.startsWith("Use get_activity "));
    expect(toPreamble).toHaveLength(2);
    const expected = [...toPreamble, ...before.filter((p) => !toPreamble.includes(p))].join("\n\n");
    expect(withoutAdded(INSTRUCTIONS)).toBe(expected);
    expect(PREAMBLE).toBe(toPreamble.join("\n\n"));
    expect(withoutAdded(TASKER_INSTRUCTIONS)).toBe(before.filter((p) => !toPreamble.includes(p)).join("\n\n"));
  });

  it("keeps every paragraph of today's text and adds none besides the listed additions", () => {
    expect([...paragraphs(withoutAdded(INSTRUCTIONS))].sort()).toEqual([...paragraphs(BEFORE_SPLIT)].sort());
    expect(withoutAdded(INSTRUCTIONS).length).toBe(BEFORE_SPLIT.length);
  });

  it("places each later addition in Tasker's section, right after its paragraph", () => {
    const tasker = paragraphs(TASKER_INSTRUCTIONS);
    for (const { after, text } of ADDED_AFTER_SPLIT) {
      const i = tasker.indexOf(text);
      expect(i).toBeGreaterThan(0);
      expect(tasker[i - 1]!.startsWith(after)).toBe(true);
    }
  });
});

describe("tasker-mcp composed by platform-mcp", () => {
  const closers: (() => Promise<void>)[] = [];
  afterEach(async () => {
    while (closers.length) await closers.pop()!();
  });

  async function connect(server: ReturnType<typeof createMcpServer>) {
    const [serverSide, clientSide] = InMemoryTransport.createLinkedPair();
    await (await server).connect(serverSide);
    const client = new Client({ name: "test", version: "0.0.0" });
    await client.connect(clientSide);
    closers.push(() => client.close());
    return client;
  }

  async function surface(client: Client) {
    return {
      server: client.getServerVersion(),
      instructions: client.getInstructions(),
      tools: (await client.listTools()).tools.map((t) => t.name),
      templates: (await client.listResourceTemplates()).resourceTemplates.map((r) => r.uriTemplate),
      prompts: (await client.listPrompts()).prompts.map((p) => p.name),
    };
  }

  it("createMcpServer(svc) serves the same tools, resources and prompts as before, under the name scaffold", async () => {
    const svc = await TaskerService.open({ databaseUrl: await testDatabaseUrl(), actor: { id: "tester", kind: "agent" } });
    closers.push(() => svc.close());
    expect(await surface(await connect(createMcpServer(svc)))).toEqual({
      server: { name: "scaffold", version: "0.3.0" },
      instructions: INSTRUCTIONS,
      tools: TOOLS,
      templates: TEMPLATES,
      prompts: PROMPTS,
    });
  });

  it("platform-mcp's createMcpServer composes taskerMcp on a Scaffold handle, and tools run as the persona", async () => {
    const scaffold = await Scaffold.open({ databaseUrl: await testDatabaseUrl(), modules: [taskerModule], actor: { id: "tester", kind: "agent" } });
    closers.push(() => scaffold.close());
    const client = await connect(composeMcpServer(scaffold, [taskerMcp]));
    const s = await surface(client);
    expect(s.server).toEqual({ name: "scaffold", version: "0.3.0" });
    expect(s.instructions).toBe(INSTRUCTIONS);
    expect(s.tools).toEqual(TOOLS);

    await client.callTool({ name: "register_agent", arguments: { id: "planner", display_name: "Planner" } });
    const created = await client.callTool({ name: "create_space", arguments: { actor: "planner", name: "Test", key: "TST" } });
    expect(created.isError).toBeFalsy();
    const log = await client.callTool({ name: "get_activity", arguments: { space: "TST", limit: 1 } });
    const entry = JSON.parse((log.content as { text: string }[])[0]!.text).entries[0];
    expect(entry).toMatchObject({ actor: "planner", via: "tester" });
    // `actor` picks the persona to act as, so the actor filter is `by_actor`; both work in one call.
    const actionsBy = async (args: Record<string, unknown>) =>
      JSON.parse((((await client.callTool({ name: "get_activity", arguments: args })).content) as { text: string }[])[0]!.text).entries.map((e: { actor: string }) => e.actor);
    expect(await actionsBy({ by_actor: "planner" })).toEqual(["planner"]);
    expect(await actionsBy({ by_actor: "tester", actor: "planner" })).toEqual(["tester"]);

    const missing = await client.callTool({ name: "get_task", arguments: { task: "NOPE-1" } });
    expect(missing.isError).toBe(true);
    expect(JSON.parse((missing.content as { text: string }[])[0]!.text)).toMatchObject({ error: "NOT_FOUND" });
  });
});
