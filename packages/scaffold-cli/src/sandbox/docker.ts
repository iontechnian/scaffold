import { spawn } from "node:child_process";

/** What one `docker` command answered. */
export interface DockerResult {
  code: number;
  stdout: string;
  stderr: string;
}

/**
 * The Docker CLI on this host, the only way the launcher touches Docker (RUN-10, D69: the server never
 * does). Injectable so tests run the launcher against a fake.
 */
export interface Docker {
  /** Runs `docker <args>` with its output captured. A missing `docker` answers code 127. */
  run(args: string[]): Promise<DockerResult>;
  /** Runs `docker <args>` with its output shown as it comes (image builds, `logs --follow`); its exit code. */
  stream(args: string[]): Promise<number>;
}

const NOT_FOUND = "docker was not found on the PATH";

/** The real one: the `docker` command, never through a shell. */
export const processDocker: Docker = {
  run: (args) =>
    new Promise((resolve) => {
      const child = spawn("docker", args, { stdio: ["ignore", "pipe", "pipe"] });
      const out: Buffer[] = [];
      const err: Buffer[] = [];
      child.stdout.on("data", (b: Buffer) => out.push(b));
      child.stderr.on("data", (b: Buffer) => err.push(b));
      child.on("error", (e) => resolve({ code: 127, stdout: "", stderr: (e as NodeJS.ErrnoException).code === "ENOENT" ? NOT_FOUND : e.message }));
      child.on("close", (code) => resolve({ code: code ?? 1, stdout: Buffer.concat(out).toString("utf8"), stderr: Buffer.concat(err).toString("utf8") }));
    }),
  stream: (args) =>
    new Promise((resolve) => {
      const child = spawn("docker", args, { stdio: ["ignore", "inherit", "inherit"] });
      child.on("error", (e) => {
        console.error((e as NodeJS.ErrnoException).code === "ENOENT" ? NOT_FOUND : e.message);
        resolve(127);
      });
      child.on("close", (code) => resolve(code ?? 1));
    }),
};
