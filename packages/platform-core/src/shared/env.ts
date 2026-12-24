/**
 * Environment variables use the `SCAFFOLD_` prefix (docs/suite/decisions.md D18). The old `TASKER_`
 * names are no longer read (PLAT-21, the person's answer to instance.md §7): rename them.
 *
 * Deployment defaults (the Docker image's `ENV`) go under `SCAFFOLD_DEFAULT_<NAME>`, read last, so a
 * value the user sets wins over them in every process, `docker exec` included.
 */
export const ENV_PREFIX = "SCAFFOLD_";
export const DEFAULT_ENV_PREFIX = "SCAFFOLD_DEFAULT_";

/**
 * Reads `SCAFFOLD_<name>`, then `SCAFFOLD_DEFAULT_<name>`. A variable counts as set when it is
 * defined, even if empty (the same rule as the `??` reads this replaces).
 */
export function readEnv(name: string, env: NodeJS.ProcessEnv = process.env): string | undefined {
  return env[ENV_PREFIX + name] ?? env[DEFAULT_ENV_PREFIX + name];
}

/** The name of the variable `readEnv(name)` takes its value from, for error messages. */
export function envName(name: string, env: NodeJS.ProcessEnv = process.env): string {
  if (env[ENV_PREFIX + name] === undefined && env[DEFAULT_ENV_PREFIX + name] !== undefined) return DEFAULT_ENV_PREFIX + name;
  return ENV_PREFIX + name;
}
