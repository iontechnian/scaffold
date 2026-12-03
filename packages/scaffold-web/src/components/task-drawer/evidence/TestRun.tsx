import type { EvidenceSectionDTO } from "../../../api";
import { assetState } from "../../../task-evidence/evidence-assets";
import { outputLines } from "../../../task-evidence/test-output";

type TestRunSection = Extract<EvidenceSectionDTO, { kind: "test_run" }>;

/**
 * A command that was run: a pass/fail badge, the command and its one-line summary on one row, so a
 * list of runs reads at a glance; the output collapsed in a scrollable monospaced block, and the full
 * log (when the agent uploaded one) opened through its signed URL.
 */
export function TestRun({ run }: { run: TestRunSection }) {
  const lines = run.output ? outputLines(run.output) : 0;
  const log = run.output_asset;
  const logState = log ? assetState(log) : null;
  return (
    <div className={`evidence-test ${run.passed ? "passed" : "failed"}`}>
      <div className="evidence-test-head">
        <span className={`evidence-badge ${run.passed ? "passed" : "failed"}`}>{run.passed ? "Passed" : "Failed"}</span>
        <code className="evidence-command" title={run.command}>
          {run.command}
        </code>
        {run.exit_code !== null && <span className="muted small">exit {run.exit_code}</span>}
      </div>
      {run.summary && <div className="evidence-test-summary">{run.summary}</div>}
      {(run.output || log) && (
        <div className="evidence-test-more">
          {run.output && (
            <details className="evidence-output">
              <summary>
                Output · {lines} {lines === 1 ? "line" : "lines"}
                {run.output_truncated && " (the last 64 KB)"}
              </summary>
              <pre>{run.output}</pre>
            </details>
          )}
          {log &&
            (logState === "pending" ? (
              <span className="muted small">Full log uploading…</span>
            ) : log.content_url && logState !== "failed" && logState !== "missing" ? (
              <a className="link small" href={log.content_url} target="_blank" rel="noreferrer">
                Full log{log.filename ? ` (${log.filename})` : ""}
              </a>
            ) : (
              <span className="muted small">Full log not available</span>
            ))}
        </div>
      )}
    </div>
  );
}
