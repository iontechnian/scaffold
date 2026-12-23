import type { SessionDTO } from "@scaffold/platform-core";
import { ApiClient } from "../api/api-client.js";
import { ApiError } from "../api/api-error.js";
import { readEnv } from "../env.js";
import { DEFAULT_PROFILE, loadConfig, saveConfig } from "../profile/profile-store.js";
import { normalizeUrl } from "../profile/target.js";
import type { CommandContext } from "./context.js";

const describe = (s: SessionDTO) => `${s.actor.id}${s.actor.display_name ? ` (${s.actor.display_name})` : ""}, ${s.actor.kind}, ${s.role}${s.via ? `, acting through ${s.via}` : ""}`;

/** Where a person's token for the CLI comes from: a human token, since the token and user commands refuse agents (D50). */
const TOKEN_SOURCES = "a person's token: a CLI token from the web app's Access tokens screen, one printed by `scaffold server init` or `scaffold server reset-admin`, or one issued by an admin with `scaffold token create <you> --issue`";

/**
 * `scaffold login <url>` (docs/suite/instance.md §4): asks for a pasted token, checks it against the
 * server (`GET /api/session`), and stores the profile in `~/.scaffold/cli.json`, readable by its owner only.
 */
export async function login(ctx: CommandContext): Promise<void> {
  const [raw] = ctx.args;
  if (!raw || ctx.args.length > 1) throw new ApiError("VALIDATION", "Pass the server's URL.", "e.g. `scaffold login https://scaffold.example.com` or `scaffold login http://127.0.0.1:4317`.");
  const url = normalizeUrl(raw);
  const name = ctx.values.profile ?? DEFAULT_PROFILE;
  const token = (await ctx.io.readSecret(`Paste an access token for ${url} (a person's token, not an agent's): `)).trim();
  if (!token) throw new ApiError("VALIDATION", "No token given.", `Paste ${TOKEN_SOURCES}.`);
  const session = await new ApiClient(url, token, ctx.io.fetch).get<SessionDTO>("/api/session");
  const config = await loadConfig(ctx.io.configFile);
  config.profiles[name] = { url, token };
  await saveConfig(ctx.io.configFile, config);
  ctx.print({ profile: name, url, ...session }, () => {
    const lines = [`Signed in to ${url} as ${describe(session)}. Saved as profile "${name}" in ${ctx.io.configFile}.`];
    if (session.actor.kind !== "human" || session.via) lines.push(`Note: this is an agent's token, so \`scaffold token\` and \`scaffold user\` will be refused; use ${TOKEN_SOURCES}.`);
    return lines.join("\n");
  });
}

/** `scaffold logout`: forgets the profile's token on this machine (the token itself stays valid until revoked). */
export async function logout(ctx: CommandContext): Promise<void> {
  if (ctx.args.length) throw new ApiError("VALIDATION", "`scaffold logout` takes no arguments.", "Name another profile with --profile <name>.");
  const name = ctx.values.profile ?? DEFAULT_PROFILE;
  const config = await loadConfig(ctx.io.configFile);
  const profile = config.profiles[name];
  if (!profile) throw new ApiError("NOT_FOUND", `No profile "${name}" in ${ctx.io.configFile}.`, `Profiles there: ${Object.keys(config.profiles).join(", ") || "none"}.`);
  delete config.profiles[name];
  await saveConfig(ctx.io.configFile, config);
  ctx.print({ profile: name, url: profile.url, logged_out: true }, () =>
    [`Forgot profile "${name}" (${profile.url}). The token still works until it is revoked: \`scaffold token list\`, then \`scaffold token revoke <id>\`, or the web app's token screen.`, readEnv("TOKEN", ctx.io.env)?.trim() ? "SCAFFOLD_TOKEN is still set in this shell, so commands keep using it." : null].filter(Boolean).join("\n"),
  );
}

/** `scaffold whoami`: who the profile's token signs in as, on which server, and where the URL and token came from. */
export async function whoami(ctx: CommandContext): Promise<void> {
  if (ctx.args.length) throw new ApiError("VALIDATION", "`scaffold whoami` takes no arguments.", "Name another profile with --profile <name>.");
  const target = await ctx.resolve();
  const session = await (await ctx.client()).get<SessionDTO>("/api/session");
  ctx.print(session, () => {
    const from = target.urlFrom === target.tokenFrom ? target.urlFrom : `URL from ${target.urlFrom}, token from ${target.tokenFrom}`;
    return `${describe(session)} at ${target.url} (${from})`;
  });
}
