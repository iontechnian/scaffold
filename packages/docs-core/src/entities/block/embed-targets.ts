import type { Db } from "@scaffold/platform-core";
import { type DocTarget, parseDocLink } from "../doc/doc-link.js";
import { embeddedDocLinks } from "../markdown/embeds.js";
import type { BlockKindRegistry, ParsedBlock } from "./block-kind.js";
import { findBlocks } from "./blocks.js";

/** The doc an embed's link names, as written: by id, or by collection key and slug. */
export type EmbedTarget = { id: string; key: string | null } | { key: string; slug: string };

/** A doc an embed points at, as `embedTargets` reads it. */
export interface EmbeddedDoc {
  id: string;
  kind: string;
  slug: string;
  title: string;
  /** The collection's key. */
  key: string;
  owner_id: string | null;
}

/** What an embed's `doc://` link names (null for a link that doesn't parse or names a collection). Its `#fragment` is ignored. */
export function embedTarget(href: string): EmbedTarget | null {
  let target: DocTarget;
  try {
    target = parseDocLink(href.trim()).target;
  } catch {
    return null;
  }
  if (target.type === "collection") return null;
  if (target.type === "path") return { key: target.key, slug: target.slug };
  return { id: target.id, key: target.type === "path-id" ? target.key : null };
}

/** Whether an embed's link names this doc (in the collection with this key). */
export function embedNames(href: string, doc: { id: string; slug: string }, key: string): boolean {
  const t = embedTarget(href);
  if (!t) return false;
  if ("id" in t) return t.id === doc.id && (t.key === null || t.key === key);
  return t.key === key && t.slug === doc.slug;
}

/** Whether a markdown page's text still embeds this doc (`![...](doc://...)`, outside code). */
export function embedsDoc(content: string, doc: { id: string; slug: string }, key: string): boolean {
  return embeddedDocLinks(content).some((href) => embedNames(href, doc, key));
}

/**
 * The docs a page's embeds point at, by link as written, in one query: what a block kind matching
 * embeds (`match: { embedOf }`) needs to know whether an embed is one of its blocks. Links that name
 * no doc are left out.
 */
export async function embedTargets(db: Db<any>, hrefs: readonly string[]): Promise<Map<string, EmbeddedDoc>> {
  const parsed = hrefs.flatMap((href) => {
    const t = embedTarget(href);
    return t ? [{ href, t }] : [];
  });
  const out = new Map<string, EmbeddedDoc>();
  if (!parsed.length) return out;
  const ids = [...new Set(parsed.flatMap(({ t }) => ("id" in t ? [t.id] : [])))];
  const paths = parsed.flatMap(({ t }) => ("slug" in t ? [t] : []));
  const rows: EmbeddedDoc[] = await db
    .selectFrom("docs")
    .innerJoin("collections", "collections.id", "docs.collection_id")
    .select(["docs.id", "docs.kind", "docs.slug", "docs.title", "docs.owner_id", "collections.key"])
    .where((eb: any) =>
      eb.or([
        ...(ids.length ? [eb("docs.id", "in", ids)] : []),
        ...paths.map((p) => eb.and([eb("collections.key", "=", p.key), eb("docs.slug", "=", p.slug)])),
      ]),
    )
    .execute();
  for (const { href, t } of parsed) {
    const row = rows.find((r) => ("id" in t ? r.id === t.id && (t.key === null || t.key === r.key) : r.key === t.key && r.slug === t.slug));
    if (row) out.set(href, row);
  }
  return out;
}

/**
 * A page's blocks, with its embeds' targets looked up first (one query) when a block kind matches
 * embeds, so an embed is a block only when its target is a doc of that kind (a diagram).
 */
export async function findPageBlocks(content: string, registry: BlockKindRegistry, db: Db<any>): Promise<ParsedBlock[]> {
  if (registry.empty || !content) return [];
  if (!registry.matchesEmbeds) return findBlocks(content, registry);
  const hrefs = embeddedDocLinks(content);
  const targets = hrefs.length ? await embedTargets(db, hrefs) : new Map<string, EmbeddedDoc>();
  return findBlocks(content, registry, (href) => targets.get(href)?.kind);
}
