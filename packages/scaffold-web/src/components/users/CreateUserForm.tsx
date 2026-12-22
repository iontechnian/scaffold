import { useState } from "react";
import type { CreateUserInput, Role } from "../../api";
import { Icon } from "../../util";

/** Add a user (admins only), like `scaffold user create`: a username, an optional name, a role and a first password. */
export function CreateUserForm({ busy, onCreate }: { busy: boolean; onCreate: (input: CreateUserInput) => Promise<boolean> }) {
  const [id, setId] = useState("");
  const [name, setName] = useState("");
  const [role, setRole] = useState<Role>("member");
  const [password, setPassword] = useState("");
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const ok = await onCreate({ id: id.trim(), display_name: name.trim() || undefined, role, password });
    if (ok) {
      for (const reset of [setId, setName, setPassword]) reset("");
      setRole("member");
    }
  };
  return (
    <form className="token-form" aria-label="Add a user" onSubmit={submit}>
      <label className="field">
        <span>Username</span>
        <input value={id} onChange={(e) => setId(e.target.value)} placeholder="alice" autoCapitalize="none" spellCheck={false} autoComplete="off" />
      </label>
      <label className="field">
        <span>Name (optional)</span>
        <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Alice Smith" autoComplete="off" />
      </label>
      <label className="field narrow">
        <span>Role</span>
        <select value={role} onChange={(e) => setRole(e.target.value as Role)}>
          <option value="member">member</option>
          <option value="admin">admin</option>
        </select>
      </label>
      <label className="field">
        <span>First password</span>
        <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} placeholder="at least 8 characters" autoComplete="new-password" />
      </label>
      <div className="token-form-actions">
        <button className="btn primary" disabled={busy || !id.trim() || !password}>
          <Icon name="plus" size={14} /> Add user
        </button>
      </div>
    </form>
  );
}
