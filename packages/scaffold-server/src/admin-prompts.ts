// `scaffold-admin prompt ...`: custom MCP prompts (TASKER-21). Kept apart from admin.ts so the CLI's
// groups stay one dispatch line each there.
import { ScaffoldError, invalid } from "@scaffold/platform-core";
import type { CustomPromptArgumentInput, Services } from "@scaffold/tasker-core";

export const PROMPT_USAGE = `  scaffold-admin prompt list                           Custom MCP prompts
  scaffold-admin prompt show <name>                    A prompt's arguments and body
  scaffold-admin prompt set <name> --file prompt.md [--title ...] [--description ...] [--arg name[:description][:required]]...
      Create or replace a prompt. Each {{name}} in the body must be a declared --arg, and each
      --arg must appear in the body. Use --file - (or pipe without --file) to read stdin.
      e.g. scaffold-admin prompt set triage_bug --file triage.md --arg "task:Task ref:required"
      A last segment that is exactly "required" or "optional" (lowercase) is the flag; anything
      else is part of the description. On an existing prompt the --arg list replaces its
      arguments, but an --arg that leaves out the description or the flag keeps that argument's
      current one (--arg task keeps "Task ref" and required). --title and --description left
      out keep the current ones.
  scaffold-admin prompt delete <name>                  Remove a prompt
  Custom prompts are listed by MCP clients next to plan_goal and review_task: over HTTP from the
  next request, over stdio after a reconnect. An edited body applies on the next call.`;

/** The options `prompt set` adds to the CLI's parser. */
export const PROMPT_OPTIONS = {
  title: { type: "string" },
  description: { type: "string" },
  arg: { type: "string", multiple: true },
} as const;

/** An `--arg` as given: the description and the flag are undefined when left out, so `prompt set` can keep the current ones. */
export interface PromptArgSpec {
  name: string;
  description?: string;
  required?: boolean;
}

/**
 * `--arg name[:description][:required|:optional]`. Only a last segment that is exactly `required`
 * or `optional` (lowercase) is the flag; any other text, `Required` included, is description, and
 * colons inside the description are kept.
 */
export function parsePromptArg(spec: string): PromptArgSpec {
  const parts = spec.split(":");
  const name = parts.shift()!.trim();
  if (!name) throw invalid(`--arg "${spec}" has no name.`, 'Write --arg name[:description][:required], e.g. --arg "task:Task ref:required".');
  const last = parts.at(-1)?.trim();
  const flag = last === "required" || last === "optional" ? last : undefined;
  if (flag) parts.pop();
  const description = parts.join(":").trim();
  return { name, ...(description && { description }), ...(flag && { required: flag === "required" }) };
}

/** The `--arg` list as the prompt's arguments: a description or flag left out keeps the existing argument's (TASKER-21 review). */
export function mergePromptArgs(specs: readonly PromptArgSpec[], existing: readonly CustomPromptArgumentInput[] = []): CustomPromptArgumentInput[] {
  return specs.map((a) => {
    const current = existing.find((e) => e.name === a.name.trim());
    return { name: a.name, description: a.description ?? current?.description ?? null, required: a.required ?? current?.required ?? false };
  });
}

export interface PromptCommandOptions {
  title?: string;
  description?: string;
  arg?: string[];
  /** Reads the body from --file or stdin. */
  readBody: () => Promise<string>;
}

type Out = (line: string) => void;

/** Runs `prompt <cmd> [name]`; returns false when the command isn't one of the prompt commands. */
export async function runPromptCommand(svc: { services: Pick<Services, "customPrompts"> }, cmd: string | undefined, name: string | undefined, opts: PromptCommandOptions, out: Out = console.log): Promise<boolean> {
  const prompts = svc.services.customPrompts;
  if (cmd === "list") {
    const all = await prompts.listPrompts();
    if (!all.length) out("(none)");
    for (const p of all) out(`${p.name}(${p.arguments.map((a) => (a.required ? a.name : `${a.name}?`)).join(", ")})${p.title ? `  ${p.title}` : ""}  [${p.updated_by}, ${p.updated_at.slice(0, 16)}]`);
  } else if (cmd === "show" && name) {
    const p = await prompts.getPrompt(name);
    out(`# ${p.name}${p.title ? `: ${p.title}` : ""}, last edited by ${p.updated_by} at ${p.updated_at.slice(0, 16)}`);
    if (p.description) out(p.description);
    out("\nArguments:");
    if (!p.arguments.length) out("  (none)");
    for (const a of p.arguments) out(`  ${a.name}${a.required ? " (required)" : ""}${a.description ? `: ${a.description}` : ""}`);
    out(`\n${p.body}`);
  } else if (cmd === "set" && name) {
    const body = await opts.readBody();
    let existing: Awaited<ReturnType<typeof prompts.getPrompt>> | undefined;
    try {
      existing = await prompts.getPrompt(name);
    } catch (err) {
      if (!(err instanceof ScaffoldError && err.code === "NOT_FOUND")) throw err;
    }
    const p = await prompts.setPrompt({
      name,
      // Flags left out keep the prompt's current title and description.
      title: opts.title ?? existing?.title,
      description: opts.description ?? existing?.description,
      arguments: mergePromptArgs((opts.arg ?? []).map(parsePromptArg), existing?.arguments),
      body,
    });
    out(`${existing ? "Updated" : "Created"} the prompt ${p.name}(${p.arguments.map((a) => a.name).join(", ")}), ${p.body.length} chars. MCP clients list it on their next HTTP request, or after reconnecting over stdio.`);
  } else if (cmd === "delete" && name) {
    const p = await prompts.deletePrompt(name);
    out(`Deleted the prompt ${p.name}. Its last text is in the activity log.`);
  } else {
    return false;
  }
  return true;
}
