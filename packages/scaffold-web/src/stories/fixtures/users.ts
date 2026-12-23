// Story fixtures: users as admins list them (`GET /api/users`, PLAT-16), and a session (`GET /api/session`).
import type { SessionDTO, UserDTO } from "../../api";

const ago = (s: number) => new Date(Date.now() - s * 1000).toISOString();

export function user(patch: Partial<UserDTO> & Pick<UserDTO, "id">): UserDTO {
  return { display_name: null, role: "member", disabled: false, created_at: ago(86400 * 30), password_changed_at: ago(86400 * 30), disabled_at: null, last_seen_at: ago(3600), ...patch };
}

export const users: UserDTO[] = [
  user({ id: "sam", display_name: "Sam", role: "admin", last_seen_at: ago(60) }),
  user({ id: "alice", display_name: "Alice Smith", password_changed_at: ago(86400 * 2) }),
  user({ id: "bob", last_seen_at: null }),
  user({ id: "carol", display_name: "Carol", disabled: true, disabled_at: ago(86400 * 5), last_seen_at: ago(86400 * 9) }),
];

export function signedIn(patch: Partial<SessionDTO> = {}): SessionDTO {
  return { actor: { id: "sam", kind: "human", display_name: "Sam" }, role: "admin", via: null, method: "session", expires_at: new Date(Date.now() + 86400 * 30 * 1000).toISOString(), ...patch };
}
