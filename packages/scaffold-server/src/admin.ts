#!/usr/bin/env node
// Admin CLI for a scaffold deployment. Talks to the database directly, so run it where the
// server runs (in Docker: `docker compose exec tasker scaffold-admin ...`).
import { readFile } from "node:fs/promises";
import { parseArgs } from "node:util";
import { ROLES, ScaffoldError, legacyEnvNotice, readEnv, type ActorKind, type Role } from "@scaffold/platform-core";
import { GITHUB_USAGE, readGitHubToken, runGitHubCommand } from "./admin-github.js";
import { PROMPT_OPTIONS, PROMPT_USAGE, runPromptCommand } from "./admin-prompts.js";
import { RUN_OPTIONS, RUN_USAGE, runRunCommand } from "./admin-run.js";
import { RUNNER_USAGE, runRunnerCommand } from "./admin-runner.js";
import { SANDBOX_USAGE, runSandboxCommand } from "./admin-sandbox.js";
import { openServer } from "./modules.js";
import { checkStartupDatabaseUrl } from "./startup-database.js";

const USAGE = `scaffold-admin: manage access to a scaffold server

  scaffold-admin token create <id> [--role member|admin] [--name "Display Name"] [--agent [--for <human>]] [--label laptop]
      Issue a bearer token. <id> is a short handle (e.g. alice, ci-bot); the actor is created if
      needed. Use --agent for tokens that MCP clients/automation use. The token is printed once.
      --for bob (with --agent): the agent works for Bob, so it and Bob share their agent personas
      (each can act as and update the ones the other registered), e.g. bob-claude --agent --for bob.
      A token for a persona someone registered needs --for naming that persona's human.
      --role (default member): members can do everything except the admin-only operations
      (playbooks, process settings, custom prompts, archiving spaces and fields, deleting
      statuses, assigning spaces to runners, removing runners and ending their runs, creating and editing sandbox definitions) and acting as another user's agent personas; admins can do everything.
  scaffold-admin token list [--all]          Active tokens (--all includes revoked ones)
  scaffold-admin token revoke <tok_id>       Revoke one token
  scaffold-admin token revoke --user <id>    Revoke all tokens of an actor
  scaffold-admin actors                      Known humans and agents (and who owns each persona)

  scaffold-admin playbook list                         Built-in playbooks and every override
  scaffold-admin playbook show <name> [--space KEY]    Text an agent would get, and where it comes from
  scaffold-admin playbook set <name> [--space KEY] --file process.md
      Override a playbook instance-wide or for one space. Use --file - (or pipe without --file)
      to read stdin, e.g. docker compose exec -T tasker scaffold-admin playbook set review --space WEB < review.md
  scaffold-admin playbook reset <name> [--space KEY]   Remove an override (falls back to instance, then built-in)
  Playbooks are the editable process text in the plan_goal / review_task MCP prompts.

  scaffold-admin process show [--space KEY]            Process settings and where each value comes from
  scaffold-admin process set <name> on|off|inherit [--space KEY]
      Set a process setting instance-wide or for one space (inherit removes that level's value),
      e.g. scaffold-admin process set evidence_required_for_review on --space WEB
${PROMPT_USAGE}
${GITHUB_USAGE}
${RUNNER_USAGE}
${RUN_USAGE}
${SANDBOX_USAGE}

Uses SCAFFOLD_DATABASE_URL like the server. Actions are logged as SCAFFOLD_ADMIN (default "admin").
(tasker-admin is an alias of this command; the old TASKER_ variable names still work.)`;

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    name: { type: "string" },
    label: { type: "string" },
    agent: { type: "boolean", default: false },
    role: { type: "string", default: "member" },
    for: { type: "string" },
    user: { type: "string" },
    all: { type: "boolean", default: false },
    space: { type: "string" },
    file: { type: "string" },
    ...PROMPT_OPTIONS,
    ...RUN_OPTIONS,
    help: { type: "boolean", short: "h", default: false },
  },
});

const [group, cmd, arg] = positionals;
if (values.help || !group) {
  console.log(USAGE);
  process.exit(0);
}

checkStartupDatabaseUrl();
const svc = await openServer({ actor: { id: readEnv("ADMIN")?.trim() || "admin", kind: "human", display_name: "Admin" } });
const deprecated = legacyEnvNotice();
// stderr, so piped output (e.g. a token) stays clean.
if (deprecated) console.error(deprecated);

const table = (rows: Record<string, unknown>[]) => {
  if (!rows.length) return console.log("(none)");
  const keys = Object.keys(rows[0]!);
  const width = keys.map((k) => Math.max(k.length, ...rows.map((r) => String(r[k] ?? "-").length)));
  const line = (vals: string[]) => vals.map((v, i) => v.padEnd(width[i]!)).join("  ");
  console.log(line(keys));
  for (const r of rows) console.log(line(keys.map((k) => String(r[k] ?? "-"))));
};

const preview = (s: string) => {
  const one = s.replace(/\s+/g, " ").trim();
  return one.length > 50 ? `${one.slice(0, 47)}...` : one;
};

const readBody = async () => (!values.file || values.file === "-" ? await readStdin() : await readFile(values.file, "utf8"));

async function readStdin(): Promise<string> {
  if (process.stdin.isTTY) throw new ScaffoldError("VALIDATION", "No text given.", "Pass --file <file>.md, or pipe the text on stdin.");
  const chunks: Buffer[] = [];
  for await (const c of process.stdin) chunks.push(c as Buffer);
  return Buffer.concat(chunks).toString("utf8");
}

try {
  if (group === "token" && cmd === "create" && arg) {
    const role = values.role.trim().toLowerCase() as Role;
    if (!ROLES.includes(role)) throw new ScaffoldError("VALIDATION", `Unknown role "${values.role}".`, `Use --role ${ROLES.join(" or ")}.`);
    const t = await svc.services.tokens.createToken({ actor: arg, kind: (values.agent ? "agent" : "human") as ActorKind, role, display_name: values.name, label: values.label, owner: values.for });
    console.log(`Token for ${t.actor} (${t.actor_kind}, ${t.role}${t.owner ? `, works for ${t.owner}` : ""}), id ${t.id}. Shown once; store it now:\n\n  ${t.token}\n`);
    console.log(t.actor_kind === "agent" ? "MCP clients send it as: Authorization: Bearer <token>" : "It's for scripts and the API: send it as Authorization: Bearer <token>. People sign in to the web app with a username and password; create one on the Users screen or with POST /api/users.");
  } else if (group === "token" && cmd === "list") {
    table((await svc.services.tokens.listTokens({ includeRevoked: values.all })).map((t) => ({ id: t.id, actor: t.actor, kind: t.actor_kind, role: t.role, works_for: t.owner, label: t.label, created: t.created_at.slice(0, 16), last_used: t.last_used_at?.slice(0, 16), revoked: t.revoked_at?.slice(0, 16) })));
  } else if (group === "token" && cmd === "revoke" && (arg || values.user)) {
    const n = await svc.services.tokens.revokeTokens(arg ? { id: arg } : { actor: values.user });
    console.log(`Revoked ${n} token${n === 1 ? "" : "s"}.`);
  } else if (group === "playbook" && cmd === "list") {
    const { builtin, overrides } = await svc.services.playbooks.listPlaybooks();
    table(builtin.map((b) => ({ name: b.name, title: b.title, description: b.description })));
    console.log("\nOverrides:");
    table(overrides.map((o) => ({ name: o.name, scope: o.scope, updated_by: o.updated_by, updated: o.updated_at?.slice(0, 16), preview: preview(o.body) })));
  } else if (group === "playbook" && cmd === "show" && arg) {
    const p = await svc.services.playbooks.getPlaybook(arg, values.space);
    const from = p.source === "builtin" ? "built-in default" : p.source === "instance" ? "instance override" : `override for ${p.space}`;
    console.log(`# ${p.title} (${p.name}), ${from}${p.updated_by ? `, last edited by ${p.updated_by} at ${p.updated_at?.slice(0, 16)}` : ""}\n\n${p.body}`);
  } else if (group === "playbook" && cmd === "set" && arg) {
    const body = await readBody();
    const p = await svc.services.playbooks.setPlaybook({ name: arg, space: values.space, body });
    console.log(`Updated the ${p.name} playbook for ${p.space ?? "the whole instance"} (${p.body.length} chars). Agents get it on their next prompt.`);
  } else if (group === "playbook" && cmd === "reset" && arg) {
    const p = await svc.services.playbooks.resetPlaybook({ name: arg, space: values.space });
    console.log(`Reset. ${p.name} for ${values.space ?? "the instance"} now uses the ${p.source === "builtin" ? "built-in default" : `${p.source} override`}.`);
  } else if (group === "process" && cmd === "show") {
    const p = await svc.services.processSettings.getProcessSettings({ space: values.space });
    table(p.settings.map((x) => ({ name: x.name, value: x.value ? "on" : "off", source: x.source, updated_by: x.updated_by, updated: x.updated_at?.slice(0, 16) })));
  } else if (group === "process" && cmd === "set" && arg && positionals[3]) {
    const raw = positionals[3].toLowerCase();
    const value = raw === "on" ? true : raw === "off" ? false : raw === "inherit" ? null : undefined;
    if (value === undefined) throw new ScaffoldError("VALIDATION", `Unknown value "${positionals[3]}".`, "Use on, off or inherit.");
    const p = await svc.services.processSettings.setProcessSetting({ name: arg, value, space: values.space });
    const x = p.settings.find((s) => s.name === arg)!;
    console.log(`${x.name} is now ${x.value ? "on" : "off"} for ${p.space ?? "the whole instance"} (from the ${x.source}).`);
  } else if (group === "prompt" && (await runPromptCommand(svc, cmd, arg, { ...values, readBody }))) {
    // handled in admin-prompts.ts
  } else if (group === "github" && (await runGitHubCommand(svc, cmd, { readToken: () => readGitHubToken(), args: positionals.slice(2) }))) {
    // handled in admin-github.ts
  } else if (group === "runner") {
    await runRunnerCommand(svc, positionals.slice(1));
  } else if (group === "sandbox") {
    await runSandboxCommand(svc, positionals.slice(1), { readBody });
  } else if (group === "run") {
    await runRunCommand(svc, positionals.slice(1), values);
  } else if (group === "actors") {
    table((await svc.services.actors.listActors()).map((a) => ({ id: a.id, kind: a.kind, name: a.display_name, owner: a.owner, last_seen: a.last_seen_at?.slice(0, 16) })));
  } else {
    console.error(USAGE);
    process.exitCode = 2;
  }
} catch (err) {
  if (err instanceof ScaffoldError) console.error(`${err.code}: ${err.message}${err.hint ? `\n  ${err.hint}` : ""}`);
  else console.error(err);
  process.exitCode = 1;
} finally {
  await svc.close();
}
