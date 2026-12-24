import { z } from "zod";
import { ACTOR_KINDS } from "../actor/actor-kind.js";
import { ROLES } from "../actor/role.js";

// Token management over HTTP for the web app (TASKER-7, decisions.md D50). There are no MCP tools
// for it, so a secret never passes through an agent's transcript.

export const listAccessTokensShape = {
  all: z.boolean().optional().describe("Every token of every actor (admins only). Default: yours and those of agents working for you."),
  revoked: z.boolean().optional().describe("Include revoked tokens. Default false."),
};

export const createAgentTokenShape = {
  agent: z.string().min(1).max(64).describe('Id for your agent, e.g. "bob-claude": new, or an agent already working for you.'),
  display_name: z.string().min(1).max(60).optional().describe('Name shown to people, e.g. "Bob\'s Claude Code".'),
  label: z.string().min(1).max(100).optional().describe('Free-form note about where the token is used, e.g. "laptop".'),
  role: z.enum(ROLES).optional().describe("What the token may do; default member. Only an admin may create an admin token."),
};

export const createCliTokenShape = {
  label: z.string().min(1).max(100).optional().describe('Free-form note about where the token is used, e.g. "laptop".'),
  role: z.enum(ROLES).optional().describe("What the token may do: your own role or a lower one; default member."),
};

export const issueTokenShape = {
  actor: z.string().min(1).max(64).describe('Id the token signs in as, e.g. "alice" or "ci-bot"; created if missing.'),
  kind: z.enum(ACTOR_KINDS).optional().describe("human (default) or agent."),
  role: z.enum(ROLES).optional().describe("What the token may do; default member."),
  display_name: z.string().min(1).max(60).optional().describe("Name shown to people."),
  label: z.string().min(1).max(100).optional().describe('Free-form note, e.g. "laptop" or "ci".'),
  for: z.string().min(1).max(64).optional().describe("For an agent token: the human it works for, sharing their personas (like `scaffold token create --issue --for`)."),
};

export type ListAccessTokensInput = z.infer<z.ZodObject<typeof listAccessTokensShape>>;
/** Input for createAgentToken: an agent token for the calling human (decisions.md D48 (5)). */
export type CreateAgentTokenInput = z.infer<z.ZodObject<typeof createAgentTokenShape>>;
/** Input for createCliToken: a human token for the caller themselves, for `scaffold login` (PLAT-26). */
export type CreateCliTokenInput = z.infer<z.ZodObject<typeof createCliTokenShape>>;
export type IssueTokenInput = z.infer<z.ZodObject<typeof issueTokenShape>>;
