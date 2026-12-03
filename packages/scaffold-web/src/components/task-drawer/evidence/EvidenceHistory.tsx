import { useEffect, useState } from "react";
import { api, type EvidenceDTO, type EvidenceLineDTO, type Overview } from "../../../api";
import { timeAgo } from "../../../util";
import { EvidenceCard } from "./EvidenceCard";

type ActorInfo = Overview["actors"][number];

interface Props {
  taskRef: string;
  history: EvidenceLineDTO[];
  actors: Map<string, ActorInfo>;
}

/**
 * Superseded and withdrawn records, collapsed below the current ones: one line each (get_task's
 * `evidence_history`). A line opens into the full record, read with every record of the task the
 * first time one is opened, and again when the history grows.
 */
export function EvidenceHistory({ taskRef, history, actors }: Props) {
  const [open, setOpen] = useState<string | null>(null);
  const [full, setFull] = useState<Map<string, EvidenceDTO> | null>(null);
  const [error, setError] = useState<string | null>(null);
  const wanted = open !== null;

  useEffect(() => {
    if (!wanted) return;
    let live = true;
    setError(null);
    api.listEvidence(taskRef).then(
      (all) => {
        if (!live) return;
        setError(null);
        setFull(new Map(all.map((r) => [r.id, r])));
      },
      (e) => live && setError(e.hint ? `${e.message} ${e.hint}` : e.message),
    );
    return () => {
      live = false;
    };
  }, [taskRef, wanted, history.length]);

  if (!history.length) return null;
  return (
    <details className="evidence-history">
      <summary>
        Earlier evidence · {history.length} superseded or withdrawn
      </summary>
      <ul>
        {history.map((h) => (
          <li key={h.id} className={h.status}>
            <button className="evidence-history-line" aria-expanded={open === h.id} onClick={() => setOpen(open === h.id ? null : h.id)}>
              <span className="evidence-status">{h.status}</span>
              <span className="truncate">
                <b>{h.title}</b> {h.line.startsWith(h.title) ? h.line.slice(h.title.length) : `· ${h.line}`}
              </span>
              <span className="muted small">{timeAgo(h.created_at)}</span>
            </button>
            {open === h.id &&
              (error ? (
                <div className="banner error">{error}</div>
              ) : full?.get(h.id) ? (
                <EvidenceCard record={full.get(h.id)!} actors={actors} />
              ) : (
                <span className="spinner" />
              ))}
          </li>
        ))}
      </ul>
    </details>
  );
}
