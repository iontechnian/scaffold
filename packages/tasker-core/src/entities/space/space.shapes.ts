import { z } from "zod";
import { describedText, spaceRef } from "../../shared/zod-primitives.js";
import { statusInput } from "../status/status.shapes.js";

export const createSpaceShape = {
  name: z.string().min(1).max(80).describe("Human-readable space name, e.g. \"Website\"."),
  key: z
    .string()
    .regex(/^[A-Za-z][A-Za-z0-9]{1,9}$/)
    .optional()
    .describe('Short uppercase prefix for task refs (e.g. "WEB" -> WEB-1). Derived from the name if omitted.'),
  description: z.string().optional(),
  statuses: z
    .array(statusInput)
    .min(1)
    .optional()
    .describe("Custom workflow, in order. Defaults to Backlog, To Do, In Progress, In Review, Done, Cancelled."),
  lists: z
    .array(z.string().min(1))
    .optional()
    .describe('Lists to create inside the space. Defaults to a single "General" list.'),
};

// Space settings (TASKER-5). Exposed over HTTP for the web UI only; not MCP tools until there are roles (TASKER-11).
export const updateSpaceShape = {
  space: spaceRef,
  name: z.string().min(1).max(80).optional().describe("New display name. The key never changes, because task refs depend on it."),
  description: describedText,
  archived: z.boolean().optional().describe("true hides the space from listings and get_overview; false restores it."),
};

export type CreateSpaceInput = z.infer<z.ZodObject<typeof createSpaceShape>>;
export type UpdateSpaceInput = z.infer<z.ZodObject<typeof updateSpaceShape>>;
