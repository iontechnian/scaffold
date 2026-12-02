import { ScaffoldError } from "../shared/errors.js";

/**
 * Merges each part's services into one object, throwing if two parts use the same key. Runs for
 * every scope, so `Scaffold.open` (which builds the first scope) fails before anything is served.
 */
export function mergeServices(parts: readonly { name: string; services: object }[]): Record<string, unknown> {
  const merged: Record<string, unknown> = {};
  const owner = new Map<string, string>();
  for (const { name, services } of parts) {
    for (const [key, service] of Object.entries(services)) {
      const taken = owner.get(key);
      if (taken !== undefined) {
        throw new ScaffoldError(
          "CONFLICT",
          `Service key "${key}" is used by both ${taken} and ${name}.`,
          "Rename the key in one module's createServices; every key in scaffold.services must be unique.",
        );
      }
      owner.set(key, name);
      merged[key] = service;
    }
  }
  return merged;
}
