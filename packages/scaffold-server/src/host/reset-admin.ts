import { printCliToken } from "./cli-token.js";
import type { HostIo } from "./host-io.js";
import { newPassword } from "./new-password.js";

/**
 * `scaffold server reset-admin <user>` (docs/suite/instance.md §4, decisions.md D89 (3)): break the
 * glass when no admin can sign in. The user gets a new password, the admin role and is enabled (or is
 * created), their sessions end, and a new admin token for the CLI is printed.
 */
export async function runResetAdmin(io: HostIo, user: string): Promise<void> {
  const svc = await io.open();
  try {
    const password = await newPassword(io, user);
    const restored = await svc.services.users.restoreAdmin(user, { password });
    io.out(`${restored.id} is an enabled admin again, with the new password; their other sessions were signed out.`);
    await printCliToken(svc, io, restored.id);
  } finally {
    await svc.close();
  }
}
