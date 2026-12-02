import { envName, invalid, readEnv } from "@scaffold/platform-core";

/** The most `create_asset` takes inline, in bytes of UTF-8 (docs/suite/docs.md §4). */
export const MAX_INLINE_TEXT_BYTES = 256 * 1024;

/** `SCAFFOLD_MAX_UPLOAD_MB` when unset. */
export const DEFAULT_MAX_UPLOAD_MB = 100;

/**
 * The largest file stored, in bytes: `SCAFFOLD_MAX_UPLOAD_MB` (megabytes of 1024 * 1024 bytes,
 * default 100). Read on each call (it is cheap), so a bad value fails the file operation with a
 * VALIDATION error naming the variable, not the process.
 */
export function maxUploadBytes(env: NodeJS.ProcessEnv = process.env): number {
  const raw = readEnv("MAX_UPLOAD_MB", env)?.trim();
  if (!raw) return DEFAULT_MAX_UPLOAD_MB * 1024 * 1024;
  const mb = Number(raw);
  // Sizes are stored in an integer column (int4 on Postgres), so files stay below 2 GiB.
  if (!/^\d+(\.\d+)?$/.test(raw) || !(mb > 0) || mb >= 2048) {
    throw invalid(`${envName("MAX_UPLOAD_MB", env)} is "${raw}", not a size in megabytes.`, `Set ${envName("MAX_UPLOAD_MB", env)} to a number of megabytes above 0 and below 2048 (default ${DEFAULT_MAX_UPLOAD_MB}), then restart.`);
  }
  return Math.floor(mb * 1024 * 1024);
}

/** "1.2 MB", "340 KB", "12 bytes": sizes in activity summaries and error messages. */
export function formatBytes(n: number): string {
  if (n < 1024) return `${n} byte${n === 1 ? "" : "s"}`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(n < 10 * 1024 ? 1 : 0)} KB`;
  return `${(n / (1024 * 1024)).toFixed(1)} MB`;
}
