import type { CustomPromptArgument, CustomPromptDTO } from "@scaffold/tasker-core";
import { seg } from "../api/api-client.js";
import { ApiError } from "../api/api-error.js";
import { minute, table } from "../table.js";
import type { CommandContext } from "./context.js";

export const PROMPT_USAGE = `  scaffold prompt list                      Custom MCP prompts
  scaffold prompt show <name>               A prompt's arguments and body
  scaffold prompt set <name> [--file prompt.md] [--title ...] [--description ...] [--arg name[:description][:required]]...
      Create or replace a prompt (admins only); the body comes from --file, or stdin with --file - or
      none. Each {{name}} in the body must be a declared --arg, and each --arg must appear in it, e.g.
      scaffold prompt set triage_bug --file triage.md --arg "task:Task ref:required". A last segment
      that is exactly "required" or "optional" is the flag. On an existing prompt the --arg list
      replaces its arguments, but an --arg without a description or flag keeps that argument's current
      one, and --title and --description left out keep the current ones.
  scaffold prompt delete <name>             Remove a prompt (admins only)`;

/** An `--arg` as given: the description and the flag are undefined when left out, so `set` can keep the current ones. */
interface PromptArgSpec {
  name: string;
  description?: string;
  required?: boolean;
}

/**
 * `--arg name[:description][:required|:optional]` (as the old scaffold-admin read it, TASKER-21): only a
 * last segment that is exactly `required` or `optional` is the flag; colons in the description stay.
 */
export function parsePromptArg(spec: string): PromptArgSpec {
  const parts = spec.split(":");
  const name = parts.shift()!.trim();
  if (!name) throw new ApiError("VALIDATION", `--arg "${spec}" has no name.`, 'Write --arg name[:description][:required], e.g. --arg "task:Task ref:required".');
  const last = parts.at(-1)?.trim();
  const flag = last === "required" || last === "optional" ? last : undefined;
  if (flag) parts.pop();
  const description = parts.join(":").trim();
  return { name, ...(description && { description }), ...(flag && { required: flag === "required" }) };
}

/** The `--arg` list as the prompt's arguments: a description or flag left out keeps the existing argument's. */
export function mergePromptArgs(specs: readonly PromptArgSpec[], existing: readonly CustomPromptArgument[] = []): CustomPromptArgument[] {
  return specs.map((a) => {
    const current = existing.find((e) => e.name === a.name);
    return { name: a.name, description: a.description ?? current?.description ?? null, required: a.required ?? current?.required ?? false };
  });
}

const signature = (p: CustomPromptDTO) => `${p.name}(${p.arguments.map((a) => (a.required ? a.name : `${a.name}?`)).join(", ")})`;

/** `scaffold prompt list | show | set | delete` over `/api/prompts` (PLAT-20). */
export async function runPromptCommand(ctx: CommandContext): Promise<boolean> {
  const [cmd, ...rest] = ctx.args;
  const v = ctx.values;
  if (cmd === "list" && rest.length === 0) {
    const all = await (await ctx.client()).get<CustomPromptDTO[]>("/api/prompts");
    ctx.print(all, () => table(all.map((p) => ({ prompt: signature(p), title: p.title, updated_by: p.updated_by, updated: minute(p.updated_at) }))));
    return true;
  }
  const [name] = rest;
  if (rest.length !== 1 || !name) return false;
  const client = await ctx.client();
  if (cmd === "show") {
    const p = await client.get<CustomPromptDTO>(`/api/prompts/${seg(name)}`);
    ctx.print(p, () =>
      [
        `# ${p.name}${p.title ? `: ${p.title}` : ""}, last edited by ${p.updated_by} at ${minute(p.updated_at)}`,
        ...(p.description ? [p.description] : []),
        "",
        "Arguments:",
        ...(p.arguments.length ? p.arguments.map((a) => `  ${a.name}${a.required ? " (required)" : ""}${a.description ? `: ${a.description}` : ""}`) : ["  (none)"]),
        "",
        p.body,
      ].join("\n"),
    );
  } else if (cmd === "set") {
    const specs = (v.arg ?? []).map(parsePromptArg);
    const body = await ctx.readText();
    let existing: CustomPromptDTO | undefined;
    try {
      existing = await client.get<CustomPromptDTO>(`/api/prompts/${seg(name)}`);
    } catch (e) {
      if (!(e instanceof ApiError && e.code === "NOT_FOUND")) throw e;
    }
    const p = await client.put<CustomPromptDTO>(`/api/prompts/${seg(name)}`, {
      title: v.title ?? existing?.title,
      description: v.description ?? existing?.description,
      arguments: mergePromptArgs(specs, existing?.arguments),
      body,
    });
    ctx.print(p, () => `${existing ? "Updated" : "Created"} the prompt ${p.name}(${p.arguments.map((a) => a.name).join(", ")}), ${p.body.length} chars. MCP clients list it on their next request.`);
  } else if (cmd === "delete") {
    const p = await client.delete<CustomPromptDTO>(`/api/prompts/${seg(name)}`);
    ctx.print(p, () => `Deleted the prompt ${p.name}. Its last text is in the activity log.`);
  } else return false;
  return true;
}
