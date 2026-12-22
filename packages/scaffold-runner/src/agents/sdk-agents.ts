import { homedir } from "node:os";
import { join } from "node:path";
import { query, type Options } from "@anthropic-ai/claude-agent-sdk";
import type { AgentRequest, AgentResult, Agents } from "./agents.js";
import type { Log } from "../log.js";
import { queryTotals } from "./session-usage.js";
import { addTranscript, transcriptUsage } from "./transcript-usage.js";
import { UsageTally, type TallyTotals } from "./usage-tally.js";
import { isLimitText, resetFromText, resetFromUnix, type UsageLimit } from "./usage-limit.js";

/** The text of an assistant message's text blocks. */
const textOf = (content: unknown) =>
  Array.isArray(content)
    ? content
        .filter((b): b is { type: "text"; text: string } => !!b && typeof b === "object" && (b as { type?: unknown }).type === "text" && typeof (b as { text?: unknown }).text === "string")
        .map((b) => b.text)
        .join("\n")
    : "";

/**
 * The tools a read-only agent loses (`AgentRequest.readOnly`): every edit, the shell, which could
 * edit too, and subagents (`Agent`, and its old name `Task`), which could have both.
 */
export const READ_ONLY_DENIED = ["Write", "Edit", "NotebookEdit", "Bash", "Agent", "Task"] as const;

export interface SdkAgentsOptions {
  /** The agents' working directory: the main checkout, so its root `CLAUDE.md` and settings load (a worktree's root `CLAUDE.md` is excluded by `claudeMdExcludes`). */
  cwd: string;
  /** The Claude token, handed to the agent's process as `CLAUDE_CODE_OAUTH_TOKEN`. */
  claudeToken: string;
  /** The scaffold MCP server the agents use, with the runner's token. */
  scaffoldMcpUrl: string;
  scaffoldToken: string;
  version: string;
  /** Where a failed `onSession` callback is logged (it never stops the agent). */
  log: Log;
  /** Claude's projects directory, where the transcripts are (default `$CLAUDE_CONFIG_DIR/projects` or `~/.claude/projects`). */
  projectsDir?: string;
}

/**
 * `Agents` with the TypeScript Agent SDK (decisions.md D72; confirmed by RUN-5's spike): every agent
 * loads the project's settings and `CLAUDE.md` (`settingSources: ["project"]`), runs with
 * permission prompts off (the sandbox contains it, D20), and reaches scaffold only through the
 * runner's MCP connection (`strictMcpConfig`, so the repo's `.mcp.json`, a local tracker at
 * 127.0.0.1:4317, is left out).
 */
export class SdkAgents implements Agents {
  /** The agents running now: the runner drives several runs at once (RUN-19). */
  private readonly running = new Set<AbortController>();

  constructor(private readonly opts: SdkAgentsOptions) {}

  private env(): Record<string, string | undefined> {
    const env: Record<string, string | undefined> = { ...process.env, CLAUDE_CODE_OAUTH_TOKEN: this.opts.claudeToken, CLAUDE_AGENT_SDK_CLIENT_APP: `scaffold-runner/${this.opts.version}` };
    // An API key would take precedence over the subscription token (D72 (2)).
    delete env.ANTHROPIC_API_KEY;
    return env;
  }

  abort() {
    for (const c of this.running) c.abort();
  }

  async run(req: AgentRequest): Promise<AgentResult> {
    const abortController = new AbortController();
    this.running.add(abortController);
    const stop = () => abortController.abort();
    if (req.signal?.aborted) stop();
    else req.signal?.addEventListener("abort", stop, { once: true });
    const options: Options = {
      cwd: this.opts.cwd,
      model: req.model,
      ...(req.effort ? { effort: req.effort } : {}),
      ...(req.resume ? { resume: req.resume } : {}),
      settingSources: ["project"],
      permissionMode: "bypassPermissions",
      allowDangerouslySkipPermissions: true,
      env: this.env(),
      mcpServers: req.tracker === false ? {} : { scaffold: { type: "http", url: this.opts.scaffoldMcpUrl, headers: { Authorization: `Bearer ${this.opts.scaffoldToken}` } } },
      strictMcpConfig: true,
      ...(req.maxTurns ? { maxTurns: req.maxTurns } : {}),
      ...(req.maxBudgetUsd !== undefined ? { maxBudgetUsd: req.maxBudgetUsd } : {}),
      ...(req.readOnly ? { disallowedTools: [...READ_ONLY_DENIED] } : {}),
      ...(req.schema ? { outputFormat: { type: "json_schema", schema: req.schema } } : {}),
      // The stream events carry each main-loop message's final usage, which the assistant messages don't (RUN-23); subagents get none, so a cut-short query also reads its transcript.
      includePartialMessages: true,
      abortController,
    };
    let sessionId: string | null = req.resume ?? null;
    let model: string | null = null;
    // What the agent spends as it goes, so a query cut short (no result) still records it (RUN-23).
    const streamed = new UsageTally();
    const started = new Date().toISOString();
    // A cut-short query's spend: what streamed, plus what its transcript holds since it started, since
    // the SDK streams no usage events for subagents (a live SIGINT check showed their spend missing).
    const cutShort = async () => {
      if (sessionId)
        await addTranscript(this.projectsDir(), sessionId, started, streamed).catch((e) => this.opts.log.error(`session ${sessionId}: transcript not read: ${(e as Error).message}`));
      return streamed.totals();
    };
    const unfinished = async () => queryTotals(req.priorUsage ?? null, null, await cutShort());
    // The account's usage limit (RUN-26): the API refuses the turn, and the SDK reports it as a
    // synthetic assistant message (`error: "rate_limit"`) while the query can still end `success`,
    // with the limit line as its result and no structured output. Seen here, it is returned as
    // `limit`, not as an answer; the reset time comes from a rejected `rate_limit_event`, a retry's
    // `usage_limit`, or the line itself.
    let limited: string | null = null;
    let resetsAt: string | null = null;
    const limit = (text: string): UsageLimit => ({ message: (limited || text || "the account's usage limit was reached").trim(), resetsAt: resetsAt ?? resetFromText(limited || text, Date.now()) });
    try {
      for await (const m of query({ prompt: req.prompt, options })) {
        if (m.type === "assistant") {
          streamed.add(m.message);
          // A later turn going through means the SDK waited the limit out.
          if (!m.parent_tool_use_id) limited = m.error === "rate_limit" ? textOf(m.message.content) || "the account's rate limit was reached" : null;
        } else if (m.type === "rate_limit_event") {
          if (m.rate_limit_info.status === "rejected") resetsAt = resetFromUnix(m.rate_limit_info.resetsAt) ?? resetsAt;
        } else if (m.type === "system" && m.subtype === "api_retry") {
          if (m.usage_limit) resetsAt = resetFromUnix(m.usage_limit.resets_at) ?? resetsAt;
        } else if (m.type === "stream_event") streamed.addStreamEvent(m.event, m.parent_tool_use_id);
        else if (m.type === "system" && m.subtype === "init") {
          sessionId = m.session_id;
          model = m.model;
          // Recording the session (for a restart to resume it) is worth a try, not the agent's life:
          // a failure here (scaffold briefly down) is logged and the agent carries on (D81 (7)).
          try {
            await req.onSession?.(m.session_id);
          } catch (e) {
            this.opts.log.error(`session ${m.session_id}: not recorded: ${(e as Error).message}`);
          }
        } else if (m.type === "result") {
          const usage = queryTotals(req.priorUsage ?? null, { usage: m.usage ?? {}, totalCostUsd: m.total_cost_usd }, abortController.signal.aborted ? await cutShort() : streamed.totals());
          const aborted = abortController.signal.aborted;
          const structured = m.subtype === "success" ? (m.structured_output ?? null) : null;
          const text = m.subtype === "success" ? m.result : "";
          // A limit that ended the query: no answer came (an answer that came after a limit the SDK waited out stands).
          if (!aborted && structured === null && (limited || (m.subtype === "success" && isLimitText(text)))) {
            const l = limit(text);
            return { sessionId: m.session_id, model, ok: false, aborted: false, error: `usage limit: ${l.message}`, text, structured: null, limit: l, usage };
          }
          if (m.subtype === "success") return { sessionId: m.session_id, model, ok: true, aborted: false, error: null, text, structured, usage };
          return { sessionId: m.session_id, model, ok: false, aborted, error: m.subtype, text: "", structured: null, usage };
        }
      }
      if (limited && !abortController.signal.aborted) {
        const l = limit("");
        return { sessionId, model, ok: false, aborted: false, error: `usage limit: ${l.message}`, text: "", structured: null, limit: l, usage: await unfinished() };
      }
      return { sessionId, model, ok: false, aborted: abortController.signal.aborted, error: "the agent ended without a result", text: "", structured: null, usage: await unfinished() };
    } catch (e) {
      if (limited && !abortController.signal.aborted) {
        const l = limit("");
        return { sessionId, model, ok: false, aborted: false, error: `usage limit: ${l.message}`, text: "", structured: null, limit: l, usage: await unfinished() };
      }
      return { sessionId, model, ok: false, aborted: abortController.signal.aborted, error: e instanceof Error ? e.message : String(e), text: "", structured: null, usage: await unfinished() };
    } finally {
      this.running.delete(abortController);
      req.signal?.removeEventListener("abort", stop);
    }
  }

  /**
   * What the session spent since `since`, from its transcript files under Claude's projects directory
   * (`CLAUDE_CONFIG_DIR`, Claude's own name, read directly, else `~/.claude`); null when not found (RUN-23).
   */
  sessionUsage(sessionId: string, since: string): Promise<TallyTotals | null> {
    return transcriptUsage(this.projectsDir(), sessionId, since);
  }

  /** Where Claude keeps its transcripts, `projects/<project>/<session>.jsonl`; overridable for tests. */
  projectsDir(): string {
    return this.opts.projectsDir ?? join(process.env.CLAUDE_CONFIG_DIR || join(homedir(), ".claude"), "projects");
  }
}
