import { useEffect, useState } from "react";
import { api, type PlaybookDTO, type PlaybooksDTO } from "../../api";
import { PlaybookEditor } from "./PlaybookEditor";
import type { Apply } from "./StatusList";

/**
 * The space's playbooks (TASKER-22), inside the Process section: the planning and review
 * conventions agents get in plan_goal, review_task and get_task. Shown to admins only, who alone may
 * change them (decisions.md D48).
 */
export function Playbooks({ spaceKey, tick, busy, apply, onError }: { spaceKey: string; tick: number; busy: boolean; apply: Apply; onError: (e: unknown) => void }) {
  /** The playbooks with the space they were loaded for, so another space's never show under this one. */
  const [loaded, setLoaded] = useState<PlaybooksDTO | null>(null);
  /** Bumped after each change, so the editors reload their history. */
  const [changes, setChanges] = useState(0);

  useEffect(() => {
    let ignore = false;
    api.playbooks(spaceKey).then(
      (p) => ignore || setLoaded(p),
      (e) => ignore || onError(e),
    );
    return () => {
      ignore = true;
    };
  }, [spaceKey, tick, changes]);

  /** Runs a save, reset or restore and shows the playbook as the server returns it. */
  const change = (fn: () => Promise<PlaybookDTO>) =>
    apply(fn, (pb) => {
      setLoaded((l) => l && { ...l, playbooks: l.playbooks.map((p) => (p.name === pb.name ? pb : p)) });
      setChanges((n) => n + 1);
    });

  const playbooks = loaded && loaded.space === spaceKey ? loaded.playbooks : null;
  return (
    <div className="playbooks">
      <h3>Playbooks</h3>
      <p className="settings-help small">The conventions agents follow when they plan and review work in this space. Changes apply to every agent's next prompt; earlier versions are kept below each one.</p>
      {/* Keyed by space too: a draft, or an open history, never carries over to another space's settings. */}
      {playbooks?.map((pb) => (
        <PlaybookEditor key={`${spaceKey}:${pb.name}`} spaceKey={spaceKey} playbook={pb} changes={changes} busy={busy} change={change} onError={onError} />
      ))}
    </div>
  );
}
