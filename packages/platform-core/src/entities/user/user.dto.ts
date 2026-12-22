import type { Role } from "../actor/role.js";

/** A user as admins see it (`GET /api/users`): never the password hash. */
export interface UserDTO {
  /** The user's actor id, which is also their username. */
  id: string;
  display_name: string | null;
  /** What the user's sessions may do (decisions.md D87 (6)). */
  role: Role;
  disabled: boolean;
  created_at: string;
  password_changed_at: string;
  disabled_at: string | null;
  /** When the user was last seen through any credential (the actor's `last_seen_at`). */
  last_seen_at: string | null;
}
