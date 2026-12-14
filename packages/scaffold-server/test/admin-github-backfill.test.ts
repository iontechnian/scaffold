// GH-9: `scaffold-admin github backfill [SPACE]` (docs/suite/github.md §7 and §9): links the PRs
// older tasks recorded in metadata.pr and prints what it linked and skipped.
import { randomBytes } from "node:crypto";
import { createGitHubModule } from "@scaffold/github-core";
import { Scaffold } from "@scaffold/platform-core";
import { taskerModule } from "@scaffold/tasker-core";
import { afterEach, describe, expect, it, vi } from "vitest";
import { GITHUB_USAGE, runGitHubCommand } from "../src/admin-github.js";
import { FakeGitHub } from "../../github-core/test/fake-github.js";
import { freshDatabase } from "../../tasker-core/test/db.js";

const TOKEN = "github_pat_11AAAAAAA0clibackfill9fQ2";

const cleanups: (() => Promise<void> | void)[] = [];
afterEach(async () => {
  vi.unstubAllEnvs();
  while (cleanups.length) await cleanups.pop()!();
});

describe("runGitHubCommand backfill", () => {
  it("links metadata.pr URLs, reports what it skipped, and links nothing new when run again", async () => {
    vi.stubEnv("SCAFFOLD_SECRET_KEY", randomBytes(32).toString("hex"));
    const fake = new FakeGitHub();
    fake.addRepo("acme/web");
    const db = await freshDatabase();
    cleanups.push(db.drop);
    const svc = await Scaffold.open({ modules: [taskerModule, createGitHubModule({ api: fake.factory })] as const, databaseUrl: db.url, actor: { id: "admin", kind: "human" } });
    cleanups.push(() => svc.close());
    await svc.services.spaces.createSpace({ name: "Website", key: "WEB" });
    await svc.services.githubConnection.connect({ token: TOKEN });
    await svc.services.spaceRepos.set("WEB", { repo: "acme/web" });
    const pr = fake.addPullRequest("acme/web", { title: "Login" });
    await svc.services.taskWrites.createTasks({
      space: "WEB",
      tasks: [{ title: "Login", metadata: { pr: pr.url } }, { title: "Elsewhere", metadata: { pr: "https://github.com/acme/api/pull/4" } }],
    });
    const lines: string[] = [];
    const backfill = (...args: string[]) => runGitHubCommand(svc, "backfill", { readToken: async () => TOKEN, args }, (l) => lines.push(l));

    expect(await backfill()).toBe(true);
    expect(lines).toEqual([
      "WEB (acme/web): 2 tasks with metadata.pr",
      "linked acme/web#1 to WEB-1 (ready)",
      "skipped WEB-2 https://github.com/acme/api/pull/4: another repo (acme/api#4 isn't in WEB's repo acme/web: GitHub has no repo acme/api the token can read)",
      "1 linked, 1 skipped.",
    ]);
    lines.length = 0;
    await backfill("WEB");
    expect(lines.slice(1)).toEqual([
      "skipped WEB-1 https://github.com/acme/web/pull/1: already linked",
      "skipped WEB-2 https://github.com/acme/api/pull/4: another repo (acme/api#4 isn't in WEB's repo acme/web: GitHub has no repo acme/api the token can read)",
      "0 linked, 2 skipped (1 already linked).",
    ]);
    expect(GITHUB_USAGE).toContain("scaffold-admin github backfill [SPACE]");
  });
});
