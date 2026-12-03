import type { EvidenceDTO } from "../api";

/** How many lines a run's output has (a trailing newline doesn't start another). */
export function outputLines(output: string): number {
  if (!output) return 0;
  const n = output.split("\n").length;
  return output.endsWith("\n") ? n - 1 : n;
}

/** The record's test runs counted by outcome, for its card's header. */
export function testTally(record: Pick<EvidenceDTO, "sections">): { passed: number; failed: number } {
  let passed = 0;
  let failed = 0;
  for (const s of record.sections) if (s.kind === "test_run") s.passed ? passed++ : failed++;
  return { passed, failed };
}
