import { z } from "zod";
import { MAX_PASSWORD_LENGTH } from "../user/password-hash.js";

// Signing in to the web app (PLAT-16, decisions.md D87 (2)): over HTTP only, never MCP.

export const signInShape = {
  username: z.string().min(1).max(64).describe('Your username (your actor id), e.g. "alice".'),
  password: z.string().min(1).max(MAX_PASSWORD_LENGTH).describe("Your password."),
};

export type SignInInput = z.infer<z.ZodObject<typeof signInShape>>;
