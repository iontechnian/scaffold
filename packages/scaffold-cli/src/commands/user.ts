import type { UserDTO } from "@scaffold/platform-core";
import { seg } from "../api/api-client.js";
import { ApiError } from "../api/api-error.js";
import { minute, table } from "../table.js";
import type { CommandContext } from "./context.js";

export const USER_USAGE = `  scaffold user list                        Users who sign in to the web app (admins only)
  scaffold user create <username> [--role member|admin] [--name "Display Name"]
      A person who signs in with a password (asked for, or read from stdin's first line)
  scaffold user disable <username>          They can't sign in; their sessions end and their tokens and their agents' are revoked
  scaffold user enable <username>           They can sign in again (revoked tokens stay revoked)
  scaffold user reset-password <username>   A new password (asked for); signs them out everywhere`;

const rows = (users: UserDTO[]) =>
  users.map((u) => ({ id: u.id, name: u.display_name, role: u.role, disabled: u.disabled ? "yes" : "no", last_seen: minute(u.last_seen_at), created: minute(u.created_at) }));

/** `scaffold user list | create | disable | enable | reset-password` over `/api/users` (PLAT-16, D87 (4)). */
export async function runUserCommand(ctx: CommandContext): Promise<boolean> {
  const [cmd, ...rest] = ctx.args;
  const v = ctx.values;
  if (cmd === "list" && rest.length === 0) {
    const users = await (await ctx.client()).get<UserDTO[]>("/api/users");
    ctx.print(users, () => table(rows(users)));
    return true;
  }
  const [id] = rest;
  if (rest.length !== 1 || !id) return false;
  if (cmd === "create") {
    const client = await ctx.client();
    const password = await newPassword(ctx, id);
    const u = await client.post<UserDTO>("/api/users", { id, password, role: v.role?.trim().toLowerCase(), display_name: v.name });
    ctx.print(u, () => `Created ${u.role === "admin" ? "an admin" : "a member"} user ${u.id}${u.display_name ? ` (${u.display_name})` : ""}. Tell them the password out of band; they can change it once signed in.`);
  } else if (cmd === "disable") {
    const u = await (await ctx.client()).post<UserDTO>(`/api/users/${seg(id)}/disable`);
    ctx.print(u, () => `Disabled ${u.id}: their sessions ended and their tokens and their agents' tokens were revoked. \`scaffold user enable ${u.id}\` lets them sign in again.`);
  } else if (cmd === "enable") {
    const u = await (await ctx.client()).post<UserDTO>(`/api/users/${seg(id)}/enable`);
    ctx.print(u, () => `Enabled ${u.id}: they can sign in again. Their revoked tokens stay revoked.`);
  } else if (cmd === "reset-password") {
    const client = await ctx.client();
    const password = await newPassword(ctx, id);
    const u = await client.put<UserDTO>(`/api/users/${seg(id)}/password`, { password });
    ctx.print(u, () => `Reset ${u.id}'s password; they were signed out everywhere.`);
  } else return false;
  return true;
}

/** A new password for `who`: asked twice on a terminal (a typo would lock them out), once from a pipe. */
async function newPassword(ctx: CommandContext, who: string): Promise<string> {
  const password = await ctx.io.readSecret(`New password for ${who}: `);
  if (ctx.io.interactive && (await ctx.io.readSecret("Again: ")) !== password) {
    throw new ApiError("VALIDATION", "The two passwords differ.", "Run the command again and type the same password twice.");
  }
  return password;
}
