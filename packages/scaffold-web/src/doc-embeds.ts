/**
 * Docs embedded in markdown (`![caption](doc://arch/system-overview)`, diagram.md §6, DIAG-8): the
 * renderer leaves a placeholder holding a plain link, and `useDocEmbeds` reads each doc and, for a
 * diagram, draws its canvas in the placeholder. Other kinds keep the link.
 */

/** The placeholder's attribute holding the embedded link. */
export const EMBED_ATTR = "data-embed";

/** What `api.doc` is called with for an embedded link: the doc (slug or id), its collection, and the link's fragment. */
export interface EmbedTarget {
  doc: string;
  collection?: string;
  fragment: string | null;
}

/** An embeddable doc link (`doc://KEY/SLUG`, `doc://KEY/doc_...`, `doc://doc_...`, with an optional #fragment); null otherwise. */
export function embedTarget(uri: string): EmbedTarget | null {
  const m = /^doc:\/\/(?:(doc_[0-9a-z]+)|([a-z][a-z0-9-]{1,19})\/(doc_[0-9a-z]+|[a-z0-9]+(?:-[a-z0-9]+)*))(?:#(\S+))?$/i.exec(uri.trim());
  if (!m) return null;
  const fragment = m[4] ?? null;
  if (m[1]) return { doc: m[1], fragment };
  return { doc: m[3]!.startsWith("doc_") ? m[3]! : m[3]!.toLowerCase(), collection: m[2]!.toLowerCase(), fragment };
}
