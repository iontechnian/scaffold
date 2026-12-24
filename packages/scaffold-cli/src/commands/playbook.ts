import type { PlaybookDTO } from "@scaffold/tasker-core";
import { seg } from "../api/api-client.js";
import { minute, table } from "../table.js";
import type { CommandContext } from "./context.js";

export const PLAYBOOK_USAGE = `  scaffold playbook list                    Built-in playbooks and every override
  scaffold playbook show <name> [--space KEY]   The text an agent gets, and where it comes from
  scaffold playbook set <name> [--space KEY] [--file process.md]
      Override a playbook instance-wide or for one space (admins only); the text comes from --file,
      or stdin with --file - or none, e.g. scaffold playbook set review --space WEB < review.md
  scaffold playbook reset <name> [--space KEY]  Remove an override (admins only): the instance's text,
      else the built-in one, applies again
  Playbooks are the editable process text in the plan_goal / review_task MCP prompts.`;

type Overrides = { builtin: { name: string; title: string; description: string }[]; overrides: (PlaybookDTO & { scope: string })[] };

const preview = (s: string) => {
  const one = s.replace(/\s+/g, " ").trim();
  return one.length > 50 ? `${one.slice(0, 47)}...` : one;
};

const from = (p: PlaybookDTO) => (p.source === "builtin" ? "the built-in default" : p.source === "instance" ? "the instance override" : `the override for ${p.space}`);

/** `?space=KEY`, or nothing. */
const spaceQuery = (space: string | undefined) => (space ? `?${new URLSearchParams({ space })}` : "");

/** `scaffold playbook list | show | set | reset` over `/api/playbooks` (PLAT-20). */
export async function runPlaybookCommand(ctx: CommandContext): Promise<boolean> {
  const [cmd, ...rest] = ctx.args;
  const space = ctx.values.space;
  if (cmd === "list" && rest.length === 0) {
    const all = await (await ctx.client()).get<Overrides>("/api/playbook-overrides");
    ctx.print(all, () =>
      [
        table(all.builtin.map((b) => ({ name: b.name, title: b.title, description: b.description }))),
        "",
        "Overrides:",
        table(all.overrides.map((o) => ({ name: o.name, scope: o.scope, updated_by: o.updated_by, updated: minute(o.updated_at), preview: preview(o.body) }))),
      ].join("\n"),
    );
    return true;
  }
  const [name] = rest;
  if (rest.length !== 1 || !name) return false;
  const client = await ctx.client();
  const path = `/api/playbooks/${seg(name)}`;
  if (cmd === "show") {
    const p = await client.get<PlaybookDTO>(`${path}${spaceQuery(space)}`);
    ctx.print(p, () => `# ${p.title} (${p.name}), ${from(p)}${p.updated_by ? `, last edited by ${p.updated_by} at ${minute(p.updated_at)}` : ""}\n\n${p.body}`);
  } else if (cmd === "set") {
    const body = await ctx.readText();
    const p = await client.put<PlaybookDTO>(path, { space, body });
    ctx.print(p, () => `Updated the ${p.name} playbook for ${p.space ?? "the whole instance"} (${p.body.length} chars). Agents get it on their next prompt.`);
  } else if (cmd === "reset") {
    const p = await client.delete<PlaybookDTO>(`${path}${spaceQuery(space)}`);
    ctx.print(p, () => `Reset. ${p.name} for ${space ?? "the instance"} now uses ${from(p)}.`);
  } else return false;
  return true;
}
