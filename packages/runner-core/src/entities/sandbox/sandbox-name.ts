import { invalid } from "@scaffold/platform-core";

const NAME = /^[a-z0-9](?:[a-z0-9-]{0,62}[a-z0-9])?$/;

/** The rule for a sandbox definition's name, for hints and the shape's description (the runner-name rule). */
export const SANDBOX_NAME_RULE = "lowercase letters, digits and hyphens, 1 to 64 characters, starting and ending with a letter or digit (e.g. scaffold)";

/** A definition's name as stored: trimmed and lowercase. VALIDATION for anything else than the rule allows. */
export function sandboxName(input: string): string {
  const name = input.trim().toLowerCase();
  if (!NAME.test(name)) throw invalid(`"${input}" is not a sandbox name.`, `Use ${SANDBOX_NAME_RULE}.`);
  return name;
}

/** Whether a string can be a definition's name (no error), for parsing references. */
export const isSandboxName = (s: string) => NAME.test(s);
