import { useState } from "react";
import type { CreateCliTokenInput, Role } from "../../api";
import { Icon } from "../../util";

interface Props {
  /** The signed-in person's role: the token's role is that or lower, and starts at it. */
  role: Role;
  busy: boolean;
  onCreate: (input: CreateCliTokenInput) => Promise<boolean>;
}

/** Create a person's token for yourself, to paste into `scaffold login <url> --token` (PLAT-26, docs/suite/instance.md §4). */
export function CliTokenForm({ role: myRole, busy, onCreate }: Props) {
  const [label, setLabel] = useState("");
  const [role, setRole] = useState<Role>(myRole);
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (await onCreate({ label: label.trim() || undefined, role })) setLabel("");
  };
  return (
    <form className="token-form" onSubmit={submit}>
      <label className="field">
        <span>Label (optional)</span>
        <input value={label} onChange={(e) => setLabel(e.target.value)} placeholder="laptop" />
      </label>
      {myRole === "admin" && (
        <label className="field narrow">
          <span>Role</span>
          <select value={role} onChange={(e) => setRole(e.target.value as Role)}>
            <option value="admin">admin</option>
            <option value="member">member</option>
          </select>
        </label>
      )}
      <div className="token-form-actions">
        <button className="btn primary" disabled={busy}>
          <Icon name="plus" size={14} /> Create CLI token
        </button>
      </div>
    </form>
  );
}
