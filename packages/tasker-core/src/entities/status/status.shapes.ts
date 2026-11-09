import { z } from "zod";
import { describedText, spaceRef } from "../../shared/zod-primitives.js";
import { STATUS_CATEGORIES } from "./status-category.js";

/** One status of a custom workflow, as given to create_space. */
export const statusInput = z.object({
  name: z.string().min(1).max(40),
  category: z.enum(STATUS_CATEGORIES),
  color: z.string().optional(),
  description: z.string().max(2000).optional().describe("What this status means in the workflow, for humans and agents."),
});

// Status editing (TASKER-5). Exposed over HTTP for the web UI only; not MCP tools until there are roles (TASKER-11).

const statusRef = z.string().min(1).describe('Status name (case-insensitive) or id ("sts_..."). Categories are not accepted here.');
const statusColor = z
  .string()
  .regex(/^#[0-9a-fA-F]{6}$/)
  .nullable()
  .optional()
  .describe('Hex colour like "#3b82f6"; null falls back to the category colour.');

export const createStatusShape = {
  space: spaceRef,
  name: z.string().min(1).max(40).describe("Unique (case-insensitive) within the space."),
  category: z.enum(STATUS_CATEGORIES).describe("The fixed category agents use to reason about this status."),
  color: statusColor,
  description: describedText,
  position: z.number().int().min(0).optional().describe("0-based place in the workflow. Defaults to the end."),
};

export const updateStatusShape = {
  space: spaceRef,
  status: statusRef,
  name: z.string().min(1).max(40).optional().describe("New name, unique (case-insensitive) within the space."),
  category: z.enum(STATUS_CATEGORIES).optional().describe("New category. Tasks in this status follow it (done/cancelled set completed_at)."),
  color: statusColor,
  description: describedText,
  position: z.number().int().min(0).optional().describe("0-based place in the workflow."),
};

export const reorderStatusesShape = {
  space: spaceRef,
  order: z.array(statusRef).min(1).describe("Every status of the space exactly once, in the new order (names or ids)."),
};

export const deleteStatusShape = {
  space: spaceRef,
  status: statusRef,
  move_to: statusRef.optional().describe("Required when tasks use the status: the status (name or id) to move them to."),
};

export type CreateStatusInput = z.infer<z.ZodObject<typeof createStatusShape>>;
export type UpdateStatusInput = z.infer<z.ZodObject<typeof updateStatusShape>>;
export type ReorderStatusesInput = z.infer<z.ZodObject<typeof reorderStatusesShape>>;
export type DeleteStatusInput = z.infer<z.ZodObject<typeof deleteStatusShape>>;
