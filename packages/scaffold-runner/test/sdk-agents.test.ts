// RUN-5 review of PR #120, finding 3: recording the session as the agent starts may fail (scaffold
// briefly down) without ending the agent. The Agent SDK's query() is mocked.
import { describe, expect, it, vi } from "vitest";

const seen: { options: Record<string, unknown> }[] = [];
vi.mock("@anthropic-ai/claude-agent-sdk", () => ({
  query: (q: { prompt: string; options: Record<string, unknown> }) =>
    (seen.push(q), async function* () {
      yield { type: "system", subtype: "init", session_id: "ses-1", model: "claude-test" };
      if (q.prompt === "hold") {
        // Runs until its abort controller is aborted, as the SDK stops a query.
        const ctrl = q.options.abortController as AbortController;
        await new Promise((resolve) => (ctrl.signal.aborted ? resolve(null) : ctrl.signal.addEventListener("abort", resolve, { once: true })));
        yield { type: "result", subtype: "error_during_execution", session_id: "ses-1", usage: {}, total_cost_usd: 0 };
        return;
      }
      yield { type: "result", subtype: "success", session_id: "ses-1", result: "done", structured_output: { status: "done", summary: "ok" }, usage: { input_tokens: 1, output_tokens: 1 }, total_cost_usd: 0.1 };
    })(),
}));

const { SdkAgents } = await import("../src/agents/sdk-agents.js");

describe("SdkAgents", () => {
  it("logs a failed onSession and lets the agent finish", async () => {
    const errors: string[] = [];
    const agents = new SdkAgents({ cwd: "/repo", claudeToken: "t", scaffoldMcpUrl: "http://x/mcp", scaffoldToken: "s", version: "0", log: { info: () => {}, error: (l) => errors.push(l) } });
    const r = await agents.run({
      prompt: "build",
      model: "opus",
      onSession: async () => {
        throw new Error("PATCH /api/runs/x: 503");
      },
    });
    expect(r).toMatchObject({ ok: true, sessionId: "ses-1", structured: { status: "done" } });
    expect(errors[0]).toContain("not recorded: PATCH /api/runs/x: 503");
  });

  it("gives a decision agent a turn limit, no file edits and no tracker (RUN-6)", async () => {
    const agents = new SdkAgents({ cwd: "/repo", claudeToken: "t", scaffoldMcpUrl: "http://x/mcp", scaffoldToken: "s", version: "0", log: { info: () => {}, error: () => {} } });
    await agents.run({ prompt: "decide", model: "sonnet", maxTurns: 30, readOnly: true, tracker: false });
    expect(seen.at(-1)!.options).toMatchObject({ model: "sonnet", maxTurns: 30, disallowedTools: ["Write", "Edit", "NotebookEdit", "Bash", "Agent", "Task"], mcpServers: {} });
    await agents.run({ prompt: "build", model: "opus" });
    const build = seen.at(-1)!.options;
    expect(build.maxTurns).toBeUndefined();
    expect(build.disallowedTools).toBeUndefined();
    expect(Object.keys(build.mcpServers as object)).toEqual(["scaffold"]);
  });

  it("stops one agent through its request's signal, and every one on abort() (RUN-19)", async () => {
    const agents = new SdkAgents({ cwd: "/repo", claudeToken: "t", scaffoldMcpUrl: "http://x/mcp", scaffoldToken: "s", version: "0", log: { info: () => {}, error: () => {} } });
    const one = new AbortController();
    const first = agents.run({ prompt: "hold", model: "opus", signal: one.signal });
    let secondDone = false;
    const second = agents.run({ prompt: "hold", model: "opus" }).finally(() => (secondDone = true));
    one.abort();
    expect(await first).toMatchObject({ ok: false, aborted: true });
    await new Promise((r) => setTimeout(r, 10));
    expect(secondDone).toBe(false);
    agents.abort();
    expect(await second).toMatchObject({ ok: false, aborted: true });
  });
});
