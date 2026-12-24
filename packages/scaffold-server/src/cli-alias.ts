import { spawn } from "node:child_process";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { constants } from "node:os";
import { dirname, join } from "node:path";

/**
 * What `scaffold-admin` and `tasker-admin` print before running `scaffold` (decisions.md D89 (1),
 * PLAT-21): they no longer open the database themselves, so the commands need a signed-in profile.
 */
export function aliasNotice(name: string): string {
  return `${name} is now an alias of \`scaffold\`, which manages the instance over HTTP with a token (decisions.md D89).
  Sign in once with: scaffold login <url>. Most groups kept their names (token, prompt, playbook, github,
  runner, run, sandbox); process settings are \`scaffold settings\`, and the host commands
  (init, migrate, reset-admin) are \`scaffold server ...\`. See \`scaffold help\`.`;
}

/** How to get the CLI where it isn't installed beside the server. */
export const CLI_MISSING_HINT = "Install it with: npm i -g @scaffold/cli (in the server's container it is already there: docker compose exec tasker scaffold ...)";

/**
 * The scaffold CLI's bin (`dist/main.js`) when `@scaffold/cli` is installed beside the server (the
 * same `node_modules`, global or local), else null.
 */
export function findCliBin(resolve: (id: string) => string = createRequire(import.meta.url).resolve): string | null {
  let pkgFile: string;
  try {
    pkgFile = resolve("@scaffold/cli/package.json");
  } catch {
    return null;
  }
  const bin = (JSON.parse(readFileSync(pkgFile, "utf8")) as { bin?: Record<string, string> }).bin?.["scaffold"];
  return bin ? join(dirname(pkgFile), bin) : null;
}

/**
 * Runs `scaffold` with `args` in this terminal: the CLI's bin beside the server, else `scaffold` on
 * the PATH; when neither exists, says how to get it (exit 127). Resolves to its exit code.
 */
export function runCli(args: string[], bin: string | null = findCliBin()): Promise<number> {
  const [cmd, argv] = bin ? [process.execPath, [bin, ...args]] : ["scaffold", args];
  return new Promise((resolve) => {
    const child = spawn(cmd, argv, { stdio: "inherit" });
    const ignore = () => {};
    const forward = () => child.kill("SIGTERM");
    process.on("SIGINT", ignore);
    process.on("SIGTERM", forward);
    const done = (code: number) => {
      process.off("SIGINT", ignore);
      process.off("SIGTERM", forward);
      resolve(code);
    };
    child.on("error", (err) => {
      if ((err as NodeJS.ErrnoException).code !== "ENOENT") console.error(`Couldn't run scaffold: ${err.message}`);
      else console.error(`The scaffold CLI isn't installed on this machine.\n  ${CLI_MISSING_HINT}`);
      done(127);
    });
    child.on("exit", (code, signal) => done(code ?? 128 + (signal ? (constants.signals[signal] ?? 0) : 0)));
  });
}
