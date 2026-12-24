// The CLI against the real scaffold routes in memory (the server's modules, auth and /api routes
// from scaffold-server's dist on a test database), as scaffold-runner's tests do. Users: root (an
// admin, with a human admin token for the CLI) and mia (a member, with a member token).
import { randomBytes } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Hono } from "hono";
import { ZodError } from "zod";
import { ScaffoldError } from "@scaffold/platform-core";
import { createAuthenticate } from "../../scaffold-server/dist/auth.js";
import { ContentUrlSigner } from "../../scaffold-server/dist/content-url-signer.js";
import type { Env } from "../../scaffold-server/dist/env.js";
import { ERROR_STATUS } from "../../scaffold-server/dist/error-status.js";
import { openServer, type ServerScaffold } from "../../scaffold-server/dist/modules.js";
import { registerApiRoutes } from "../../scaffold-server/dist/routes/index.js";
import { validationError } from "../../scaffold-server/dist/validation-error.js";
import { freshDatabase } from "../../tasker-core/test/db.js";
import type { Fetch } from "../src/api/fetch.js";
import { runCli } from "../src/cli.js";
import type { CliIo } from "../src/io.js";
import type { Docker } from "../src/sandbox/docker.js";

export const BASE = "http://scaffold.test";

export interface Harness {
  svc: ServerScaffold;
  fetch: Fetch;
  rootToken: string;
  memberToken: string;
  configFile: string;
  /** A temp dir for the test's files (definitions, playbooks), removed on close. */
  dir: string;
  /**
   * Runs `scaffold <argv>`; `secrets` answer the prompts in order; `stdin` is what `--file -` (or no `--file`) reads;
   * `onSleep` runs at each wait between polls (n from 1) with the URLs opened in the browser so far, so a test can approve a sign-in there.
   */
  run(
    argv: string[],
    opts?: { docker?: Docker; secrets?: string[]; env?: NodeJS.ProcessEnv; interactive?: boolean; fetch?: Fetch; stdin?: string; browser?: boolean; onSleep?: (n: number, opened: string[]) => Promise<void> },
  ): Promise<{ code: number; out: string; err: string; prompts: string[]; serverArgs: string[][]; opened: string[]; sleeps: number[] }>;
  close(): Promise<void>;
}

export async function harness(): Promise<Harness> {
  const db = await freshDatabase();
  const svc = await openServer({ databaseUrl: db.url, actor: { id: "elly", kind: "human" } });
  const app = new Hono<Env>();
  app.onError((err, c) => {
    if (err instanceof ScaffoldError) return c.json(err.toJSON(), ERROR_STATUS[err.code] ?? 400);
    if (err instanceof ZodError) return c.json(validationError(err), 400);
    return c.json({ error: "INTERNAL", message: String(err) }, 500);
  });
  app.use("/api/*", createAuthenticate(svc, new ContentUrlSigner(randomBytes(32))));
  registerApiRoutes(app);
  const fetch: Fetch = async (url, init) => app.request(url, init);

  await svc.services.users.createUser({ id: "root", password: "root-password", role: "admin", display_name: "Root" });
  await svc.services.users.createUser({ id: "mia", password: "mia-password", role: "member" });
  const rootToken = (await svc.services.tokens.createToken({ actor: "root", kind: "human", role: "admin", label: "cli" })).token;
  const memberToken = (await svc.services.tokens.createToken({ actor: "mia", kind: "human", role: "member", label: "cli" })).token;
  const dir = mkdtempSync(join(tmpdir(), "scaffold-cli-"));
  const configFile = join(dir, ".scaffold", "cli.json");

  return {
    svc,
    fetch,
    rootToken,
    memberToken,
    configFile,
    dir,
    async run(argv, opts = {}) {
      const out: string[] = [];
      const err: string[] = [];
      const prompts: string[] = [];
      const serverArgs: string[][] = [];
      const secrets = [...(opts.secrets ?? [])];
      const opened: string[] = [];
      const sleeps: number[] = [];
      const io: CliIo = {
        out: (t) => out.push(t),
        err: (t) => err.push(t),
        env: opts.env ?? {},
        fetch: opts.fetch ?? fetch,
        readSecret: async (prompt) => {
          prompts.push(prompt);
          return secrets.shift() ?? "";
        },
        readText: async (file) => (file && file !== "-" ? readFile(file, "utf8") : (opts.stdin ?? "")),
        interactive: opts.interactive ?? false,
        configFile,
        openBrowser: async (url) => {
          opened.push(url);
          return opts.browser ?? true;
        },
        sleep: async (ms) => {
          sleeps.push(ms);
          if (sleeps.length > 50) throw new Error("still polling after 50 waits");
          await opts.onSleep?.(sleeps.length, opened);
        },
        machineName: "test-box",
        runServer: async (args) => {
          serverArgs.push(args);
          return 0;
        },
        docker: opts.docker ?? {
          run: async () => ({ code: 127, stdout: "", stderr: "docker was not found on the PATH" }),
          stream: async () => 127,
        },
      };
      const code = await runCli(argv, io);
      return { code, out: out.join("\n"), err: err.join("\n"), prompts, serverArgs, opened, sleeps };
    },
    async close() {
      await svc.close();
      await db.drop();
      rmSync(dir, { recursive: true, force: true });
    },
  };
}
