import type { UploadProgress } from "../upload-files";

interface Props {
  uploads: UploadProgress[];
  onDismiss: (key: string) => void;
}

/** Uploads in flight with their progress, and failed ones with the reason until dismissed (see useUploads). */
export function UploadList({ uploads, onDismiss }: Props) {
  if (!uploads.length) return null;
  return (
    <ul className="upload-list">
      {uploads.map((u) => (
        <li key={u.key} className={`upload-item ${u.state}`}>
          <span className="upload-name">{u.name}</span>
          {u.state === "failed" ? (
            <>
              <span className="upload-error">{u.error}</span>
              <button className="btn ghost small" onClick={() => onDismiss(u.key)} aria-label={`Dismiss ${u.name}`}>
                Dismiss
              </button>
            </>
          ) : (
            <>
              <progress max={u.total || 1} value={u.state === "requesting" ? undefined : u.loaded} />
              <span className="muted small">{u.state === "requesting" ? "Starting…" : `${Math.round((100 * u.loaded) / (u.total || 1))}%`}</span>
            </>
          )}
        </li>
      ))}
    </ul>
  );
}
