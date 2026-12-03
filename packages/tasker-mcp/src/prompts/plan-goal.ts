import { completable } from "@modelcontextprotocol/sdk/server/completable.js";
import { z } from "zod";
import { BUILTIN_PERSONAS } from "@scaffold/tasker-core";
import type { McpContext } from "../context.js";
import { completeSpace, ensurePersona, promptError, userMessage } from "./prompt-helpers.js";

/** Fixed mechanics plus the user's editable "plan" playbook, resolved per call. */
export function registerPlanGoalPrompt({ server, svc }: McpContext) {
  server.registerPrompt(
    "plan_goal",
    {
      title: "Plan a goal into tasks",
      description: "Break a goal into tasks, subtasks and dependencies in Tasker, following this space's planning conventions. Runs as the Planner persona.",
      argsSchema: {
        goal: z.string().describe("What should be achieved, in your own words."),
        space: completable(z.string().optional().describe("Space key to plan in (e.g. WEB). Omit to let the agent pick."), completeSpace(svc)),
        list: z.string().optional().describe("List to put the tasks in (optional)."),
      },
    },
    async ({ goal, space, list }) => {
      try {
        const playbook = await svc.services.playbooks.getPlaybook("plan", space || null);
        const sp = space ? await svc.services.spaces.getSpace(space) : null;
        await ensurePersona(svc, BUILTIN_PERSONAS.planner);
        const where = sp ? `space ${sp.key} (${sp.name})${list ? `, list "${list}"` : ""}` : "the most fitting existing space (ask the user before creating a new space)";
        return userMessage(`Plan the following goal in Tasker, acting as the Planner.

## Goal
${goal}

## Where
${where}

## How (tasker mechanics)
1. Pass \`actor: "planner"\` on EVERY tool call so the plan is attributed to the Planner.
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
}
