import { invalid } from "../shared/errors.js";

/** A link split into its parts: `task://TASKER-12` is scheme "task", target "TASKER-12", no fragment. */
export interface ParsedLink {
  /** The URI as given. Results of `describe` and `normalize` are keyed by it. */
  uri: string;
  /** Lowercase, without "://". */
  scheme: string;
  /** Everything between "://" and "#". */
  target: string;
  /** Everything after the first "#" (e.g. "node=api"; "" for a trailing "#"), or null when there is no "#". */
  fragment: string | null;
}

/**
 * Splits `scheme://target#fragment` without checking the scheme's own rules (a resolver's `parse`
 * does that). Throws a VALIDATION error for anything that isn't shaped like a link.
 */
export function splitLink(uri: string): ParsedLink {
  if (uri !== uri.trim()) {
    throw invalid(`"${uri}" has whitespace around it.`, "Remove the leading and trailing whitespace from the link.");
  }
  const m = /^([A-Za-z][A-Za-z0-9+.-]*):\/\/([^#]*)(?:#(.*))?$/s.exec(uri);
  if (!m || !m[2]) {
    throw invalid(
      `"${uri}" is not a link.`,
      'Links look like scheme://target, e.g. "task://TASKER-12", "space://TASKER", "doc://arch/overview" or "https://example.com".',
    );
  }
  return { uri, scheme: m[1]!.toLowerCase(), target: m[2], fragment: m[3] !== undefined ? m[3] : null };
}
