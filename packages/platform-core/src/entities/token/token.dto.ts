import type { ActorKind } from "../actor/actor-kind.js";
import type { Role } from "../actor/role.js";

export interface AccessTokenDTO {
  id: string;
  actor: string;
  actor_kind: ActorKind;
  /** What the token may do (decisions.md D48). */
  role: Role;
  label: string | null;
  created_at: string;
  last_used_at: string | null;
  revoked_at: string | null;
}
