import { ApiError } from "./api";

/** The error a move to review gets when the space requires evidence the task doesn't have (TASKER-38). */
export const isEvidenceGate = (e: unknown): e is ApiError =>
  e instanceof ApiError && e.code === "BLOCKED" && (e.details as { gate?: string } | undefined)?.gate === "evidence_required_for_review";

/**
 * Runs a task update; when the evidence gate blocks it, shows the person the server's message and
 * asks whether to move the task anyway, then retries with `override_evidence` (logged in activity).
 * Returns null when they decline. Any other error is thrown as it was.
 */
export async function withEvidenceOverride<T>(run: (override: boolean) => Promise<T>): Promise<T | null> {
  try {
    return await run(false);
  } catch (e) {
    if (!isEvidenceGate(e)) throw e;
    if (!confirm(`${e.message}\n\nMove it anyway? The override is recorded in the activity log.`)) return null;
    return run(true);
  }
}
