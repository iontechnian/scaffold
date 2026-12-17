import type { RunDTO, RunnerDTO, RunnerUsageDTO, RunQuestionDTO } from "../../api";
import { RunnerQuestions } from "./RunnerQuestions";
import { RunnerSpaces } from "./RunnerSpaces";
import { RunnerSummary } from "./RunnerSummary";
import { RunnerWork } from "./RunnerWork";

interface Props {
  runner: RunnerDTO;
  /** Its open runs and questions; null while they load. */
  runs: readonly RunDTO[] | null;
  questions: readonly RunQuestionDTO[] | null;
  /** Its usage and budgets (RUN-12); null while it loads. */
  usage?: RunnerUsageDTO | null;
  /** The spaces an admin may assign. */
  spaces: readonly { key: string; name: string }[];
  admin: boolean;
  busy: boolean;
  onAssign: (space: string) => void;
  onUnassign: (space: string) => void;
  onOpenTask: (ref: string) => void;
}

/** One runner's page (runner.md §7): its facts, spaces, current work, PRs waiting for the person and open questions. */
export function RunnerDetail({ runner, runs, questions, usage = null, spaces, admin, busy, onAssign, onUnassign, onOpenTask }: Props) {
  return (
    <div className="runner-detail">
      <RunnerSummary runner={runner} />
      <RunnerSpaces runner={runner} spaces={spaces} admin={admin} busy={busy} onAssign={onAssign} onUnassign={onUnassign} />
      {runs === null ? <div className="empty small">Loading…</div> : <RunnerWork runs={runs} onOpenTask={onOpenTask} usage={usage} />}
      {questions !== null && <RunnerQuestions questions={questions} onOpenTask={onOpenTask} />}
    </div>
  );
}
