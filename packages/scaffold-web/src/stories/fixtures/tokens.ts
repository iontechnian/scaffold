// Story fixtures: access tokens (TASKER-7), as GET /api/tokens lists them, and one as created (with its secret, shown once).
import type { AccessTokenDTO } from "../../api";
import type { CreatedToken } from "../../api/tokens";

const ago = (s: number) => new Date(Date.now() - s * 1000).toISOString();

export function accessToken(patch: Partial<AccessTokenDTO> & Pick<AccessTokenDTO, "id" | "actor">): AccessTokenDTO {
  return { actor_kind: "human", role: "member", owner: null, label: null, created_at: ago(86400 * 10), last_used_at: ago(3600), revoked_at: null, ...patch };
}

/** Sam's own token, Sam's Claude Code and a CI bot's token (an admin sees the last one with "Everyone's"). */
export const accessTokens: AccessTokenDTO[] = [
  accessToken({ id: "tok_sam", actor: "sam", role: "admin", label: "scripts" }),
  accessToken({ id: "tok_sam_claude", actor: "sam-claude", actor_kind: "agent", owner: "sam", label: "laptop", last_used_at: ago(120) }),
  accessToken({ id: "tok_ci", actor: "ci-bot", actor_kind: "agent", label: "ci", last_used_at: null }),
];

export const revokedToken = accessToken({ id: "tok_old", actor: "sam-claude", actor_kind: "agent", owner: "sam", label: "old laptop", revoked_at: ago(86400 * 2) });

export function createdToken(patch: Partial<CreatedToken> = {}): CreatedToken {
  return { ...accessToken({ id: "tok_new", actor: "sam-claude", actor_kind: "agent", owner: "sam", label: "desktop", last_used_at: null, created_at: ago(1) }), token: "scf_story_secret_0123456789", ...patch };
}
