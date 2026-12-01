/**
 * Environment variables use the `SCAFFOLD_` prefix (docs/suite/decisions.md D18). The old `TASKER_`
 * names are still read as a fallback, and each entry point prints one notice at startup
 * (`legacyEnvNotice()`) when it had to use one, or when both names are set to different values.
 * New variables only get the new prefix.
 *
 * Deployment defaults (the Docker image's `ENV`) go under `SCAFFOLD_DEFAULT_<NAME>`, read last, so a
 * value the user sets under either name wins over them in every process, `docker exec` included.
 */
export const ENV_PREFIX = "SCAFFOLD_";
export const LEGACY_ENV_PREFIX = "TASKER_";
export const DEFAULT_ENV_PREFIX = "SCAFFOLD_DEFAULT_";

const legacyUsed = new Set<string>();
const conflicts = new Set<string>();

/**
 * Reads `SCAFFOLD_<name>`, falling back to `TASKER_<name>`, then `SCAFFOLD_DEFAULT_<name>`. A
 * variable counts as set when it is defined, even if empty (the same rule as the `??` reads this
 * replaces).
 */
export function readEnv(name: string, env: NodeJS.ProcessEnv = process.env): string | undefined {
  const current = env[ENV_PREFIX + name];
  const legacy = env[LEGACY_ENV_PREFIX + name];
  if (current !== undefined) {
    if (legacy !== undefined && legacy !== current) conflicts.add(name);
    return current;
  }
  if (legacy !== undefined) {
    legacyUsed.add(name);
    return legacy;
  }
  return env[DEFAULT_ENV_PREFIX + name];
}

/** The name of the variable `readEnv(name)` takes its value from, for error messages. */
export function envName(name: string, env: NodeJS.ProcessEnv = process.env): string {
  if (env[ENV_PREFIX + name] === undefined && env[LEGACY_ENV_PREFIX + name] !== undefined) return LEGACY_ENV_PREFIX + name;
  if (env[ENV_PREFIX + name] === undefined && env[DEFAULT_ENV_PREFIX + name] !== undefined) return DEFAULT_ENV_PREFIX + name;
  return ENV_PREFIX + name;
}

/**
 * The startup notice about old names read so far (one line each for deprecated and for ignored
 * names), or null when there is nothing to say. Values are never printed: they may hold passwords.
 */
export function legacyEnvNotice(): string | null {
  const lines: string[] = [];
  if (legacyUsed.size) {
    const names = [...legacyUsed].sort();
    const pairs = names.map((n) => `${LEGACY_ENV_PREFIX}${n} -> ${ENV_PREFIX}${n}`).join(", ");
    lines.push(
      `Deprecated environment variable${names.length === 1 ? "" : "s"}: ${pairs}. The ${LEGACY_ENV_PREFIX} names still work for now but will be removed; rename them.`,
    );
  }
  if (conflicts.size) {
    const names = [...conflicts].sort();
    const pairs = names.map((n) => `${LEGACY_ENV_PREFIX}${n} (${ENV_PREFIX}${n} is used)`).join(", ");
    lines.push(
      `Ignored environment variable${names.length === 1 ? "" : "s"}: ${pairs}. Both names are set to different values and the ${ENV_PREFIX} one wins; set only the ${ENV_PREFIX} name.`,
    );
  }
  return lines.length ? lines.join("\n") : null;
}

/** Forgets which old names were read (tests). */
export function resetLegacyEnvUsage(): void {
  legacyUsed.clear();
  conflicts.clear();
}
