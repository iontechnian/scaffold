/**
 * A node, edge or group id: a letter or digit, then letters, digits, "_", "." or "-", up to 64
 * characters. Case-sensitive (`apiServer` and `apiserver` are two ids). No spaces, "#" or "=", so an
 * id can sit in a link's fragment as written (`doc://arch/overview#node=api`).
 */
export const DIAGRAM_ID = /^[A-Za-z0-9][A-Za-z0-9_.-]{0,63}$/;

/** What an id may look like, for hints. */
export const DIAGRAM_ID_RULE = 'Ids are 1 to 64 letters, digits, "_", "." or "-", starting with a letter or digit, e.g. "api" or "token-store".';
