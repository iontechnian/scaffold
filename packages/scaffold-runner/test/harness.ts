// The runner against the real scaffold routes in memory (the server's modules, auth and /api
// routes on a test database), with GitHub, the repo and the agents faked. Space WEB has WEB-1 and
// WEB-2 and is assigned to runner "sandbox-1", whose token belongs to agent "sandbox-bot".
import { randomBytes } from "node:crypto";
import { mkdtempSync } from "node:fs";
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
import { sharedTestDatabase } from "../../tasker-core/test/db.js";
import type { AgentRequest, AgentResult, Agents } from "../src/agents/agents.js";
import { sessionTotals } from "../src/agents/session-usage.js";
import type { TallyTotals } from "../src/agents/usage-tally.js";
import type { RunnerConfig } from "../src/config/runner-config.js";
import type { ChecksResult, GitHub, PrStatus } from "../src/github/github.js";
import { silentLog } from "../src/log.js";
import { DECISION_PROMPT_START } from "../src/decisions/decide.js";
import type { ConflictCase, MainMerge, MergeState, Repo, ScriptResult } from "../src/repo/repo.js";
import { MemoryRunNotes } from "../src/run/run-notes.js";
import type { RunnerDeps } from "../src/run/run-context.js";
import { Runner } from "../src/runner.js";
import { HttpScaffoldApi } from "../src/scaffold/scaffold-api.js";

export const BASE = "http://scaffold.test";

/** A fake GitHub: PRs by URL, CI answers queued (green when none), merges and comments recorded. */
export class FakeGitHub implements GitHub {
  prs = new Map<string, PrStatus & { number: number; url: string }>();
  ci: ChecksResult[] = [];
  comments: { pr: string; body: string }[] = [];
  merged: string[] = [];
  refuseMerge: string | null = null;

  open(branch: string): string {
    const number = this.prs.size + 1;
    const url = `https://github.com/acme/web/pull/${number}`;
    this.prs.set(url, { number, url, state: "OPEN", mergeable: "MERGEABLE", headRefName: branch });
    return url;
  }
  async findPr(branch: string) {
    return [...this.prs.values()].find((p) => p.headRefName === branch && p.state === "OPEN") ?? null;
  }
  async prStatus(pr: string) {
    const p = this.prs.get(pr);
    if (!p) throw new Error(`no PR ${pr}`);
    return { state: p.state, mergeable: p.mergeable, headRefName: p.headRefName };
  }
  async waitForChecks() {
    return this.ci.shift() ?? { green: true, failing: [], summary: "CI green: 2 checks passed" };
  }
  async merge(pr: string) {
    if (this.refuseMerge) throw new Error(this.refuseMerge);
    this.prs.get(pr)!.state = "MERGED";
    this.merged.push(pr);
  }
  async comment(pr: string, body: string) {
    this.comments.push({ pr, body });
  }
}

/** A fake repo: worktrees as a set, check answers queued (passing when none), ship opens a PR on the fake GitHub. */
export class FakeRepo implements Repo {
  readonly root = "/repo";
  worktrees = new Set<string>();
  checks: ScriptResult[] = [];
  /** The worktrees each full check ran in, in order. */
  checked: string[] = [];
  starts: string[] = [];
  pulls = 0;
  heads = 0;
  behind = new Set<string>();
  merges: MainMerge[] = [];
  conflicted: string[] = ["src/a.ts"];
  ownCommits = 1;
  deleted: string[] = [];
  paths: string[] = ["src/login.ts"];
  /** The worktree's merge state, which a merge-conflict decision agent's `resolve` should leave complete. */
  merge: MergeState = { inProgress: false, unmerged: [], containsMain: true };

  constructor(private readonly gh: FakeGitHub) {}
  worktree(ref: string) {
    return `/repo/.worktrees/${ref}`;
  }
  async worktreeExists(ref: string) {
    return this.worktrees.has(ref);
  }
  async pullMain() {
    this.pulls++;
  }
  async start(ref: string, mode: { title: string } | { followUp: true; conflictOk?: boolean }) {
    this.starts.push(`${ref} ${"title" in mode ? "first" : "follow-up"}`);
    this.worktrees.add(ref);
    return { code: 0, output: "ok    ready" };
  }
  async install() {
    return { code: 0, output: "ok    npm ci\nok    build" };
  }
  async check(ref: string) {
    this.checked.push(ref);
    return this.checks.shift() ?? { code: 0, output: "ok    build\nok    tests" };
  }
  async ship(ref: string, bodyFile: string | null) {
    const branch = await this.branch(ref);
    const url = (await this.gh.findPr(branch))?.url ?? (bodyFile ? this.gh.open(branch) : null);
    return { code: 0, output: `ok    push\n${url}`, prUrl: url };
  }
  async removeWorktree(ref: string) {
    this.worktrees.delete(ref);
    return true;
  }
  async branch(ref: string) {
    return `${ref}-the-task`;
  }
  async head() {
    return `sha${++this.heads}`;
  }
  async changedPaths() {
    return this.paths;
  }
  async isBehindMain(branch: string) {
    return this.behind.has(branch);
  }
  /** `git status --porcelain` of every worktree. */
  dirty: string[] = [];
  async uncommitted() {
    return this.dirty;
  }
  /** The worktrees main was merged into, in order. */
  mainMerges: string[] = [];
  async mergeMain(ref: string) {
    this.mainMerges.push(ref);
    return { result: this.merges.shift() ?? "up-to-date", conflicted: this.conflicted } as { result: MainMerge; conflicted: string[] };
  }
  /** Commits on origin/<branch> the worktree lacks (a rewritten branch), per worktree. */
  diverged = new Map<string, number>();
  async divergedFromOrigin(ref: string) {
    return this.diverged.get(ref) ?? 0;
  }
  async mergeState() {
    return this.merge;
  }
  aborted = 0;
  async abortMerge() {
    if (this.merge.inProgress) this.aborted++;
    this.merge = { inProgress: false, unmerged: [], containsMain: false };
  }
  async conflictCase(): Promise<ConflictCase> {
    return { ours: "+ours", theirs: "+theirs", conflict: "<<<<<<< HEAD" };
  }
  /** The branch's diff against origin/main; "" for a branch with nothing off main. */
  diffText = "+the diff";
  async diff() {
    return this.diffText;
  }
  async ownCommitsSince() {
    return this.ownCommits;
  }
  async deleteBranch(branch: string) {
    this.deleted.push(branch);
  }
}

type Reply = Partial<AgentResult> & { structured?: unknown };

const kindOf = (req: AgentRequest) => (req.prompt.startsWith("Review ") ? "review" : req.prompt.startsWith(DECISION_PROMPT_START) ? "decision" : "build");

/**
 * A fake agent: build, review and decision answers queued separately (done / no findings / park
 * when none). `onDecision` runs as a decision agent answers (a conflict's resolve changes the worktree).
 */
export class FakeAgents implements Agents {
  requests: AgentRequest[] = [];
  builds: Reply[] = [];
  reviews: Reply[] = [];
  decisions: Reply[] = [];
  onDecision: (req: AgentRequest) => void = () => {};
  private sessions = 0;
  async run(req: AgentRequest): Promise<AgentResult> {
    this.requests.push(req);
    const kind = kindOf(req);
    const review = kind === "review";
    if (kind === "decision") this.onDecision(req);
    const reply = (kind === "review" ? this.reviews : kind === "decision" ? this.decisions : this.builds).shift() ?? {};
    const sessionId = reply.sessionId ?? req.resume ?? `ses-${++this.sessions}`;
    // As SdkAgents does: a failed onSession is only logged.
    await Promise.resolve(req.onSession?.(sessionId)).catch(() => {});
    return {
      sessionId,
      model: "claude-opus-test",
      ok: true,
      aborted: false,
      error: null,
      text: "",
      // As the SDK reports it: this query's tokens, the session's cost; added up as SdkAgents does.
      usage: sessionTotals(req.priorUsage ?? null, { input_tokens: 100, output_tokens: 50, cache_read_input_tokens: 1000, cache_creation_input_tokens: 200 }, 0.5 + (req.priorUsage?.total_cost_usd ?? 0)),
      ...reply,
      structured: reply.structured ?? (review ? { findings: [] } : kind === "decision" ? { decision: "park", reason: "No canned decision." } : { status: "done", summary: "Built it." }),
    };
  }
  abort() {}
  /** Session transcripts' usage since a stage started, as `SdkAgents.sessionUsage` reads it back (RUN-23); none when unset. */
  transcripts = new Map<string, TallyTotals>();
  transcriptReads: { sessionId: string; since: string }[] = [];
  async sessionUsage(sessionId: string, since: string) {
    this.transcriptReads.push({ sessionId, since });
    return this.transcripts.get(sessionId) ?? null;
  }
  get reviewRequests() {
    return this.requests.filter((r) => kindOf(r) === "review");
  }
  get buildRequests() {
    return this.requests.filter((r) => kindOf(r) === "build");
  }
  get decisionRequests() {
    return this.requests.filter((r) => kindOf(r) === "decision");
  }
}

export interface Harness {
  svc: ServerScaffold;
  gh: FakeGitHub;
  repo: FakeRepo;
  agents: FakeAgents;
  deps: RunnerDeps;
  runner: Runner;
  /** While `down` is set, every call to scaffold fails like `fetch` does when nothing listens (a `TypeError` whose cause is ECONNREFUSED). */
  net: { down: boolean };
  /** A new runner process on the same server, fakes and notes: a restart. */
  restart(now?: () => number): Runner;
  close(): Promise<void>;
}

export function testConfig(stateDir: string): RunnerConfig {
  return {
    name: "sandbox-1",
    sandbox: null,
    scaffoldUrl: BASE,
    scaffoldToken: "",
    repoDir: "/repo",
    stateDir,
    // No rest between a run's errors in tests (the runner waits a poll interval before retrying it).
    pollSeconds: 0,
    buildModel: "opus",
    reviewModel: "opus",
    decisionModel: "sonnet",
    reviewEffort: null,
    retryLimit: 2,
    leaseMinutes: 120,
    ciMinutes: 60,
    concurrency: 1,
    briefing: true,
    runBudgetUsd: null,
    taskBudgetUsd: null,
    setByEnv: new Set(),
  };
}

export async function harness(opts: { merges?: boolean } = {}): Promise<Harness> {
  const db = await sharedTestDatabase();
  const svc = await openServer({ databaseUrl: db.url, actor: { id: "elly", kind: "human" } });
  await svc.services.spaces.createSpace({ name: "Website", key: "WEB" });
  await svc.services.taskWrites.createTasks({ space: "WEB", tasks: [{ title: "Login", description: "Build the login form. See docs/suite/runner.md and D72." }, { title: "Signup" }] });
  const token = (await svc.services.tokens.createToken({ actor: "sandbox-bot", kind: "agent", role: "member" })).token;
  const app = new Hono<Env>();
  app.onError((err, c) => {
    if (err instanceof ScaffoldError) return c.json(err.toJSON(), (ERROR_STATUS[err.code] ?? 400) as 400);
    if (err instanceof ZodError) return c.json(validationError(err), 400);
    return c.json({ error: String(err) }, 500);
  });
  app.use("/api/*", createAuthenticate(svc, "token", new ContentUrlSigner(randomBytes(32))));
  registerApiRoutes(app);
  const net = { down: false };
  const api = new HttpScaffoldApi(BASE, token, async (url, init) => {
    if (net.down) throw new TypeError("fetch failed", { cause: Object.assign(new Error("connect ECONNREFUSED 127.0.0.1:4318"), { code: "ECONNREFUSED" }) });
    return app.request(url.slice(BASE.length), init);
  });
  await api.register({ name: "sandbox-1", version: "0.1.0" });
  await svc.services.runnerSpaces.assign("sandbox-1", "WEB");
  if (opts.merges) await svc.services.processSettings.setProcessSetting({ space: "WEB", name: "runner_merges_prs", value: true });
  const gh = new FakeGitHub();
  const repo = new FakeRepo(gh);
  const agents = new FakeAgents();
  const deps: RunnerDeps = { api, gh, repo, agents, notes: new MemoryRunNotes(), config: testConfig(mkdtempSync(join(tmpdir(), "runner-test-"))), log: silentLog };
  const make = (now?: () => number) => {
    const r = new Runner(deps, "0.1.0", now);
    return r;
  };
  const runner = make();
  await runner.register();
  return {
    svc,
    gh,
    repo,
    agents,
    deps,
    runner,
    net,
    restart: (now) => make(now),
    close: async () => {
      await svc.close();
      await db.drop();
    },
  };
}

/** The run's stages as "stage status" lines, for compact assertions. */
export const stageLines = (run: { stages: { stage: string; status: string }[] }) => run.stages.map((s) => `${s.stage} ${s.status}`);
