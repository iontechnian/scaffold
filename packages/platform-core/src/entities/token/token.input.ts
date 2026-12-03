import type { ActorKind } from "../actor/actor-kind.js";
import type { Role } from "../actor/role.js";

/** Input for createToken (CLI-only, so there is no zod shape). */
export interface CreateTokenInput {
  /** Actor the token authenticates as; created if missing. */
  actor: string;
  kind?: ActorKind;
  display_name?: string;
  /** What the token may do; default `member` (decisions.md D48). */
  role?: Role;
  /** Free-form note, e.g. "laptop" or "ci". */
  label?: string;
  /**
   * For an agent token: the human it works for (`scaffold-admin token create <id> --agent --for bob`).
   * The agent and that human then share their personas (decisions.md D48 (5)).
   */
  owner?: string;
}

/** Input for createAgentToken: an agent token for the calling human (decisions.md D48 (5)). */
export interface CreateAgentTokenInput {
  /** The agent's id, e.g. "bob-claude"; created if missing, or an agent already working for the caller. */
  agent: string;
  display_name?: string;
  label?: string;
  /** Default `member`; only an admin may issue an `admin` one. */
  role?: Role;
}
