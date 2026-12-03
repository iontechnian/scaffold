import { useEffect, useMemo, useState } from "react";
import type { EvidenceDTO, Overview } from "../../../api";
import { lightboxKey, recordImages } from "../../../task-evidence/evidence-assets";
import { testTally } from "../../../task-evidence/test-output";
import { Avatar, Markdown, timeAgo } from "../../../util";
import { EvidenceSection } from "./EvidenceSection";
import { Lightbox } from "./Lightbox";
import { WithdrawForm } from "./WithdrawForm";

type ActorInfo = Overview["actors"][number];

interface Props {
  record: EvidenceDTO;
  actors: Map<string, ActorInfo>;
  /** Withdraws the record; absent for records that aren't current (history). */
  onWithdraw?: (reason: string) => Promise<void>;
}

/**
 * One evidence record: its title with its test runs' outcomes, who added it and when, the summary,
 * then each section in order. Clicking an image opens the lightbox on it, which steps through every
 * image of the record.
 */
export function EvidenceCard({ record, actors, onWithdraw }: Props) {
  const images = useMemo(() => recordImages(record), [record]);
  // The image the lightbox shows, by its key: a reread can add images before it or take it away.
  const [shown, setShown] = useState<string | null>(null);
  const index = shown === null ? -1 : images.findIndex((i) => i.key === shown);
  useEffect(() => {
    if (shown !== null && index < 0) setShown(null);
  }, [shown, index]);
  const [withdrawing, setWithdrawing] = useState(false);
  const tally = testTally(record);
  const author = actors.get(record.created_by);
  return (
    <article className={`evidence-card ${record.status}`} aria-label={`Evidence: ${record.title}`}>
      <header className="evidence-card-head">
        <h4 className="evidence-title">{record.title}</h4>
        {tally.passed > 0 && <span className="evidence-badge passed">{tally.passed} passed</span>}
        {tally.failed > 0 && <span className="evidence-badge failed">{tally.failed} failed</span>}
        {record.status !== "current" && <span className="evidence-status">{record.status}</span>}
        <span className="spacer" />
        {onWithdraw && !withdrawing && (
          <button className="btn ghost small" onClick={() => setWithdrawing(true)} title="Take this evidence back, with a reason">
            Withdraw
          </button>
        )}
      </header>
      <div className="evidence-byline muted small">
        <Avatar id={record.created_by} kind={author?.kind} name={author?.display_name} size={16} />
        <span>{author?.display_name || record.created_by}</span>
        <span>· {timeAgo(record.created_at)}</span>
        {/* Superseding or withdrawing a record also moves its updated_at; only a current one was edited. */}
        {record.status === "current" && record.updated_at !== record.created_at && <span>· edited {timeAgo(record.updated_at)}</span>}
      </div>
      {withdrawing && onWithdraw && <WithdrawForm onWithdraw={onWithdraw} onCancel={() => setWithdrawing(false)} />}
      {record.status === "withdrawn" && record.withdrawn_reason && (
        <div className="evidence-withdrawn small">
          Withdrawn by {(record.withdrawn_by && actors.get(record.withdrawn_by)?.display_name) || record.withdrawn_by}: {record.withdrawn_reason}
        </div>
      )}
      {record.summary && <Markdown text={record.summary} className="evidence-summary" />}
      <div className="evidence-sections">
        {record.sections.map((s) => (
          <EvidenceSection key={s.id} section={s} onOpen={(asset) => setShown(lightboxKey(images, asset) ?? images[0]?.key ?? null)} />
        ))}
      </div>
      {index >= 0 && <Lightbox items={images} index={index} onIndex={(i) => setShown(images[i]!.key)} onClose={() => setShown(null)} />}
    </article>
  );
}
