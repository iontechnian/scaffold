import type { ActorKind } from "./actor-kind.js";

export interface Actor {
  id: string;
  kind: ActorKind;
  display_name?: string | null;
}

export interface ActorDTO {
  id: string;
  kind: ActorKind;
  display_name: string | null;
  description: string | null;
  last_seen_at: string | null;
}
