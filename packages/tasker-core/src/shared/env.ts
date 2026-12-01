/**
 * Environment variables use the `SCAFFOLD_` prefix (docs/suite/decisions.md D18). The old `TASKER_`
 * names are still read as a fallback, and each entry point prints one deprecation line at startup
 * (`legacyEnvNotice()`) when it had to use one. New variables only get the new prefix.
 */
export const ENV_PREFIX = "SCAFFOLD_";
export const LEGACY_ENV_PREFIX = "TASKER_";

const legacyUsed = new Set<string>();

/**
 * Reads `SCAFFOLD_<name>`, falling back to `TASKER_<name>`. A variable counts as set when it is
 * defined, even if empty (the same rule as the `??` reads this replaces).
 */
export function readEnv(name: string, env: NodeJS.ProcessEnv = process.env): string | undefined {
  const current = env[ENV_PREFIX + name];
  if (current !== undefined) return current;
  const legacy = env[LEGACY_ENV_PREFIX + name];
  if (legacy !== undefined) legacyUsed.add(name);
  return legacy;
}

/** The deprecation line for the old names read so far, or null when none was used. */
export function legacyEnvNotice(): string | null {
  if (!legacyUsed.size) return null;
  const names = [...legacyUsed].sort();
  const pairs = names.map((n) => `${LEGACY_ENV_PREFIX}${n} -> ${ENV_PREFIX}${n}`).join(", ");
  return `Deprecated environment variable${names.length === 1 ? "" : "s"}: ${pairs}. The ${LEGACY_ENV_PREFIX} names still work for now but will be removed; rename them.`;
}

/** Forgets which old names were read (tests). */
export function resetLegacyEnvUsage(): void {
  legacyUsed.clear();
}
