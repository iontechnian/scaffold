import type { ActorKind } from "../actor/actor-kind.js";

/** Input for createToken (CLI-only, so there is no zod shape). */
export interface CreateTokenInput {
  /** Actor the token authenticates as; created if missing. */
  actor: string;
  kind?: ActorKind;
  display_name?: string;
  /** Free-form note, e.g. "laptop" or "ci". */
  label?: string;
}
