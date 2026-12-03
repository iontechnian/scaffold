// The filter bar's folder select (TASKER-45): only on a space board whose space has folders.
import type { SpaceDTO } from "../api";
import { activeFolder } from "../folder-filter";

interface Props {
  /** The space board's space; undefined elsewhere. */
  space?: SpaceDTO;
  /** A list is open: it's narrower than any folder, so the select hides. */
  listOpen: boolean;
  /** The folder filter (a folder id). */
  value?: string;
  onChange: (folder: string | undefined) => void;
}

export function FolderFilter({ space, listOpen, value, onChange }: Props) {
  if (!space?.folders?.length || listOpen) return null;
  const current = activeFolder(space, listOpen, value);
  return (
    <select className={`filter-select ${current ? "on" : ""}`} aria-label="Folder" value={current?.id ?? ""} onChange={(e) => onChange(e.target.value || undefined)}>
      <option value="">Any folder</option>
      {space.folders.map((f) => (
        <option key={f.id} value={f.id}>
          {f.name}
        </option>
      ))}
    </select>
  );
}
