// RUN-5 review of PR #120, finding 3: recording the session as the agent starts may fail (scaffold
// briefly down) without ending the agent. The Agent SDK's query() is mocked.
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";

const seen: { options: Record<string, unknown> }[] = [];
const assistant = (id: string, output: number) => ({ type: "assistant", session_id: "ses-1", parent_tool_use_id: null, message: { id, model: "claude-opus-5-5", usage: { input_tokens: 1, output_tokens: output, cache_read_input_tokens: 1000, cache_creation_input_tokens: 100 } } });
vi.mock("@anthropic-ai/claude-agent-sdk", () => ({
  query: (q: { prompt: string; options: Record<string, unknown> }) =>
    (seen.push(q), async function* () {
      yield { type: "system", subtype: "init", session_id: "ses-1", model: "claude-test" };
      if (q.prompt === "stream") {
        // Spends, then is aborted: the SDK throws and sends no result (RUN-23).
        // m1's assistant messages carry a usage that isn't final (2 output tokens); its message_delta gives 30.
        yield { type: "stream_event", parent_tool_use_id: null, event: { type: "message_start", message: { id: "m1", model: "claude-opus-5-5", usage: { input_tokens: 1, output_tokens: 2, cache_read_input_tokens: 1000, cache_creation_input_tokens: 100 } } } };
        yield assistant("m1", 2);
        yield assistant("m1", 2);
        yield { type: "stream_event", parent_tool_use_id: null, event: { type: "message_delta", usage: { output_tokens: 30 } } };
        yield assistant("m2", 20);
        const ctrl = q.options.abortController as AbortController;
        await new Promise((resolve) => (ctrl.signal.aborted ? resolve(null) : ctrl.signal.addEventListener("abort", resolve, { once: true })));
        throw new Error("Claude Code process aborted by user");
      }
      if (q.prompt === "hold") {
        // Runs until its abort controller is aborted, as the SDK stops a query.
        const ctrl = q.options.abortController as AbortController;
        await new Promise((resolve) => (ctrl.signal.aborted ? resolve(null) : ctrl.signal.addEventListener("abort", resolve, { once: true })));
        yield { type: "result", subtype: "error_during_execution", session_id: "ses-1", usage: {}, total_cost_usd: 0 };
        return;
      }
      if (q.prompt === "limit" || q.prompt === "limit-line") {
        // RUN-26, as run 1 of RUN-25 saw it: the API refuses the turn with the account's five-hour
        // limit; the SDK reports a synthetic assistant message, then still ends the query `success`
        // with the limit line as its result and no structured output.
        const line = "You've hit your 5-hour limit · resets 2:40am (UTC)";
        if (q.prompt === "limit") {
          yield { type: "rate_limit_event", session_id: "ses-1", rate_limit_info: { status: "rejected", rateLimitType: "five_hour", resetsAt: 1798000000 } };
          yield { type: "assistant", session_id: "ses-1", parent_tool_use_id: null, error: "rate_limit", message: { id: "m9", model: "<synthetic>", content: [{ type: "text", text: line }], usage: { input_tokens: 0, output_tokens: 0 } } };
        }
        yield { type: "result", subtype: "success", session_id: "ses-1", result: line, usage: { input_tokens: 0, output_tokens: 0 }, total_cost_usd: 0.02 };
        return;
      }
      if (q.prompt === "github-limit") {
        yield { type: "result", subtype: "success", session_id: "ses-1", result: "Blocked: GitHub API rate limit exceeded", usage: { input_tokens: 1, output_tokens: 1 }, total_cost_usd: 0.1 };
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

  it("an aborted agent reports what its streamed messages add up to, on top of its session's earlier spend (RUN-23)", async () => {
    const agents = new SdkAgents({ cwd: "/repo", claudeToken: "t", scaffoldMcpUrl: "http://x/mcp", scaffoldToken: "s", version: "0", log: { info: () => {}, error: () => {} }, projectsDir: mkdtempSync(join(tmpdir(), "projects-")) });
    const stop = new AbortController();
    const run = agents.run({ prompt: "stream", model: "opus", resume: "ses-1", priorUsage: { output_tokens: 100, total_cost_usd: 1 }, signal: stop.signal });
    await new Promise((r) => setTimeout(r, 10));
    stop.abort();
    const r = await run;
    expect(r).toMatchObject({ ok: false, aborted: true, sessionId: "ses-1" });
    // m1 counted once at its highest (30) plus m2 (20); 2,000 cache reads at $0.20 and 200 writes at $5 per million.
    const cost = (2 * 4 + 50 * 20 + 2000 * 0.2 + 200 * 5) / 1_000_000;
    expect(r.usage).toMatchObject({ input_tokens: 2, output_tokens: 150, cache_read_input_tokens: 2000, cache_creation_input_tokens: 200, total_cost_usd: expect.closeTo(1 + cost, 9) });
  });

  it("an aborted agent also counts what its transcript holds since it started: subagents stream no usage (RUN-23)", async () => {
    const projects = mkdtempSync(join(tmpdir(), "projects-"));
    mkdirSync(join(projects, "-repo", "ses-1", "subagents"), { recursive: true });
    const soon = new Date(Date.now() + 60_000).toISOString();
    const entry = (at: string, id: string, output: number) => JSON.stringify({ type: "assistant", timestamp: at, message: { id, model: "claude-opus-5-5", usage: { input_tokens: 1, output_tokens: output, cache_read_input_tokens: 1000, cache_creation_input_tokens: 100 } } });
    // m1 again (the stream already has it, at 30), and an earlier query's message, which doesn't count.
    writeFileSync(join(projects, "-repo", "ses-1.jsonl"), [entry("2026-01-01T00:00:00.000Z", "old", 9000), entry(soon, "m1", 30)].join("\n"));
    writeFileSync(join(projects, "-repo", "ses-1", "subagents", "agent-a.jsonl"), entry(soon, "sub1", 500));
    const agents = new SdkAgents({ cwd: "/repo", claudeToken: "t", scaffoldMcpUrl: "http://x/mcp", scaffoldToken: "s", version: "0", log: { info: () => {}, error: () => {} }, projectsDir: projects });
    const stop = new AbortController();
    const run = agents.run({ prompt: "stream", model: "opus", resume: "ses-1", signal: stop.signal });
    await new Promise((r) => setTimeout(r, 10));
    stop.abort();
    expect((await run).usage).toMatchObject({ input_tokens: 3, output_tokens: 550 });
  });

  it("asks for the stream events, which carry each message's final usage (RUN-23)", async () => {
    const agents = new SdkAgents({ cwd: "/repo", claudeToken: "t", scaffoldMcpUrl: "http://x/mcp", scaffoldToken: "s", version: "0", log: { info: () => {}, error: () => {} } });
    await agents.run({ prompt: "build", model: "opus" });
    expect(seen.at(-1)!.options.includePartialMessages).toBe(true);
  });

  it("returns the account's usage limit as `limit`, with its reset time, not as an answer (RUN-26)", async () => {
    const agents = new SdkAgents({ cwd: "/repo", claudeToken: "t", scaffoldMcpUrl: "http://x/mcp", scaffoldToken: "s", version: "0", log: { info: () => {}, error: () => {} } });
    const r = await agents.run({ prompt: "limit", model: "opus", schema: { type: "object" } });
    expect(r).toMatchObject({ ok: false, aborted: false, sessionId: "ses-1", structured: null, limit: { message: "You've hit your 5-hour limit · resets 2:40am (UTC)", resetsAt: new Date(1798000000 * 1000).toISOString() } });
    expect(r.error).toContain("usage limit");
    expect(r.usage.total_cost_usd).toBe(0.02);
    // Only the limit line, no synthetic message or event: the reset time is read from the line.
    const line = await agents.run({ prompt: "limit-line", model: "opus", schema: { type: "object" } });
    expect(line.ok).toBe(false);
    expect(line.limit!.resetsAt).toMatch(/T02:40:00\.000Z$/);
    // Another service's rate limit, in an answer without structured output, is no limit (review of PR #135).
    const other = await agents.run({ prompt: "github-limit", model: "opus", schema: { type: "object" } });
    expect(other).toMatchObject({ ok: true, structured: null });
    expect(other.limit).toBeUndefined();
    // An answer is still an answer.
    expect((await agents.run({ prompt: "build", model: "opus" })).limit).toBeUndefined();
  });
});
