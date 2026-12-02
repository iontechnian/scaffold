import type { Hono } from "hono";
import type { ServerScaffold } from "./modules.js";

/** Per-request variables: `svc` is the caller's scope (every module's services), set by the auth middleware. Routes must use it. */
export type Env = { Variables: { svc: ServerScaffold } };
export type App = Hono<Env>;
