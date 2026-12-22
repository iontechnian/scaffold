import { chmod, mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { ApiError } from "../api/api-error.js";

/** One instance the CLI signs in to: its URL and the token pasted at `scaffold login`. */
export interface Profile {
  url: string;
  token: string;
}

/** `~/.scaffold/cli.json`: profiles by name ("default" unless `--profile` names another). */
export interface CliConfig {
  profiles: Record<string, Profile>;
}

export const DEFAULT_PROFILE = "default";

/** Where profiles are stored: `~/.scaffold/cli.json` (docs/suite/instance.md §4). */
export const defaultConfigFile = () => join(homedir(), ".scaffold", "cli.json");

/** The stored profiles; none when the file doesn't exist yet. */
export async function loadConfig(file: string): Promise<CliConfig> {
  let text: string;
  try {
    text = await readFile(file, "utf8");
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "ENOENT") return { profiles: {} };
    throw err;
  }
  try {
    const parsed = JSON.parse(text) as Partial<CliConfig>;
    return { profiles: parsed.profiles && typeof parsed.profiles === "object" ? parsed.profiles : {} };
  } catch {
    throw new ApiError("VALIDATION", `${file} isn't valid JSON.`, `Fix it or delete it, then sign in again with \`scaffold login <url>\`.`);
  }
}

/**
 * Writes the profiles readable by their owner only (0600, in a 0700 directory when it creates one),
 * since they hold tokens: written to a temporary file with that mode, then renamed over the old one.
 */
export async function saveConfig(file: string, config: CliConfig): Promise<void> {
  await mkdir(dirname(file), { recursive: true, mode: 0o700 });
  const tmp = `${file}.${process.pid}.tmp`;
  await writeFile(tmp, `${JSON.stringify(config, null, 2)}\n`, { mode: 0o600 });
  await chmod(tmp, 0o600);
  await rename(tmp, file);
}
