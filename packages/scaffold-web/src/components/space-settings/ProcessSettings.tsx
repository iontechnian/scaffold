import { useEffect, useState } from "react";
import { api, type ProcessSettingDTO } from "../../api";
import { Playbooks } from "./Playbooks";
import type { Apply } from "./StatusList";

/** What each setting is called here; the server's description explains it to agents. */
const LABELS: Record<string, { label: string; help: string }> = {
  evidence_required_for_review: {
    label: "Require evidence before review",
    help: "Moving a task to a review status needs at least one current evidence record whose uploads have finished. Agents are blocked until they add it; people can move a task anyway, and the override is logged.",
  },
  new_tasks_start_in_backlog: {
    label: "New tasks start in Backlog",
    help: "Tasks created without a status (by agents, from the board's new-task box, or as subtasks) start in this space's first backlog status instead of its first todo status. A status chosen when creating the task is kept. Spaces without a backlog status are unaffected.",
  },
  // GitHub's (GH-8, decisions.md D67): they come from github-core through Tasker's needs.
  pr_opened_moves_to_review: {
    label: "Move tasks to review when their pull request opens",
    help: "When a linked pull request is open and not a draft, GitHub moves the task from backlog, to do or in progress to this space's first review status. With evidence required, it leaves a comment instead until the task has evidence.",
  },
  pr_merged_moves_to_done: {
    label: "Move tasks to done when their pull requests merge",
    help: "When every pull request linked to a task is merged or closed, and at least one merged, GitHub moves the task to this space's first done status. A pull request closed without merging leaves a comment.",
  },
  // The runner module's (RUN-3, decisions.md D75), after GitHub's.
  runner_merges_prs: {
    label: "Runners merge their pull requests",
    help: "Off (the default): a runner reviews and fixes its pull request, then hands it to you with the task in review, keeps it mergeable while it waits, and you merge. On: the runner merges once CI is green, the review's findings are resolved and any required evidence is there.",
  },
};

const from = (s: ProcessSettingDTO) => (s.source === "space" ? "Set for this space" : s.source === "instance" ? "Inherited from the instance-wide setting" : "Default");

interface Props {
  spaceKey: string;
  tick: number;
  busy: boolean;
  /** Whether the caller is an admin: only admins see the playbook editors (TASKER-22). */
  admin: boolean;
  apply: Apply;
  onError: (e: unknown) => void;
}

/** The Process section of space settings: switches on the space's process, such as the evidence gate (TASKER-38) and where new tasks start (SCAFF-4), and for admins its playbooks (TASKER-22). */
export function ProcessSettings({ spaceKey, tick, busy, admin, apply, onError }: Props) {
  const [settings, setSettings] = useState<ProcessSettingDTO[] | null>(null);

  useEffect(() => {
    api.processSettings(spaceKey).then((p) => setSettings(p.settings), onError);
  }, [spaceKey, tick]);

  const set = (name: string, value: boolean | null) => apply(() => api.setProcessSetting(spaceKey, name, value), (p) => setSettings(p.settings));

  return (
    <section className="settings-section">
      <h2>Process</h2>
      <p className="settings-help">Rules for how work moves through this space. Agents see them as <code>process</code> in get_overview and get_task.</p>
      {settings?.map((s) => (
        <div key={s.name} className="process-setting">
          <label className="process-toggle">
            <input type="checkbox" checked={s.value} disabled={busy} onChange={(e) => set(s.name, e.target.checked)} />
            <span>{LABELS[s.name]?.label ?? s.name}</span>
          </label>
          <p className="settings-help small">{LABELS[s.name]?.help ?? s.description}</p>
          <p className="settings-help small">
            {from(s)}
            {s.updated_by && s.source !== "default" ? ` (by ${s.updated_by})` : ""}.
            {s.source === "space" && (
              <>
                {" "}
                <button className="link small" disabled={busy} onClick={() => set(s.name, null)}>
                  Use the instance-wide setting
                </button>
              </>
            )}
          </p>
        </div>
      ))}
      {admin && <Playbooks spaceKey={spaceKey} tick={tick} busy={busy} apply={apply} onError={onError} />}
    </section>
  );
}
