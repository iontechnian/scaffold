// `scaffold-admin github repo ...`: a space's GitHub repository (GH-4, docs/suite/github.md §4,
// decisions.md D64). Kept apart from admin-github.ts, the connection's commands, which dispatches here.
import { ScaffoldError } from "@scaffold/platform-core";
import type { Services, SpaceRepoDTO } from "@scaffold/github-core";

export const GITHUB_REPO_USAGE = `  scaffold-admin github repo set <SPACE> <owner/name>
      Set the GitHub repository a space works against (checked with GitHub through the connection).
      Several spaces may share one repo.
  scaffold-admin github repo show <SPACE>   The space's repo
  scaffold-admin github repo clear <SPACE>  Remove the space's repo`;

type Out = (line: string) => void;

const describe = (r: SpaceRepoDTO, out: Out) =>
  out(r.repo ? `${r.space} works against ${r.repo} (${r.url}, default branch ${r.default_branch}), set by ${r.set_by} at ${r.set_at?.slice(0, 16)}.` : `${r.space} has no GitHub repo.`);

/** Runs `github repo <cmd> <SPACE> [<owner/name>]`. */
export async function runGitHubRepoCommand(svc: { services: Pick<Services, "spaceRepos"> }, args: readonly (string | undefined)[], out: Out): Promise<void> {
  const [cmd, space, repo] = args;
  const repos = svc.services.spaceRepos;
  if (cmd === "set" && space && repo) describe(await repos.set(space, { repo }), out);
  else if (cmd === "show" && space) describe(await repos.get(space), out);
  else if (cmd === "clear" && space) {
    const r = await repos.clear(space);
    out(r.cleared ? `Cleared ${r.space}'s GitHub repo (was ${r.cleared}).` : `${r.space} had no GitHub repo.`);
  } else {
    const known = cmd === "set" || cmd === "show" || cmd === "clear";
    const missing = !known ? null : !space ? "<SPACE>" : "<owner/name>";
    throw new ScaffoldError(
      "VALIDATION",
      missing ? `github repo ${cmd} needs ${missing}.` : `Unknown command: github repo ${args.filter(Boolean).join(" ")}`.trim(),
      "Use github repo set <SPACE> <owner/name>, github repo show <SPACE> or github repo clear <SPACE>.",
    );
  }
}
