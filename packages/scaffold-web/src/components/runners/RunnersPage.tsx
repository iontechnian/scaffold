import { useEffect, useRef, useState } from "react";
import { api, type Overview, type RunDTO, type RunnerDTO, type RunQuestionDTO } from "../../api";
import type { RunnerClient } from "../../api/runners";
import { failureMessage } from "../../api-failure";
import { RunnerDetail } from "./RunnerDetail";
import { RunnerList } from "./RunnerList";

/** How often the screen rereads: heartbeats write no activity (D77), so the live tick alone wouldn't show a runner going offline. */
const POLL_MS = 30_000;

interface Props {
  you: Overview["you"] | undefined;
  /** The spaces an admin may assign (the overview's). */
  spaces: readonly { key: string; name: string }[];
  /** The selected runner's name, from the route; the first runner when none. */
  selected: string | undefined;
  onSelect: (name: string) => void;
  onOpenTask: (ref: string) => void;
  tick: number;
  onAuthRequired: () => void;
  /** The requests this screen makes; the app's `api` by default, a stub in stories. */
  client?: RunnerClient;
}

/**
 * Runners (RUN-7, docs/suite/runner.md §7): every runner with its status, and the selected one's page
 * (`RunnerDetail`). Anyone signed in reads it; admins assign and unassign spaces. Rereads on the live
 * tick and every 30 seconds.
 */
export function RunnersPage({ you, spaces, selected, onSelect, onOpenTask, tick, onAuthRequired, client = api }: Props) {
  const [runners, setRunners] = useState<RunnerDTO[] | null>(null);
  const [runs, setRuns] = useState<RunDTO[] | null>(null);
  const [questions, setQuestions] = useState<RunQuestionDTO[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [poll, setPoll] = useState(0);
  const authRequired = useRef(onAuthRequired);
  authRequired.current = onAuthRequired;
  const fail = (e: unknown) => setError(failureMessage(e, () => authRequired.current()));

  useEffect(() => {
    const t = setInterval(() => setPoll((p) => p + 1), POLL_MS);
    return () => clearInterval(t);
  }, []);

  const current = runners?.find((r) => r.name === selected) ?? runners?.[0];
  const name = current?.name;
  // Only the latest load's answers are kept, so a slow read can't overwrite a newer one.
  const latest = useRef(0);
  useEffect(() => {
    const n = ++latest.current;
    void client.runners().then((rs) => n === latest.current && setRunners(rs), (e) => n === latest.current && fail(e));
  }, [tick, poll, client]);
  // A newly selected runner shows Loading, not the previous runner's lists.
  useEffect(() => (setRuns(null), setQuestions(null)), [name]);
  useEffect(() => {
    if (!name) return;
    let live = true;
    void Promise.all([client.runnerOpenRuns(name), client.runnerQuestions(name)]).then(
      ([r, q]) => live && (setRuns(r), setQuestions(q)),
      (e) => live && fail(e),
    );
    return () => {
      live = false;
    };
  }, [name, tick, poll, client]);

  const change = async (fn: () => Promise<RunnerDTO>) => {
    latest.current++;
    setBusy(true);
    setError(null);
    try {
      const saved = await fn();
      setRunners((rs) => rs?.map((r) => (r.id === saved.id ? saved : r)) ?? rs);
    } catch (e) {
      fail(e);
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <header className="topbar">
        <div className="crumbs">
          <h1>Runners</h1>
        </div>
      </header>
      <div className="settings runners">
        {error && (
          <div className="banner error" role="alert" onClick={() => setError(null)}>
            {error}
          </div>
        )}
        {runners === null ? (
          !error && <div className="empty small">Loading…</div>
        ) : runners.length === 0 ? (
          <p className="settings-help">
            No runners yet. A runner registers itself with its agent token when it starts in a sandbox (<code>POST /api/runners</code>).
          </p>
        ) : (
          <div className="runners-layout">
            <RunnerList runners={runners} selected={name} onSelect={onSelect} />
            {current && (
              <RunnerDetail
                runner={current}
                runs={runs}
                questions={questions}
                spaces={spaces}
                admin={you?.role === "admin"}
                busy={busy}
                onAssign={(space) => change(() => client.assignRunnerSpace(current.name, space))}
                onUnassign={(space) => change(() => client.unassignRunnerSpace(current.name, space))}
                onOpenTask={onOpenTask}
              />
            )}
          </div>
        )}
      </div>
    </>
  );
}
