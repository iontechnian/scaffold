import type { GitHubConnectionDTO, GitHubConnectionSummaryDTO } from "@scaffold/github-core";
import { ApiError } from "../api/api-error.js";
import { readEnv } from "../env.js";
import { minute } from "../table.js";
import type { CommandContext } from "./context.js";
import { GITHUB_REPO_USAGE, runGitHubRepoCommand } from "./github-repo.js";
import { GITHUB_SYNC_USAGE, describeRepoSync, runGitHubSyncCommand } from "./github-sync.js";

export const GITHUB_USAGE = `  scaffold github connect                   Connect the instance to GitHub with a personal access token (admins,
      signed in as themselves), read from SCAFFOLD_GITHUB_TOKEN or asked for (stdin's first line when piped;
      never an argument), e.g. scaffold github connect < token.txt. The server needs SCAFFOLD_SECRET_KEY,
      which the token is encrypted with. Use a fine-grained token with read access to the spaces'
      repositories (Metadata, Pull requests, Commit statuses, Contents); connecting again replaces it.
  scaffold github status                    Who the instance is connected as (admins also see the token's state and each repo's sync)
  scaffold github disconnect                Remove the token (admins; space repos and pull requests stay)
${GITHUB_REPO_USAGE}
${GITHUB_SYNC_USAGE}`;

type Connection = GitHubConnectionDTO | GitHubConnectionSummaryDTO;

const describe = (c: Connection) => {
  if (!c.connected) return "GitHub is not connected. An admin connects it with `scaffold github connect`.";
  if (!("status" in c)) return `Connected to GitHub as ${c.login}.`;
  return [
    `Connected to GitHub as ${c.login} (token ending ${c.token_last4}), status ${c.status}.`,
    ...(c.status_reason ? [`  ${c.status_reason}`] : []),
    `  connected by ${c.connected_by} at ${minute(c.connected_at)}, verified ${minute(c.verified_at)}`,
    `  expires: ${c.expires_at ?? "never (or not reported)"}`,
    `  scopes: ${c.scopes ? c.scopes.join(", ") || "(none)" : "not reported (fine-grained token)"}`,
    ...describeRepoSync(c.repos),
  ].join("\n");
};

/**
 * `scaffold github ...`: the instance's GitHub connection over `/api/github/connection` (GH-3,
 * decisions.md D63: its token over HTTP and the CLI only, never MCP; never from argv, never printed),
 * plus the space repo, sync and backfill commands (PLAT-20).
 */
export async function runGitHubCommand(ctx: CommandContext): Promise<boolean> {
  const [cmd, ...rest] = ctx.args;
  if (cmd === "repo") return runGitHubRepoCommand(ctx, rest);
  if (cmd === "sync" || cmd === "backfill") return runGitHubSyncCommand(ctx, cmd, rest);
  if (rest.length) return false;
  if (cmd === "connect") {
    const client = await ctx.client();
    const token = (readEnv("GITHUB_TOKEN", ctx.io.env) || (await ctx.io.readSecret("GitHub personal access token: "))).trim();
    if (!token) throw new ApiError("VALIDATION", "No GitHub token given.", "Paste it when asked, pipe it on stdin (scaffold github connect < token.txt) or set SCAFFOLD_GITHUB_TOKEN; it is never taken as an argument.");
    const c = await client.put<GitHubConnectionDTO>("/api/github/connection", { token });
    ctx.print(c, () => describe(c));
  } else if (cmd === "status") {
    const c = await (await ctx.client()).get<Connection>("/api/github/connection");
    ctx.print(c, () => describe(c));
  } else if (cmd === "disconnect") {
    const c = await (await ctx.client()).delete<GitHubConnectionDTO>("/api/github/connection");
    ctx.print(c, () => "Disconnected GitHub. The token is deleted; space repos and pull requests stay.");
  } else return false;
  return true;
}
