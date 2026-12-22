import { actingAsShape, getPlaybookShape, resetPlaybookShape, setPlaybookShape } from "@scaffold/tasker-core";
import { strictInput } from "@scaffold/platform-mcp";
import { read, write, type McpContext } from "../context.js";

/**
 * Playbooks (TASKER-22): the process text the plan_goal and review_task prompts include. Anyone may
 * read one; setting and resetting are admin-only (decisions.md D48), since the text reaches every
 * user's agents. A member gets FORBIDDEN with a hint.
 *
 * Without `space`, set_playbook and reset_playbook act on the instance-wide override, so a misspelt
 * `space` (`key: "WEB"`) must be refused, not dropped (SCAFF-35, as SCAFF-23 did for claim_task).
 */
const setPlaybookInput = { ...setPlaybookShape, ...actingAsShape };
const resetPlaybookInput = { ...resetPlaybookShape, ...actingAsShape };

export function registerPlaybookTools({ server, run }: McpContext) {
  server.registerTool(
    "get_playbook",
    {
      title: "Read a playbook",
      description:
        'Read a playbook as it applies to a space (or instance-wide): "plan" (planning conventions, used by plan_goal) or "review" (review conventions, used by review_task and shown in get_task\'s process). `source` says whether the text is the space\'s override, the instance-wide one or the built-in default.',
      inputSchema: { ...getPlaybookShape, ...actingAsShape },
      annotations: read,
    },
    run((s, a) => s.services.playbooks.getPlaybook(a.name, a.space)),
  );

  server.registerTool(
    "set_playbook",
    {
      title: "Change a playbook (admin)",
      description:
        "Replace a playbook's text for one space, or instance-wide when `space` is omitted. Every agent that plans or reviews in that scope reads it, so this is admin-only; the previous text is kept in the activity log. Read the current text with get_playbook first. An argument not listed here is refused (VALIDATION), never ignored.",
      inputSchema: strictInput(setPlaybookInput),
      annotations: { ...write, idempotentHint: true },
    },
    run((s, a) => s.services.playbooks.setPlaybook(a), { strict: setPlaybookInput }),
  );

  server.registerTool(
    "reset_playbook",
    {
      title: "Reset a playbook (admin)",
      description:
        "Remove a playbook's override for one space (the instance-wide text or the built-in default applies again), or the instance-wide override when `space` is omitted. Admin-only; fails with NOT_FOUND when that level has no override. An argument not listed here is refused (VALIDATION), never ignored.",
      inputSchema: strictInput(resetPlaybookInput),
      annotations: { ...write, destructiveHint: true },
    },
    run((s, a) => s.services.playbooks.resetPlaybook(a), { strict: resetPlaybookInput }),
  );
}
