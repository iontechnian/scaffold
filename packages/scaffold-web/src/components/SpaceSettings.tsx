import { useEffect, useState } from "react";
import { api, ApiError, AuthRequired, type Overview, type SpaceDTO } from "../api";
import { Icon } from "../util";
import { canManageGitHub } from "./github/can-manage-github";
import { SpaceRepoSection } from "./github/SpaceRepoSection";
import { FieldList } from "./space-settings/FieldList";
import { ProcessSettings } from "./space-settings/ProcessSettings";
import { SpaceForm } from "./space-settings/SpaceForm";
import { StatusList, type Apply } from "./space-settings/StatusList";

const message = (e: unknown) => (e instanceof ApiError ? (e.hint ? `${e.message} ${e.hint}` : e.message) : String((e as Error)?.message ?? e));

interface Props {
  spaceKey: string;
  /** Bumped when anything changes (including by agents); reloads the space and its fields. */
  tick: number;
  /** Call after a change so the overview, sidebar and board pick it up. */
  onChanged: () => void;
  onAuthRequired: () => void;
  /** Whether the caller is an admin (get_overview's `you.role`): admins also edit the space's playbooks. */
  admin: boolean;
  /** The signed-in caller (get_overview's `you`): whether they may open the GitHub connection screen. */
  you?: Overview["you"];
}

/** Space settings (TASKER-5): name, description, archiving, the space's workflow statuses, its custom fields (TASKER-25) and its process: settings (TASKER-38) and, for admins, playbooks (TASKER-22). */
export function SpaceSettings({ spaceKey, tick, onChanged, onAuthRequired, admin, you }: Props) {
  const [space, setSpace] = useState<SpaceDTO | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  /** Shows an error in the banner (message plus hint), or asks for sign-in. */
  const fail = (e: unknown) => (e instanceof AuthRequired ? onAuthRequired() : setError(message(e)));

  useEffect(() => {
    api.space(spaceKey).then(setSpace, fail);
  }, [spaceKey, tick]);

  /** Runs one change, hands its answer to `then` (the updated space by default) and tells the workspace to refresh. */
  const apply: Apply = async (fn, then) => {
    setBusy(true);
    setError(null);
    try {
      const result = await fn();
      if (then) then(result);
      else setSpace(result as SpaceDTO);
      onChanged();
      return true;
    } catch (e) {
      fail(e);
      return false;
    } finally {
      setBusy(false);
    }
  };

  if (!space) return error ? <div className="banner error">{error}</div> : <div className="empty small">Loading…</div>;

  return (
    <div className="settings">
      {error && (
        <div className="banner error" onClick={() => setError(null)}>
          {error}
        </div>
      )}
      {space.archived && (
        <div className="banner">
          This space is archived: it's hidden from the sidebar and from agents' overview.{" "}
          <button className="btn small" disabled={busy} onClick={() => apply(() => api.updateSpace(space.key, { archived: false }))}>
            Unarchive
          </button>
        </div>
      )}

      <section className="settings-section">
        <h2>Space</h2>
        <SpaceForm key={`${space.id}:${space.name}:${space.description ?? ""}`} space={space} busy={busy} onSave={(patch) => apply(() => api.updateSpace(space.key, patch))} />
      </section>

      <StatusList space={space} busy={busy} apply={apply} onError={fail} />
      <FieldList spaceKey={space.key} tick={tick} busy={busy} apply={apply} onError={fail} />
      <ProcessSettings spaceKey={space.key} tick={tick} busy={busy} admin={admin} apply={apply} onError={fail} />
      <SpaceRepoSection key={space.key} spaceKey={space.key} tick={tick} admin={admin} canConnect={canManageGitHub(you)} onChanged={onChanged} onAuthRequired={onAuthRequired} />

      {!space.archived && (
        <section className="settings-section danger-zone">
          <h2>Archive</h2>
          <p className="settings-help">Archiving hides the space from the sidebar and from agents' overview. Its tasks and refs stay intact, and you can unarchive it here later.</p>
          <button className="btn" disabled={busy} onClick={() => apply(() => api.updateSpace(space.key, { archived: true }))}>
            <Icon name="archive" size={14} /> Archive {space.key}
          </button>
        </section>
      )}
    </div>
  );
}
