// `scaffold runner ...` over /api/runners and `scaffold run list | end` over /api/runs (PLAT-20).
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { BASE, harness, type Harness } from "./harness.js";

let h: Harness;
let root: NodeJS.ProcessEnv;
let member: NodeJS.ProcessEnv;
let runnerToken: string;

/** A call with the runner's own agent token, as scaffold-runner makes it. */
const asRunner = async (method: string, path: string, body?: unknown) => {
  const res = await h.fetch(`${BASE}${path}`, { method, headers: { Authorization: `Bearer ${runnerToken}`, "Content-Type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) });
  return JSON.parse(await res.text());
};

beforeEach(async () => {
  h = await harness();
  root = { SCAFFOLD_URL: BASE, SCAFFOLD_TOKEN: h.rootToken };
  member = { SCAFFOLD_URL: BASE, SCAFFOLD_TOKEN: h.memberToken };
  await h.svc.services.spaces.createSpace({ name: "Website", key: "WEB" });
  await h.svc.services.taskWrites.createTasks({ space: "WEB", tasks: [{ title: "Login" }] });
  runnerToken = (await h.svc.services.tokens.createToken({ actor: "sandbox-bot", kind: "agent", role: "member" })).token;
  await asRunner("POST", "/api/runners", { name: "sandbox-1", version: "1.2.0" });
});
afterEach(async () => {
  vi.useRealTimers();
  await h.close();
});

describe("scaffold runner", () => {
  it("lists and shows runners, and an admin assigns, unassigns and removes one", async () => {
    expect((await h.run(["runner", "list"], { env: member })).out).toMatch(/^name\s+status\s+version\s+last_heartbeat\s+spaces\nsandbox-1\s+online\s+1\.2\.0\s+\S+ \S+\s+\(none\)$/);

    expect((await h.run(["runner", "assign", "sandbox-1", "WEB"], { env: root })).out).toBe("sandbox-1 works in: WEB.");
    const shown = await h.run(["runner", "show", "sandbox-1"], { env: member });
    expect(shown.out).toMatch(/^sandbox-1 \(\S+\): online, version 1\.2\.0\n {2}registered by sandbox-bot at .+\n {2}spaces: WEB\n {2}budgets: none per run, none per task$/);
    expect((await h.run(["runner", "unassign", "sandbox-1", "WEB"], { env: root })).out).toBe("sandbox-1 works in: (none).");
    expect((await h.run(["runner", "remove", "sandbox-1"], { env: root })).out).toMatch(/^Removed runner sandbox-1 \(\S+, registered by sandbox-bot\)/);
    expect((await h.run(["runner", "list"], { env: member })).out).toBe("No runners have registered yet.");
  });

  it("refuses a member with hints naming the scaffold commands", async () => {
    expect((await h.run(["runner", "assign", "sandbox-1", "WEB"], { env: member })).err).toMatch(/^FORBIDDEN: .*\n {2}.*`scaffold runner assign <RUNNER> <SPACE>`/);
    expect((await h.run(["runner", "remove", "sandbox-1"], { env: member })).err).toMatch(/^FORBIDDEN: .*\n {2}.*`scaffold runner remove sandbox-1`/);
    expect((await h.run(["runner", "assign", "sandbox-1"], { env: root })).code).toBe(2);
  });
});

describe("scaffold run", () => {
  it("lists a task's runs and lets an admin end a lost runner's run", async () => {
    await h.run(["runner", "assign", "sandbox-1", "WEB"], { env: root });
    const run = await asRunner("POST", "/api/runners/sandbox-1/runs", { task: "WEB-1" });
    expect((await h.run(["run", "list", "WEB-1"], { env: member })).out).toMatch(new RegExp(`\\n${run.id}\\s+1\\s+sandbox-1\\s+active\\s+-\\s+`));

    // Online: it ends its own runs.
    expect((await h.run(["run", "end", run.id, "--reason", "token lost"], { env: root })).err).toMatch(/^CONFLICT: Runner sandbox-1 is online/);
    vi.useFakeTimers({ toFake: ["Date"], now: Date.now() + 120_000 });
    expect((await h.run(["run", "end", run.id], { env: root })).err).toMatch(/^VALIDATION: run end needs --reason\./);
    expect((await h.run(["run", "end", run.id, "--reason", "token lost"], { env: member })).err).toMatch(/^FORBIDDEN: .*\n {2}.*`scaffold run end /);
    expect((await h.run(["run", "end", run.id, "--reason", "token lost", "--status", "failed"], { env: root })).out).toBe(`Ended run 1 of WEB-1 (${run.id}) as failed, for runner sandbox-1.`);
  });
});
