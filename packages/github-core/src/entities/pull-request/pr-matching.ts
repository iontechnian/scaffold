/**
 * Finding the tasks a pull request names (docs/suite/github.md §5, decisions.md D65). Pure.
 *
 * A ref is `KEY-N` standing as a word of its own (`TASKER-15` in `TASKER-15-folders-between-space-and-list`
 * or `TASKER-15_fix`, not in `XTASKER-15` or `TASKER-15a`), its key matched in any case. Refs count in the head branch and
 * the title anywhere, and in the body only right after a keyword (`Task:`, `Tasks:`, `Closes`,
 * `Fixes`, `Resolves`, any case), as a list (`Closes WEB-1, WEB-2 and WEB-3`, or a markdown list's
 * items), which ends at a blank line, a full stop or an aside in parentheses: a body that mentions
 * another task in passing ("depends on WEB-9") doesn't link it, since with the automation on that
 * would move someone else's task. Only the keys of the non-archived spaces that have the PR's repo
 * count; refs to tasks that don't exist are dropped later, when they are resolved.
 */

/** Where a ref was found, in the order they are looked at. */
export type RefSource = "branch" | "title" | "body";

export interface MatchedRef {
  /** `KEY-N`, the key uppercase and the number without leading zeros. */
  ref: string;
  key: string;
  number: number;
  /** The first place it was found: branch, then title, then body. */
  source: RefSource;
}

/** Task numbers are integer columns; a larger one can't name a task. */
const MAX_NUMBER = 2_147_483_647;
// Letters and digits end a word; "_" doesn't, so `WEB-12_fix-login` and an italic `_WEB-3_` name WEB-12 and WEB-3.
const REF_SOURCE = String.raw`(?<![\p{L}\p{N}])([A-Za-z][A-Za-z0-9]*)-(\d+)(?![\p{L}\p{N}])`;
const REF = new RegExp(REF_SOURCE, "gu");
/**
 * One ref of a keyword's list, at the current position: optionally as a `task://` link, and
 * optionally in parentheses of its own (`(WEB-1)`); any other `(` starts an aside and ends the list.
 */
const LIST_REF = new RegExp(String.raw`\((?:task:\/\/)?${REF_SOURCE}\)|(?:task:\/\/)?${REF_SOURCE}`, "iuy");
const KEYWORD = /(?<![\p{L}\p{N}_])(?:tasks?:|(?:closes|fixes|resolves)(?![\p{L}\p{N}_]))/giu;
/**
 * What may sit before and between a keyword's refs on one line: spaces, commas, "and", "&", a colon,
 * markdown emphasis, code ticks, brackets, and GitHub issue numbers (`Fixes #88 and WEB-3`).
 */
const SEPARATOR = /(?:[ \t,&:*_`[\]]|#\d+(?![\p{L}\p{N}_])|and(?![\p{L}\p{N}_]))*/iuy;
/** A line break the list goes on across: into the next item of a markdown list. */
const BULLET_BREAK = /\r?\n[ \t]*(?:[-*+]|\d+[.)])[ \t]+/y;
/** One line break (not a blank line) between a keyword and its first ref (`Tasks:` on a line of its own). */
const FIRST_BREAK = /\r?\n(?![ \t]*\r?\n)[ \t]*/y;

/**
 * Where the next ref of a list may start: past the separators on this line, a break into the next
 * list item, and, before the first ref, one plain line break. A blank line, any other line break, a
 * sentence's full stop or an aside in parentheses ends the list.
 */
function skipSeparators(body: string, from: number, first: boolean): number {
  let at = from;
  let lineBreakAllowed = first;
  for (;;) {
    SEPARATOR.lastIndex = at;
    SEPARATOR.exec(body);
    at = SEPARATOR.lastIndex;
    BULLET_BREAK.lastIndex = at;
    if (BULLET_BREAK.exec(body)) {
      at = BULLET_BREAK.lastIndex;
      continue;
    }
    FIRST_BREAK.lastIndex = at;
    if (lineBreakAllowed && FIRST_BREAK.exec(body)) {
      at = FIRST_BREAK.lastIndex;
      lineBreakAllowed = false;
      continue;
    }
    return at;
  }
}

function normalized(key: string, digits: string): { ref: string; key: string; number: number } | null {
  const number = Number(digits);
  if (!Number.isSafeInteger(number) || number < 1 || number > MAX_NUMBER) return null;
  const k = key.toUpperCase();
  return { ref: `${k}-${number}`, key: k, number };
}

/** Every ref in a text (the branch or the title), in order of appearance, once each. */
export function refsIn(text: string): string[] {
  const out = new Set<string>();
  for (const m of text.matchAll(REF)) {
    const r = normalized(m[1]!, m[2]!);
    if (r) out.add(r.ref);
  }
  return [...out];
}

/**
 * The refs a body names after a keyword, in order, once each: what the cache keeps of the body
 * (`body_refs`). Every key counts here; `matchRefs` keeps the ones of the repo's spaces, so a space
 * given the repo later still matches what is cached.
 */
export function bodyRefs(body: string): string[] {
  const out = new Set<string>();
  for (const k of body.matchAll(KEYWORD)) {
    let at = k.index! + k[0].length;
    for (let first = true; ; first = false) {
      LIST_REF.lastIndex = skipSeparators(body, at, first);
      const m = LIST_REF.exec(body);
      if (!m) break;
      const r = m[1] !== undefined ? normalized(m[1], m[2]!) : normalized(m[3]!, m[4]!);
      if (r) out.add(r.ref);
      at = LIST_REF.lastIndex;
    }
  }
  return [...out];
}

/**
 * The refs a PR names, for the given space keys (any case): those in its head branch, its title and
 * the refs its body named after a keyword (`bodyRefs`), once each, with where each was first found.
 */
export function matchRefs(pr: { head_branch: string; title: string; body_refs: readonly string[] }, keys: Iterable<string>): MatchedRef[] {
  const wanted = new Set([...keys].map((k) => k.toUpperCase()));
  const found = new Map<string, MatchedRef>();
  const add = (refs: readonly string[], source: RefSource) => {
    for (const ref of refs) {
      const dash = ref.lastIndexOf("-");
      const r = normalized(ref.slice(0, dash), ref.slice(dash + 1));
      if (r && wanted.has(r.key) && !found.has(r.ref)) found.set(r.ref, { ...r, source });
    }
  };
  add(refsIn(pr.head_branch), "branch");
  add(refsIn(pr.title), "title");
  add(pr.body_refs, "body");
  return [...found.values()];
}
