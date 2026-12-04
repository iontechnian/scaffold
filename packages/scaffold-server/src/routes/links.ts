import { describeLinksShape } from "@scaffold/platform-core";
import { z } from "zod";
import type { App } from "../env.js";

const describeLinks = z.object(describeLinksShape);

/**
 * Links between tools (platform.md §5), described by the link registry: whether each object exists,
 * its kind and title, and both forms. `GET /api/links?uri=...&uri=...`, keyed by the URI as given;
 * the web app titles a diagram's links with it. A malformed link or an unknown scheme is a 400.
 */
export function registerLinkRoutes(app: App) {
  app.get("/api/links", async (c) => {
    const { uris } = describeLinks.parse({ uris: c.req.queries("uri") ?? [] });
    const described = await c.get("svc").services.links.describe(uris);
    return c.json(Object.fromEntries(described));
  });
}
