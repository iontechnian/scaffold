import type { RunDTO } from "../../api";
import { splitOpenRuns } from "../../runs/run-display";
import { OpenRunRow } from "./OpenRunRow";

interface Props {
  /** The runner's open runs (`active` and `waiting`). */
  runs: readonly RunDTO[];
  onOpenTask: (ref: string) => void;
}

/**
 * What a runner is working on, and the PRs it handed to the person (D75): with `runner_merges_prs` off,
 * a run waits with its PR open, kept mergeable, until the person merges it.
 */
export function RunnerWork({ runs, onOpenTask }: Props) {
  const { working, waiting } = splitOpenRuns(runs);
  return (
    <>
      <section className="settings-section">
        <h2>Working on</h2>
        {working.length ? (
          <ul className="run-list">
            {working.map((r) => (
              <OpenRunRow key={r.id} run={r} onOpenTask={onOpenTask} />
            ))}
          </ul>
        ) : (
          <p className="settings-help small">Nothing right now.</p>
        )}
      </section>
      <section className="settings-section">
        <h2>Pull requests waiting for you</h2>
        <p className="settings-help">Handed over for review: merge them on GitHub, or comment and move the task back to To Do for a follow-up build.</p>
        {waiting.length ? (
          <ul className="run-list">
            {waiting.map((r) => (
              <OpenRunRow key={r.id} run={r} onOpenTask={onOpenTask} />
            ))}
          </ul>
        ) : (
          <p className="settings-help small">None.</p>
        )}
      </section>
    </>
  );
}
