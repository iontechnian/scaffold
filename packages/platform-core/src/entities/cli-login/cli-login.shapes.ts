import { z } from "zod";
import { ROLES } from "../actor/role.js";

// `scaffold login` through the browser (PLAT-22, decisions.md D97). HTTP only, never MCP: the token
// goes to the CLI that asked for it and never through an agent (D50 (1)).

export const startCliLoginShape = {
  label: z.string().trim().min(1).max(100).optional().describe('A label to suggest for the token, e.g. the machine\'s name ("laptop"); the person approving may change it.'),
};

export const pollCliLoginShape = {
  device_code: z.string().min(1).max(200).describe("The device code `POST /api/cli-login/start` returned to the CLI."),
};

export const approveCliLoginShape = {
  label: z.string().trim().min(1).max(100).optional().describe("The token's label; default the one the CLI suggested."),
  role: z.enum(ROLES).optional().describe("What the token may do: your own role or a lower one; default member."),
};

export type StartCliLoginInput = z.infer<z.ZodObject<typeof startCliLoginShape>>;
export type PollCliLoginInput = z.infer<z.ZodObject<typeof pollCliLoginShape>>;
export type ApproveCliLoginInput = z.infer<z.ZodObject<typeof approveCliLoginShape>>;
