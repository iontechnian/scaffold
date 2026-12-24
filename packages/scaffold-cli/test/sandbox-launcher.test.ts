// `scaffold sandbox up | update | status | logs | down` (RUN-10, D69, D89): the CLI against the
// server's routes, with a fake Docker CLI standing in for the host's.
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { stateFile } from "../src/sandbox/sandbox-state.js";
import { planToolchain } from "../src/sandbox/toolchain.js";
import { renderDockerfile } from "../src/sandbox/dockerfile.js";
import { parseEnvFile } from "../src/sandbox/sandbox-secrets.js";
import { trackerUrl } from "../src/sandbox/tracker-url.js";
import { FakeDocker } from "./fake-docker.js";
import { BASE, harness, type Harness } from "./harness.js";

let h: Harness;
let docker: FakeDocker;
let root: NodeJS.ProcessEnv;

const DEFINITION = JSON.parse(readFileSync(new URL("../../../sandbox/definition.json", import.meta.url), "utf8")) as { name: string; secrets: string[] };
const HOST_SECRETS = { GH_TOKEN: "ghp_secret", CLAUDE_CODE_OAUTH_TOKEN: "sk-ant-oat-secret" };

beforeEach(async () => {
  h = await harness();
  docker = new FakeDocker();
  root = { SCAFFOLD_URL: BASE, SCAFFOLD_TOKEN: h.rootToken };
  await h.run(["sandbox", "apply"], { env: root, stdin: JSON.stringify(DEFINITION) });
});
afterEach(async () => {
  await h.close();
});

/** Registers the runner as scaffold-runner does inside the container, with the token the launcher gave it. */
const registerFromContainer = async () => {
  const env = docker.containers.get("scaffold-sandbox-scaffold")!.env;
  const res = await h.fetch(`${BASE}/api/runners`, {
    method: "POST",
    headers: { Authorization: `Bearer ${env.SCAFFOLD_RUNNER_TOKEN}`, "Content-Type": "application/json" },
    body: JSON.stringify({ name: env.SCAFFOLD_RUNNER_NAME, version: "0.1.0", sandbox: env.SCAFFOLD_RUNNER_SANDBOX, sandbox_version: 1 }),
  });
  expect(res.status).toBe(200);
};

const up = (argv: string[] = [], env: NodeJS.ProcessEnv = { ...root, ...HOST_SECRETS }) =>
  h.run(["sandbox", "up", "scaffold", ...argv], { env, docker, onSleep: async (n) => (n === 2 ? registerFromContainer() : undefined) });

describe("scaffold sandbox up", () => {
  it("builds the scaffold sandbox from its stored definition, issues the runner's token, starts it and waits until its runner is online", async () => {
    const r = await up(["--runner", "sandbox"]);
    expect(r.err).not.toMatch(/^[A-Z_]+: /m);
    expect(r.code).toBe(0);
    expect(r.out).toBe("Sandbox scaffold is up (version 1): runner sandbox is online; give it spaces with `scaffold runner assign sandbox <SPACE>`.");

    const dockerfile = docker.builds.get("scaffold-sandbox-scaffold:v1")!;
    expect(dockerfile).toMatch(/^FROM node:26-bookworm$/m);
    expect(dockerfile).toMatch(/apt-get install -y --no-install-recommends ca-certificates .* python3 make g\+\+ \\/);
    expect(dockerfile).toContain("RUN npm install -g @anthropic-ai/claude-code");
    expect(dockerfile).toContain("cli.github.com");
    expect(dockerfile).toContain("playwright@latest install --with-deps chromium");
    expect(dockerfile).not.toContain("postgres");

    expect(docker.containers.get("scaffold-sandbox-scaffold-postgres")).toMatchObject({ image: "postgres:17-alpine" });
    expect([...docker.volumes]).toEqual(["scaffold-sandbox-scaffold-workspace", "scaffold-sandbox-scaffold-claude", "scaffold-sandbox-scaffold-state"]);
    const c = docker.containers.get("scaffold-sandbox-scaffold")!;
    expect(c.labels).toEqual({ "scaffold.sandbox": "scaffold", "scaffold.sandbox.version": "1" });
    expect(c.env).toMatchObject({
      SANDBOX_REPOS: "iontechnian/scaffold",
      SANDBOX_SETUP: JSON.stringify(["npm ci --ignore-scripts --no-audit --no-fund", "npm run build", "npx playwright install chromium"]),
      SANDBOX_SERVICES: "postgres:5432",
      SANDBOX_POSTGRES_URL: "postgres://tasker:tasker@postgres:5432/tasker_test",
      SANDBOX_TRACKER_HOST: "scaffold.test",
      SANDBOX_TRACKER_PORT: "80",
      SANDBOX_TASKER_MCP_URL: `${BASE}/mcp`,
      SCAFFOLD_RUNNER_URL: BASE,
      SCAFFOLD_RUNNER_NAME: "sandbox",
      SCAFFOLD_RUNNER_SANDBOX: "scaffold",
      ...HOST_SECRETS,
    });
    expect(c.env.SANDBOX_ALLOWLIST!.split(" ")).toContain("api.anthropic.com");
    // No secret on a command line: they go through the env file only.
    for (const call of docker.calls) expect(call.join(" ")).not.toMatch(/ghp_secret|sk-ant-oat-secret|tsk_|scf_/);
    expect(c.env.SANDBOX_TASKER_TOKEN).toBe(c.env.SCAFFOLD_RUNNER_TOKEN);

    // The runner's token is an agent token that works for the signed-in person, kept on this host only.
    const tokens = await h.svc.services.tokens.listTokens({ all: true });
    const issued = tokens.find((t) => t.actor === "sandbox")!;
    expect(issued).toMatchObject({ actor_kind: "agent", owner: "root", label: "sandbox scaffold on test-box" });
    const state = JSON.parse(readFileSync(stateFile(h.configFile, "scaffold"), "utf8"));
    expect(state).toMatchObject({ name: "scaffold", url: BASE, runner: "sandbox", token_id: issued.id, token: c.env.SANDBOX_TASKER_TOKEN, version: 1 });
    expect(statSync(stateFile(h.configFile, "scaffold")).mode & 0o777).toBe(0o600);

    // A second up refuses; status shows it current and the runner online.
    const again = await up();
    expect(again.code).toBe(1);
    expect(again.err).toMatch(/^CONFLICT: Sandbox scaffold already exists on this host \(running, made from version 1\)\.\n {2}`scaffold sandbox update scaffold`/);
    const status = await h.run(["sandbox", "status", "scaffold"], { env: root, docker });
    expect(status.out).toMatch(/^scaffold: scaffold-sandbox-scaffold running since 2026-12-24 08:00:00, made from version 1 \(current\)\nrunner sandbox: online, last heartbeat \S+ \S+, spaces \(none\)$/);
  });

  it("reads secrets from the sandbox's file when the environment lacks them, and names the missing ones", async () => {
    const missing = await up([], root);
    expect(missing.code).toBe(1);
    expect(missing.err).toContain("VALIDATION: No value on this host for the definition's secrets GH_TOKEN, CLAUDE_CODE_OAUTH_TOKEN.");
    expect(missing.err).toContain(join(h.dir, ".scaffold", "sandboxes", "scaffold.env"));
    expect(docker.containers.size).toBe(0);

    mkdirSync(join(h.dir, ".scaffold", "sandboxes"), { recursive: true });
    writeFileSync(join(h.dir, ".scaffold", "sandboxes", "scaffold.env"), '# for the scaffold sandbox\nGH_TOKEN="ghp_file"\nCLAUDE_CODE_OAUTH_TOKEN=oat_file\nGIT_USER_NAME=Sandbox Bot\n');
    const r = await up(["--detach"], root);
    expect(r.code).toBe(0);
    expect(r.out).toMatch(/^Sandbox scaffold started from version 1; runner scaffold comes online/);
    expect(docker.containers.get("scaffold-sandbox-scaffold")!.env).toMatchObject({ GH_TOKEN: "ghp_file", CLAUDE_CODE_OAUTH_TOKEN: "oat_file", GIT_USER_NAME: "Sandbox Bot", SCAFFOLD_RUNNER_NAME: "scaffold" });
  });

  it("stops waiting when the container stops, and reports Docker missing or a failed build", async () => {
    const env = { ...root, ...HOST_SECRETS };
    const crashed = await h.run(["sandbox", "up", "scaffold"], { env, docker, onSleep: async () => void (docker.containers.get("scaffold-sandbox-scaffold")!.status = "exited") });
    expect(crashed.code).toBe(1);
    expect(crashed.err).toMatch(/DOCKER: The sandbox's container is exited, and runner scaffold isn't online\.\n {2}See why with `scaffold sandbox logs scaffold`\./);

    const none = await h.run(["sandbox", "up", "scaffold"], { env });
    expect(none.err).toMatch(/^DOCKER: Docker isn't usable on this host: docker was not found on the PATH\./);

    const other = new FakeDocker();
    other.buildCode = 1;
    const failed = await h.run(["sandbox", "up", "scaffold"], { env, docker: other });
    expect(failed.err).toMatch(/DOCKER: Building the image failed \(docker exited with 1\)\./);
    expect(other.containers.size).toBe(0);
    // The token issued before the build is kept, and reused by the next try.
    const before = JSON.parse(readFileSync(stateFile(h.configFile, "scaffold"), "utf8")).token_id;
    other.buildCode = 0;
    expect((await h.run(["sandbox", "up", "scaffold", "--detach"], { env, docker: other })).code).toBe(0);
    expect(other.containers.get("scaffold-sandbox-scaffold")!.env.SCAFFOLD_RUNNER_TOKEN).toBeDefined();
    expect(JSON.parse(readFileSync(stateFile(h.configFile, "scaffold"), "utf8")).token_id).toBe(before);
  });
});

describe("scaffold sandbox update | logs | down", () => {
  it("rebuilds from a new definition version with the volumes and token kept, then removes it", async () => {
    const env = { ...root, ...HOST_SECRETS };
    expect((await h.run(["sandbox", "update", "scaffold"], { env, docker })).err).toMatch(/^NOT_FOUND: Sandbox scaffold isn't on this host\.\n {2}Create it with `scaffold sandbox up scaffold`\./);
    expect((await up(["--detach"])).code).toBe(0);
    const firstToken = docker.containers.get("scaffold-sandbox-scaffold")!.env.SCAFFOLD_RUNNER_TOKEN;

    const file = join(h.dir, "definition.json");
    writeFileSync(file, JSON.stringify({ ...DEFINITION, allowlist: [...(DEFINITION as unknown as { allowlist: string[] }).allowlist, "pypi.org"] }));
    const status1 = await h.run(["sandbox", "update", "scaffold", "--file", file, "--detach"], { env, docker });
    expect(status1.code).toBe(0);
    expect(status1.err).toContain("scaffold v1 -> v2: allowlist +pypi.org");
    const c = docker.containers.get("scaffold-sandbox-scaffold")!;
    expect(c.labels["scaffold.sandbox.version"]).toBe("2");
    expect(c.env.SANDBOX_ALLOWLIST).toMatch(/ pypi\.org$/);
    expect(c.env.SCAFFOLD_RUNNER_TOKEN).toBe(firstToken);
    expect([...docker.images]).toEqual(["scaffold-sandbox-scaffold:v2"]);
    expect(docker.volumes.size).toBe(3);

    const wrong = join(h.dir, "other.json");
    writeFileSync(wrong, JSON.stringify({ name: "web", repos: ["acme/web"] }));
    expect((await h.run(["sandbox", "update", "scaffold", "--file", wrong], { env, docker })).err).toMatch(/^VALIDATION: The definition file is for "web", not scaffold\./);

    const logs = await h.run(["sandbox", "logs", "scaffold", "-f"], { env, docker });
    expect(logs.code).toBe(0);
    expect(docker.calls.at(-1)).toEqual(["logs", "--tail", "200", "--follow", "scaffold-sandbox-scaffold"]);

    expect((await h.run(["sandbox", "down", "scaffold"], { env, docker })).out).toMatch(/^Removed scaffold-sandbox-scaffold; kept its volumes and token/);
    expect(docker.containers.size).toBe(0);
    expect(docker.volumes.size).toBe(3);
    expect((await h.run(["sandbox", "status", "scaffold"], { env, docker })).out).toMatch(/^scaffold: not on this host \(stored definition: version 2; `scaffold sandbox up scaffold` creates it\)\nrunner scaffold: not registered$/);

    const purged = await h.run(["sandbox", "down", "scaffold", "--volumes"], { env, docker });
    expect(purged.out).toBe("No container scaffold-sandbox-scaffold on this host; revoked runner scaffold's token; removed its volumes (the clones and the Claude login).");
    expect(docker.volumes.size).toBe(0);
    expect(existsSync(stateFile(h.configFile, "scaffold"))).toBe(false);
    expect((await h.svc.services.tokens.listTokens({ all: true, revoked: true })).find((t) => t.actor === "scaffold")?.revoked_at).not.toBeNull();
  });

  it("refuses a name that isn't a definition name before touching anything", async () => {
    const r = await h.run(["sandbox", "up", "../etc"], { env: root, docker });
    expect(r.err).toMatch(/^VALIDATION: "\.\.\/etc" isn't a sandbox definition name\./);
    expect(docker.calls).toEqual([]);
  });
});

describe("the launcher's pieces", () => {
  it("sorts a toolchain and refuses entries it can't install", () => {
    expect(planToolchain(["git", "gh", "@anthropic-ai/claude-code", "npm:typescript@5", "playwright-chromium", "postgres:17-alpine"])).toMatchObject({
      apt: ["git"],
      npm: ["@anthropic-ai/claude-code", "typescript@5"],
      gh: true,
      playwright: true,
      services: [{ kind: "postgres", image: "postgres:17-alpine", host: "postgres", port: 5432 }],
    });
    expect(() => planToolchain(["redis:7"])).toThrow(/doesn't know how to run beside the sandbox/);
    expect(() => planToolchain(["git; rm -rf /"])).toThrow(/isn't a Debian package name/);
    expect(() => renderDockerfile(null, planToolchain([]))).toThrow(/has no image/);
    expect(renderDockerfile("debian:bookworm", planToolchain([]))).not.toMatch(/npm install|playwright|cli\.github\.com/);
  });

  it("points a server on this host's loopback at host.docker.internal", () => {
    expect(trackerUrl("http://127.0.0.1:4317")).toEqual({ base: "http://host.docker.internal:4317", host: "host.docker.internal", port: 4317, hostGateway: true });
    expect(trackerUrl("https://scaffold.example.com")).toEqual({ base: "https://scaffold.example.com", host: "scaffold.example.com", port: 443, hostGateway: false });
  });

  it("reads KEY=VALUE files", () => {
    expect(parseEnvFile("# c\nA=1\nexport B='two words'\n  C = \" q \"\nbad line\n")).toEqual({ A: "1", B: "two words", C: " q " });
  });
});
