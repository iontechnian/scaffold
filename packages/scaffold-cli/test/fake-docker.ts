// A fake Docker CLI for the launcher's tests (RUN-10): it keeps containers, networks, volumes and
// images in memory, records every call, and keeps what each container's env file said.
import { readFileSync } from "node:fs";
import type { Docker, DockerResult } from "../src/sandbox/docker.js";

interface FakeContainer {
  status: string;
  labels: Record<string, string>;
  image: string;
  env: Record<string, string>;
  args: string[];
  restartCount: number;
}

export class FakeDocker implements Docker {
  readonly calls: string[][] = [];
  readonly containers = new Map<string, FakeContainer>();
  readonly networks = new Set<string>();
  readonly volumes = new Set<string>();
  readonly images = new Set<string>();
  /** What each build's context held (Dockerfile and scripts), by tag. */
  readonly builds = new Map<string, string>();
  available = true;
  buildCode = 0;

  private ok = (stdout = ""): DockerResult => ({ code: 0, stdout, stderr: "" });
  private fail = (stderr: string): DockerResult => ({ code: 1, stdout: "", stderr });

  async run(args: string[]): Promise<DockerResult> {
    this.calls.push(args);
    if (!this.available) return { code: 1, stdout: "", stderr: "Cannot connect to the Docker daemon" };
    const [cmd, ...rest] = args;
    const last = rest.at(-1)!;
    if (cmd === "version") return this.ok("27.0.0\n");
    if (cmd === "inspect") {
      const c = this.containers.get(last);
      if (!c) return this.fail(`Error: No such object: ${last}`);
      if (rest[0] === "--format") return this.ok("healthy\n");
      return this.ok(JSON.stringify([{ State: { Status: c.status, StartedAt: "2026-12-24T08:00:00.000Z" }, RestartCount: c.restartCount, Config: { Labels: c.labels } }]));
    }
    if (cmd === "network") {
      if (rest[0] === "inspect") return this.networks.has(last) ? this.ok("[]") : this.fail("not found");
      if (rest[0] === "create") return this.networks.add(last), this.ok();
      if (rest[0] === "rm") return this.networks.delete(last) ? this.ok() : this.fail("not found");
    }
    if (cmd === "volume") {
      if (rest[0] === "create") return this.volumes.add(last), this.ok();
      if (rest[0] === "rm") return this.volumes.delete(last) ? this.ok() : this.fail("not found");
    }
    if (cmd === "image" && rest[0] === "rm") return this.images.delete(last) ? this.ok() : this.fail("not found");
    if (cmd === "stop") return this.containers.has(last) ? (this.containers.get(last)!.status = "exited", this.ok()) : this.fail("not found");
    if (cmd === "rm") return this.containers.delete(last) ? this.ok() : this.fail("not found");
    if (cmd === "run") {
      const name = rest[rest.indexOf("--name") + 1]!;
      if (this.containers.has(name)) return this.fail(`Conflict. The container name "/${name}" is already in use`);
      const labels: Record<string, string> = {};
      rest.forEach((a, i) => {
        if (a === "--label") {
          const [k, v] = rest[i + 1]!.split("=");
          labels[k!] = v!;
        }
      });
      const envAt = rest.indexOf("--env-file");
      const env = envAt >= 0 ? Object.fromEntries(readFileSync(rest[envAt + 1]!, "utf8").trim().split("\n").map((l) => [l.slice(0, l.indexOf("=")), l.slice(l.indexOf("=") + 1)])) : {};
      this.containers.set(name, { status: "running", labels, image: last, env, args: rest, restartCount: 0 });
      return this.ok("c0ffee\n");
    }
    return this.fail(`fake docker doesn't know: ${args.join(" ")}`);
  }

  async stream(args: string[]): Promise<number> {
    this.calls.push(args);
    if (!this.available) return 1;
    if (args[0] === "build") {
      const tag = args[args.indexOf("-t") + 1]!;
      const dir = args.at(-1)!;
      this.builds.set(tag, readFileSync(`${dir}/Dockerfile`, "utf8"));
      for (const f of ["init-firewall.sh", "entrypoint.sh", "bootstrap.sh"]) readFileSync(`${dir}/${f}`);
      if (this.buildCode === 0) this.images.add(tag);
      return this.buildCode;
    }
    if (args[0] === "logs") return this.containers.has(args.at(-1)!) ? 0 : 1;
    return 1;
  }
}
