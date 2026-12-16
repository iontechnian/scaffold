// A PR body links the PR to its task when it names the ref after `Task:`, `Tasks:`, `Closes`,
// `Fixes` or `Resolves` (docs/suite/github.md §5); `ship` adds a `Task:` line when the body has none.

// Stricter than github-core's matching (pr-matching.ts), never looser: the keyword must start the
// line and the ref must be in the list right after it (before a full stop or parenthesis), so when
// in doubt the line is added, which is harmless.
export const linksTask = (body, ref) =>
  body.split(/\r?\n/).some((line) => {
    const m = line.match(/^[ \t>*-]*(?:tasks?:|closes|fixes|resolves)\s*([^.(]*)/i);
    return !!m && new RegExp(`(^|[\\s,])${ref}(?![\\w-])`).test(m[1]);
  });

export const withTaskLine = (body, ref) => (linksTask(body, ref) ? body : `${body.trimEnd()}\n\nTask: ${ref}`);
