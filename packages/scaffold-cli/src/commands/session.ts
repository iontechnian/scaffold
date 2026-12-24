import type { CliLoginPollDTO, CliLoginStartDTO, SessionDTO } from "@scaffold/platform-core";
import { ApiClient } from "../api/api-client.js";
import { ApiError } from "../api/api-error.js";
import { readEnv } from "../env.js";
import { DEFAULT_PROFILE, loadConfig, saveConfig } from "../profile/profile-store.js";
import { normalizeUrl } from "../profile/target.js";
import type { CommandContext } from "./context.js";

const describe = (s: SessionDTO) => `${s.actor.id}${s.actor.display_name ? ` (${s.actor.display_name})` : ""}, ${s.actor.kind}, ${s.role}${s.via ? `, acting through ${s.via}` : ""}`;

/** Where a person's token for the CLI comes from: a human token, since the token and user commands refuse agents (D50). */
const TOKEN_SOURCES = "a person's token: one approved in the browser by `scaffold login <url>` on a terminal, a CLI token from the web app's Access tokens screen, one printed by `scaffold server init` or `scaffold server reset-admin`, or one issued by an admin with `scaffold token create <you> --issue`";

/**
 * `scaffold login <url>` (docs/suite/instance.md §4): gets a token, checks it against the server
 * (`GET /api/session`), and stores the profile in `~/.scaffold/cli.json`, readable by its owner only.
 * On a terminal the token comes from the browser, where the signed-in person approves it
 * (`browserToken`, PLAT-22, decisions.md D97); with `--token`, or when stdin isn't a terminal (a
 * script piping one in), it is pasted.
 */
export async function login(ctx: CommandContext): Promise<void> {
  const [raw] = ctx.args;
  if (!raw || ctx.args.length > 1) throw new ApiError("VALIDATION", "Pass the server's URL.", "e.g. `scaffold login https://scaffold.example.com` or `scaffold login http://127.0.0.1:4317`.");
  const url = normalizeUrl(raw);
  const name = ctx.values.profile ?? DEFAULT_PROFILE;
  const token = ctx.values.token || !ctx.io.interactive ? await pastedToken(ctx, url) : await browserToken(ctx, url);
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

async function pastedToken(ctx: CommandContext, url: string): Promise<string> {
  const token = (await ctx.io.readSecret(`Paste an access token for ${url} (a person's token, not an agent's): `)).trim();
  if (!token) throw new ApiError("VALIDATION", "No token given.", `Paste ${TOKEN_SOURCES}.`);
  return token;
}

/**
 * A token approved in the browser (PLAT-22, decisions.md D97), device-code style, so no local port
 * is needed: start a request, open the web app's approval page for its code (and print the link, for
 * a machine without a browser), and poll until the person approves it (the token, sent only to this
 * CLI) or denies it, or it expires. Messages go to stderr, so `--json` output stays the DTO alone.
 */
async function browserToken(ctx: CommandContext, url: string): Promise<string> {
  const client = new ApiClient(url, null, ctx.io.fetch);
  const started = await client.post<CliLoginStartDTO>("/api/cli-login/start", { label: ctx.io.machineName.slice(0, 100) || undefined });
  const page = approvalUrl(url, started.user_code);
  const opened = await ctx.io.openBrowser(page);
  ctx.io.err(
    [
      `${opened ? "Opened your browser to approve this sign-in" : "Open this page in a browser to approve this sign-in"}, signed in to ${url} as yourself:`,
      `  ${page}`,
      `Check that the page shows the code ${started.user_code}. Waiting for approval (Ctrl-C to stop; \`scaffold login ${url} --token\` pastes a token instead)...`,
    ].join("\n"),
  );
  for (;;) {
    await ctx.io.sleep(started.interval * 1000);
    const res = await client.post<CliLoginPollDTO>("/api/cli-login/poll", { device_code: started.device_code });
    if (res.status === "approved") return res.token.token;
    if (res.status === "denied") throw new ApiError("DENIED", `The sign-in ${started.user_code} was denied in the browser.`, `Run \`scaffold login ${url}\` again to try once more.`);
  }
}

/** The web app's page for approving a CLI sign-in (its hash route, `view=cli-login`). */
export const approvalUrl = (url: string, userCode: string) => `${url}/#/view=cli-login&code=${encodeURIComponent(userCode)}`;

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
