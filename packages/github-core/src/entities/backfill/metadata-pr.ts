/** A pull request URL a task recorded in `metadata.pr`, or why a value isn't one (GH-9). */
export type MetadataPullRequest = { value: string; owner: string; name: string; number: number } | { value: string; owner: null };

const URL = /^(?:https?:\/\/)?(?:www\.)?github\.com\/([A-Za-z0-9-]+)\/([A-Za-z0-9._-]+)\/pull\/(\d{1,10})(?:[/?#].*)?$/i;

/**
 * The values of a task's `metadata.pr` (docs/task-workflow.md records the PR's URL there): one
 * string, or a list of them. Pure. Each string is parsed as a github.com pull request URL (any page
 * of it); anything else comes back with `owner: null`, so the backfill reports it as skipped. A
 * missing or null `pr` gives nothing.
 */
export function metadataPullRequests(metadata: Record<string, unknown> | null | undefined): MetadataPullRequest[] {
  const raw = metadata?.pr;
  if (raw === undefined || raw === null) return [];
  const values = Array.isArray(raw) ? raw : [raw];
  return values.map((v) => {
    const value = typeof v === "string" ? v.trim() : JSON.stringify(v);
    const m = typeof v === "string" ? URL.exec(value) : null;
    const number = m ? Number(m[3]) : 0;
    if (!m || !Number.isSafeInteger(number) || number < 1) return { value, owner: null };
    return { value, owner: m[1]!, name: m[2]!.replace(/\.git$/i, ""), number };
  });
}

/** Whether a parsed URL names this repo (GitHub's names are case-insensitive). */
export function inRepo(pr: { owner: string; name: string }, repo: { owner: string; name: string }): boolean {
  return pr.owner.toLowerCase() === repo.owner.toLowerCase() && pr.name.toLowerCase() === repo.name.toLowerCase();
}
