// Reads a `vitest run` output (with NO_COLOR) for the test count and the failing tests' report.

/** { passed, failed } from the `Tests  1 failed | 18 passed (19)` line, or null if there is none. */
export function testCounts(output) {
  const line = output.split(/\r?\n/).find((l) => /^\s*Tests\s{2,}/.test(l));
  if (!line) return null;
  const num = (word) => Number(line.match(new RegExp(`(\\d+) ${word}`))?.[1] ?? 0);
  return { passed: num("passed"), failed: num("failed") };
}

/**
 * The part of the output about failures: from vitest's first `Failed Tests`, `Failed Suites` or
 * `Unhandled Errors` banner up to the summary. null when there is no such banner (a crash before
 * vitest reported anything), so the caller falls back to the output's tail.
 */
export function failureReport(output) {
  const lines = output.split(/\r?\n/);
  const start = lines.findIndex((l) => /⎯\s(Failed Tests|Failed Suites|Unhandled Errors?)\b/.test(l));
  if (start < 0) return null;
  let end = lines.findIndex((l, i) => i > start && /^\s*Test Files\s{2,}/.test(l));
  if (end < 0) end = lines.length;
  return lines.slice(start, end).join("\n").trimEnd();
}
