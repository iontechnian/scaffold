import { useState } from "react";
import type { ApproveCliLoginInput, CliLoginDTO, Role } from "../../api";

interface Props {
  request: CliLoginDTO;
  /** The signed-in person's id and role: the token signs in as them, with that role or lower. */
  me: string;
  role: Role;
  busy: boolean;
  onApprove: (input: ApproveCliLoginInput) => void;
  onDeny: () => void;
}

/** When and from where the CLI asked, so the person can tell it is their own terminal. */
function requestedFrom(r: CliLoginDTO): string {
  const when = new Date(r.created_at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  return `Requested at ${when}${r.client_address ? ` from ${r.client_address}` : ""}${r.user_agent ? ` (${r.user_agent})` : ""}.`;
}

/**
 * A waiting `scaffold login` (PLAT-22, decisions.md D97): its code to compare with the terminal's,
 * where it came from, and the token's label and role (an admin may lower it to member) before
 * Approve or Deny.
 */
export function CliLoginRequest({ request, me, role: myRole, busy, onApprove, onDeny }: Props) {
  const [label, setLabel] = useState(request.label ?? "");
  const [role, setRole] = useState<Role>(myRole);
  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    onApprove({ label: label.trim() || undefined, role });
  };
  return (
    <form className="cli-login-request" onSubmit={submit}>
      <p className="settings-help">A scaffold CLI asks to sign in as you, {me}. Approve it only if you just ran <code>scaffold login</code> and your terminal shows this code:</p>
      <div className="cli-login-code" aria-label="Sign-in code">
        {request.user_code}
      </div>
      <p className="settings-help">{requestedFrom(request)}</p>
      <div className="token-form">
        <label className="field">
          <span>Token label</span>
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
      </div>
      <div className="cli-login-actions">
        <button className="btn primary" disabled={busy}>
          Approve
        </button>
        <button type="button" className="btn" disabled={busy} onClick={onDeny}>
          Deny
        </button>
      </div>
    </form>
  );
}
