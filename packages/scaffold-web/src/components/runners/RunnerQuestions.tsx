import type { RunQuestionDTO } from "../../api";
import { Markdown, timeAgo } from "../../util";

interface Props {
  questions: readonly RunQuestionDTO[];
  onOpenTask: (ref: string) => void;
}

/**
 * A runner's open questions (runner.md §4): the tasks it parked in review with a `question` comment.
 * Answer one on the task, then move it back to To Do so the runner picks it up again.
 */
export function RunnerQuestions({ questions, onOpenTask }: Props) {
  return (
    <section className="settings-section">
      <h2>Open questions</h2>
      {questions.length ? (
        <>
          <p className="settings-help">Answer on the task, then move it back to To Do for the runner to carry on.</p>
          <ul className="run-list">
            {questions.map((q) => (
              <li key={q.run.id} className="run-row question-row">
                <div className="run-row-head">
                  <button className="link run-task" onClick={() => onOpenTask(q.task.ref)}>
                    <span className="ref">{q.task.ref}</span> {q.task.title}
                  </button>
                  <span className="spacer" />
                  <span className="muted small">{q.task.status}</span>
                </div>
                {q.question ? (
                  <>
                    <Markdown className="question-body" text={q.question.body} />
                    <div className="run-row-meta muted">
                      {q.question.author} · {timeAgo(q.question.created_at)} · attempt {q.run.attempt}
                    </div>
                  </>
                ) : (
                  <div className="run-row-meta muted">Parked after attempt {q.run.attempt}; see the task's comments.</div>
                )}
              </li>
            ))}
          </ul>
        </>
      ) : (
        <p className="settings-help small">None.</p>
      )}
    </section>
  );
}
