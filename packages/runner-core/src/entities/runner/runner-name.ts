import { invalid } from "@scaffold/platform-core";

const NAME = /^[a-z0-9](?:[a-z0-9-]{0,62}[a-z0-9])?$/;

/** The rule for a runner's name, for hints and the shape's description. */
export const RUNNER_NAME_RULE = "lowercase letters, digits and hyphens, 1 to 64 characters, starting and ending with a letter or digit (e.g. sandbox-1)";

/** A runner's name as stored: trimmed and lowercase. VALIDATION for anything else than the rule allows. */
export function runnerName(input: string): string {
  const name = input.trim().toLowerCase();
  if (!NAME.test(name)) throw invalid(`"${input}" is not a runner name.`, `Use ${RUNNER_NAME_RULE}.`);
  return name;
}

/** Whether a string can be a runner's name (no error), for parsing references. */
export const isRunnerName = (s: string) => NAME.test(s);
