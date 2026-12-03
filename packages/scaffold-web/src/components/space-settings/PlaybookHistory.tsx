import { useEffect, useState } from "react";
import { api, type PlaybookDTO, type PlaybookVersionDTO } from "../../api";
import { timeAgo } from "../../util";
import { DiffView } from "../docs/editor/DiffView";
import { diffLines } from "../docs/editor/line-diff";

/** Entries loaded per step; "Show older" loads the next step, up to the server's maximum. */
const STEP = 20;
const MAX = 100;

interface Props {
  spaceKey: string;
  playbook: PlaybookDTO;
  changes: number;
  busy: boolean;
  onRestore: (body: string) => Promise<boolean>;
  /** Removes the space's override, which is what restoring a "Reset" entry means. */
  onReset: () => Promise<boolean>;
  onError: (e: unknown) => void;
}

/** A playbook's changes in this space, newest first; picking one shows what restoring it would change. */
export function PlaybookHistory({ spaceKey, playbook, changes, busy, onRestore, onReset, onError }: Props) {
  const [versions, setVersions] = useState<PlaybookVersionDTO[] | null>(null);
  const [limit, setLimit] = useState(STEP);
  const [picked, setPicked] = useState<string | null>(null);

  useEffect(() => {
    let ignore = false;
    api.playbookHistory(playbook.name, spaceKey, limit).then(
      (h) => ignore || setVersions(h.versions),
      (e) => ignore || onError(e),
    );
    return () => {
      ignore = true;
    };
  }, [playbook.name, spaceKey, changes, limit]);

  if (!versions) return <div className="empty small">Loading…</div>;
  if (versions.length === 0) return <p className="settings-help small playbook-history-empty">No changes in {spaceKey} yet.</p>;
  const current = versions.find((v) => v.id === picked);
  const done = (ok: boolean) => ok && setPicked(null);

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
      {versions.length === limit && limit < MAX && (
        <button className="btn ghost small" onClick={() => setLimit((n) => Math.min(MAX, n + STEP))}>
          Show older
        </button>
      )}
      {versions.length === MAX && <p className="settings-help small">Only the latest {MAX} changes are shown here; older ones are in the activity log.</p>}
      {current && (current.action === "playbook_reset" ? <ResetEntry version={current} {...{ playbook, spaceKey, busy }} onReset={() => onReset().then(done)} /> : <SavedEntry version={current} {...{ playbook, busy }} onRestore={(b) => onRestore(b).then(done)} />)}
    </div>
  );
}

/** A saved version: the diff from the current text to it, and restoring it saves its text again. */
function SavedEntry({ version, playbook, busy, onRestore }: { version: PlaybookVersionDTO; playbook: PlaybookDTO; busy: boolean; onRestore: (body: string) => void }) {
  const after = version.after;
  if (after === null) return <p className="settings-help small playbook-compare">This entry didn't record the text, so it can't be restored.</p>;
  const same = after.trim() === playbook.body.trim();
  return (
    <div className="playbook-compare">
      {!same && <p className="settings-help small">Restoring this version changes the current text like this:</p>}
      <DiffView diff={diffLines(playbook.body, after)} />
      <button className="btn small" disabled={busy || same} onClick={() => onRestore(after)}>
        Restore this version
      </button>
    </div>
  );
}

/**
 * A reset: the space went back to the inherited text. Restoring it resets the space again (rather than
 * saving that text as an override, which would stop it following the instance-wide playbook).
 */
function ResetEntry({ version, playbook, spaceKey, busy, onReset }: { version: PlaybookVersionDTO; playbook: PlaybookDTO; spaceKey: string; busy: boolean; onReset: () => void }) {
  const inherits = playbook.source !== "space";
  return (
    <div className="playbook-compare">
      <p className="settings-help small">
        This reset removed {spaceKey}'s own text, so the space followed the instance-wide playbook (or the built-in default) again.
        {inherits ? " It does now too." : " Restoring it resets the space again."}
      </p>
      {version.before !== null && version.after !== null && (
        <>
          <p className="settings-help small">At the time, it changed the text like this:</p>
          <DiffView diff={diffLines(version.before, version.after)} />
        </>
      )}
      <button className="btn small" disabled={busy || inherits} onClick={onReset}>
        Reset to the inherited text
      </button>
    </div>
  );
}
