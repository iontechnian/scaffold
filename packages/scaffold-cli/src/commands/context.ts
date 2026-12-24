import { ApiClient } from "../api/api-client.js";
import type { CliIo } from "../io.js";
import { resolveTarget, type Target } from "../profile/target.js";

/** The options every command accepts (`node:util` parseArgs, strict: an unknown one is a usage error). */
export const CLI_OPTIONS = {
  profile: { type: "string" },
  json: { type: "boolean" },
  all: { type: "boolean" },
  revoked: { type: "boolean" },
  issue: { type: "boolean" },
  agent: { type: "boolean" },
  for: { type: "string" },
  role: { type: "string" },
  name: { type: "string" },
  label: { type: "string" },
  token: { type: "boolean" },
  space: { type: "string" },
  file: { type: "string" },
  title: { type: "string" },
  description: { type: "string" },
  arg: { type: "string", multiple: true },
  status: { type: "string" },
  reason: { type: "string" },
  stage: { type: "string" },
  runner: { type: "string" },
  detach: { type: "boolean" },
  volumes: { type: "boolean" },
  follow: { type: "boolean", short: "f" },
  help: { type: "boolean", short: "h" },
} as const;

export interface CliValues {
  profile?: string;
  json?: boolean;
  all?: boolean;
  revoked?: boolean;
  issue?: boolean;
  agent?: boolean;
  for?: string;
  role?: string;
  name?: string;
  label?: string;
  token?: boolean;
  space?: string;
  file?: string;
  title?: string;
  description?: string;
  arg?: string[];
  status?: string;
  reason?: string;
  stage?: string;
  runner?: string;
  detach?: boolean;
  volumes?: boolean;
  follow?: boolean;
}

/** One command's call: its words after the group, its options, and the instance it talks to. */
export class CommandContext {
  private target: Target | null = null;

  constructor(
    readonly io: CliIo,
    readonly args: string[],
    readonly values: CliValues,
  ) {}

  /** The profile (or SCAFFOLD_URL/SCAFFOLD_TOKEN) the command uses. */
  async resolve(): Promise<Target> {
    return (this.target ??= await resolveTarget(this.io.configFile, this.io.env, this.values.profile));
  }

  async client(): Promise<ApiClient> {
    const t = await this.resolve();
    return new ApiClient(t.url, t.token, this.io.fetch);
  }

  /** The text `--file` names, else stdin. */
  readText(): Promise<string> {
    return this.io.readText(this.values.file);
  }

  /** Prints the DTO with `--json`, else the short text. */
  print(dto: unknown, text: () => string): void {
    this.io.out(this.values.json ? JSON.stringify(dto, null, 2) : text());
  }
}
