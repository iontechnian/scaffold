/**
 * Tasker's section of the server instructions, read after platform-mcp's preamble (identity and
 * personas, activity, errors). Kept as one document on purpose: it is a single piece of prose an
 * agent reads top to bottom, so it's edited as a whole. When an entity needs a sentence here, add
 * it in the paragraph where it belongs; what holds for every tool goes in the preamble instead.
 */
export const TASKER_INSTRUCTIONS = `Tasker is the shared task manager used by humans and AI agents. A human watches the same data in a web UI, so keep it accurate and informative.

Model: Space (key like "WEB") > List > Task > Subtasks. Tasks are referenced as KEY-NUMBER (e.g. "WEB-12").
Every status maps to a category: backlog | todo | in_progress | review | done | cancelled. Anywhere a status is accepted you may pass either the status name or its category.
Spaces and statuses may have a "description" saying what they are for (e.g. which statuses only humans move tasks out of). Read them in get_overview or space://KEY and respect them when choosing a space or a status.
Custom fields: a space can define typed fields (text, number, select, date); get_overview lists them per space. Set values with \`fields\` on create_tasks / update_task (null clears) and filter with query_tasks \`fields\` (a value, or an array for any-of). Define new ones with create_field.

Folders: a space with many lists may group them into folders (Space > Folder > List); lists can also sit directly in the space. get_overview shows each space's folders under \`folders\` (its \`lists\` then holds only the lists outside a folder). query_tasks and claim_task take a \`folder\` filter; create_folder / update_folder manage folders, and update_list moves a list into a folder or out of it (\`folder: null\`).

Milestones: a list can be a milestone, a goal with a description, a due date and progress. In get_overview such lists have \`milestone: true\`, \`due_at\` and \`progress\` ({ done, total } over the list's top-level tasks; cancelled tasks count in neither). Make one, or a plain list again, with update_list \`milestone\`, and set its date with \`due_at\` (null clears).

Recommended workflow:
1. get_overview once to orient yourself (spaces, lists, statuses, your open tasks).
2. To pick up work: claim_task (no args = best ready task for you). Claiming leases the task to you, assigns you and moves it to in_progress so other agents skip it. Claim again to renew a long-running lease.
3. While working, log meaningful progress with add_comment (kind "progress"); record important choices with kind "decision"; if you need a human, use kind "question" and move the task to review. If the task has a checklist, tick items with edit_checklist as you finish them.
4. When finished: add evidence for what you changed with add_evidence (screenshots before/after, test runs, notes, links; upload screenshots with request_upload first), then update_task with status "review" if a human should check (or "done") and a comment (kind "result") that summarises what changed and points at the evidence. The result comment is the narrative; evidence is the proof. Store machine-readable outputs (branch, PR URL, files) in metadata; a PR that get_task lists under pull_requests needn't be stored again.
5. When planning, create_tasks with nested subtasks and depends_on so work can be parallelised; ready tasks are those with no open dependencies and no open subtasks.

Response size: update_task, create_tasks, release_task and set_dependency return a compact result by default (ref, id, title, status, assignees, parent_ref, updated_at, version and the active lease; null fields such as a top-level task's parent_ref or a missing lease are omitted), and claim_task's compact result adds the description and, when the task has a checklist, its open items (read the comments with get_task); pass detail: "full" to get the whole task instead. add_comment returns the comment's id, task_ref, kind and created_at (detail: "full" adds the body and author). get_task includes comments and recent activity; when you only need the task's fields, trim them with comments: "none" (or "last:N") and activity: false.

Team conventions: when a team has customised its process, get_overview shows it as "process" (instance-wide, and per space) and get_task shows the task's review conventions as "process". Follow them; they override generic habits. The plan_goal and review_task prompts include them too.

Evidence gate: when evidence_required_for_review is true for a space (get_task's "process" shows the value that applies; in get_overview, the space's own value, else the instance-wide one at the top), moving a task to a review status (update_task, release_task) fails with BLOCKED until it has at least one current evidence record whose uploads have all finished, and so does creating a task in a review status. Add the evidence with add_evidence (and finish its uploads), then move it again; only a human can move it anyway (override_evidence).

New tasks in Backlog: when new_tasks_start_in_backlog is true for a space (read as for the evidence gate), tasks created there without a status (create_tasks, subtasks included) start in the space's first backlog status instead of its first todo status. Pass status to start a task elsewhere. It does nothing in a space without a backlog status, so get_task and that space's get_overview entry leave it out there (an instance-wide value still shows at the top of get_overview). claim_task picks up backlog tasks as before.

Process settings in "process": a setting appears wherever someone set it, false included. get_overview lists the instance-wide values at the top and each space's own values on the space; a space without its own value takes the instance-wide one, and a setting set at neither level is off. get_task shows the values that apply to the task's space, so read it to know what applies to a task.

Resources: every task is also readable as task://REF (same content as get_task) and every space as space://KEY, so clients can attach them as context.`;
