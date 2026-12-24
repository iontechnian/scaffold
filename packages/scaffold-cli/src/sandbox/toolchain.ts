import { ApiError } from "../api/api-error.js";

/** A container beside the sandbox, on its network, named by a toolchain entry that is an image (`postgres:17-alpine`). */
export interface ServicePlan {
  kind: "postgres";
  image: string;
  /** Its name on the sandbox's network, and the port the firewall opens to it. */
  host: string;
  port: number;
  /** What the sandbox is told about it. */
  env: Record<string, string>;
}

/** How a definition's `toolchain` (names only, D83 (2)) is installed. */
export interface ToolchainPlan {
  apt: string[];
  npm: string[];
  /** The GitHub CLI, from GitHub's apt repository. */
  gh: boolean;
  /** Chromium and its libraries for Playwright, in a shared `/ms-playwright`. */
  playwright: boolean;
  services: ServicePlan[];
}

const APT = /^[a-z0-9][a-z0-9+.-]{0,99}$/;
const NPM = /^(?:@[a-z0-9][a-z0-9._~-]*\/)?[a-z0-9][a-z0-9._~-]*(?:@[A-Za-z0-9._^~<>=*-]+)?$/;
const IMAGE = /^[a-z0-9][a-z0-9._/-]*:[A-Za-z0-9._-]+$/;

const POSTGRES_URL = "postgres://tasker:tasker@postgres:5432/tasker_test";

const refuse = (entry: string, why: string) =>
  new ApiError(
    "VALIDATION",
    `The definition's toolchain entry "${entry}" ${why}.`,
    "Toolchain entries are Debian packages (git, jq), npm packages (@scope/name, or npm:name), gh, playwright-chromium, or a postgres image (postgres:17-alpine); fix it with `scaffold sandbox apply --file <definition>.json`.",
  );

/**
 * Sorts each toolchain entry (docs/sandbox.md, "The launcher"): `gh` and `playwright-chromium` are
 * known tools, a scoped name (`@anthropic-ai/claude-code`) or `npm:<name>` an npm package installed
 * globally, `<image>:<tag>` a service container (only Postgres is known today), anything else a
 * Debian package. Entries are checked here because they end up in the Dockerfile's commands.
 */
export function planToolchain(toolchain: string[]): ToolchainPlan {
  const plan: ToolchainPlan = { apt: [], npm: [], gh: false, playwright: false, services: [] };
  for (const raw of toolchain) {
    const entry = raw.trim();
    if (entry === "gh") plan.gh = true;
    else if (entry === "playwright-chromium") plan.playwright = true;
    else if (entry.startsWith("@") || entry.startsWith("npm:")) {
      const pkg = entry.startsWith("npm:") ? entry.slice(4) : entry;
      if (!NPM.test(pkg)) throw refuse(entry, "isn't an npm package name");
      plan.npm.push(pkg);
    } else if (entry.includes(":")) {
      if (!IMAGE.test(entry)) throw refuse(entry, "isn't an image reference");
      const repo = entry.slice(0, entry.lastIndexOf(":"));
      if (repo.split("/").pop() !== "postgres") throw refuse(entry, "is an image the launcher doesn't know how to run beside the sandbox");
      if (plan.services.some((s) => s.kind === "postgres")) throw refuse(entry, "is a second Postgres");
      plan.services.push({ kind: "postgres", image: entry, host: "postgres", port: 5432, env: { SANDBOX_POSTGRES_URL: POSTGRES_URL } });
    } else {
      if (!APT.test(entry)) throw refuse(entry, "isn't a Debian package name");
      plan.apt.push(entry);
    }
  }
  return plan;
}

/** `docker run` arguments for a service, after the name, network and labels the launcher adds. */
export function serviceRunArgs(s: ServicePlan): string[] {
  // A disposable database for the tests, in memory, not published to the host (as sandbox/compose.yaml had it).
  return [
    "--tmpfs",
    "/var/lib/postgresql/data",
    "-e",
    "POSTGRES_USER=tasker",
    "-e",
    "POSTGRES_PASSWORD=tasker",
    "-e",
    "POSTGRES_DB=tasker_test",
    "--health-cmd",
    "pg_isready -U tasker -d tasker_test",
    "--health-interval",
    "2s",
    s.image,
  ];
}
