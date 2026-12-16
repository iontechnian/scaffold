// RUN-7 (docs/suite/runner.md §4 and §7): a runner's open questions, for the runner page. A run it
// parked stays an open question while it is its task's latest attempt and the task is in review.
import { Scaffold, withNeeds } from "@scaffold/platform-core";
import { TaskerSubjectActivity, taskerModule } from "@scaffold/tasker-core";
import { afterEach, describe, expect, it } from "vitest";
import { RUNNER_PROCESS_SETTINGS, runnerModule } from "../src/index.js";
import { freshDatabase } from "../../tasker-core/test/db.js";

const cleanups: (() => Promise<void> | void)[] = [];
afterEach(async () => {
  while (cleanups.length) await cleanups.pop()!();
});

/** As the server composes it; runner sandbox-1 (token sandbox-bot) works in WEB, which has WEB-1 to WEB-3. */
async function open() {
  const db = await freshDatabase();
  cleanups.push(db.drop);
  const modules = [withNeeds(taskerModule, { processSettings: RUNNER_PROCESS_SETTINGS }), withNeeds(runnerModule, { subjectActivity: new TaskerSubjectActivity() })] as const;
  const svc = await Scaffold.open({ modules, databaseUrl: db.url, actor: { id: "alice", kind: "human", display_name: "Alice" } });
  cleanups.push(() => svc.close());
  const s = svc.services;
  await s.spaces.createSpace({ name: "Website", key: "WEB" });
  await s.taskWrites.createTasks({ space: "WEB", tasks: [{ title: "Login" }, { title: "Signup" }, { title: "Logout" }] });
  const token = (await s.tokens.createToken({ actor: "sandbox-bot", kind: "agent", role: "member" })).token;
  const runner = (await svc.authenticate(token))!;
  await runner.services.runners.register({ name: "sandbox-1", version: "0.1.0" });
  await s.runnerSpaces.assign("sandbox-1", "WEB");
  return { svc, runner };
}

type Svc = Awaited<ReturnType<typeof open>>["svc"];

/** The runner parks its run of `task` as runner.md §4 says: a question comment and the task in review. */
async function park(runner: Svc, task: string, question: string) {
  const run = await runner.services.runs.open("sandbox-1", { task });
  await runner.services.comments.addComment({ task, kind: "question", body: question });
  await runner.services.taskWrites.updateTask({ task, status: "review" });
  return runner.services.runs.update(run.id, { status: "parked", reason: "needs the person" });
}

const questions = async (svc: Svc) => (await svc.services.runQuestions.list(svc.services, "sandbox-1")).map((q) => [q.task.ref, q.question?.body ?? null]);

describe("a runner's open questions", () => {
  it("lists parked runs that are their task's latest attempt while the task is in review, with the task's latest question", async () => {
    const { svc, runner } = await open();
    expect(await questions(svc)).toEqual([]);

    const parked = await park(runner, "WEB-1", "Should the session last a day or a week?");
    await park(runner, "WEB-2", "Which provider?");
    await runner.services.comments.addComment({ task: "WEB-2", kind: "question", body: "Which provider: Google or GitHub?" });
    // An active run and an ended run that isn't parked aren't questions.
    const failed = await runner.services.runs.open("sandbox-1", { task: "WEB-3" });
    await runner.services.runs.update(failed.id, { status: "failed" });

    const listed = await svc.services.runQuestions.list(svc.services, "runner://sandbox-1");
    expect(listed[0]).toMatchObject({ run: { id: parked.id, status: "parked", attempt: 1 }, task: { ref: "WEB-1", title: "Login", status_category: "review" }, question: { author: "sandbox-bot", body: "Should the session last a day or a week?" } });
    expect(await questions(svc)).toEqual([
      ["WEB-1", "Should the session last a day or a week?"],
      ["WEB-2", "Which provider: Google or GitHub?"],
    ]);

    // The person answers WEB-1 by moving it back to To Do; the runner's next attempt closes the question.
    await svc.services.taskWrites.updateTask({ task: "WEB-1", status: "todo" });
    expect(await questions(svc)).toEqual([["WEB-2", "Which provider: Google or GitHub?"]]);
    const second = await runner.services.runs.open("sandbox-1", { task: "WEB-1" });
    await svc.services.taskWrites.updateTask({ task: "WEB-1", status: "review" });
    expect(await questions(svc)).toEqual([["WEB-2", "Which provider: Google or GitHub?"]]);
    // Attempt 2 parks without asking again: attempt 1's question isn't shown as its question.
    await runner.services.runs.update(second.id, { status: "parked" });
    expect(await questions(svc)).toEqual([
      ["WEB-2", "Which provider: Google or GitHub?"],
      ["WEB-1", null],
    ]);
    // Archived by the person: no question left.
    await svc.services.taskWrites.updateTask({ task: "WEB-1", archived: true });
    expect(await questions(svc)).toEqual([["WEB-2", "Which provider: Google or GitHub?"]]);

    // Finished by the person instead: no question left. An unknown runner is NOT_FOUND.
    await svc.services.taskWrites.updateTask({ task: "WEB-2", status: "done" });
    expect(await questions(svc)).toEqual([]);
    await expect(svc.services.runQuestions.list(svc.services, "nobody")).rejects.toMatchObject({ code: "NOT_FOUND" });
  });
});
