import type { Actor } from "./actor.dto.js";
import { normalizeActorId } from "./actor-id.js";

/**
 * Who is making the calls: the per-actor part of the container. `via` is set when acting as a
 * persona and records the real connection. Cheap to create (one per HTTP request).
 */
export class ActorScope {
  constructor(
    readonly actor: Actor,
    readonly via: string | null = null,
  ) {}

  /** Label used in human-readable activity summaries. */
  get who(): string {
    return this.actor.display_name || this.actor.id;
  }

  /** An actor reference from input: "me" means the caller. */
  ref(raw: string): string {
    return raw.trim().toLowerCase() === "me" ? this.actor.id : normalizeActorId(raw);
  }
}
