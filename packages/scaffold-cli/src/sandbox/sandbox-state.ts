import { chmod, mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { ApiError } from "../api/api-error.js";

/**
 * What the launcher keeps about a sandbox it made on this host, in `~/.scaffold/sandboxes/<name>.json`
 * (0600, beside the CLI's profiles): the server, the runner and its token (issued by `up`, reused
 * by `update`, revoked by `down --volumes`), and the definition version the container was made from.
 */
export interface SandboxState {
  name: string;
  /** The scaffold server the sandbox works for (the profile's URL at `up`). */
  url: string;
  runner: string;
  token_id: string;
  token: string;
  /** The definition version of the running container; null until one is started. */
  version: number | null;
}

/** `~/.scaffold/sandboxes`, beside `cli.json`. */
export const sandboxesDir = (configFile: string) => join(dirname(configFile), "sandboxes");
export const stateFile = (configFile: string, name: string) => join(sandboxesDir(configFile), `${name}.json`);
/** The secret values the launcher passes in (GH_TOKEN=...), when they aren't in the environment. */
export const secretsFile = (configFile: string, name: string) => join(sandboxesDir(configFile), `${name}.env`);

export async function loadState(configFile: string, name: string): Promise<SandboxState | null> {
  const file = stateFile(configFile, name);
  let text: string;
  try {
    text = await readFile(file, "utf8");
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw err;
  }
  try {
    return JSON.parse(text) as SandboxState;
  } catch {
    throw new ApiError("VALIDATION", `${file} isn't valid JSON.`, `Delete it and run \`scaffold sandbox up ${name}\` again (a new runner token is issued).`);
  }
}

/** Written readable by its owner only, through a temporary file and a rename, as the profiles are. */
export async function saveState(configFile: string, state: SandboxState): Promise<void> {
  const file = stateFile(configFile, state.name);
  await mkdir(dirname(file), { recursive: true, mode: 0o700 });
  const tmp = `${file}.${process.pid}.tmp`;
  await writeFile(tmp, `${JSON.stringify(state, null, 2)}\n`, { mode: 0o600 });
  await chmod(tmp, 0o600);
  await rename(tmp, file);
}

export async function removeState(configFile: string, name: string): Promise<void> {
  await rm(stateFile(configFile, name), { force: true });
}
