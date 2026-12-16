// GH-4 (docs/suite/github.md §4, decisions.md D64): the repository a space works against. Setting it
// checks the repo through the connection and stores GitHub's id and spelling; several spaces may
// share one; it shows on SpaceDTO (get_overview, space://KEY) as `github` through TaskerNeeds.spaceParts.
import { randomBytes } from "node:crypto";
import { Scaffold, withNeeds } from "@scaffold/platform-core";
import { TaskerSubjectActivity, taskerModule } from "@scaffold/tasker-core";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createGitHubModule, parseRepoName, SpaceRepoPart } from "../src/index.js";
import { FakeGitHub } from "./fake-github.js";
import { freshDatabase } from "../../tasker-core/test/db.js";

const TOKEN = "github_pat_11AAAAAAA0secretvalue9fQ2";

const cleanups: (() => Promise<void> | void)[] = [];
afterEach(async () => {
  vi.unstubAllEnvs();
  while (cleanups.length) await cleanups.pop()!();
});

let fake: FakeGitHub;
beforeEach(() => {
  fake = new FakeGitHub();
  fake.validTokens = new Set([TOKEN]);
  vi.stubEnv("SCAFFOLD_SECRET_KEY", randomBytes(32).toString("base64"));
});

/** Opened as the server composes it: Tasker with GitHub's space part, GitHub with Tasker's subject activity. */
async function open({ connect = true } = {}) {
  const db = await freshDatabase();
  cleanups.push(db.drop);
  const modules = [
    withNeeds(taskerModule, { spaceParts: [new SpaceRepoPart()] }),
    withNeeds(createGitHubModule({ api: fake.factory }), { subjectActivity: new TaskerSubjectActivity() }),
  ] as const;
  const svc = await Scaffold.open({ modules, databaseUrl: db.url, actor: { id: "alice", kind: "human", display_name: "Alice" } });
  cleanups.push(() => svc.close());
  await svc.services.spaces.createSpace({ name: "Website", key: "WEB" });
  await svc.services.spaces.createSpace({ name: "Mobile", key: "APP" });
  if (connect) await svc.services.githubConnection.connect({ token: TOKEN });
  return svc;
}

describe("SpaceRepoService", () => {
  it("sets a space's repo after GitHub confirms it, with GitHub's spelling, id and default branch", async () => {
    const svc = await open();
    const repo = fake.addRepo("Acme/Web", { default_branch: "trunk" });
    expect(await svc.services.spaceRepos.get("WEB")).toEqual({ space: "WEB", repo: null, url: null, repo_id: null, default_branch: null, set_by: null, set_at: null });

    const dto = await svc.services.spaceRepos.set("web", { repo: "acme/web" });
    expect(dto).toMatchObject({ space: "WEB", repo: "Acme/Web", url: "https://github.com/Acme/Web", repo_id: repo.id, default_branch: "trunk", set_by: "alice" });
    expect(await svc.services.spaceRepos.get("WEB")).toEqual(dto);
    expect(fake.calls.at(-1)).toEqual({ method: "repo", args: ["acme", "web"] });

    const activity = await svc.services.activity.getActivity({ subject: "space://WEB" });
    expect(activity.entries.map((e) => e.summary)).toContain("Alice set WEB's GitHub repo to Acme/Web");
  });

  it("takes a GitHub URL, and changes nothing when the repo is set again", async () => {
    const svc = await open();
    fake.addRepo("acme/web");
    await svc.services.spaceRepos.set("WEB", { repo: "https://github.com/acme/web.git" });
    const first = await svc.services.spaceRepos.get("WEB");
    await svc.services.spaceRepos.set("WEB", { repo: "acme/web" });
    expect(await svc.services.spaceRepos.get("WEB")).toEqual(first);
    const entries = (await svc.services.activity.getActivity({ subject: "space://WEB" })).entries.filter((e) => e.action === "github_repo_set");
    expect(entries).toHaveLength(1);
  });

  it("changes a space's repo, and follows a rename to GitHub's new name", async () => {
    const svc = await open();
    fake.addRepo("acme/web");
    fake.addRepo("acme/site");
    await svc.services.spaceRepos.set("WEB", { repo: "acme/web" });
    await svc.services.spaceRepos.set("WEB", { repo: "acme/site" });
    fake.renameRepo("acme/site", "acme/homepage");
    expect((await svc.services.spaceRepos.set("WEB", { repo: "acme/site" })).repo).toBe("acme/homepage");
    const summaries = (await svc.services.activity.getActivity({ subject: "space://WEB" })).entries.map((e) => e.summary);
    expect(summaries).toContain("Alice changed WEB's GitHub repo from acme/web to acme/site");
    expect(summaries).toContain("Alice refreshed WEB's GitHub repo acme/homepage (was acme/site)");
  });

  it("records a new default branch when the same repo is set again", async () => {
    const svc = await open();
    fake.addRepo("acme/web", { default_branch: "master" });
    await svc.services.spaceRepos.set("WEB", { repo: "acme/web" });
    fake.addRepo("acme/web", { default_branch: "main", id: (await svc.services.spaceRepos.get("WEB")).repo_id! });
    expect((await svc.services.spaceRepos.set("WEB", { repo: "acme/web" })).default_branch).toBe("main");
    const entry = (await svc.services.activity.getActivity({ subject: "space://WEB" })).entries.find((e) => e.summary.includes("refreshed"))!;
    expect(entry.summary).toBe("Alice refreshed WEB's GitHub repo acme/web (default branch master -> main)");
    expect(entry.changes).toEqual({ default_branch: ["master", "main"] });
  });

  it("says so when a new repository took the name of the one a space had", async () => {
    const svc = await open();
    const old = fake.addRepo("acme/web");
    await svc.services.spaceRepos.set("WEB", { repo: "acme/web" });
    const recreated = fake.addRepo("acme/web");
    expect((await svc.services.spaceRepos.set("WEB", { repo: "acme/web" })).repo_id).toBe(recreated.id);
    const entry = (await svc.services.activity.getActivity({ subject: "space://WEB" })).entries.find((e) => e.summary.includes("new repository"))!;
    expect(entry.summary).toBe(`Alice set WEB's GitHub repo to acme/web, a new repository under the name of the one it had (GitHub id ${old.id} -> ${recreated.id})`);
    expect(entry.changes).toEqual({ repo_id: [old.id, recreated.id] });
  });

  it("refuses an unknown repo, one the token can't read, and setting it before GitHub is connected", async () => {
    const svc = await open({ connect: false });
    fake.addRepo("acme/web");
    await expect(svc.services.spaceRepos.set("WEB", { repo: "acme/web" })).rejects.toMatchObject({ code: "VALIDATION", message: "GitHub isn't connected.", hint: expect.stringContaining("scaffold-admin github connect") });

    await svc.services.githubConnection.connect({ token: TOKEN });
    await expect(svc.services.spaceRepos.set("WEB", { repo: "acme/nope" })).rejects.toMatchObject({
      code: "VALIDATION",
      message: "GitHub has no repository acme/nope that the connection's token can see.",
      hint: expect.stringContaining("Check the spelling"),
    });
    fake.failNext("repo", "forbidden", "Resource not accessible by personal access token");
    await expect(svc.services.spaceRepos.set("WEB", { repo: "acme/web" })).rejects.toMatchObject({
      code: "VALIDATION",
      message: expect.stringContaining("may not read acme/web"),
      hint: expect.stringContaining("Give the token read access to acme/web"),
    });
    fake.failNext("repo", "unavailable");
    await expect(svc.services.spaceRepos.set("WEB", { repo: "acme/web" })).rejects.toMatchObject({ code: "BLOCKED" });
    await expect(svc.services.spaceRepos.set("WEB", { repo: "not a repo" })).rejects.toMatchObject({ code: "VALIDATION", hint: expect.stringContaining("owner/name") });
    await expect(svc.services.spaceRepos.set("NOPE", { repo: "acme/web" })).rejects.toMatchObject({ code: "NOT_FOUND", hint: expect.stringContaining("get_overview") });
    expect((await svc.services.spaceRepos.get("WEB")).repo).toBeNull();
  });

  it("lets several spaces share one repo, and clears one without touching the other", async () => {
    const svc = await open();
    fake.addRepo("acme/monorepo");
    await svc.services.spaceRepos.set("WEB", { repo: "acme/monorepo" });
    await svc.services.spaceRepos.set("APP", { repo: "acme/monorepo" });
    expect((await svc.services.spaceRepos.get("WEB")).repo).toBe("acme/monorepo");
    expect((await svc.services.spaceRepos.get("APP")).repo).toBe("acme/monorepo");

    expect(await svc.services.spaceRepos.clear("APP")).toMatchObject({ repo: null, cleared: "acme/monorepo" });
    expect((await svc.services.spaceRepos.get("APP")).repo).toBeNull();
    expect((await svc.services.spaceRepos.get("WEB")).repo).toBe("acme/monorepo");
    const summaries = (await svc.services.activity.getActivity({ subject: "space://APP" })).entries.map((e) => e.summary);
    expect(summaries).toContain("Alice cleared APP's GitHub repo (was acme/monorepo)");
    // Clearing again changes nothing and logs nothing.
    expect((await svc.services.spaceRepos.clear("APP")).cleared).toBeNull();
    expect((await svc.services.activity.getActivity({ subject: "space://APP" })).entries.filter((e) => e.action === "github_repo_cleared")).toHaveLength(1);
  });

  it("is admin-only to change; members read it and get FORBIDDEN", async () => {
    const svc = await open();
    fake.addRepo("acme/web");
    await svc.services.spaceRepos.set("WEB", { repo: "acme/web" });
    const { token } = await svc.services.tokens.createToken({ actor: "bob", kind: "human", role: "member" });
    const bob = (await svc.authenticate(token))!;
    expect((await bob.services.spaceRepos.get("WEB")).repo).toBe("acme/web");
    await expect(bob.services.spaceRepos.set("APP", { repo: "acme/web" })).rejects.toMatchObject({ code: "FORBIDDEN", hint: expect.stringContaining("scaffold-admin github repo set") });
    await expect(bob.services.spaceRepos.clear("WEB")).rejects.toMatchObject({ code: "FORBIDDEN", hint: expect.stringContaining("scaffold-admin github repo clear") });
    expect((await svc.services.spaceRepos.get("WEB")).repo).toBe("acme/web");
  });

  it("keeps the setting when the space is archived and when GitHub is disconnected", async () => {
    const svc = await open();
    fake.addRepo("acme/web");
    await svc.services.spaceRepos.set("WEB", { repo: "acme/web" });
    await svc.services.spaces.updateSpace({ space: "WEB", archived: true });
    await svc.services.githubConnection.disconnect();
    expect((await svc.services.spaceRepos.get("WEB")).repo).toBe("acme/web");
  });
});

describe("SpaceRepoPart", () => {
  it("adds github to SpaceDTO, get_overview and space://, absent for a space without a repo", async () => {
    const svc = await open();
    fake.addRepo("acme/web");
    await svc.services.spaceRepos.set("WEB", { repo: "acme/web" });

    expect((await svc.services.spaces.getSpace("WEB")).github).toEqual({ repo: "acme/web", url: "https://github.com/acme/web" });
    const app = await svc.services.spaces.getSpace("APP");
    expect("github" in app).toBe(false);
    const overview = await svc.services.overview.getOverview();
    const bySpace = new Map(overview.spaces.map((s: { key: string; github?: unknown }) => [s.key, s.github]));
    expect(bySpace.get("WEB")).toEqual({ repo: "acme/web", url: "https://github.com/acme/web" });
    expect(bySpace.get("APP")).toBeUndefined();

    await svc.services.spaceRepos.clear("WEB");
    expect("github" in (await svc.services.spaces.getSpace("WEB"))).toBe(false);
  });
});

describe("parseRepoName", () => {
  it("takes owner/name and GitHub URLs, and refuses anything else", () => {
    expect(parseRepoName(" acme/web ")).toEqual({ owner: "acme", name: "web" });
    expect(parseRepoName("https://github.com/acme/web.js/")).toEqual({ owner: "acme", name: "web.js" });
    expect(parseRepoName("github.com/acme/web.git")).toEqual({ owner: "acme", name: "web" });
    // Browser URLs of any page of the repo, and the SSH clone URL.
    for (const url of ["https://github.com/acme/web/tree/main", "https://github.com/acme/web#readme", "https://github.com/acme/web?tab=readme-ov-file", "https://github.com/acme/web/pull/42/files", "git@github.com:acme/web.git", "ssh://git@github.com/acme/web.git"]) {
      expect(parseRepoName(url), url).toEqual({ owner: "acme", name: "web" });
    }
    expect(parseRepoName("my-org/web")).toEqual({ owner: "my-org", name: "web" });
    for (const bad of ["acme", "acme/web/tree", "-acme/web", "acme-/web", "a--b/web", "acme/..", "https://gitlab.com/acme/web", "https://github.com/acme", "acme/we b"]) {
      expect(() => parseRepoName(bad), bad).toThrow(expect.objectContaining({ code: "VALIDATION" }));
    }
  });
});
