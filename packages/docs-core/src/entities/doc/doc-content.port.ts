import type { Db as PlatformDb } from "@scaffold/platform-core";
import type { Db } from "../../shared/db.js";
import { CollectionRepository } from "../collection/collection.repository.js";
import { docStableUri, docUri } from "./doc-uri.js";
import { DocRepository } from "./doc.repository.js";

/**
 * Docs' side of Diagram's `DiagramDocsPort` (diagram-core's `services/diagram-docs.port.ts`;
 * decisions.md D52): how a module whose doc kind Docs stores reads such a doc and replaces its
 * content under a version guard, inside its own transaction, without importing docs-core's
 * services. The port's interface is declared by the module that needs it; this class matches it
 * structurally, and the server's composition (`scaffold-server/src/modules.ts`) passes an instance
 * through that module's needs. Stateless, so one instance serves every scope.
 *
 * The caller checks the content (the kind is its own) and logs the activity entry: Diagram's says
 * what the ops changed by label, which Docs can't.
 */
export class DocsContentPort {
  private readonly docs = new DocRepository(new CollectionRepository());

  /** A doc by link, `key/slug` or id, as `get_doc` takes it (NOT_FOUND or VALIDATION with a hint otherwise). */
  async read(db: PlatformDb<any>, ref: string) {
    const { doc, collection } = await this.docs.resolve(db as Db, ref);
    return {
      id: doc.id,
      uri: docUri(collection.key, doc.slug),
      stable_uri: docStableUri(collection.key, doc.id),
      title: doc.title,
      kind: doc.kind,
      content: doc.content,
      version: doc.version,
      updated_at: doc.updated_at,
    };
  }

  /** Replaces the content and bumps the version, only if the doc is still at `version`; false when it isn't. */
  async writeContent(db: PlatformDb<any>, write: { id: string; version: number; content: string; updated_by: string; updated_at: string }): Promise<boolean> {
    const updated = await (db as Db)
      .updateTable("docs")
      .set({ content: write.content, version: write.version + 1, updated_by: write.updated_by, updated_at: write.updated_at })
      .where("id", "=", write.id)
      .where("version", "=", write.version)
      .executeTakeFirst();
    return Number(updated.numUpdatedRows) === 1;
  }
}
