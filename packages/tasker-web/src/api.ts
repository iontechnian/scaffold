import type {
  ActivityDTO,
  CommentDTO,
  CreateTasksInput,
  ListDTO,
  QueryTasksInput,
  SpaceDTO,
  TaskDetail,
  TaskSummary,
  TaskerService,
  UpdateTaskInput,
  CommentKind,
  CreateViewInput,
  UpdateViewInput,
  ViewDTO,
  ChecklistItemDTO,
  EditChecklistInput,
  UpdateSpaceInput,
  CreateStatusInput,
  UpdateStatusInput,
} from "@scaffold/tasker-core";

export type {
  ActivityDTO,
  CommentDTO,
  SpaceDTO,
  TaskDetail,
  TaskSummary,
  ListDTO,
  CommentKind,
};
export type { StatusCategory, Priority, StatusDTO, TaskLink } from "@scaffold/tasker-core";
export type { QueryTasksInput, ViewDTO, ViewFilters } from "@scaffold/tasker-core";
export type { FieldDTO, FieldValue } from "@scaffold/tasker-core";
export type Overview = Awaited<ReturnType<TaskerService["getOverview"]>>;
// Checklists (TASKER-13)
export type { ChecklistItemDTO };
export type EditChecklistOps = Omit<EditChecklistInput, "task">;

export class ApiError extends Error {
  constructor(
    message: string,
    public hint?: string,
    /** Structured error details from the server, e.g. { tasks_using_status } when deleting a status. */
    public details?: unknown,
  ) {
    super(message);
  }
}

/** Thrown on HTTP 401: the server runs in token mode and we have no valid token. */
export class AuthRequired extends ApiError {}

// Access token for servers running with TASKER_AUTH=token (e.g. the Docker image).
// Wrapped in try/catch: storage can be unavailable (private mode, blocked site data).
const TOKEN_KEY = "scaffold-tasker.token";
export const session = {
  get(): string | null {
    try {
      return localStorage.getItem(TOKEN_KEY);
    } catch {
      return null;
    }
  },
  set(token: string | null) {
    try {
      if (token) localStorage.setItem(TOKEN_KEY, token);
      else localStorage.removeItem(TOKEN_KEY);
    } catch {
      /* ignore */
    }
  },
};

async function req<T>(method: string, path: string, body?: unknown, token = session.get()): Promise<T> {
  const headers: Record<string, string> = {};
  if (body !== undefined) headers["content-type"] = "application/json";
  if (token) headers.authorization = `Bearer ${token}`;
  const res = await fetch(path, { method, headers, body: body !== undefined ? JSON.stringify(body) : undefined });
  const data = await res.json().catch(() => null);
  if (res.status === 401) throw new AuthRequired(data?.message ?? "Sign in required.", data?.hint);
  if (!res.ok) throw new ApiError(data?.message ?? res.statusText, data?.hint, data?.details);
  return data as T;
}

const enc = encodeURIComponent;

export const api = {
  overview: () => req<Overview>("GET", "/api/overview"),
  /** Validates a token without storing it. */
  signIn: (token: string) => req<Overview>("GET", "/api/overview", undefined, token),
  queryTasks: (q: QueryTasksInput) => req<{ tasks: TaskSummary[]; total: number; has_more: boolean }>("POST", "/api/tasks/query", q),
  task: (ref: string) => req<TaskDetail>("GET", `/api/tasks/${enc(ref)}`),
  createTasks: (input: CreateTasksInput) => req<{ created: TaskSummary[] }>("POST", "/api/tasks", input),
  updateTask: (ref: string, patch: Omit<UpdateTaskInput, "task">) => req<TaskDetail>("PATCH", `/api/tasks/${enc(ref)}`, patch),
  addComment: (ref: string, body: string, kind: CommentKind) => req<CommentDTO>("POST", `/api/tasks/${enc(ref)}/comments`, { body, kind }),
  setDependency: (ref: string, depends_on: string, remove = false) =>
    req<TaskDetail>("POST", `/api/tasks/${enc(ref)}/dependencies`, { depends_on, remove }),
  activity: (params: { since?: string; task?: string; space?: string; limit?: number }) => {
    const qs = new URLSearchParams();
    for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== "") qs.set(k, String(v));
    return req<{ entries: ActivityDTO[]; cursor: string | null }>("GET", `/api/activity?${qs}`);
  },
  createSpace: (input: { name: string; key?: string; description?: string }) => req<SpaceDTO>("POST", "/api/spaces", input),
  createList: (input: { space: string; name: string; description?: string }) => req<ListDTO>("POST", "/api/lists", input),
  // Saved views (TASKER-6)
  views: () => req<ViewDTO[]>("GET", "/api/views"),
  createView: (input: CreateViewInput) => req<ViewDTO>("POST", "/api/views", input),
  updateView: (id: string, patch: Omit<UpdateViewInput, "view">) => req<ViewDTO>("PATCH", `/api/views/${enc(id)}`, patch),
  deleteView: (id: string) => req<{ deleted: ViewDTO }>("DELETE", `/api/views/${enc(id)}`),
  // Checklists (TASKER-13)
  editChecklist: (ref: string, ops: EditChecklistOps) =>
    req<{ task: string; done: number; total: number; checklist: ChecklistItemDTO[] }>("POST", `/api/tasks/${enc(ref)}/checklist`, ops),

  // Space settings (TASKER-5)
  spaces: (includeArchived = false) => req<SpaceDTO[]>("GET", `/api/spaces${includeArchived ? "?include_archived=true" : ""}`),
  space: (space: string) => req<SpaceDTO>("GET", `/api/spaces/${enc(space)}`),
  updateSpace: (space: string, patch: Omit<UpdateSpaceInput, "space">) => req<SpaceDTO>("PATCH", `/api/spaces/${enc(space)}`, patch),
  createStatus: (space: string, input: Omit<CreateStatusInput, "space">) => req<SpaceDTO>("POST", `/api/spaces/${enc(space)}/statuses`, input),
  updateStatus: (space: string, status: string, patch: Omit<UpdateStatusInput, "space" | "status">) =>
    req<SpaceDTO>("PATCH", `/api/spaces/${enc(space)}/statuses/${enc(status)}`, patch),
  reorderStatuses: (space: string, order: string[]) => req<SpaceDTO>("PUT", `/api/spaces/${enc(space)}/statuses/order`, { order }),
  deleteStatus: (space: string, status: string, move_to?: string) =>
    req<SpaceDTO>("DELETE", `/api/spaces/${enc(space)}/statuses/${enc(status)}`, move_to ? { move_to } : {}),
};
