import { chunk, type Db as PlatformDb } from "@scaffold/platform-core";
import type { Db } from "../../shared/db.js";
import { assetContentUrl, assetUri } from "../asset/asset-uri.js";
import type { AssetsTable } from "../asset/asset.table.js";
import { docUri } from "../doc/doc-uri.js";
import { storedTarget } from "./attachment-target.js";
import type { AttachmentView } from "./attachment.dto.js";
import type { AttachmentsTable } from "./attachment.table.js";

interface DocInfo {
  id: string;
  slug: string;
  kind: string;
  title: string;
  asset_id: string | null;
  key: string;
}

/**
 * Attachment rows as they are shown: each target's readable link, kind, title and, for files, media
 * type and content URL. Reads Docs' own tables (two or three queries per 500 targets), so it needs no
 * link registry and works from Tasker's enrichers too. Stateless; takes the caller's executor.
 */
export async function attachmentViews(db: PlatformDb<any>, rows: readonly AttachmentsTable[]): Promise<AttachmentView[]> {
  const d = db as Db;
  const targets = rows.map((r) => storedTarget(r.target));
  const docIds = [...new Set(targets.flatMap((t) => (t.type === "doc" ? [t.id] : [])))];
  const docs = new Map<string, DocInfo>();
  for (const part of chunk(docIds)) {
    const found = await d
      .selectFrom("docs")
      .innerJoin("collections", "collections.id", "docs.collection_id")
      .select(["docs.id", "docs.slug", "docs.kind", "docs.title", "docs.asset_id", "collections.key"])
      .where("docs.id", "in", part)
      .execute();
    for (const doc of found) docs.set(doc.id, doc);
  }
  const assetIds = [
    ...new Set([
      ...targets.flatMap((t) => (t.type === "asset" ? [t.id] : [])),
      ...[...docs.values()].flatMap((doc) => (doc.asset_id ? [doc.asset_id] : [])),
    ]),
  ];
  const assets = new Map<string, Pick<AssetsTable, "id" | "title" | "filename" | "media_type">>();
  for (const part of chunk(assetIds)) {
    for (const a of await d.selectFrom("assets").select(["id", "title", "filename", "media_type"]).where("id", "in", part).execute()) assets.set(a.id, a);
  }

  return rows.map((row, i) => {
    const base = { id: row.id, note: row.note, position: row.position, created_by: row.created_by, created_at: row.created_at };
    const t = targets[i]!;
    if (t.type === "doc" && docs.has(t.id)) {
      const doc = docs.get(t.id)!;
      const file = doc.asset_id ? assets.get(doc.asset_id) : undefined;
      return {
        ...base,
        uri: docUri(doc.key, doc.slug),
        kind: doc.kind,
        title: doc.title,
        media_type: file?.media_type ?? null,
        content_url: file ? assetContentUrl(file.id) : null,
      };
    }
    if (t.type === "asset" && assets.has(t.id)) {
      const asset = assets.get(t.id)!;
      return { ...base, uri: assetUri(asset.id), kind: "asset", title: asset.title ?? asset.filename, media_type: asset.media_type, content_url: assetContentUrl(asset.id) };
    }
    return { ...base, uri: row.target, kind: t.type === "unknown" ? "unknown" : t.type, title: null, media_type: null, content_url: null, missing: true };
  });
}
