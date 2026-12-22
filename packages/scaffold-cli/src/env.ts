/**
 * platform-core's `readEnv` (`shared/env.ts`), repeated here because the CLI installs on its own,
 * without the core packages (decisions.md D89 (1)); `test/env.test.ts` checks the two agree. Reads
 * `SCAFFOLD_<name>`, falling back to `TASKER_<name>`, then `SCAFFOLD_DEFAULT_<name>`; a variable
 * counts as set when it is defined, even if empty.
 */
export function readEnv(name: string, env: NodeJS.ProcessEnv): string | undefined {
  return env[`SCAFFOLD_${name}`] ?? env[`TASKER_${name}`] ?? env[`SCAFFOLD_DEFAULT_${name}`];
}
