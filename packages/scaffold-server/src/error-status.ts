import type { ScaffoldErrorCode } from "@scaffold/platform-core";

/** The HTTP status each `ScaffoldError` code maps to; FORBIDDEN is a member calling an admin-only operation (decisions.md D48). */
export const ERROR_STATUS: Record<ScaffoldErrorCode, 400 | 403 | 404 | 409> = { NOT_FOUND: 404, VALIDATION: 400, AMBIGUOUS: 400, CONFLICT: 409, BLOCKED: 409, FORBIDDEN: 403 };
