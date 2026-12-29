import type { Context } from "hono";
import { z } from "zod";

/**
 * Validate query parameters (merged with path params in `extra`) against a shared zod shape from
 * tasker-core. "true" and "false" become booleans for the fields that take one, so `?archived=true`
 * matches a `z.boolean()` field and any other value is refused like a bad body; likewise a number
 * (`?expected_version=3`) for the fields that take one.
 */
export const query = <S extends z.ZodRawShape>(c: Context, shape: S, extra: Record<string, unknown> = {}) => {
  const params: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(c.req.query())) {
    const field = shape[k] as z.ZodTypeAny | undefined;
    const typed = v === "true" ? true : v === "false" ? false : /^-?\d+(\.\d+)?$/.test(v) ? Number(v) : undefined;
    params[k] = typed !== undefined && field?.safeParse(typed).success ? typed : v;
  }
  return z.object(shape).parse({ ...params, ...extra });
};
