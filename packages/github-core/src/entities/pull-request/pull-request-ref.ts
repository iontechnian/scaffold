import { invalid } from "@scaffold/platform-core";

/**
 * How a caller names a pull request (docs/suite/github.md §5 and §9): a number in the task's space
 * repo (`42`, `#42`), `owner/repo#42`, its github.com URL (any page of it), or its `github-pr://`
 * link (`github-pr://owner/repo/42`, `github-pr://ghp_...`).
 */
export type PullRequestRef = { id: string } | { owner: string | null; name: string | null; number: number };

const NUMBER = /^#?(\d{1,10})$/;
const SHORT = /^([A-Za-z0-9-]+)\/([A-Za-z0-9._-]+)#(\d{1,10})$/;
const URL = /^(?:https?:\/\/)?(?:www\.)?github\.com\/([A-Za-z0-9-]+)\/([A-Za-z0-9._-]+)\/pull\/(\d{1,10})(?:[/?#].*)?$/i;
const LINK = /^github-pr:\/\/([A-Za-z0-9-]+)\/([A-Za-z0-9._-]+)\/(\d{1,10})$/i;
const LINK_ID = /^github-pr:\/\/(ghp_[0-9a-z]+)$/i;

export const PULL_REQUEST_FORMS = 'a number in the space\'s repo (e.g. 42), "owner/repo#42", the PR\'s GitHub URL (e.g. "https://github.com/acme/web/pull/42") or its github-pr:// link';

/** Pure; VALIDATION with the accepted forms for anything else. */
export function parsePullRequestRef(input: string): PullRequestRef {
  const raw = input.trim();
  const id = LINK_ID.exec(raw);
  if (id) return { id: id[1]!.toLowerCase() };
  const n = NUMBER.exec(raw);
  const m = n ? null : (SHORT.exec(raw) ?? URL.exec(raw) ?? LINK.exec(raw));
  const number = Number(n ? n[1] : m?.[3]);
  if ((!n && !m) || !Number.isSafeInteger(number) || number < 1) {
    throw invalid(`"${raw}" is not a pull request.`, `Give ${PULL_REQUEST_FORMS}.`);
  }
  return { owner: m ? m[1]! : null, name: m ? m[2]!.replace(/\.git$/i, "") : null, number };
}

/** How a ref reads in messages. */
export function shownRef(ref: PullRequestRef): string {
  if ("id" in ref) return `github-pr://${ref.id}`;
  return ref.owner ? `${ref.owner}/${ref.name}#${ref.number}` : `#${ref.number}`;
}
