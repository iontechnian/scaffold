import type { AccessTokenDTO } from "@scaffold/platform-core";
import { seg } from "../api/api-client.js";
import { ApiError } from "../api/api-error.js";
import { minute, table } from "../table.js";
import type { CommandContext } from "./context.js";

export const TOKEN_USAGE = `  scaffold token list [--all] [--revoked]   Your tokens and your agents' (--all: everyone's, admins only)
  scaffold token create <agent> [--name "Display Name"] [--label laptop] [--role member|admin]
      An agent token that works for you, e.g. for your Claude Code (POST /api/tokens)
  scaffold token create <id> --issue [--agent [--for <human>]] [--role member|admin] [--name ...] [--label ...]
      Admins: a token for anyone, a person's (the default) or an agent's (POST /api/tokens/issue)
  scaffold token revoke <tok_id>            Revoke a token (yours, your agents', or anyone's for an admin)`;

type NewToken = AccessTokenDTO & { token: string };

const rows = (tokens: AccessTokenDTO[]) =>
  tokens.map((t) => ({ id: t.id, actor: t.actor, kind: t.actor_kind, role: t.role, works_for: t.owner, label: t.label, created: minute(t.created_at), last_used: minute(t.last_used_at), revoked: minute(t.revoked_at) }));

/** `scaffold token list | create | revoke` over `/api/tokens` (decisions.md D50). */
export async function runTokenCommand(ctx: CommandContext): Promise<boolean> {
  const [cmd, ...rest] = ctx.args;
  const v = ctx.values;
  if (cmd === "list" && rest.length === 0) {
    const query = new URLSearchParams();
    if (v.all) query.set("all", "true");
    if (v.revoked) query.set("revoked", "true");
    const tokens = await (await ctx.client()).get<AccessTokenDTO[]>(`/api/tokens${query.size ? `?${query}` : ""}`);
    ctx.print(tokens, () => table(rows(tokens)));
    return true;
  }
  if (cmd === "create" && rest.length === 1) {
    const role = v.role === undefined ? undefined : role_(v.role);
    let created: NewToken;
    if (v.issue) {
      created = await (await ctx.client()).post<NewToken>("/api/tokens/issue", { actor: rest[0], kind: v.agent ? "agent" : "human", role, display_name: v.name, label: v.label, for: v.for });
    } else {
      if (v.agent || v.for) throw new ApiError("VALIDATION", "--agent and --for go with --issue.", "Without --issue the token is always an agent's that works for you; add --issue (admins) for someone else's.");
      created = await (await ctx.client()).post<NewToken>("/api/tokens", { agent: rest[0], role, display_name: v.name, label: v.label });
    }
    ctx.print(created, () =>
      [
        `Token for ${created.actor} (${created.actor_kind}, ${created.role}${created.owner ? `, works for ${created.owner}` : ""}), id ${created.id}. Shown once; store it now:`,
        "",
        `  ${created.token}`,
        "",
        created.actor_kind === "agent" ? "MCP clients send it as: Authorization: Bearer <token>" : "Sign the CLI in with it (`scaffold login <url> --token`) or send it as Authorization: Bearer <token>.",
      ].join("\n"),
    );
    return true;
  }
  if (cmd === "revoke" && rest.length === 1) {
    const t = await (await ctx.client()).delete<AccessTokenDTO>(`/api/tokens/${seg(rest[0]!)}`);
    ctx.print(t, () => `Revoked ${t.id}, ${t.actor}'s token${t.label ? ` (${t.label})` : ""}.`);
    return true;
  }
  return false;
}

function role_(raw: string): string {
  const role = raw.trim().toLowerCase();
  if (role !== "member" && role !== "admin") throw new ApiError("VALIDATION", `Unknown role "${raw}".`, "Use --role member or --role admin.");
  return role;
}
