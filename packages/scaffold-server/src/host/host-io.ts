import { openServer, type ServerScaffold } from "../modules.js";
import { readSecret } from "./read-secret.js";

/** What a host command reads and writes, injectable so tests run them without a terminal. */
export interface HostIo {
  out(line: string): void;
  err(line: string): void;
  /** Asks for a secret (hidden on a terminal, else the next line of stdin). */
  readSecret(prompt: string): Promise<string>;
  /** Whether stdin is a terminal, so a password is asked for twice to catch a typo. */
  interactive: boolean;
  /** Opens the database as `SCAFFOLD_DATABASE_URL` names it, migrating it, acting as the host. */
  open(): Promise<ServerScaffold>;
}

/**
 * Host commands act as `host`, a human admin (decisions.md D89 (3)): they run beside the database,
 * where whoever runs them already holds the database, so they need no token. Activity names it.
 */
export const HOST_ACTOR = { id: "host", kind: "human" as const, display_name: "Server host" };

export const processHostIo = (): HostIo => ({
  out: (line) => console.log(line),
  err: (line) => console.error(line),
  readSecret: (prompt) => readSecret(prompt),
  interactive: process.stdin.isTTY === true,
  open: () => openServer({ actor: HOST_ACTOR }),
});
