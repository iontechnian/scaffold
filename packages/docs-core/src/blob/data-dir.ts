import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { ScaffoldError, envName, readEnv } from "@scaffold/platform-core";

/** Where Docs keeps its files when `SCAFFOLD_DATA_DIR` isn't set (outside Docker; the image sets `/data`). */
export const DEFAULT_DATA_DIR = join(homedir(), ".scaffold", "data");

/**
 * Where Docs keeps its files (docs/suite/docs.md §3, instance.md §1): `SCAFFOLD_DATA_DIR` when set
 * (`~` or a leading `~/` is the home directory; another user's `~name` is refused with a
 * `VALIDATION` error), otherwise `~/.scaffold/data` (the Docker image's default, through
 * `SCAFFOLD_DEFAULT_DATA_DIR`, is `/data`). Every server process on one database must share it.
 */
export function resolveDataDir(env: NodeJS.ProcessEnv = process.env): string {
  const configured = readEnv("DATA_DIR", env)?.trim();
  if (!configured) return DEFAULT_DATA_DIR;
  return resolve(expandHome(configured, env));
}

/** Expands `~` and `~/...` (or `~\\...`) to the home directory; refuses `~name/...`, which names another user's home. */
function expandHome(dir: string, env: NodeJS.ProcessEnv): string {
  if (dir === "~") return homedir();
  if (dir.startsWith("~/") || dir.startsWith("~\\")) return join(homedir(), dir.slice(2));
  if (dir.startsWith("~")) {
    throw new ScaffoldError(
      "VALIDATION",
      `${envName("DATA_DIR", env)} "${dir}" starts with "~" followed by a name; only "~" and "~/" (your home directory) are expanded.`,
      `Set ${envName("DATA_DIR", env)} to an absolute path, e.g. /home/<user>/scaffold-files, or to "~/..." for a directory in your own home.`,
    );
  }
  return dir;
}
