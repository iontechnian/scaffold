// RUN-5 review of PR #120, finding 3: recording the session as the agent starts may fail (scaffold
// briefly down) without ending the agent. The Agent SDK's query() is mocked.
import { describe, expect, it, vi } from "vitest";

vi.mock("@anthropic-ai/claude-agent-sdk", () => ({
  query: () =>
    (async function* () {
      yield { type: "system", subtype: "init", session_id: "ses-1", model: "claude-test" };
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
});
