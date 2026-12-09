import { invalid } from "@scaffold/platform-core";

export interface RepoName {
  owner: string;
  name: string;
}

// GitHub's rules: an owner is letters, digits and single hyphens, not at either end (at most 39
// characters); a repo name letters, digits, ".", "-" and "_".
const OWNER = /^[A-Za-z0-9](?:-?[A-Za-z0-9]){0,38}$/;
const NAME = /^[A-Za-z0-9._-]{1,100}$/;
const WEB = /^(?:https?:\/\/)?(?:www\.)?github\.com\//i;
const SSH = /^(?:ssh:\/\/)?git@github\.com[:/]/i;

/**
 * `owner/name` from what a person types or pastes: `acme/web`; a github.com URL as the browser shows
 * it, any page of the repo (`https://github.com/acme/web/tree/main`, `?tab=readme`, `#readme`); or the
 * clone URLs (`https://github.com/acme/web.git`, `git@github.com:acme/web.git`). Pure; VALIDATION
 * with the accepted forms for anything else.
 */
export function parseRepoName(input: string): RepoName {
  const raw = input.trim();
  let path = raw;
  let segments: string[];
  if (WEB.test(raw) || SSH.test(raw)) {
    // A URL: drop the query and fragment, keep the first two path segments (the rest is a page of the repo).
    path = raw.replace(WEB, "").replace(SSH, "").replace(/[?#].*$/, "");
    segments = path.split("/").filter((s) => s !== "").slice(0, 2);
  } else {
    segments = path.replace(/\/+$/, "").split("/");
  }
  const [owner, rawName] = segments;
  const name = rawName?.replace(/\.git$/i, "");
  if (segments.length !== 2 || !owner || !name || !OWNER.test(owner) || !NAME.test(name) || name === "." || name === "..") {
    throw invalid(`"${raw}" is not a GitHub repository.`, 'Give it as "owner/name" (e.g. "acme/web"), as a github.com URL of the repository (e.g. "https://github.com/acme/web"), or as its clone URL.');
  }
  return { owner, name };
}

/** The repository's page on GitHub. */
export const repoUrl = (owner: string, name: string) => `https://github.com/${owner}/${name}`;
