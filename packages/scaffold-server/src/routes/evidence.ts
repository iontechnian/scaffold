import { addEvidenceShape, updateEvidenceShape, withdrawEvidenceShape } from "@scaffold/tasker-core";
import type { App } from "../env.js";
import { body } from "./body.js";

// Evidence (TASKER-37): the same operations as add_evidence, update_evidence and withdraw_evidence,
// plus every record on a task in full (get_task shows superseded and withdrawn ones as one line).
export function registerEvidenceRoutes(app: App) {
  app.get("/api/tasks/:ref/evidence", async (c) => c.json(await c.get("svc").services.evidence.listEvidence({ task: c.req.param("ref") })));
  app.post("/api/tasks/:ref/evidence", async (c) =>
    c.json(await c.get("svc").services.evidence.addEvidence(await body(c, addEvidenceShape, { task: c.req.param("ref") })), 201),
  );
  app.patch("/api/evidence/:id", async (c) =>
    c.json(await c.get("svc").services.evidence.updateEvidence(await body(c, updateEvidenceShape, { evidence: c.req.param("id") }))),
  );
  app.post("/api/evidence/:id/withdraw", async (c) =>
    c.json(await c.get("svc").services.evidence.withdrawEvidence(await body(c, withdrawEvidenceShape, { evidence: c.req.param("id") }))),
  );
}
