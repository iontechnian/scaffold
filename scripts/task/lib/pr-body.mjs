// A PR body links the PR to its task when it names the ref after `Task:`, `Tasks:`, `Closes`,
// `Fixes` or `Resolves` (docs/suite/github.md §5); `ship` adds a `Task:` line when the body has none.

// The same keyword, separators and ref forms as github-core's pr-matching.ts, with three limits that
// keep it stricter, never looser: the keyword must start the line, the list stays on that line (no
// markdown-list continuation), and a ref followed by `-` (`RUN-2-x`) doesn't count. So when in
// doubt the line is added, which is harmless.
const KEYWORD = /^[ \t>*-]*(?:tasks?:|(?:closes|fixes|resolves)(?![\p{L}\p{N}_]))/iu;
const SEPARATOR = /(?:[ \t,&:*_`[\]]|#\d+(?![\p{L}\p{N}_])|and(?![\p{L}\p{N}_]))*/iuy;
const REF = String.raw`(?<![\p{L}\p{N}])([A-Za-z][A-Za-z0-9]*-\d+)(?![\p{L}\p{N}-])`;
const LIST_REF = new RegExp(String.raw`\((?:task:\/\/)?${REF}\)|(?:task:\/\/)?${REF}`, "iuy");

const normalized = (ref) => {
  const dash = ref.lastIndexOf("-");
  return `${ref.slice(0, dash).toUpperCase()}-${Number(ref.slice(dash + 1))}`;
};

/** The refs a line names in the list right after its leading keyword. */
function lineRefs(line) {
  const k = line.match(KEYWORD);
  if (!k) return [];
  const refs = [];
  let at = k[0].length;
  for (;;) {
    SEPARATOR.lastIndex = at;
    SEPARATOR.exec(line);
    LIST_REF.lastIndex = SEPARATOR.lastIndex;
    const m = LIST_REF.exec(line);
    if (!m) return refs;
    refs.push(normalized(m[1] ?? m[2]));
    at = LIST_REF.lastIndex;
  }
}

export const linksTask = (body, ref) => body.split(/\r?\n/).some((line) => lineRefs(line).includes(normalized(ref)));

export const withTaskLine = (body, ref) => (linksTask(body, ref) ? body : `${body.trimEnd()}\n\nTask: ${ref}`);
