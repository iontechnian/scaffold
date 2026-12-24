import type { AccessTokenDTO } from "@scaffold/platform-core";
import type { RunnerDTO, SandboxDTO } from "@scaffold/runner-core";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { seg, type ApiClient } from "../api/api-client.js";
import { ApiError } from "../api/api-error.js";
import type { CommandContext } from "../commands/context.js";
import type { Docker } from "./docker.js";
import { renderDockerfile, writeBuildContext } from "./dockerfile.js";
import { dockerNames, LABEL, VERSION_LABEL } from "./sandbox-names.js";
import { HostValues } from "./sandbox-secrets.js";
import { loadState, removeState, saveState, secretsFile, type SandboxState } from "./sandbox-state.js";
import { planToolchain, serviceRunArgs, type ToolchainPlan } from "./toolchain.js";
import { trackerUrl } from "./tracker-url.js";

/** How often, and how long, `up` and `update` wait for the runner to come online (a first start clones, installs and builds). */
export const RUNNER_POLL_MS = 10_000;
export const RUNNER_WAIT_MS = 30 * 60_000;
/** How long the launcher waits for a service (Postgres) to report healthy. */
const SERVICE_POLL_MS = 2_000;
const SERVICE_POLLS = 30;

/** The container as `docker inspect` describes it: the parts the launcher reads. */
interface ContainerInfo {
  status: string;
  startedAt: string;
  restartCount: number;
  version: number | null;
}

/** The host-side operations of `scaffold sandbox up | down | status | logs | update` (RUN-10, D69, D89). */
export class Launcher {
  private readonly names;

  constructor(
    private readonly ctx: CommandContext,
    private readonly docker: Docker,
    readonly name: string,
  ) {
    this.names = dockerNames(name);
  }

  private progress(text: string): void {
    this.ctx.io.err(text);
  }

  /** `docker <args>`, its stdout; a failure is a DOCKER error with what Docker said. */
  private async must(args: string[], doing: string): Promise<string> {
    const r = await this.docker.run(args);
    if (r.code !== 0) throw new ApiError("DOCKER", `${doing} failed: ${(r.stderr || r.stdout).trim() || `docker exited with ${r.code}`}.`, "Check that Docker is running on this host (`docker info`), then run the command again.");
    return r.stdout;
  }

  private async checkDocker(): Promise<void> {
    const r = await this.docker.run(["version", "--format", "{{.Server.Version}}"]);
    if (r.code !== 0)
      throw new ApiError("DOCKER", `Docker isn't usable on this host: ${(r.stderr || r.stdout).trim() || `docker exited with ${r.code}`}.`, "The sandbox commands run on the host that runs the sandbox: install Docker there (or start Docker Desktop) and run the command again.");
  }

  private async inspect(container: string): Promise<ContainerInfo | null> {
    const r = await this.docker.run(["inspect", "--type", "container", container]);
    if (r.code !== 0) return null;
    const [c] = JSON.parse(r.stdout) as { State: { Status: string; StartedAt: string }; RestartCount?: number; Config: { Labels?: Record<string, string> | null } }[];
    if (!c) return null;
    const v = Number(c.Config.Labels?.[VERSION_LABEL]);
    return { status: c.State.Status, startedAt: c.State.StartedAt, restartCount: c.RestartCount ?? 0, version: Number.isInteger(v) ? v : null };
  }

  private async definition(client: ApiClient): Promise<SandboxDTO> {
    return client.get<SandboxDTO>(`/api/sandboxes/${seg(this.name)}`);
  }

  /** The runner's token: the stored one while the server still lists it as active, else a new agent token for the signed-in person (POST /api/tokens). */
  private async runnerToken(client: ApiClient, url: string, runner: string, state: SandboxState | null): Promise<SandboxState> {
    if (state && state.url === url && state.runner === runner) {
      const mine = await client.get<AccessTokenDTO[]>("/api/tokens");
      if (mine.some((t) => t.id === state.token_id && !t.revoked_at)) return state;
    }
    const created = await client.post<AccessTokenDTO & { token: string }>("/api/tokens", { agent: runner, label: `sandbox ${this.name} on ${this.ctx.io.machineName}` });
    const next: SandboxState = { name: this.name, url, runner, token_id: created.id, token: created.token, version: state?.version ?? null };
    // Kept at once, so a build that fails doesn't leave a token nobody holds.
    await saveState(this.ctx.io.configFile, next);
    this.progress(`Issued runner ${runner}'s token (${created.id}, works for you).`);
    return next;
  }

  /** `up` (a new sandbox) and `update` (the same one rebuilt from the definition's current version, its volumes kept). */
  async launch(mode: "up" | "update"): Promise<void> {
    await this.checkDocker();
    const target = await this.ctx.resolve();
    const client = await this.ctx.client();
    const def = await this.definition(client);
    if (!def.clone.length)
      throw new ApiError("VALIDATION", `Sandbox ${def.name} clones nothing.`, 'Set "repos" in its definition, or give its spaces a GitHub repo, and store it with `scaffold sandbox apply --file <definition>.json`.');
    const plan = planToolchain(def.toolchain);
    const dockerfile = renderDockerfile(def.image, plan);

    const existing = await this.inspect(this.names.container);
    if (mode === "up" && existing)
      throw new ApiError(
        "CONFLICT",
        `Sandbox ${this.name} already exists on this host (${existing.status}, made from version ${existing.version ?? "?"}).`,
        `\`scaffold sandbox update ${this.name}\` rebuilds it from the definition's current version, \`scaffold sandbox status ${this.name}\` shows it, \`scaffold sandbox down ${this.name}\` removes it.`,
      );
    if (mode === "update" && !existing) throw new ApiError("NOT_FOUND", `Sandbox ${this.name} isn't on this host.`, `Create it with \`scaffold sandbox up ${this.name}\`.`);

    const values = await HostValues.read(this.ctx.io.env, secretsFile(this.ctx.io.configFile, this.name));
    const secrets = values.secrets(def.secrets);
    const prior = await loadState(this.ctx.io.configFile, this.name);
    const runner = this.ctx.values.runner?.trim() || prior?.runner || this.name;
    let state = await this.runnerToken(client, target.url, runner, prior);

    const tag = this.names.imageTag(def.version);
    this.progress(`Building ${tag} from ${def.image} (definition ${def.name} version ${def.version})...`);
    const context = await writeBuildContext(dockerfile);
    try {
      const code = await this.docker.stream(["build", "--label", `${LABEL}=${this.name}`, "--label", `${VERSION_LABEL}=${def.version}`, "-t", tag, context]);
      if (code !== 0) throw new ApiError("DOCKER", `Building the image failed (docker exited with ${code}).`, "Read the build output above; fix the definition's image or toolchain with `scaffold sandbox apply --file <definition>.json` and run the command again.");
    } finally {
      await rm(context, { recursive: true, force: true });
    }

    if ((await this.docker.run(["network", "inspect", this.names.network])).code !== 0) await this.must(["network", "create", "--label", `${LABEL}=${this.name}`, this.names.network], "Creating the network");
    for (const v of this.names.volumes) await this.must(["volume", "create", "--label", `${LABEL}=${this.name}`, v.name], `Creating volume ${v.name}`);
    await this.startServices(plan);

    if (existing) {
      this.progress(`Replacing the container made from version ${existing.version ?? "?"} (its volumes are kept)...`);
      await this.docker.run(["stop", "--time", "60", this.names.container]);
      await this.must(["rm", "--force", this.names.container], "Removing the old container");
    }
    const startedAt = Date.now();
    await this.startContainer(def, plan, state, secrets, values, tag);
    state = { ...state, version: def.version };
    await saveState(this.ctx.io.configFile, state);
    if (existing?.version != null && existing.version !== def.version) await this.docker.run(["image", "rm", this.names.imageTag(existing.version)]);
    this.progress(`Started ${this.names.container} (version ${def.version}), runner ${runner}.`);

    if (this.ctx.values.detach) {
      this.ctx.io.out(`Sandbox ${this.name} started from version ${def.version}; runner ${runner} comes online once it has cloned and set up (\`scaffold sandbox status ${this.name}\`).`);
      return;
    }
    const r = await this.waitForRunner(client, runner, startedAt);
    this.ctx.print({ sandbox: this.name, version: def.version, container: this.names.container, runner: r }, () => `Sandbox ${this.name} is up (version ${def.version}): runner ${r.name} is ${r.status}${r.spaces.length ? `, works in ${r.spaces.map((s) => s.key).join(", ")}` : `; give it spaces with \`scaffold runner assign ${r.name} <SPACE>\``}.`);
  }

  private async startServices(plan: ToolchainPlan): Promise<void> {
    for (const s of plan.services) {
      const name = this.names.service(s.kind);
      await this.docker.run(["rm", "--force", name]);
      await this.must(["run", "-d", "--name", name, "--network", this.names.network, "--network-alias", s.host, "--restart", "unless-stopped", "--label", `${LABEL}=${this.name}`, ...serviceRunArgs(s)], `Starting ${s.image}`);
      for (let i = 0; ; i++) {
        const health = (await this.docker.run(["inspect", "--format", "{{.State.Health.Status}}", name])).stdout.trim();
        if (health === "healthy") break;
        if (i >= SERVICE_POLLS) throw new ApiError("DOCKER", `${s.image} didn't become healthy (last: ${health || "unknown"}).`, `See why with \`docker logs ${name}\`, then run the command again.`);
        await this.ctx.io.sleep(SERVICE_POLL_MS);
      }
      this.progress(`Started ${name} (${s.image}).`);
    }
  }

  /** `docker run`, everything the sandbox is told in an env file (0600, removed after), so no secret is on a command line. */
  private async startContainer(def: SandboxDTO, plan: ToolchainPlan, state: SandboxState, secrets: Record<string, string>, values: HostValues, tag: string): Promise<void> {
    const tracker = trackerUrl(state.url);
    const env: Record<string, string> = {
      SANDBOX_NAME: this.name,
      SANDBOX_REPOS: def.clone.join(" "),
      SANDBOX_SETUP: JSON.stringify(def.setup),
      SANDBOX_ALLOWLIST: def.allowlist.join(" "),
      SANDBOX_SERVICES: plan.services.map((s) => `${s.host}:${s.port}`).join(" "),
      SANDBOX_TRACKER_HOST: tracker.host,
      SANDBOX_TRACKER_PORT: String(tracker.port),
      SANDBOX_TASKER_MCP_URL: `${tracker.base}/mcp`,
      SANDBOX_TASKER_TOKEN: state.token,
      SCAFFOLD_RUNNER_URL: tracker.base,
      SCAFFOLD_RUNNER_TOKEN: state.token,
      SCAFFOLD_RUNNER_NAME: state.runner,
      SCAFFOLD_RUNNER_SANDBOX: this.name,
      ...Object.assign({}, ...plan.services.map((s) => s.env)),
      ...secrets,
    };
    // Optional settings held on this host, like the secrets: git's identity, more allowed domains, the firewall off for debugging.
    for (const k of ["GIT_USER_NAME", "GIT_USER_EMAIL", "SANDBOX_EXTRA_DOMAINS", "SANDBOX_FIREWALL", "SANDBOX_RUNNER"]) {
      const v = values.get(k);
      if (v) env[k] = v;
    }
    const bad = Object.entries(env).find(([, v]) => /[\r\n]/.test(v));
    if (bad) throw new ApiError("VALIDATION", `${bad[0]} has a line break in its value.`, `Docker passes values one line each; fix it in the environment or in ${values.fileName}.`);

    const dir = await mkdtemp(join(tmpdir(), "scaffold-sandbox-env-"));
    const envFile = join(dir, "env");
    try {
      await writeFile(envFile, Object.entries(env).map(([k, v]) => `${k}=${v}\n`).join(""), { mode: 0o600 });
      await this.must(
        [
          "run",
          "-d",
          "--name",
          this.names.container,
          "--hostname",
          this.name,
          "--init",
          "--restart",
          "unless-stopped",
          "--stop-timeout",
          "60",
          "--cap-add",
          "NET_ADMIN",
          "--cap-add",
          "NET_RAW",
          "--network",
          this.names.network,
          ...(tracker.hostGateway ? ["--add-host", "host.docker.internal:host-gateway"] : []),
          "--label",
          `${LABEL}=${this.name}`,
          "--label",
          `${VERSION_LABEL}=${def.version}`,
          ...this.names.volumes.flatMap((v) => ["-v", `${v.name}:${v.path}`]),
          "--env-file",
          envFile,
          tag,
        ],
        "Starting the sandbox",
      );
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  }

  /** Polls the runner until it has registered or beaten since the container started; fails if the container stops. */
  private async waitForRunner(client: ApiClient, runner: string, startedAt: number): Promise<RunnerDTO> {
    this.progress(`Waiting for runner ${runner} to come online (a first start clones, installs and builds; Ctrl-C leaves the sandbox running, \`scaffold sandbox logs ${this.name} --follow\` shows it)...`);
    for (let waited = 0; ; waited += RUNNER_POLL_MS) {
      try {
        const r = await client.get<RunnerDTO>(`/api/runners/${seg(runner)}`);
        if (r.status === "online" && Date.parse(r.last_heartbeat_at) >= startedAt - 5_000) return r;
      } catch (e) {
        if (!(e instanceof ApiError) || e.code !== "NOT_FOUND") throw e;
      }
      const c = await this.inspect(this.names.container);
      if (!c || c.status !== "running" || c.restartCount > 0)
        throw new ApiError("DOCKER", `The sandbox's container ${c ? `is ${c.status}${c.restartCount ? ` after ${c.restartCount} restart(s)` : ""}` : "is gone"}, and runner ${runner} isn't online.`, `See why with \`scaffold sandbox logs ${this.name}\`.`);
      if (waited >= RUNNER_WAIT_MS)
        throw new ApiError("TIMEOUT", `Runner ${runner} isn't online after ${RUNNER_WAIT_MS / 60_000} minutes; the sandbox is still running.`, `See where it is with \`scaffold sandbox logs ${this.name}\`, and check again with \`scaffold sandbox status ${this.name}\`.`);
      await this.ctx.io.sleep(RUNNER_POLL_MS);
    }
  }

  /** `down`: the containers and network; with `--volumes` also the clones, the login and the runner's token. */
  async down(): Promise<void> {
    await this.checkDocker();
    const state = await loadState(this.ctx.io.configFile, this.name);
    const existed = (await this.inspect(this.names.container)) !== null;
    if (existed) {
      await this.docker.run(["stop", "--time", "60", this.names.container]);
      await this.must(["rm", "--force", this.names.container], "Removing the sandbox's container");
    }
    await this.docker.run(["rm", "--force", this.names.service("postgres")]);
    await this.docker.run(["network", "rm", this.names.network]);
    const done = [existed ? `Removed ${this.names.container}` : `No container ${this.names.container} on this host`];
    if (this.ctx.values.volumes) {
      for (const v of this.names.volumes) await this.docker.run(["volume", "rm", v.name]);
      if (state) {
        try {
          await (await this.ctx.client()).delete(`/api/tokens/${seg(state.token_id)}`);
          done.push(`revoked runner ${state.runner}'s token`);
        } catch (e) {
          if (!(e instanceof ApiError)) throw e;
          done.push(`couldn't revoke runner ${state.runner}'s token ${state.token_id} (${e.code}: revoke it with \`scaffold token revoke ${state.token_id}\`)`);
        }
        await removeState(this.ctx.io.configFile, this.name);
      }
      done.push("removed its volumes (the clones and the Claude login)");
    } else if (existed) done.push(`kept its volumes and token (\`scaffold sandbox up ${this.name}\` starts it again; \`down --volumes\` removes them)`);
    this.ctx.io.out(`${done.join("; ")}.`);
  }

  /** `status`: the container, the version it was made from against the stored one, and the runner. */
  async status(): Promise<void> {
    await this.checkDocker();
    const state = await loadState(this.ctx.io.configFile, this.name);
    const container = await this.inspect(this.names.container);
    const client = await this.ctx.client();
    const def = await this.definition(client);
    const runnerName = state?.runner ?? this.ctx.values.runner?.trim() ?? this.name;
    let runner: RunnerDTO | null = null;
    try {
      runner = await client.get<RunnerDTO>(`/api/runners/${seg(runnerName)}`);
    } catch (e) {
      if (!(e instanceof ApiError) || e.code !== "NOT_FOUND") throw e;
    }
    const dto = { sandbox: this.name, container: container && { name: this.names.container, status: container.status, started_at: container.startedAt, version: container.version }, stored_version: def.version, runner };
    this.ctx.print(dto, () =>
      [
        container
          ? `${this.name}: ${this.names.container} ${container.status}${container.status === "running" ? ` since ${container.startedAt.slice(0, 19).replace("T", " ")}` : ""}, made from version ${container.version ?? "?"}${container.version !== def.version ? ` (stored: version ${def.version}; \`scaffold sandbox update ${this.name}\` rebuilds it)` : " (current)"}`
          : `${this.name}: not on this host (stored definition: version ${def.version}; \`scaffold sandbox up ${this.name}\` creates it)`,
        runner ? `runner ${runner.name}: ${runner.status}, last heartbeat ${runner.last_heartbeat_at.slice(0, 19).replace("T", " ")}, spaces ${runner.spaces.map((s) => s.key).join(", ") || "(none)"}` : `runner ${runnerName}: not registered`,
      ].join("\n"),
    );
  }

  /** `logs`: the container's output (bootstrap, then the runner's lines); the last 200 lines unless `--all`. */
  async logs(): Promise<void> {
    await this.checkDocker();
    if (!(await this.inspect(this.names.container))) throw new ApiError("NOT_FOUND", `Sandbox ${this.name} isn't on this host.`, `Create it with \`scaffold sandbox up ${this.name}\`.`);
    const code = await this.docker.stream(["logs", ...(this.ctx.values.all ? [] : ["--tail", "200"]), ...(this.ctx.values.follow ? ["--follow"] : []), this.names.container]);
    if (code !== 0) throw new ApiError("DOCKER", `docker logs exited with ${code}.`, "Check that Docker is running on this host.");
  }
}
