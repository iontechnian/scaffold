import { useEffect, useRef, useState } from "react";
import { api, type Overview, type UserDTO } from "../../api";
import { failureMessage } from "../../api-failure";
import { canManageUsers } from "./can-manage-users";
import { CreateUserForm } from "./CreateUserForm";
import { ResetPasswordDialog } from "./ResetPasswordDialog";
import { UserRow } from "./UserRow";

interface Props {
  you: Overview["you"] | undefined;
  tick: number;
  onAuthRequired: () => void;
}

/**
 * Users (PLAT-17, decisions.md D87 (4)), for admins beside Access tokens: add a user with a first password,
 * reset a password, disable (ending their sessions and revoking their tokens and their agents') or enable.
 * The calls are PLAT-16's `/api/users` routes, which check the role again.
 */
export function UsersPage({ you, tick, onAuthRequired }: Props) {
  const [users, setUsers] = useState<UserDTO[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [resetting, setResetting] = useState<UserDTO | null>(null);
  const canManage = canManageUsers(you);
  // The latest callback, so a new function from the parent neither reloads the screen nor goes stale in a load.
  const authRequired = useRef(onAuthRequired);
  authRequired.current = onAuthRequired;
  const fail = (e: unknown) => setError(failureMessage(e, () => authRequired.current()));

  // Only the latest load's answer is kept, so a slow read can't overwrite a newer one.
  const latest = useRef(0);
  const load = () => {
    if (!canManage) return;
    const n = ++latest.current;
    void api.users().then(
      (us) => n === latest.current && setUsers(us),
      (e) => n === latest.current && fail(e),
    );
  };
  useEffect(load, [tick, canManage]);

  /** Runs one change, shows its error, reloads the list; true when it worked. */
  const run = async (fn: () => Promise<unknown>) => {
    setBusy(true);
    setError(null);
    try {
      await fn();
      return true;
    } catch (e) {
      fail(e);
      return false;
    } finally {
      setBusy(false);
      load();
    }
  };

  return (
    <>
      <header className="topbar">
        <div className="crumbs">
          <h1>Users</h1>
        </div>
      </header>
      <div className="settings users">
        {error && (
          <div className="banner error" role="alert" onClick={() => setError(null)}>
            {error}
          </div>
        )}
        {!you ? (
          <div className="empty small">Loading…</div>
        ) : !canManage ? (
          <div className="banner">Users are managed by admins signed in as themselves.</div>
        ) : (
          <>
            <section className="settings-section">
              <h2>Add a user</h2>
              <p className="settings-help">
                People sign in to the web app with a username and password. Give them their first password yourself; they can change it once signed in. Agents use access tokens instead.
              </p>
              <CreateUserForm busy={busy} onCreate={(input) => run(() => api.createUser(input))} />
            </section>
            <section className="settings-section">
              <h2>Users</h2>
              {users === null ? (
                error ? null : <div className="empty small">Loading…</div>
              ) : users.length === 0 ? (
                <p className="settings-help">No users yet.</p>
              ) : (
                <div className="token-rows">
                  {users.map((u) => (
                    <UserRow
                      key={`${u.id}:${u.disabled}`}
                      user={u}
                      me={you.id}
                      busy={busy}
                      onResetPassword={setResetting}
                      onDisable={(id) => run(() => api.disableUser(id))}
                      onEnable={(id) => run(() => api.enableUser(id))}
                    />
                  ))}
                </div>
              )}
            </section>
          </>
        )}
      </div>
      {resetting && (
        <ResetPasswordDialog
          user={resetting}
          onReset={async (password) => {
            await api.resetPassword(resetting.id, { password });
            load();
          }}
          onClose={() => setResetting(null)}
          onAuthRequired={() => authRequired.current()}
        />
      )}
    </>
  );
}
