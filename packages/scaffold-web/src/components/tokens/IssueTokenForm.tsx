import { useState } from "react";
import type { ActorKind, IssueTokenInput, Role } from "../../api";
import { Icon } from "../../util";

/** Issue a token for anyone (admins only), like `scaffold token create --issue` (decisions.md D50). */
export function IssueTokenForm({ busy, onIssue }: { busy: boolean; onIssue: (input: IssueTokenInput) => Promise<boolean> }) {
  const [actor, setActor] = useState("");
  const [kind, setKind] = useState<ActorKind>("human");
  const [role, setRole] = useState<Role>("member");
  const [forHuman, setForHuman] = useState("");
  const [name, setName] = useState("");
  const [label, setLabel] = useState("");
  const opt = (v: string) => v.trim() || undefined;
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const ok = await onIssue({ actor: actor.trim(), kind, role, for: kind === "agent" ? opt(forHuman) : undefined, display_name: opt(name), label: opt(label) });
    if (ok) for (const reset of [setActor, setForHuman, setName, setLabel]) reset("");
  };
  return (
    <form className="token-form" onSubmit={submit}>
      <label className="field">
        <span>Id</span>
        <input value={actor} onChange={(e) => setActor(e.target.value)} placeholder="alice or ci-bot" />
      </label>
      <label className="field narrow">
        <span>Kind</span>
        <select value={kind} onChange={(e) => setKind(e.target.value as ActorKind)}>
          <option value="human">human</option>
          <option value="agent">agent</option>
        </select>
      </label>
      <label className="field narrow">
        <span>Role</span>
        <select value={role} onChange={(e) => setRole(e.target.value as Role)}>
          <option value="member">member</option>
          <option value="admin">admin</option>
        </select>
      </label>
      {kind === "agent" && (
        <label className="field">
          <span>Works for (optional)</span>
          <input value={forHuman} onChange={(e) => setForHuman(e.target.value)} placeholder="a human's id, e.g. alice" />
        </label>
      )}
      <label className="field">
        <span>Name (optional)</span>
        <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Alice Smith" />
      </label>
      <label className="field">
        <span>Label (optional)</span>
        <input value={label} onChange={(e) => setLabel(e.target.value)} placeholder="laptop or ci" />
      </label>
      <div className="token-form-actions">
        <button className="btn primary" disabled={busy || !actor.trim()}>
          <Icon name="plus" size={14} /> Issue token
        </button>
      </div>
    </form>
  );
}
