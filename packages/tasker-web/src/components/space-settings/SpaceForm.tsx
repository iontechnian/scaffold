import { useState } from "react";
import type { SpaceDTO } from "../../api";

/** Name and description of a space; the key is fixed because task refs use it. */
export function SpaceForm({ space, busy, onSave }: { space: SpaceDTO; busy: boolean; onSave: (patch: { name?: string; description?: string | null }) => Promise<boolean> }) {
  const [name, setName] = useState(space.name);
  const [description, setDescription] = useState(space.description ?? "");
  const dirty = name.trim() !== space.name || description.trim() !== (space.description ?? "");
  return (
    <form
      className="settings-form"
      onSubmit={(e) => {
        e.preventDefault();
        if (dirty && name.trim()) onSave({ name: name.trim(), description: description.trim() || null });
      }}
    >
      <label className="field">
        <span>Key</span>
        <input value={space.key} disabled title="The key is fixed because task refs (e.g. WEB-12) use it." />
      </label>
      <label className="field">
        <span>Name</span>
        <input value={name} onChange={(e) => setName(e.target.value)} />
      </label>
      <label className="field">
        <span>Description</span>
        <textarea
          rows={3}
          value={description}
          placeholder="What this space is for. Agents read this before putting work here."
          onChange={(e) => setDescription(e.target.value)}
        />
      </label>
      <div>
        <button className="btn primary" disabled={busy || !dirty || !name.trim()}>
          Save
        </button>
      </div>
    </form>
  );
}
