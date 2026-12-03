import { z } from "zod";
import { PLAYBOOK_NAMES } from "./builtin-playbooks.js";

const name = z.enum(PLAYBOOK_NAMES as [string, ...string[]]).describe(`The playbook: ${PLAYBOOK_NAMES.join(", ")} ("plan" feeds the plan_goal prompt, "review" the review_task prompt and get_task's process).`);

export const getPlaybookShape = {
  name,
  space: z.string().optional().describe("Space key or id; omit for the instance-wide text (the instance override, else the built-in default)."),
};

export const setPlaybookShape = {
  name,
  space: z.string().optional().describe("Space key or id to override the playbook for that space only; omit to set it instance-wide (every space without its own override)."),
  body: z.string().max(20_000).describe("The new process text in markdown (max 20000 characters). Agents read it in prompts and get_task, so keep it short and concrete."),
};

export const resetPlaybookShape = {
  name,
  space: z.string().optional().describe("Space key or id whose override to remove, so the instance-wide text (or the built-in default) applies again; omit to remove the instance-wide override."),
};

export const playbookHistoryShape = {
  name,
  space: z.string().optional().describe("Space key or id; omit for the history of the instance-wide override."),
  limit: z.coerce.number().int().min(1).max(100).optional().describe("Most recent versions to return (default 20, at most 100)."),
};

export type GetPlaybookInput = z.infer<z.ZodObject<typeof getPlaybookShape>>;
export type SetPlaybookInput = z.infer<z.ZodObject<typeof setPlaybookShape>>;
export type ResetPlaybookInput = z.infer<z.ZodObject<typeof resetPlaybookShape>>;
export type PlaybookHistoryInput = z.infer<z.ZodObject<typeof playbookHistoryShape>>;
