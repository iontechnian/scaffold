/** A doc id: `doc_` and lowercase base32. Slugs never contain "_", so the two can't be confused. */
export const DOC_ID = /^doc_[0-9a-z]+$/;

/** The readable link of a doc (`doc://arch/system-overview`): what people and agents type. */
export const docUri = (collectionKey: string, slug: string) => `doc://${collectionKey}/${slug}`;

/**
 * The stable link of a doc (`doc://arch/doc_...`): what is stored, in activity subjects and later
 * attachments. It survives a slug change, and sits under its collection's prefix (`doc://arch/`)
 * so a prefix filter covers a collection and its docs (decisions.md D34). Docs never move between
 * collections, and collection keys never change, so the prefix is as stable as the id.
 */
export const docStableUri = (collectionKey: string, id: string) => `doc://${collectionKey}/${id}`;
