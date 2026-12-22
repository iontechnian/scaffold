import { ScaffoldError } from "@scaffold/platform-core";
import { printCliToken } from "./cli-token.js";
import type { HostIo } from "./host-io.js";
import { newPassword } from "./new-password.js";

export interface InitOptions {
  admin?: string;
  name?: string;
}

/**
 * `scaffold server init --admin <username>` (docs/suite/instance.md §4, decisions.md D87 (5), D89 (3)):
 * migrates the database, creates its first admin user with a password asked for here, and prints an
 * admin token for the CLI. Only once: a database that has users is refused, naming `reset-admin`.
 */
export async function runInit(io: HostIo, opts: InitOptions): Promise<void> {
  if (!opts.admin?.trim()) throw new ScaffoldError("VALIDATION", "No username for the first admin.", "Pass --admin <username>, e.g. `scaffold server init --admin alice`.");
  const svc = await io.open();
  try {
    io.out(`Database ${svc.location} is migrated.`);
    const users = await svc.services.users.listUsers();
    if (users.length > 0) {
      throw new ScaffoldError(
        "CONFLICT",
        `This database already has ${users.length} user${users.length === 1 ? "" : "s"} (${users.map((u) => u.id).join(", ")}), so it was set up before.`,
        "An admin adds users with `scaffold user create`. Locked out? `scaffold server reset-admin <user>` sets a new password and makes them an admin.",
      );
    }
    const password = await newPassword(io, opts.admin.trim());
    const user = await svc.services.users.createUser({ id: opts.admin, password, role: "admin", display_name: opts.name });
    io.out(`Created the admin user ${user.id}${user.display_name ? ` (${user.display_name})` : ""}: they sign in to the web app with that password.`);
    await printCliToken(svc, io, user.id);
  } finally {
    await svc.close();
  }
}
