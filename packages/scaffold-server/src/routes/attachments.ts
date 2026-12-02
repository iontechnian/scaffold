import { attachShape, detachShape, listAttachmentsShape, reorderAttachmentsShape } from "@scaffold/docs-core";
import { z } from "zod";
import type { App } from "../env.js";
import { body } from "./body.js";

/**
 * Attachments (docs/suite/docs.md §7): a subject's list, attach, detach and reorder. The subject is
 * a task ref or link (`?subject=TASKER-12`), the target a doc or asset link.
 */
export function registerAttachmentRoutes(app: App) {
  app.get("/api/attachments", async (c) => c.json(await c.get("svc").services.attachments.listAttachments(z.object(listAttachmentsShape).parse(c.req.query()))));
  app.post("/api/attachments", async (c) => c.json(await c.get("svc").services.attachments.attach(await body(c, attachShape)), 201));
  app.delete("/api/attachments", async (c) => c.json(await c.get("svc").services.attachments.detach(z.object(detachShape).parse(c.req.query()))));
  app.put("/api/attachments/order", async (c) => c.json(await c.get("svc").services.attachments.reorderAttachments(await body(c, reorderAttachmentsShape))));
}
