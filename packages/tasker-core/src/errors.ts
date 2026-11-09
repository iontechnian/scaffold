export type TaskerErrorCode = "NOT_FOUND" | "VALIDATION" | "CONFLICT" | "BLOCKED" | "AMBIGUOUS";

/**
 * Errors carry a machine-readable code plus a `hint` telling the caller (often an agent)
 * exactly how to recover, e.g. which values are valid or which tool to call next.
 */
export class TaskerError extends Error {
  constructor(
    public readonly code: TaskerErrorCode,
    message: string,
    public readonly hint?: string,
    public readonly details?: unknown,
  ) {
    super(message);
    this.name = "TaskerError";
  }

  toJSON() {
    return { error: this.code, message: this.message, hint: this.hint, details: this.details };
  }
}

export const notFound = (what: string, hint?: string) => new TaskerError("NOT_FOUND", `${what} not found.`, hint);
export const invalid = (message: string, hint?: string, details?: unknown) =>
  new TaskerError("VALIDATION", message, hint, details);
