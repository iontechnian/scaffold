import { invalid } from "@scaffold/platform-core";

export interface RepoName {
  owner: string;
  name: string;
}

// GitHub's rules: an owner is letters, digits and single hyphens; a repo name letters, digits, ".", "-" and "_".
const OWNER = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})$/;
const NAME = /^[A-Za-z0-9._-]{1,100}$/;

/**
 * `owner/name` from what a person types: `acme/web`, `https://github.com/acme/web`, with or without
 * `.git` or a trailing slash. Pure; VALIDATION with the accepted forms for anything else.
 */
export function parseRepoName(input: string): RepoName {
  const raw = input.trim();
  const path = raw.replace(/^(?:https?:\/\/)?(?:www\.)?github\.com\//i, "").replace(/\/+$/, "").replace(/\.git$/i, "");
  const [owner, name, ...rest] = path.split("/");
  if (!owner || !name || rest.length || !OWNER.test(owner) || !NAME.test(name) || name === "." || name === "..") {
    throw invalid(`"${raw}" is not a GitHub repository.`, 'Give it as "owner/name" (e.g. "acme/web") or as its https://github.com/owner/name URL.');
  }
  return { owner, name };
}

/** The repository's page on GitHub. */
export const repoUrl = (owner: string, name: string) => `https://github.com/${owner}/${name}`;
