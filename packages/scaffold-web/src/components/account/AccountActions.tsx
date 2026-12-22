import { useState } from "react";
import { failureMessage } from "../../api-failure";
import { Icon } from "../../util";
import { ChangePasswordDialog } from "./ChangePasswordDialog";

interface Props {
  /** Ends the session; rejects when the server couldn't (shown through `onError`). */
  onSignOut: () => Promise<void>;
  onAuthRequired: () => void;
  /** Shows a failed sign-out in the sidebar's foot. */
  onError: (message: string | null) => void;
}

/** Change password and Sign out, beside Access tokens in the sidebar's foot (PLAT-17, decisions.md D50 (6), D87). */
export function AccountActions({ onSignOut, onAuthRequired, onError }: Props) {
  const [changing, setChanging] = useState(false);
  const [busy, setBusy] = useState(false);
  const signOut = async () => {
    setBusy(true);
    onError(null);
    try {
      await onSignOut();
    } catch (e) {
      onError(`Couldn't sign out: ${failureMessage(e)}`);
      setBusy(false);
    }
  };
  return (
    <>
      <button className="icon-btn" title="Change password" aria-label="Change password" onClick={() => setChanging(true)}>
        <Icon name="key" size={14} />
      </button>
      <button className="icon-btn" title="Sign out" aria-label="Sign out" disabled={busy} onClick={signOut}>
        <Icon name="sign-out" size={14} />
      </button>
      {changing && <ChangePasswordDialog onClose={() => setChanging(false)} onAuthRequired={onAuthRequired} />}
    </>
  );
}
