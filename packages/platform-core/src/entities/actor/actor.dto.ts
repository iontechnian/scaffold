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
  /** For an agent persona: the human who registered it, whose persona it is; null when shared (decisions.md D48). */
  owner: string | null;
}
