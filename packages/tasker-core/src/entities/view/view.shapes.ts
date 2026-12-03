import { z } from "zod";
import { queryTasksShape } from "../task/task.shapes.js";

/** The query_tasks filters a saved view can store. Picked from queryTasksShape so they never drift. */
export const viewFilters = z
  .object(queryTasksShape)
  .pick({ space: true, folder: true, list: true, assignee: true, tags: true, priority: true, status: true, text: true, ready_only: true, include_closed: true })
  .strict()
  .describe('Stored as given (names, not ids). "me" as assignee means whoever runs the view.');

const viewRef = z.string().min(1).describe('Saved view id ("view_..."), name, or "KEY/name" for a view in a space.');

export const listViewsShape = {
  space: z.string().optional().describe("Space key/name/id: return that space's views plus the instance-wide ones. Omit for every view."),
};

export const createViewShape = {
  name: z.string().min(1).max(80).describe('Name shown in the sidebar, e.g. "Needs review". Unique per space (or instance-wide), ignoring case.'),
  space: z.string().optional().describe("Space key/name/id the view belongs to. Omit for an instance-wide view."),
  filters: viewFilters,
};

export const updateViewShape = {
  view: viewRef,
  name: z.string().min(1).max(80).optional(),
  filters: viewFilters.optional().describe("Replaces all stored filters."),
  position: z.number().int().optional().describe("Sort order in the sidebar."),
};

export const deleteViewShape = {
  view: viewRef,
};

export const queryViewShape = {
  view: viewRef,
  limit: queryTasksShape.limit,
  offset: queryTasksShape.offset,
};

export type ViewFilters = z.infer<typeof viewFilters>;
export type ListViewsInput = z.infer<z.ZodObject<typeof listViewsShape>>;
export type CreateViewInput = z.infer<z.ZodObject<typeof createViewShape>>;
export type UpdateViewInput = z.infer<z.ZodObject<typeof updateViewShape>>;
export type DeleteViewInput = z.infer<z.ZodObject<typeof deleteViewShape>>;
export type QueryViewInput = z.infer<z.ZodObject<typeof queryViewShape>>;
