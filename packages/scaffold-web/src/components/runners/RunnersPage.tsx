import { useEffect, useRef, useState } from "react";
import { api, type Overview, type RunDTO, type RunnerDTO, type RunQuestionDTO, type UsageSummaryDTO } from "../../api";
import type { RunnerClient } from "../../api/runners";
import { failureMessage } from "../../api-failure";
import { RunnerDetail } from "./RunnerDetail";
import { RunnerList } from "./RunnerList";
import { UsageOverview } from "./UsageOverview";

/** How often the screen rereads: heartbeats write no activity (D77), so the live tick alone wouldn't show a runner going offline. */
const POLL_MS = 30_000;

/** Where a failure came from: one of the screen's reads, or an assignment. */
type Source = "runners" | "usage" | "runs" | "questions" | "change";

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
 * Runners (RUN-7, docs/suite/runner.md §7): usage across sandboxes against the runners' budgets (RUN-12, `UsageOverview`), every runner with its status, and the selected one's page
 * (`RunnerDetail`). Anyone signed in reads it; admins assign and unassign spaces. Rereads on the live
 * tick and every 30 seconds.
 */
export function RunnersPage({ you, spaces, selected, onSelect, onOpenTask, tick, onAuthRequired, client = api }: Props) {
  const [runners, setRunners] = useState<RunnerDTO[] | null>(null);
  const [runs, setRuns] = useState<RunDTO[] | null>(null);
  const [usage, setUsage] = useState<UsageSummaryDTO | null>(null);
  const [questions, setQuestions] = useState<RunQuestionDTO[] | null>(null);
  // A failure per source, each cleared by that source's next success, so one recovering doesn't hide another still failing.
  const [errors, setErrors] = useState<Partial<Record<Source, string>>>({});
  const [busy, setBusy] = useState(false);
  const [poll, setPoll] = useState(0);
  const authRequired = useRef(onAuthRequired);
  authRequired.current = onAuthRequired;
  const report = (source: Source, text: string | null) => setErrors((es) => (es[source] === (text ?? undefined) ? es : { ...es, [source]: text ?? undefined }));
  const fail = (source: Source) => (e: unknown) => report(source, failureMessage(e, () => authRequired.current()));
  const ok = (source: Source) => report(source, null);

  useEffect(() => {
    const t = setInterval(() => setPoll((p) => p + 1), POLL_MS);
    return () => clearInterval(t);
  }, []);

  const current = runners?.find((r) => r.name === selected) ?? runners?.[0];
  const name = current?.name;
  // Only the latest load's answers are kept, so a slow read can't overwrite a newer one or a change.
  const latest = useRef(0);
  useEffect(() => {
    const n = ++latest.current;
    void client.runners().then(
      (rs) => n === latest.current && (setRunners(rs), ok("runners")),
      (e) => n === latest.current && fail("runners")(e),
    );
  }, [tick, poll, client]);
  // Usage against budgets (RUN-12) loads on its own, so a failure there doesn't hide the runners.
  useEffect(() => {
    let live = true;
    void client.runnerUsage().then((u) => live && (setUsage(u), ok("usage")), (e) => live && fail("usage")(e));
    return () => {
      live = false;
    };
  }, [tick, poll, client]);
  // A newly selected runner shows Loading, not the previous runner's lists.
  useEffect(() => (setRuns(null), setQuestions(null)), [name]);
  // Its open runs and its questions load apart, so one failing doesn't hide the other.
  useEffect(() => {
    if (!name) return;
    let live = true;
    void client.runnerOpenRuns(name).then((r) => live && (setRuns(r), ok("runs")), (e) => live && fail("runs")(e));
    void client.runnerQuestions(name).then((q) => live && (setQuestions(q), ok("questions")), (e) => live && fail("questions")(e));
    return () => {
      live = false;
    };
  }, [name, tick, poll, client]);

  const change = async (fn: () => Promise<RunnerDTO>) => {
    latest.current++;
    setBusy(true);
    ok("change");
    try {
      const saved = await fn();
      // A load that started while the change was in flight may have read the state before it: drop it.
      latest.current++;
      setRunners((rs) => rs?.map((r) => (r.id === saved.id ? saved : r)) ?? rs);
    } catch (e) {
      fail("change")(e);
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
        {Object.entries(errors).filter(([, text]) => text).map(([source, text]) => (
          <div key={source} className="banner error" role="alert" onClick={() => ok(source as Source)}>
            {text}
          </div>
        ))}
        {runners === null ? (
          !errors.runners && <div className="empty small">Loading…</div>
        ) : runners.length === 0 ? (
          <p className="settings-help">
            No runners yet. A runner registers itself with its agent token when it starts in a sandbox (<code>POST /api/runners</code>).
          </p>
        ) : (
          <>
            {usage && <UsageOverview usage={usage} onSelect={onSelect} />}
            <div className="runners-layout">
              <RunnerList runners={runners} selected={name} onSelect={onSelect} />
              {current && (
                <RunnerDetail
                  runner={current}
                  runs={runs}
                  questions={questions}
                  usage={usage?.runners.find((u) => u.runner.id === current.id) ?? null}
                  spaces={spaces}
                  admin={you?.role === "admin"}
                  busy={busy}
                  onAssign={(space) => change(() => client.assignRunnerSpace(current.name, space))}
                  onUnassign={(space) => change(() => client.unassignRunnerSpace(current.name, space))}
                  onOpenTask={onOpenTask}
                />
              )}
            </div>
          </>
        )}
      </div>
    </>
  );
}
