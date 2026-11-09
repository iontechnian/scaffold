import type { Context } from "hono";
import { z } from "zod";

/** Validate a JSON body (merged with path params in `extra`) against a shared zod shape from tasker-core. */
export const body = async <S extends z.ZodRawShape>(c: Context, shape: S, extra: Record<string, unknown> = {}) =>
  z.object(shape).parse({ ...(await c.req.json().catch(() => ({}))), ...extra });
