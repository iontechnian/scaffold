import { createFolderShape, listFoldersShape, updateFolderShape } from "@scaffold/tasker-core";
import type { App } from "../env.js";
import { body } from "./body.js";
import { query } from "./query.js";

// Folders (TASKER-15). Lists move into and out of folders with PATCH /api/lists/:list (`folder`).
export function registerFolderRoutes(app: App) {
  // ?archived=true: the archived folders, for the sidebar's "Archived" view (TASKER-44).
  app.get("/api/spaces/:space/folders", async (c) => c.json(await c.get("svc").services.folders.listFolders(query(c, listFoldersShape, { space: c.req.param("space") }))));
  app.post("/api/spaces/:space/folders", async (c) => c.json(await c.get("svc").services.folders.createFolder(await body(c, createFolderShape, { space: c.req.param("space") })), 201));
  app.patch("/api/spaces/:space/folders/:folder", async (c) =>
    c.json(await c.get("svc").services.folders.updateFolder(await body(c, updateFolderShape, { space: c.req.param("space"), folder: c.req.param("folder") }))),
  );
}
