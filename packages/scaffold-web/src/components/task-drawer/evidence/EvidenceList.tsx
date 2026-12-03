import { useState } from "react";
import { api, type Overview, type TaskDetail } from "../../../api";
import { Icon } from "../../../util";
import { EvidenceCard } from "./EvidenceCard";
import { EvidenceForm } from "./EvidenceForm";
import { EvidenceHistory } from "./EvidenceHistory";

type ActorInfo = Overview["actors"][number];

interface Props {
  task: TaskDetail;
  actors: Map<string, ActorInfo>;
  onChanged: () => void;
}

/**
 * The drawer's Evidence section (docs/suite/evidence.md §6): one card per current record, oldest
 * first, then the superseded and withdrawn ones collapsed below. It shows get_task's `evidence` and
 * `evidence_history`, so records agents add, and their uploads finishing, show up with the drawer's
 * live refresh. A person can add a record with the form, and withdraw any current one (D44 (5)).
 */
export function EvidenceList({ task, actors, onChanged }: Props) {
  const [adding, setAdding] = useState(false);
  const current = task.evidence ?? [];
  const history = task.evidence_history ?? [];
  return (
    <section className="section evidence" aria-label="Evidence">
      <div className="evidence-head">
        <h3>Evidence{current.length ? ` · ${current.length}` : ""}</h3>
        <span className="spacer" />
        {!adding && (
          <button className="btn ghost small" onClick={() => setAdding(true)}>
            <Icon name="plus" size={13} /> Add evidence
          </button>
        )}
      </div>
      {adding && (
        <EvidenceForm
          taskRef={task.ref}
          onCancel={() => setAdding(false)}
          onAdded={() => {
            setAdding(false);
            onChanged();
          }}
        />
      )}
      {current.map((r) => (
        <EvidenceCard
          key={r.id}
          record={r}
          actors={actors}
          onWithdraw={async (reason) => {
            await api.withdrawEvidence(r.id, reason);
            onChanged();
          }}
        />
      ))}
      {!current.length && !adding && <div className="evidence-empty muted small">No evidence yet. Agents add it with add_evidence before moving a task to review.</div>}
      <EvidenceHistory taskRef={task.ref} history={history} actors={actors} />
    </section>
  );
}
