import { nodeFetch, type Fetch } from "./api/fetch.js";
import { defaultConfigFile } from "./profile/profile-store.js";
import { readSecret } from "./read-secret.js";
import { readText } from "./read-text.js";
import { runServerBin } from "./commands/server-bin.js";

/** What the CLI reads and writes, injectable so tests run it against the server's routes in memory. */
export interface CliIo {
  out(text: string): void;
  err(text: string): void;
  env: NodeJS.ProcessEnv;
  fetch: Fetch;
  /** Asks for a secret: hidden on a terminal, else the next line of stdin. */
  readSecret(prompt: string): Promise<string>;
  /** Reads the text a command stores: the file `--file` names, else (or with `--file -`) stdin. */
  readText(file: string | undefined): Promise<string>;
  /** Whether stdin is a terminal, so a new password is asked for twice. */
  interactive: boolean;
  /** `~/.scaffold/cli.json`. */
  configFile: string;
  /** Runs scaffold-server's bin with these arguments (`scaffold server ...`) and returns its exit code. */
  runServer(args: string[]): Promise<number>;
}

export const processIo = (): CliIo => ({
  out: (text) => console.log(text),
  err: (text) => console.error(text),
  env: process.env,
  fetch: nodeFetch,
  readSecret: (prompt) => readSecret(prompt),
  readText: (file) => readText(file),
  interactive: process.stdin.isTTY === true,
  configFile: defaultConfigFile(),
  runServer: (args) => runServerBin(args),
});
