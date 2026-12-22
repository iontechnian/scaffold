import { z } from "zod";
import { ROLES } from "../actor/role.js";
import { MAX_PASSWORD_LENGTH } from "./password-hash.js";

// User management over HTTP (PLAT-16, decisions.md D87 (4)): admins create, list, disable, enable
// and reset users; anyone signed in changes their own password. No MCP tools, so a password never
// passes through an agent's transcript. Length rules beyond the maximum are checked by the service.

const password = (what: string) => z.string().max(MAX_PASSWORD_LENGTH).describe(what);

export const createUserShape = {
  id: z.string().min(1).max(64).describe('The username, which is also the actor id, e.g. "alice". An existing human actor (one with tokens) gets a password; an agent can\'t.'),
  password: password("The user's first password, at least 8 characters. Tell it to them out of band; they can change it once signed in."),
  role: z.enum(ROLES).optional().describe("What the user's sessions may do; default member. Their tokens keep their own roles."),
  display_name: z.string().min(1).max(60).optional().describe('Name shown to people, e.g. "Alice Smith".'),
};

export const resetPasswordShape = {
  password: password("The new password, at least 8 characters. Resetting it also signs the user out everywhere."),
};

export const changePasswordShape = {
  current_password: password("Your current password."),
  new_password: password("Your new password, at least 8 characters. Your other sessions are signed out."),
};

export type CreateUserInput = z.infer<z.ZodObject<typeof createUserShape>>;
export type ResetPasswordInput = z.infer<z.ZodObject<typeof resetPasswordShape>>;
export type ChangePasswordInput = z.infer<z.ZodObject<typeof changePasswordShape>>;
