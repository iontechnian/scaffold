import type { ClearedSpaceRepoDTO, SpaceRepoDTO } from "@scaffold/github-core";
import { seg } from "../api/api-client.js";
import { minute } from "../table.js";
import type { CommandContext } from "./context.js";

export const GITHUB_REPO_USAGE = `  scaffold github repo set <SPACE> <owner/name>   The repo a space works against (admins only; checked
      with GitHub through the connection). Several spaces may share one repo.
  scaffold github repo show <SPACE>         The space's repo
  scaffold github repo clear <SPACE>        Remove the space's repo (admins only)`;

const describe = (r: SpaceRepoDTO) =>
  r.repo ? `${r.space} works against ${r.repo} (${r.url}, default branch ${r.default_branch}), set by ${r.set_by} at ${minute(r.set_at)}.` : `${r.space} has no GitHub repo.`;

/** `scaffold github repo set | show | clear` over `/api/spaces/:space/github` (GH-4, PLAT-20); `args` are the words after `repo`. */
export async function runGitHubRepoCommand(ctx: CommandContext, args: string[]): Promise<boolean> {
  const [cmd, space, repo, ...extra] = args;
  if (!space || extra.length) return false;
  const path = `/api/spaces/${seg(space)}/github`;
  if (cmd === "set" && repo) {
    const r = await (await ctx.client()).put<SpaceRepoDTO>(path, { repo });
    ctx.print(r, () => describe(r));
  } else if (cmd === "show" && !repo) {
    const r = await (await ctx.client()).get<SpaceRepoDTO>(path);
    ctx.print(r, () => describe(r));
  } else if (cmd === "clear" && !repo) {
    const r = await (await ctx.client()).delete<ClearedSpaceRepoDTO>(path);
    ctx.print(r, () => (r.cleared ? `Cleared ${r.space}'s GitHub repo (was ${r.cleared}).` : `${r.space} had no GitHub repo.`));
  } else return false;
  return true;
}
