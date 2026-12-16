import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

/** Where the sandbox keeps the Claude token by default (docs/sandbox.md; RUN-5's decision comment). */
export const DEFAULT_CLAUDE_TOKEN_FILE = join(homedir(), ".config", "scaffold-runner", "oauth-token");

/** Where the token came from, for the startup line; the token itself is never printed or logged. */
export interface ClaudeToken {
  token: string;
  source: string;
}

/**
 * The `claude setup-token` token the runner hands to its agents as `CLAUDE_CODE_OAUTH_TOKEN`
 * (decisions.md D72 (2)). Read from the file `CLAUDE_CODE_OAUTH_TOKEN_FILE` names (default
 * `~/.config/scaffold-runner/oauth-token`), falling back to `CLAUDE_CODE_OAUTH_TOKEN`: Claude Code
 * strips that variable from the shells it starts, so a runner started from an agent's shell sees
 * only the file. These are Claude's own names, so they aren't read through `readEnv`.
 */
export function readClaudeToken(env: NodeJS.ProcessEnv = process.env, read: (path: string) => string = (p) => readFileSync(p, "utf8")): ClaudeToken {
  const named = env.CLAUDE_CODE_OAUTH_TOKEN_FILE?.trim();
  const file = named || DEFAULT_CLAUDE_TOKEN_FILE;
  let fromFile: string | null = null;
  try {
    fromFile = read(file).trim() || null;
  } catch (e) {
    // A file named on purpose must be readable; the default path is only a first guess.
    if (named) throw new Error(`CLAUDE_CODE_OAUTH_TOKEN_FILE names ${file}, which can't be read (${(e as NodeJS.ErrnoException).code ?? e}). Create it (mode 600) with the token from \`claude setup-token\`, or unset the variable.`);
  }
  if (fromFile) return { token: fromFile, source: `file ${file}` };
  const fromEnv = env.CLAUDE_CODE_OAUTH_TOKEN?.trim();
  if (fromEnv) return { token: fromEnv, source: "CLAUDE_CODE_OAUTH_TOKEN" };
  throw new Error(
    `No Claude token: ${file} is missing or empty and CLAUDE_CODE_OAUTH_TOKEN is not set. Run \`claude setup-token\` on your machine and put the token in that file (mode 600) or in the variable (docs/sandbox.md).`,
  );
}
