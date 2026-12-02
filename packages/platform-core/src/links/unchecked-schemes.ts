/**
 * Schemes the registry accepts without a resolver and without checking that the target exists
 * (platform.md §5), with the `kind` it reports for them: a path in the project's repository
 * (`file://path#L10-L20`) and a web link.
 */
export const UNCHECKED_SCHEMES: ReadonlyMap<string, string> = new Map([
  ["file", "file"],
  ["https", "web"],
]);
