import { enc, req } from "./client";
import type { AccessTokenDTO, CreateAgentTokenInput, CreateCliTokenInput, IssueTokenInput } from "./types";

/** A token as created: the secret is in this one response and never again. */
export type CreatedToken = AccessTokenDTO & { token: string };

// Access tokens (TASKER-7, decisions.md D50): the signed-in person's own and their agents', or every one for an admin.
export const tokenApi = {
  tokens: (opts: { all?: boolean; revoked?: boolean } = {}) => req<AccessTokenDTO[]>("GET", `/api/tokens?all=${!!opts.all}&revoked=${!!opts.revoked}`),
  /** An agent token that works for you, e.g. for your own Claude Code. */
  createAgentToken: (input: CreateAgentTokenInput) => req<CreatedToken>("POST", "/api/tokens", input),
  /** A person's token for yourself, for `scaffold login` (PLAT-26): your role or a lower one. */
  createCliToken: (input: CreateCliTokenInput) => req<CreatedToken>("POST", "/api/tokens/cli", input),
  /** A token for anyone (admins only), like `scaffold token create --issue`. */
  issueToken: (input: IssueTokenInput) => req<CreatedToken>("POST", "/api/tokens/issue", input),
  revokeToken: (id: string) => req<AccessTokenDTO>("DELETE", `/api/tokens/${enc(id)}`),
};
