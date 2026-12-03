import { setProcessSettingShape } from "@scaffold/tasker-core";
import type { App } from "../env.js";
import { body } from "./body.js";

// Process settings per space (TASKER-38), for Space settings. Changing one is for humans only (the
// service refuses agents); the instance-wide value is set with scaffold-admin.
export function registerProcessSettingRoutes(app: App) {
  app.get("/api/spaces/:space/process", async (c) => c.json(await c.get("svc").services.processSettings.getProcessSettings({ space: c.req.param("space") })));
  app.put("/api/spaces/:space/process", async (c) =>
    c.json(await c.get("svc").services.processSettings.setProcessSetting(await body(c, setProcessSettingShape, { space: c.req.param("space") }))),
  );
}
