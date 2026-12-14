// `scaffold-admin github ...`: the instance's GitHub connection (GH-3, docs/suite/github.md §3,
// decisions.md D63). Kept apart from admin.ts so the CLI's groups stay one dispatch line each there.
// The token comes from SCAFFOLD_GITHUB_TOKEN or stdin, never from argv (which `ps` and shell
// history show), and is never printed.
import { ScaffoldError, envName, readEnv } from "@scaffold/platform-core";
import type { AutomationHandle, AutomationHostServices, BackfillTaskerServices, GitHubConnectionDTO, Services } from "@scaffold/github-core";
import { GITHUB_REPO_USAGE, runGitHubRepoCommand } from "./admin-github-repo.js";
import { GITHUB_BACKFILL_USAGE, runGitHubBackfillCommand } from "./admin-github-backfill.js";
import { GITHUB_SYNC_USAGE, describeRepoSync, runGitHubSyncCommand } from "./admin-github-sync.js";

export const GITHUB_USAGE = `  scaffold-admin github connect          Connect the instance to GitHub with a personal access token,
      read from SCAFFOLD_GITHUB_TOKEN or stdin (never an argument), e.g.
      scaffold-admin github connect < token.txt
      Needs SCAFFOLD_SECRET_KEY (openssl rand -base64 32), which the token is encrypted with. Use a
      fine-grained token with read access to the spaces' repositories (Metadata, Pull requests,
      Commit statuses, Contents). GitHub checks it first; connecting again replaces the token.
  scaffold-admin github status           Who the instance is connected as, and whether the token can be read
  scaffold-admin github disconnect       Remove the token (space repos and pull requests stay)
${GITHUB_REPO_USAGE}
${GITHUB_SYNC_USAGE}
${GITHUB_BACKFILL_USAGE}`;

type Out = (line: string) => void;

export interface GitHubCommandOptions {
  /** Reads the token for `connect`: `SCAFFOLD_GITHUB_TOKEN`, else stdin. */
  readToken: () => Promise<string>;
  /** The words after `github repo` (`set WEB acme/web`), for the space repo commands. */
  args?: readonly (string | undefined)[];
}

/**
 * The token for `connect`: `SCAFFOLD_GITHUB_TOKEN` (`readEnv`), else piped stdin; a terminal is
 * refused, so the token isn't echoed, and a stdin left open with nothing on it fails after `timeoutMs`
 * instead of hanging.
 */
export async function readGitHubToken(env: NodeJS.ProcessEnv = process.env, stdin: NodeJS.ReadStream = process.stdin, timeoutMs = 30_000): Promise<string> {
  const fromEnv = readEnv("GITHUB_TOKEN", env);
  if (fromEnv?.trim()) return fromEnv;
  if (stdin.isTTY) {
    throw new ScaffoldError("VALIDATION", "No GitHub token given.", `Pipe it on stdin (scaffold-admin github connect < token.txt) or set ${envName("GITHUB_TOKEN", env)}; it is never taken as an argument.`);
  }
  const noInput = () =>
    new ScaffoldError("VALIDATION", `No GitHub token arrived on stdin within ${timeoutMs / 1000} s.`, `Pipe it in (scaffold-admin github connect < token.txt; with docker compose exec, add -T) or set ${envName("GITHUB_TOKEN", env)}.`);
  let timer: NodeJS.Timeout | undefined;
  const read = (async () => {
    const chunks: Buffer[] = [];
    for await (const c of stdin) chunks.push(c as Buffer);
    return Buffer.concat(chunks).toString("utf8");
  })();
  // After the timeout, destroying stdin makes this read reject (ERR_STREAM_PREMATURE_CLOSE) once the
  // race is already settled; it is expected, so it is handled here and never reported as unhandled.
  read.catch(() => undefined);
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      stdin.destroy();
      reject(noInput());
    }, timeoutMs);
  });
  try {
    return await Promise.race([read, timeout]);
  } finally {
    clearTimeout(timer);
  }
}

const describe = (c: GitHubConnectionDTO, out: Out) => {
  if (!c.connected) return out("GitHub is not connected. Connect it with `scaffold-admin github connect`.");
  out(`Connected to GitHub as ${c.login} (token ending ${c.token_last4}), status ${c.status}.`);
  if (c.status_reason) out(`  ${c.status_reason}`);
  out(`  connected by ${c.connected_by} at ${c.connected_at?.slice(0, 16)}, verified ${c.verified_at?.slice(0, 16)}`);
  out(`  expires: ${c.expires_at ?? "never (or not reported)"}`);
  out(`  scopes: ${c.scopes ? c.scopes.join(", ") || "(none)" : "not reported (fine-grained token)"}`);
  describeRepoSync(c.repos, out);
};

/** Runs `github <cmd>`; returns false when the command isn't one of the github commands. */
export async function runGitHubCommand<S extends AutomationHostServices & Pick<Services, "githubConnection" | "spaceRepos" | "pullRequestSync" | "prBackfill"> & BackfillTaskerServices>(svc: AutomationHandle<S>, cmd: string | undefined, opts: GitHubCommandOptions, out: Out = console.log): Promise<boolean> {
  const connection = svc.services.githubConnection;
  if (cmd === "connect") {
    describe(await connection.connect({ token: await opts.readToken() }), out);
  } else if (cmd === "status") {
    // The CLI acts as an admin, so the status is the full one.
    describe((await connection.status()) as GitHubConnectionDTO, out);
  } else if (cmd === "repo") {
    await runGitHubRepoCommand(svc, opts.args ?? [], out);
  } else if (cmd === "sync") {
    await runGitHubSyncCommand(svc, opts.args?.[0] ?? undefined, out);
  } else if (cmd === "backfill") {
    await runGitHubBackfillCommand(svc, opts.args?.[0] ?? undefined, out);
  } else if (cmd === "disconnect") {
    await connection.disconnect();
    out("Disconnected GitHub. The token is deleted; space repos and pull requests stay.");
  } else {
    return false;
  }
  return true;
}
