import { invalid } from "./errors.js";

/** Validate an ISO-8601 date/datetime input and return it as a full ISO timestamp. */
export function normalizeDate(value: string | null | undefined, field: string): string | null | undefined {
  if (value === undefined || value === null) return value;
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) {
    throw invalid(`Invalid date for ${field}: "${value}".`, 'Use ISO-8601, e.g. "2026-11-20" or "2026-11-20T17:00:00Z".');
  }
  return d.toISOString();
}
