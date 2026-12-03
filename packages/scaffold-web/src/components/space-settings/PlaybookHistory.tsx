import { useEffect, useState } from "react";
import { api, type PlaybookDTO, type PlaybookVersionDTO } from "../../api";
import { timeAgo } from "../../util";
import { DiffView } from "../docs/editor/DiffView";
import { diffLines } from "../docs/editor/line-diff";

interface Props {
  spaceKey: string;
  playbook: PlaybookDTO;
  changes: number;
  busy: boolean;
  onRestore: (body: string) => Promise<boolean>;
  onError: (e: unknown) => void;
}

/** A playbook's changes in this space, newest first; picking one shows what restoring it would change. */
export function PlaybookHistory({ spaceKey, playbook, changes, busy, onRestore, onError }: Props) {
  const [versions, setVersions] = useState<PlaybookVersionDTO[] | null>(null);
  const [picked, setPicked] = useState<string | null>(null);

  useEffect(() => {
    api.playbookHistory(playbook.name, spaceKey).then((h) => setVersions(h.versions), onError);
  }, [playbook.name, spaceKey, changes]);

  if (!versions) return <div className="empty small">Loading…</div>;
  if (versions.length === 0) return <p className="settings-help small playbook-history-empty">No changes in {spaceKey} yet.</p>;
  const current = versions.find((v) => v.id === picked);
  const same = current?.after.trim() === playbook.body.trim();

  return (
    <div className="playbook-history">
      <ul className="playbook-versions">
        {versions.map((v) => (
          <li key={v.id}>
            <button className={`playbook-version${v.id === picked ? " on" : ""}`} onClick={() => setPicked(v.id === picked ? null : v.id)} title={v.created_at}>
              <span className="playbook-version-what">{v.action === "playbook_reset" ? "Reset" : "Saved"} by {v.actor}</span>
              <span className="playbook-version-when">{timeAgo(v.created_at)}</span>
            </button>
          </li>
        ))}
      </ul>
      {current && (
        <div className="playbook-compare">
          {!same && <p className="settings-help small">Restoring this version changes the current text like this:</p>}
          <DiffView diff={diffLines(playbook.body, current.after)} />
          <button className="btn small" disabled={busy || same} onClick={() => onRestore(current.after).then((ok) => ok && setPicked(null))}>
            Restore this version
          </button>
        </div>
      )}
    </div>
  );
}
