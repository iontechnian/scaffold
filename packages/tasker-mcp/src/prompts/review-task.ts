import { completable } from "@modelcontextprotocol/sdk/server/completable.js";
import { z } from "zod";
import { BUILTIN_PERSONAS } from "@scaffold/tasker-core";
import type { McpContext } from "../context.js";
import { completeTask, ensurePersona, promptError, userMessage } from "./prompt-helpers.js";

/** Fixed mechanics plus the user's editable "review" playbook, resolved per call. */
export function registerReviewTaskPrompt({ server, svc }: McpContext) {
  server.registerPrompt(
    "review_task",
    {
      title: "Review a task",
      description: "Review finished work on a task against its acceptance criteria and this space's review conventions, then record the outcome. Runs as the Reviewer persona.",
      argsSchema: {
        task: completable(z.string().describe("Task ref to review, e.g. WEB-12."), completeTask(svc)),
      },
    },
    async ({ task }) => {
      try {
        const t = await svc.services.tasks.getTask({ task, comment_limit: 0, activity_limit: 0 });
        const playbook = await svc.services.playbooks.getPlaybook("review", t.space);
        await ensurePersona(svc, BUILTIN_PERSONAS.reviewer);
        return userMessage(`Review ${t.ref} "${t.title}" in Tasker, acting as the Reviewer.

## How (tasker mechanics)
1. Pass \`actor: "reviewer"\` on EVERY tool call so the review is attributed to the Reviewer.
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
}
