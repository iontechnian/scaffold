export type ScaffoldErrorCode = "NOT_FOUND" | "VALIDATION" | "CONFLICT" | "BLOCKED" | "AMBIGUOUS" | "FORBIDDEN" | "RATE_LIMITED";

/**
 * Errors carry a machine-readable code plus a `hint` telling the caller (often an agent)
 * exactly how to recover, e.g. which values are valid or which tool to call next.
 */
export class ScaffoldError extends Error {
  constructor(
    public readonly code: ScaffoldErrorCode,
    message: string,
    public readonly hint?: string,
    public readonly details?: unknown,
  ) {
    super(message);
    this.name = "ScaffoldError";
  }

  toJSON() {
    return { error: this.code, message: this.message, hint: this.hint, details: this.details };
  }
}

/**
 * The name Tasker's code and tests use. The same class, so `instanceof TaskerError` matches every
 * `ScaffoldError`; kept so the split into platform-core didn't churn every call site.
 */
export const TaskerError = ScaffoldError;
export type TaskerError = ScaffoldError;
export type TaskerErrorCode = ScaffoldErrorCode;

export const notFound = (what: string, hint?: string) => new ScaffoldError("NOT_FOUND", `${what} not found.`, hint);
export const invalid = (message: string, hint?: string, details?: unknown) =>
  new ScaffoldError("VALIDATION", message, hint, details);
