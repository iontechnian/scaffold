/** A collection key as the server accepts it (docs-core's `COLLECTION_KEY`): 2 to 20 letters, digits or hyphens, starting with a letter; stored lowercase. */
export const COLLECTION_KEY = /^[a-z][a-z0-9-]{1,19}$/;

/** The rule in words, for the dialog. */
export const COLLECTION_KEY_RULE = "2 to 20 letters, digits or hyphens, starting with a letter";

/** A key made from a collection's name ("Architecture notes" -> "architecture-notes"), or null when none fits the rule (e.g. a one-letter or non-Latin name). */
export function keyFromName(name: string): string | null {
  const key = name
    .normalize("NFKD")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^[^a-z]+/, "")
    .slice(0, 20)
    .replace(/-+$/, "");
  return COLLECTION_KEY.test(key) ? key : null;
}

/** The key the dialog will use: the typed one (any case) if given, else one made from the name; with an error saying what to fix when there is none. */
export function collectionKey(typed: string | undefined, name: string | undefined): { key: string } | { error: string } {
  const given = typed?.trim().toLowerCase();
  if (given) return COLLECTION_KEY.test(given) ? { key: given } : { error: `"${typed!.trim()}" can't be a key: use ${COLLECTION_KEY_RULE}.` };
  const derived = keyFromName(name ?? "");
  return derived ? { key: derived } : { error: `No key can be made from this name; type one (${COLLECTION_KEY_RULE}).` };
}
