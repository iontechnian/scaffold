/** A collection key as stored: lowercase, starting with a letter, 2 to 20 letters, digits or hyphens. */
export const COLLECTION_KEY = /^[a-z][a-z0-9-]{1,19}$/;

/** The link prefix of a collection (`doc://arch/`): its docs' URIs and its activity subjects start with it. */
export const collectionUri = (key: string) => `doc://${key}/`;
