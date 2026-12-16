import { endRunShape, listRunsShape, openRunShape, recordRunDecisionShape, startRunStageShape, updateRunShape, updateRunStageShape } from "@scaffold/runner-core";
import { z } from "zod";
import type { App } from "../env.js";
import { body } from "./body.js";

const listRunsQuery = z.object(listRunsShape);

/**
 * Runs, their stages and decisions (RUN-4, docs/suite/runner.md §5 and §7, decisions.md D78). The
 * runner opens a run, records stages, usage and decisions and changes its status with its own agent
 * token (the service refuses any other actor); anyone signed in reads a run, a task's runs and a
 * runner's open runs. An admin ends a run whose runner can't (`POST /api/runs/:run/end`, RUN-16, D80). `:runner` is a runner's name or id, `:run` a run id, `:stage` a stage id.
 */
export function registerRunRoutes(app: App) {
  app.get("/api/runners/:runner/runs", async (c) => c.json(await c.get("svc").services.runs.listOpen(c.req.param("runner"))));
  app.post("/api/runners/:runner/runs", async (c) => c.json(await c.get("svc").services.runs.open(c.req.param("runner"), await body(c, openRunShape))));
  app.get("/api/runs", async (c) => c.json(await c.get("svc").services.runs.listForTask(listRunsQuery.parse({ task: c.req.query("task") }))));
  app.get("/api/runs/:run", async (c) => c.json(await c.get("svc").services.runs.get(c.req.param("run"))));
  app.patch("/api/runs/:run", async (c) => c.json(await c.get("svc").services.runs.update(c.req.param("run"), await body(c, updateRunShape))));
  app.post("/api/runs/:run/end", async (c) => c.json(await c.get("svc").services.runs.end(c.req.param("run"), await body(c, endRunShape))));
  app.post("/api/runs/:run/stages", async (c) => c.json(await c.get("svc").services.runStages.start(c.req.param("run"), await body(c, startRunStageShape))));
  app.patch("/api/runs/:run/stages/:stage", async (c) =>
    c.json(await c.get("svc").services.runStages.update(c.req.param("run"), c.req.param("stage"), await body(c, updateRunStageShape))),
  );
  app.post("/api/runs/:run/decisions", async (c) => c.json(await c.get("svc").services.runDecisions.record(c.req.param("run"), await body(c, recordRunDecisionShape))));
}
