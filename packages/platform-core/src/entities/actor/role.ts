/**
 * What a caller may do (TASKER-11, decisions.md D48). `admin` may do everything, including the
 * instance's administration (tokens, playbooks, process settings, custom prompts, archiving spaces,
 * deleting statuses, archiving fields) and acting as any agent persona; `member` may do everything
 * else. Stored on the access token; the admin CLI, `Scaffold.open`/`as` and `SCAFFOLD_AUTH=none` act
 * as `admin`.
 */
export const ROLES = ["admin", "member"] as const;
export type Role = (typeof ROLES)[number];

/** A stored role as a `Role`; anything unknown counts as `member`, so a bad value never grants more. */
export function toRole(raw: string | null | undefined): Role {
  return raw === "admin" ? "admin" : "member";
}
