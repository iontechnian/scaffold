import { useState } from "react";
import type { CreateAgentTokenInput, Role } from "../../api";
import { Icon } from "../../util";

interface Props {
  /** The signed-in person's id, for the suggested agent id ("bob-claude"). */
  me: string;
  isAdmin: boolean;
  busy: boolean;
  onCreate: (input: CreateAgentTokenInput) => Promise<boolean>;
}

/** Create an agent token that works for you, e.g. for your own Claude Code (decisions.md D48 (5), D50). */
export function AgentTokenForm({ me, isAdmin, busy, onCreate }: Props) {
  const [agent, setAgent] = useState(`${me}-claude`);
  const [name, setName] = useState("");
  const [label, setLabel] = useState("");
  const [role, setRole] = useState<Role>("member");
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const ok = await onCreate({ agent: agent.trim(), display_name: name.trim() || undefined, label: label.trim() || undefined, role });
    if (ok) {
      setName("");
      setLabel("");
    }
  };
  return (
    <form className="token-form" onSubmit={submit}>
      <label className="field">
        <span>Agent id</span>
        <input value={agent} onChange={(e) => setAgent(e.target.value)} placeholder={`${me}-claude`} />
      </label>
      <label className="field">
        <span>Name (optional)</span>
        <input value={name} onChange={(e) => setName(e.target.value)} placeholder="My Claude Code" />
      </label>
      <label className="field">
        <span>Label (optional)</span>
        <input value={label} onChange={(e) => setLabel(e.target.value)} placeholder="laptop" />
      </label>
      {isAdmin && (
        <label className="field narrow">
          <span>Role</span>
          <select value={role} onChange={(e) => setRole(e.target.value as Role)}>
            <option value="member">member</option>
            <option value="admin">admin</option>
          </select>
        </label>
      )}
      <div className="token-form-actions">
        <button className="btn primary" disabled={busy || !agent.trim()}>
          <Icon name="plus" size={14} /> Create token
        </button>
      </div>
    </form>
  );
}
