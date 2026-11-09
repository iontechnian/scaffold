import type { ActorKind } from "../actor/actor-kind.js";

export interface AccessTokenDTO {
  id: string;
  actor: string;
  actor_kind: ActorKind;
  label: string | null;
  created_at: string;
  last_used_at: string | null;
  revoked_at: string | null;
}
