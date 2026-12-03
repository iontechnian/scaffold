import { invalid } from "@scaffold/platform-core";
import { BUILTIN_PROMPT_NAMES } from "./builtin-prompt-names.js";
import type { CustomPromptArgument } from "./custom-prompt.dto.js";
import type { CustomPromptArgumentInput, SetCustomPromptInput } from "./custom-prompt.shapes.js";
import { placeholders } from "./prompt-template.js";

const NAME = /^[a-z][a-z0-9_]{1,39}$/;
const ARG_NAME = /^[a-z][a-z0-9_]{0,39}$/;
export const MAX_PROMPT_BODY = 20_000;
const MAX_ARGUMENTS = 20;

/** A prompt name as stored: trimmed, lowercase, matching NAME and not a built-in prompt's. */
export function customPromptName(raw: string): string {
  const name = raw.trim().toLowerCase();
  if (!NAME.test(name)) {
    throw invalid(`Invalid prompt name "${raw}".`, 'Use 2 to 40 lowercase letters, digits or underscores, starting with a letter, e.g. "triage_bug".');
  }
  if (BUILTIN_PROMPT_NAMES.includes(name)) {
    throw invalid(`"${name}" is a built-in prompt.`, `Pick another name; built-in prompts (${BUILTIN_PROMPT_NAMES.join(", ")}) are customised through playbooks (scaffold-admin playbook ...).`);
  }
  return name;
}

function argument(a: CustomPromptArgumentInput): CustomPromptArgument {
  const name = a.name.trim();
  if (!ARG_NAME.test(name)) {
    throw invalid(`Invalid argument name "${a.name}".`, 'Use up to 40 lowercase letters, digits or underscores, starting with a letter, e.g. "task".');
  }
  const description = a.description?.trim() || null;
  if (description && description.length > 500) throw invalid(`The description of argument "${name}" is too long (max 500 characters).`, "Shorten it; clients show it next to the argument.");
  return { name, description, required: a.required ?? false };
}

/**
 * Checks a prompt definition: the name (see `customPromptName`), the arguments (valid, distinct
 * names), the body (not empty, at most 20000 characters) and that the two match: every `{{arg}}`
 * in the body is declared and every declared argument is used.
 */
export function checkCustomPrompt(input: SetCustomPromptInput): { name: string; title: string | null; description: string | null; arguments: CustomPromptArgument[]; body: string } {
  const name = customPromptName(input.name);
  const body = input.body.trim();
  if (!body) throw invalid("Prompt body is empty.", "Pass the prompt text, with a {{name}} placeholder for each argument.");
  if (body.length > MAX_PROMPT_BODY) throw invalid(`Prompt body is too long (${body.length} characters, max ${MAX_PROMPT_BODY}).`, "Shorten it; agents read the whole text on every call.");
  if (input.arguments.length > MAX_ARGUMENTS) throw invalid(`Too many arguments (${input.arguments.length}, max ${MAX_ARGUMENTS}).`, "Combine related inputs into fewer arguments.");
  const args = input.arguments.map(argument);
  const declared = args.map((a) => a.name);
  const twice = declared.find((n, i) => declared.indexOf(n) !== i);
  if (twice) throw invalid(`Argument "${twice}" is declared twice.`, "Declare each argument once.");
  const used = placeholders(body);
  const unknown = used.filter((n) => !declared.includes(n));
  if (unknown.length) {
    throw invalid(
      `The body uses ${unknown.map((n) => `{{${n}}}`).join(", ")}, which ${unknown.length === 1 ? "is not a declared argument" : "are not declared arguments"}.`,
      `Declare ${unknown.length === 1 ? "it" : "them"} as an argument (scaffold-admin prompt set ... --arg ${unknown[0]}), or fix the placeholder. Declared: ${declared.join(", ") || "(none)"}.`,
    );
  }
  const unused = declared.filter((n) => !used.includes(n));
  if (unused.length) {
    throw invalid(`Argument${unused.length === 1 ? "" : "s"} ${unused.join(", ")} ${unused.length === 1 ? "is" : "are"} declared but not used in the body.`, `Add ${unused.map((n) => `{{${n}}}`).join(", ")} where the value belongs, or drop the argument.`);
  }
  const title = input.title?.trim() || null;
  const description = input.description?.trim() || null;
  if (title && title.length > 200) throw invalid("Prompt title is too long (max 200 characters).", "Use a short title; put details in the description.");
  if (description && description.length > 1000) throw invalid("Prompt description is too long (max 1000 characters).", "Keep it to what the prompt does; the body holds the rest.");
  return { name, title, description, arguments: args, body };
}
