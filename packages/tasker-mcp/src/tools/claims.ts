import { actingAsShape, claimResponseShape, claimTaskShape, releaseTaskShape, taskResponseShape } from "@scaffold/tasker-core";
import { write, type McpContext } from "../context.js";

export function registerClaimTools({ server, run }: McpContext) {
  server.registerTool(
    "claim_task",
    {
      title: "Claim a task to work on",
      description:
        "Atomically take a task: leases it to you, assigns you, and moves it from backlog/todo into in_progress. With no `task`, picks the best ready task (assigned to you first, then unassigned, by priority and due date), optionally filtered by space/folder/list/tags. Returns the task in compact form with its description, or claimed: null if nothing is available; pass detail: \"full\" for the whole task with comments and recent activity.",
      inputSchema: { ...claimTaskShape, ...claimResponseShape, ...actingAsShape },
      annotations: write,
    },
    run((s, a) => s.services.claims.claimTask(a)),
  );

  server.registerTool(
    "release_task",
    {
      title: "Release a claimed task",
      description:
        "Give up your lease on a task, optionally moving it to another status and leaving a hand-off note. Use when you stop working on a task without finishing it, or to hand it to a human for review. Returns the task in compact form; pass detail: \"full\" for the whole task.",
      inputSchema: { ...releaseTaskShape, ...taskResponseShape, ...actingAsShape },
      annotations: write,
    },
    run((s, a) => s.services.claims.releaseTask(a)),
  );
}
