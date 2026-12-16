import { useEffect, useState } from "react";
import { api, type RunDTO, type TaskDetail } from "../../api";
import type { RunClient } from "../../api/runs";
import { failureMessage } from "../../api-failure";
import { Section } from "../task-drawer/Section";
import { RunCard } from "./RunCard";

interface Props {
  task: Pick<TaskDetail, "id">;
  /** Bumped by the drawer's live refresh, to reread. */
  tick: number;
  onAuthRequired?: () => void;
  /** The requests this section makes; the app's `api` by default, a stub in stories. */
  client?: RunClient;
}

/** The task drawer's Runs section (RUN-7, runner.md §7): the task's runs, newest attempt first. Hidden when it has none. */
export function TaskRuns({ task, tick, onAuthRequired, client = api }: Props) {
  const [runs, setRuns] = useState<RunDTO[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    client.taskRuns(task.id).then(
      (r) => live && (setRuns(r), setError(null)),
      (e) => live && setError(failureMessage(e, onAuthRequired)),
    );
    return () => {
      live = false;
    };
  }, [task.id, tick, client]);
  if (error) return <Section title="Runs"><div className="banner error">{error}</div></Section>;
  if (!runs?.length) return null;
  return (
    <Section title={`Runs · ${runs.length}`}>
      <ul className="run-list">
        {[...runs].reverse().map((r) => (
          <RunCard key={r.id} run={r} />
        ))}
      </ul>
    </Section>
  );
}
