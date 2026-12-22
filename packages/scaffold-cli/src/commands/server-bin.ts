import { spawn } from "node:child_process";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { constants } from "node:os";
import { dirname, join } from "node:path";

/** How to get the host commands where scaffold-server isn't installed. */
export const SERVER_MISSING_HINT = `\`scaffold server ...\` runs the server's own host commands, which need the database beside them, so they come with the server, not the CLI.
  Install the server here: npm i -g @scaffold/scaffold-server
  Or run them in the server's container (compose.yaml's service): docker compose exec tasker scaffold server <command>`;

/**
 * scaffold-server's bin (`dist/index.js`) when the package is installed beside the CLI (the same
 * `node_modules`, global or local), else null. The CLI never imports it (decisions.md D89 (3)).
 */
export function findServerBin(resolve: (id: string) => string = createRequire(import.meta.url).resolve): string | null {
  let pkgFile: string;
  try {
    pkgFile = resolve("@scaffold/scaffold-server/package.json");
  } catch {
    return null;
  }
  const bin = (JSON.parse(readFileSync(pkgFile, "utf8")) as { bin?: Record<string, string> }).bin?.["scaffold-server"];
  return bin ? join(dirname(pkgFile), bin) : null;
}

/**
 * Runs scaffold-server with `args` in this terminal: its bin beside the CLI, else `scaffold-server` on
 * the PATH; when neither exists, says how to get it (exit 127). The CLI waits for the server to stop and
 * exits with its code.
 */
export async function runServerBin(args: string[]): Promise<number> {
  const bin = findServerBin();
  const [cmd, argv] = bin ? [process.execPath, [bin, ...args]] : ["scaffold-server", args];
  return new Promise((resolve) => {
    const child = spawn(cmd, argv, { stdio: "inherit" });
    // A terminal's Ctrl-C reaches the server too, so the CLI only waits; a SIGTERM (docker stop, a
    // service manager) is passed on, so the server shuts down cleanly.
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
      if ((err as NodeJS.ErrnoException).code !== "ENOENT") console.error(`Couldn't run scaffold-server: ${err.message}`);
      else console.error(`scaffold-server isn't installed on this machine.\n  ${SERVER_MISSING_HINT}`);
      done(127);
    });
    child.on("exit", (code, signal) => done(code ?? 128 + (signal ? (constants.signals[signal] ?? 0) : 0)));
  });
}
