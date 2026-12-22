import { ScaffoldError } from "@scaffold/platform-core";
import type { HostIo } from "./host-io.js";

/** A new password for `who`: asked twice on a terminal (a typo would lock them out), once from a pipe. */
export async function newPassword(io: HostIo, who: string): Promise<string> {
  const password = await io.readSecret(`New password for ${who}: `);
  if (io.interactive && (await io.readSecret("Again: ")) !== password) {
    throw new ScaffoldError("VALIDATION", "The two passwords differ.", "Run the command again and type the same password twice.");
  }
  return password;
}
