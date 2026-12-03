import type { ActorKind } from "../actor/actor-kind.js";
import type { Role } from "../actor/role.js";

export interface AccessTokenDTO {
  id: string;
  actor: string;
  actor_kind: ActorKind;
  /** What the token may do (decisions.md D48). */
  role: Role;
  /** For an agent token: the human the agent works for, sharing its personas (decisions.md D48 (5)). */
  owner: string | null;
  label: string | null;
  created_at: string;
  last_used_at: string | null;
  revoked_at: string | null;
}
