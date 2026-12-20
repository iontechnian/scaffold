import type { Context } from "hono";
import { ScaffoldError } from "@scaffold/platform-core";
import { z } from "zod";

/** Validate a JSON body (merged with path params in `extra`) against a shared zod shape from tasker-core. */
export const body = async <S extends z.ZodRawShape>(c: Context, shape: S, extra: Record<string, unknown> = {}) =>
  z.object(shape).parse({ ...(await c.req.json().catch(() => ({}))), ...extra });

/**
 * A whole JSON object body, validated strictly: VALIDATION when the body is missing, isn't JSON or
 * isn't an object, and unknown keys refused. For declarative writes (`PUT /api/sandboxes/:sandbox`,
 * decisions.md D90), where a field left out means "back to its default", so an unreadable body or a
 * misspelled key must fail rather than reset what it names.
 */
export const strictBody = async <S extends z.ZodRawShape>(c: Context, shape: S) => {
  const hint = `Send the whole definition as a JSON object with Content-Type: application/json. Fields: ${Object.keys(shape).join(", ")}.`;
  let json: unknown;
  try {
    json = JSON.parse(await c.req.text());
  } catch {
    throw new ScaffoldError("VALIDATION", "The request body is missing or isn't JSON.", hint);
  }
  if (typeof json !== "object" || json === null || Array.isArray(json)) throw new ScaffoldError("VALIDATION", "The request body isn't a JSON object.", hint);
  return z.object(shape).strict().parse(json);
};
