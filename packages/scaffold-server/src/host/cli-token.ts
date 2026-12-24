import type { ServerScaffold } from "../modules.js";
import type { HostIo } from "./host-io.js";

/**
 * Issues an admin token for `user` to sign the scaffold CLI in with (`scaffold login <url> --token`, which asks for it to be pasted), and
 * prints it once. A human token: the CLI's token and user commands refuse agents (decisions.md D50).
 */
export async function printCliToken(svc: ServerScaffold, io: HostIo, user: string): Promise<void> {
  const t = await svc.services.tokens.createToken({ actor: user, kind: "human", role: "admin", label: "cli" });
  io.out(`An admin token for ${t.actor}'s scaffold CLI, id ${t.id}. Shown once; store it now:`);
  io.out("");
  io.out(`  ${t.token}`);
  io.out("");
  io.out("Where you run the CLI: `scaffold login <this server's URL> --token`, and paste it when asked. Revoke it with `scaffold token revoke <id>`.");
}
