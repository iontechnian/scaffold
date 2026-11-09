import type { TaskerService } from "@scaffold/tasker-core";
import type { Hono } from "hono";

/** Per-request variables: `svc` is the caller's service, set by the auth middleware. Routes must use it. */
export type Env = { Variables: { svc: TaskerService } };
export type App = Hono<Env>;
