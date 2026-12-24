import { parseArgs } from "node:util";
import { ApiError } from "./api/api-error.js";
import { CLI_OPTIONS, CommandContext } from "./commands/context.js";
import { login, logout, whoami } from "./commands/session.js";
import { TOKEN_USAGE, runTokenCommand } from "./commands/token.js";
import { USER_USAGE, runUserCommand } from "./commands/user.js";
import type { CliIo } from "./io.js";

export const USAGE = `scaffold: manage a scaffold instance (docs/suite/instance.md §4)

  scaffold login <url>        Sign in: approve a new token in the browser (where you are signed in
                              to the web app), checked against the server and stored as a profile
                              in ~/.scaffold/cli.json (readable by you only)
  scaffold login <url> --token
                              Paste a token instead (also when stdin isn't a terminal)
  scaffold logout             Forget the profile's token on this machine
  scaffold whoami             Who the token signs in as, and on which server

${TOKEN_USAGE}

${USER_USAGE}

  scaffold server <command>   The server's host commands, beside the database, no token: init, start,
                              migrate, reset-admin <user>, import-sqlite <file> (\`scaffold server help\`).
                              Runs scaffold-server when it is installed on this machine.

Options:
  --profile <name>   The stored profile to use or save (default "default")
  --json             Print the server's answer (the DTO) instead of a table
SCAFFOLD_URL and SCAFFOLD_TOKEN, when set, override the profile's URL and token.`;

/** Runs `scaffold <argv>` and returns its exit code. */
export async function runCli(argv: string[], io: CliIo): Promise<number> {
  // Host commands are scaffold-server's: everything after `server` is passed on untouched.
  if (argv[0] === "server") return io.runServer(argv.slice(1));
  let parsed;
  try {
    parsed = parseArgs({ args: argv, allowPositionals: true, strict: true, options: CLI_OPTIONS });
  } catch (e) {
    io.err(`${(e as Error).message}\n\n${USAGE}`);
    return 2;
  }
  const { values, positionals } = parsed;
  const [group, ...args] = positionals;
  if (values.help || !group || group === "help") {
    io.out(USAGE);
    return 0;
  }
  const ctx = new CommandContext(io, args, values);
  try {
    let handled = true;
    if (group === "login") await login(ctx);
    else if (group === "logout") await logout(ctx);
    else if (group === "whoami") await whoami(ctx);
    else if (group === "token") handled = await runTokenCommand(ctx);
    else if (group === "user") handled = await runUserCommand(ctx);
    else handled = false;
    if (!handled) {
      io.err(USAGE);
      return 2;
    }
    return 0;
  } catch (e) {
    if (!(e instanceof ApiError)) throw e;
    io.err(`${e.code}: ${e.message}${e.hint ? `\n  ${e.hint}` : ""}`);
    return 1;
  }
}
