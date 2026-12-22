import { enc, req } from "./client";
import type { ChangePasswordInput, CreateUserInput, ResetPasswordInput, UserDTO } from "./types";

// Users (PLAT-16, decisions.md D87 (4)): admins manage them; anyone signed in changes their own password.
export const userApi = {
  users: () => req<UserDTO[]>("GET", "/api/users"),
  createUser: (input: CreateUserInput) => req<UserDTO>("POST", "/api/users", input),
  /** Sets a user's password and signs them out everywhere (admins only). */
  resetPassword: (id: string, input: ResetPasswordInput) => req<UserDTO>("PUT", `/api/users/${enc(id)}/password`, input),
  /** Ends the user's sessions and revokes their tokens and their agents' (admins only). */
  disableUser: (id: string) => req<UserDTO>("POST", `/api/users/${enc(id)}/disable`),
  enableUser: (id: string) => req<UserDTO>("POST", `/api/users/${enc(id)}/enable`),
  /** Your own password; your other sessions are signed out, this one stays. */
  changePassword: (input: ChangePasswordInput) => req<UserDTO>("PUT", "/api/users/me/password", input),
};
