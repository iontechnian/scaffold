import { readFile } from "node:fs/promises";
import { ApiError } from "../api/api-error.js";

/** The secrets the launcher fills in itself: the runner's scaffold token, issued at `up`. */
export const LAUNCHER_SECRETS = new Set(["SANDBOX_TASKER_TOKEN", "SCAFFOLD_RUNNER_TOKEN"]);

/** `KEY=VALUE` lines (blank lines and `#` comments skipped, one pair of surrounding quotes taken off). */
export function parseEnvFile(text: string): Record<string, string> {
  const values: Record<string, string> = {};
  for (const line of text.split(/\r?\n/)) {
    const m = /^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=(.*)$/.exec(line);
    if (!m || line.trim().startsWith("#")) continue;
    let value = m[2]!.trim();
    if (value.length >= 2 && (value[0] === '"' || value[0] === "'") && value.at(-1) === value[0]) value = value.slice(1, -1);
    values[m[1]!] = value;
  }
  return values;
}

/** Values held on this host: the environment first, then the sandbox's secrets file. */
export class HostValues {
  private constructor(
    private readonly env: NodeJS.ProcessEnv,
    private readonly file: Record<string, string>,
    readonly fileName: string,
  ) {}

  static async read(env: NodeJS.ProcessEnv, fileName: string): Promise<HostValues> {
    let text = "";
    try {
      text = await readFile(fileName, "utf8");
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== "ENOENT") throw err;
    }
    return new HostValues(env, parseEnvFile(text), fileName);
  }

  get(name: string): string | undefined {
    const v = this.env[name]?.trim() || this.file[name]?.trim();
    return v || undefined;
  }

  /** The definition's secrets (names, D83), except the launcher's own; every one must have a value here. */
  secrets(names: string[]): Record<string, string> {
    const wanted = names.filter((n) => !LAUNCHER_SECRETS.has(n));
    const missing = wanted.filter((n) => !this.get(n));
    if (missing.length)
      throw new ApiError(
        "VALIDATION",
        `No value on this host for the definition's secret${missing.length > 1 ? "s" : ""} ${missing.join(", ")}.`,
        `Set ${missing.length > 1 ? "them" : "it"} in the environment, or as NAME=value lines in ${this.fileName} (readable by you only: chmod 600), then run the command again.`,
      );
    return Object.fromEntries(wanted.map((n) => [n, this.get(n)!]));
  }
}
