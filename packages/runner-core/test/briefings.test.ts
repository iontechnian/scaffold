// RUN-8 (docs/suite/runner.md §5, decisions.md D76 (5)): the briefing a build agent gets up front. The
// task, what its description names, the files its dependencies, parent, siblings and named tasks
// touched (their metadata.files, PRs and runs), and the open PRs of the space's other tasks, those
// touching the same files first and waiting ones marked, as a DTO and as markdown.
import { Scaffold, withNeeds } from "@scaffold/platform-core";
import { TaskerSubjectActivity, taskerModule } from "@scaffold/tasker-core";
import { afterEach, describe, expect, it } from "vitest";
import { RUNNER_PROCESS_SETTINGS, runnerModule, taskMentions } from "../src/index.js";
import { mapLimit } from "../src/entities/briefing/map-limit.js";
import { prKey, taskPullRequests } from "../src/entities/briefing/task-work.js";
import { freshDatabase } from "../../tasker-core/test/db.js";

const cleanups: (() => Promise<void> | void)[] = [];
afterEach(async () => {
  while (cleanups.length) await cleanups.pop()!();
});

const DESCRIPTION = [
  "Login form. Builds on WEB-1 and APP-1 (not UTF-8). See D12 (3), D20 to D22, Q4, `docs/suite/runner.md` §5,",
  "packages/web/src/login.ts and doc://arch/overview. CLAUDE.md loads on its own.",
  "",
  "Done when: users log in.",
].join("\n");

/**
 * WEB-1 Auth design (done, files and metadata.pr) <- WEB-4 Login (subtask of WEB-2 Accounts, beside
 * WEB-3 Signup, done); WEB-5 Session refresh is in review with a waiting run's PR touching one of
 * WEB-1's files; WEB-6 Footer is in progress with a metadata.pr on other files; APP-1 elsewhere.
 */
async function open() {
  const db = await freshDatabase();
  cleanups.push(db.drop);
  const modules = [withNeeds(taskerModule, { processSettings: RUNNER_PROCESS_SETTINGS }), withNeeds(runnerModule, { subjectActivity: new TaskerSubjectActivity() })] as const;
  const svc = await Scaffold.open({ modules, databaseUrl: db.url, actor: { id: "alice", kind: "human", display_name: "Alice" } });
  cleanups.push(() => svc.close());
  const s = svc.services;
  await s.spaces.createSpace({ name: "Website", key: "WEB" });
  await s.spaces.createSpace({ name: "Mobile", key: "APP" });
  await s.taskWrites.createTasks({ space: "WEB", tasks: [{ title: "Auth design", status: "done", metadata: { files: ["src/auth.ts", "src/session.ts"], pr: "https://github.com/acme/web/pull/1" } }, { title: "Accounts" }] });
  await s.taskWrites.createTasks({
    parent: "WEB-2",
    tasks: [
      { title: "Signup", status: "done", metadata: { files: ["./src/auth.ts", "src/signup.ts", 7] } },
      { title: "Login", description: DESCRIPTION, depends_on: ["WEB-1"] },
    ],
  });
  await s.taskWrites.createTasks({
    space: "WEB",
    tasks: [
      { title: "Session refresh", status: "review", metadata: { files: ["src/session.ts", "src/refresh.ts"] } },
      { title: "Footer", status: "in_progress", metadata: { files: ["src/footer.ts"], pr: "https://github.com/acme/web/pull/6" } },
    ],
  });
  await s.taskWrites.createTasks({ space: "APP", tasks: [{ title: "Icons", metadata: { files: ["app/icons.ts"] } }] });
  await s.comments.addComment({ task: "WEB-4", body: "Use the new form layout.", kind: "decision" });

  const token = (await s.tokens.createToken({ actor: "sandbox-bot", kind: "agent", role: "member" })).token;
  const runner = (await svc.authenticate(token))!;
  await runner.services.runners.register({ name: "sandbox-1", version: "0.1.0" });
  await s.runnerSpaces.assign("sandbox-1", "WEB");
  const r = runner.services;
  const refresh = await r.runs.open("sandbox-1", { task: "WEB-5" });
  await r.runs.update(refresh.id, { pr: "https://github.com/acme/web/pull/5", status: "waiting" });
  const login = await r.runs.open("sandbox-1", { task: "WEB-4" });
  await r.runs.update(login.id, { status: "parked", reason: "Needs a decision" });
  return { svc, runner, loginRun: login.id };
}

describe("briefings", () => {
  it("brings together the task, what it names, the files related tasks touched and the open PRs touching them", async () => {
    const { svc, runner, loginRun } = await open();
    // Anyone signed in reads it; the runner's token does here.
    const b = await runner.services.briefings.get(svc.services, { task: "task://WEB-4" });

    expect(b.task).toMatchObject({
      ref: "WEB-4",
      title: "Login",
      space: "WEB",
      description: DESCRIPTION,
      parent: { ref: "WEB-2", title: "Accounts" },
      depends_on: [{ ref: "WEB-1", title: "Auth design", status: "Done" }],
      pull_requests: [],
      runs: [{ id: loginRun, attempt: 1, status: "parked", pr: null }],
    });
    expect(b.task.comments).toMatchObject([{ author: "alice", kind: "decision", body: "Use the new form layout." }]);

    expect(b.mentions).toEqual({
      decisions: [
        { id: "D12", parts: ["3"] },
        { id: "D20", parts: [] },
        { id: "D21", parts: [] },
        { id: "D22", parts: [] },
      ],
      questions: ["Q4"],
      docs: [{ path: "docs/suite/runner.md", sections: ["§5"] }],
      paths: ["packages/web/src/login.ts"],
      tasks: ["WEB-1", "APP-1"],
      links: ["doc://arch/overview"],
    });

    // Dependencies, the parent, named tasks, then siblings; UTF-8 is no task (UTF is no space) and is left out.
    expect(b.related.map((r) => [r.ref, r.relations])).toEqual([
      ["WEB-1", ["depends_on", "mentioned"]],
      ["WEB-2", ["parent"]],
      ["APP-1", ["mentioned"]],
      ["WEB-3", ["sibling"]],
    ]);
    expect(b.related[0]).toMatchObject({ files: ["src/auth.ts", "src/session.ts"], pull_requests: [{ url: "https://github.com/acme/web/pull/1", state: null }] });
    expect(b.related[3]!.files).toEqual(["src/auth.ts", "src/signup.ts"]);

    expect(b.files).toEqual([
      { path: "src/auth.ts", tasks: ["WEB-1", "WEB-3"] },
      { path: "app/icons.ts", tasks: ["APP-1"] },
      { path: "src/session.ts", tasks: ["WEB-1"] },
      { path: "src/signup.ts", tasks: ["WEB-3"] },
    ]);

    // WEB-5's waiting PR touches src/session.ts, so it comes first; WEB-6's touches nothing of theirs.
    expect(b.open_pull_requests).toEqual([
      {
        ref: "WEB-5",
        title: "Session refresh",
        status: "In Review",
        pull_requests: [{ url: "https://github.com/acme/web/pull/5", state: "open", title: null }],
        run_status: "waiting",
        overlap: ["src/session.ts"],
        files: ["src/session.ts", "src/refresh.ts"],
      },
      {
        ref: "WEB-6",
        title: "Footer",
        status: "In Progress",
        pull_requests: [{ url: "https://github.com/acme/web/pull/6", state: null, title: null }],
        run_status: null,
        overlap: [],
        files: ["src/footer.ts"],
      },
    ]);

    const md = b.markdown;
    expect(md).toContain("# Briefing for WEB-4: Login");
    expect(md).toContain("Depends on: WEB-1 Auth design (Done).");
    expect(md).toContain("Its earlier runs: run 1: parked.");
    expect(md).toContain("- Decisions: D12 (3), D20, D21, D22");
    expect(md).toContain("- Docs: `docs/suite/runner.md` §5");
    expect(md).toContain("- `src/auth.ts` (WEB-1, WEB-3)");
    expect(md).toContain("## Open PRs touching the same files");
    expect(md).toContain("- WEB-5 Session refresh (In Review), waiting for the person to merge: https://github.com/acme/web/pull/5 (open)\n  - Same files: `src/session.ts`");
    expect(md).toContain("## Other open PRs in WEB\n\n- WEB-6 Footer (In Progress): https://github.com/acme/web/pull/6; files: `src/footer.ts`");
  });

  it("is short for a task with nothing around it, and writes no activity", async () => {
    const { svc } = await open();
    await svc.services.taskWrites.createTasks({ space: "APP", tasks: [{ title: "Alone" }] });
    const before = (await svc.services.activity.getActivity({})).entries.length;
    const b = await svc.services.briefings.get(svc.services, { task: "APP-2", comments: 0 });
    expect(b.related).toEqual([]);
    expect(b.files).toEqual([]);
    expect(b.open_pull_requests).toEqual([]);
    expect(b.markdown).not.toContain("## Related tasks");
    expect(b.markdown).toContain("(no description)");
    expect((await svc.services.activity.getActivity({})).entries.length).toBe(before);
    await expect(svc.services.briefings.get(svc.services, { task: "WEB-99" })).rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(svc.services.briefings.get(svc.services, { task: "not a task" })).rejects.toMatchObject({ code: "VALIDATION" });
  });
  it("counts the task's own earlier files, not an open PR's overlap with itself, and leaves out ended runs' PRs", async () => {
    const { svc, runner } = await open();
    const s = svc.services;
    // A sibling in review with its own PR on a file nobody else touched, and one on the task's own file.
    await s.taskWrites.createTasks({
      parent: "WEB-2",
      tasks: [
        { title: "Profile", status: "review", metadata: { files: ["src/profile.ts"], pr: "https://github.com/acme/web/pull/8" } },
        { title: "Avatar", status: "review", metadata: { files: ["src/form.ts"] } },
      ],
    });
    await s.taskWrites.updateTask({ task: "WEB-4", metadata: { files: ["src/form.ts"] } });
    // Profile is WEB-7, Avatar WEB-8; Avatar's only PR is a failed run's, so it has no open PR.
    const failed = await runner.services.runs.open("sandbox-1", { task: "WEB-8" });
    await runner.services.runs.update(failed.id, { pr: "https://github.com/acme/web/pull/9", status: "failed" });

    const b = await s.briefings.get(s, { task: "WEB-4", comments: 0 });
    expect(b.files).toContainEqual({ path: "src/form.ts", tasks: ["WEB-4", "WEB-8"] });
    expect(b.files).toContainEqual({ path: "src/profile.ts", tasks: ["WEB-7"] });
    const profile = b.open_pull_requests.find((p) => p.ref === "WEB-7")!;
    expect(profile.overlap).toEqual([]);
    expect(b.open_pull_requests.map((p) => p.ref)).toEqual(["WEB-5", "WEB-6", "WEB-7"]);
  });
});

describe("briefingText", () => {
  it("moves the description's headings below the briefing's, outside code fences", async () => {
    const { svc } = await open();
    await svc.services.taskWrites.createTasks({ space: "APP", tasks: [{ title: "Headed", description: "# Plan\n\n```\n# not a heading\n```\n## Files" }] });
    const md = (await svc.services.briefings.get(svc.services, { task: "APP-2" })).markdown;
    expect(md).toContain("### Plan\n\n```\n# not a heading\n```\n#### Files");
  });

  it("closes a fence only on its own kind and shifts every heading level, capped at six", async () => {
    const { svc } = await open();
    const description = ["````md", "~~~", "# inside", "```", "# still inside", "````", "#### Four", "##### Five", "###### Six", "#not a heading"].join("\n");
    await svc.services.taskWrites.createTasks({ space: "APP", tasks: [{ title: "Fenced", description }] });
    const md = (await svc.services.briefings.get(svc.services, { task: "APP-2" })).markdown;
    expect(md).toContain(["````md", "~~~", "# inside", "```", "# still inside", "````", "###### Four", "###### Five", "###### Six", "#not a heading"].join("\n"));
  });
});

describe("briefing reads", () => {
  it("keeps only named refs that are tasks, and lists an open PR once however its URL is written", async () => {
    const { svc, runner } = await open();
    const s = svc.services;
    await s.taskWrites.createTasks({ space: "APP", tasks: [{ title: "Names", description: "After WEB-1, WEB-999 and web-3. Not UTF-8." }] });
    const b = await s.briefings.get(s, { task: "APP-2", comments: 0 });
    expect(b.mentions.tasks).toEqual(["WEB-1"]);
    expect(b.markdown).toContain("- Tasks: WEB-1\n");

    // A failed run and an open one on the same PR, written two ways, and metadata.pr a third way.
    await s.taskWrites.updateTask({ task: "WEB-6", metadata: { pr: "https://GitHub.com/acme/web/pull/7/" } });
    const failed = await runner.services.runs.open("sandbox-1", { task: "WEB-6" });
    await runner.services.runs.update(failed.id, { pr: "https://github.com/acme/web/pull/7/files", status: "failed" });
    const again = await runner.services.runs.open("sandbox-1", { task: "WEB-6" });
    await runner.services.runs.update(again.id, { pr: "https://github.com/acme/web/pull/7" });
    const web4 = await s.briefings.get(s, { task: "WEB-4", comments: 0 });
    expect(web4.open_pull_requests.find((p) => p.ref === "WEB-6")!.pull_requests).toEqual([{ url: "https://github.com/acme/web/pull/7", state: "open", title: null }]);
  });

  it("dedups PRs by owner, repo and number, and runs reads with a cap", async () => {
    expect(prKey("https://github.com/Acme/Web/pull/5/")).toBe(prKey("https://github.com/acme/web/pull/5"));
    expect(prKey("https://github.com/acme/web/pull/5")).not.toBe(prKey("https://github.com/acme/web/pull/50"));
    const prs = taskPullRequests({ metadata: { pr: ["https://github.com/acme/web/pull/5/", "https://github.com/ACME/web/pull/5"] }, pull_requests: [{ url: "https://github.com/acme/web/pull/5", repo: "acme/web", number: 5, title: "Five", state: "merged", draft: false }] }, []);
    expect(prs).toEqual([{ url: "https://github.com/acme/web/pull/5", state: "merged", title: "Five" }]);

    let running = 0;
    let most = 0;
    const out = await mapLimit([1, 2, 3, 4, 5, 6, 7], 3, async (n) => {
      most = Math.max(most, ++running);
      await new Promise((r) => setTimeout(r, 5));
      running--;
      return n * 2;
    });
    expect(out).toEqual([2, 4, 6, 8, 10, 12, 14]);
    expect(most).toBe(3);
  });
});

describe("taskMentions", () => {
  it("leaves out paths and refs inside links, CLAUDE.md files, its own ref and long ranges", () => {
    const m = taskMentions("WEB-4: see https://github.com/acme/web/blob/main/src/x.ts and task://web-9, packages/a/CLAUDE.md, D1 to D90, D3 (1, 2), D40–D42, v1.2/v1.3.", "WEB-4");
    expect(m.links).toEqual(["https://github.com/acme/web/blob/main/src/x.ts", "task://web-9"]);
    expect(m.paths).toEqual([]);
    expect(m.docs).toEqual([]);
    expect(m.tasks).toEqual(["WEB-9"]);
    expect(m.decisions).toEqual([
      { id: "D1", parts: [] },
      { id: "D3", parts: ["1", "2"] },
      { id: "D40", parts: [] },
      { id: "D41", parts: [] },
      { id: "D42", parts: [] },
      { id: "D90", parts: [] },
    ]);
  });

  it("doesn't take D3.js, quarters or Q2.x for decisions and questions", () => {
    const m = taskMentions("Uses D3.js, due Q4, ships Q1 2027, Q3/27, by Q2. Q2.5 is a version. See D7 and Q10, and Q3.");
    expect(m.decisions).toEqual([{ id: "D7", parts: [] }]);
    expect(m.questions).toEqual(["Q3", "Q10"]);
  });
});
