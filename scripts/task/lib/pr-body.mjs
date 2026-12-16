// A PR body links the PR to its task when it names the ref after `Task:`, `Tasks:`, `Closes`,
// `Fixes` or `Resolves` (docs/suite/github.md §5); `ship` adds a `Task:` line when the body has none.

export const linksTask = (body, ref) => new RegExp(`(^|\\n)[ \\t>*-]*(tasks?:|closes|fixes|resolves)[^\\n]*\\b${ref}\\b`, "i").test(body);

export const withTaskLine = (body, ref) => (linksTask(body, ref) ? body : `${body.trimEnd()}\n\nTask: ${ref}`);
