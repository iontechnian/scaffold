import { envName, readEnv } from "@scaffold/platform-core";

/**
 * The server's startup lines for settings that changed in PLAT-21, so an instance that ran in the old
 * `none` mode (the loopback default) learns why it answers 401 now and what to do:
 * - `SCAFFOLD_AUTH` or `SCAFFOLD_USER` still set: the auth modes are gone (decisions.md D87);
 * - no users yet (a former `none`-mode database often has tokens, the sandbox's say, but no user):
 *   `scaffold server init` makes the first admin, which it allows until a user exists;
 * - old `TASKER_*` variables set: they are no longer read (instance.md §7), named without values.
 */
export function startupNotices(users: number, env: NodeJS.ProcessEnv = process.env): string[] {
  const lines: string[] = [];
  const removed = ["AUTH", "USER"].filter((n) => readEnv(n, env) !== undefined).map((n) => envName(n, env));
  if (removed.length) {
    lines.push(
      `${removed.join(" and ")} ${removed.length === 1 ? "is" : "are"} no longer read: every request needs a token or a signed-in session, on loopback too (decisions.md D87). Remove ${removed.length === 1 ? "it" : "them"}.`,
    );
  }
  if (users === 0) lines.push("No users yet, so nobody can sign in. Set up the first admin with: scaffold server init --admin <username>");
  const legacy = Object.keys(env)
    .filter((k) => k.startsWith("TASKER_") && env[k] !== undefined)
    .sort();
  if (legacy.length) {
    lines.push(`Ignored environment variable${legacy.length === 1 ? "" : "s"}: ${legacy.join(", ")}. The old TASKER_ names are no longer read; ${legacy.length === 1 ? `rename it to SCAFFOLD_${legacy[0]!.slice("TASKER_".length)}` : "rename each to its SCAFFOLD_ name"}.`);
  }
  return lines;
}
