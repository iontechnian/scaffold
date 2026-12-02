import type { ZodError } from "zod";

/**
 * The 400 payload for input a shared shape rejected: a JSON body, path parameters or a query string
 * (`GET /api/activity`), so the message names the fields rather than assuming a body.
 */
export function validationError(err: ZodError) {
  const fields = err.issues.map((i) => `${i.path.length ? i.path.join(".") : "(input)"}: ${i.message}`);
  return { error: "VALIDATION" as const, message: `Invalid request. ${fields.join("; ")}`, details: err.issues };
}
