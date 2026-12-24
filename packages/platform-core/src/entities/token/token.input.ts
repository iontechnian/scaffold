import type { ActorKind } from "../actor/actor-kind.js";
import type { Role } from "../actor/role.js";

/**
 * Input for `TokenService.createToken`, from `POST /api/tokens/issue` (`scaffold token create --issue`) and from
 * `TokenAccessService.issueToken`, whose HTTP input is `issueTokenShape` (token.shapes.ts; its `for`
 * is `owner` here). The CLI parses its own flags, so this stays a plain interface.
 */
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
   * For an agent token: the human it works for (`scaffold token create <id> --issue --agent --for bob`).
   * The agent and that human then share their personas (decisions.md D48 (5)).
   */
  owner?: string;
}
