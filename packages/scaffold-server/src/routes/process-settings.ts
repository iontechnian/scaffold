import { getProcessSettingsShape, setProcessSettingShape } from "@scaffold/tasker-core";
import type { App } from "../env.js";
import { body } from "./body.js";
import { query } from "./query.js";

// Process settings (TASKER-38): per space for Space settings, and instance-wide (`/api/process`,
// `scaffold settings`, PLAT-20). Changing one is admin-only and for humans (the service refuses
// members and agents).
export function registerProcessSettingRoutes(app: App) {
  app.get("/api/process", async (c) => c.json(await c.get("svc").services.processSettings.getProcessSettings(query(c, getProcessSettingsShape))));
  app.put("/api/process", async (c) => c.json(await c.get("svc").services.processSettings.setProcessSetting(await body(c, setProcessSettingShape))));
  app.get("/api/spaces/:space/process", async (c) => c.json(await c.get("svc").services.processSettings.getProcessSettings({ space: c.req.param("space") })));
  app.put("/api/spaces/:space/process", async (c) =>
    c.json(await c.get("svc").services.processSettings.setProcessSetting(await body(c, setProcessSettingShape, { space: c.req.param("space") }))),
  );
}
