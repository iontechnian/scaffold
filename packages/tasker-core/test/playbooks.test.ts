// TASKER-22: editing playbooks outside the CLI. Reads stay open to members; set and reset are
// admin-only (decisions.md D48); playbookHistory lists one level's changes from the activity log.
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { TaskerError, TaskerService } from "../src/index.js";
import { freshDatabase } from "./db.js";

let root: TaskerService; // opened directly: admin
let member: TaskerService;
let admin: TaskerService;
let dropDb: () => Promise<void>;

const login = async (actor: string, role: "admin" | "member") => (await root.authenticate((await root.services.tokens.createToken({ actor, kind: "human", role })).token))!;

beforeEach(async () => {
  const fresh = await freshDatabase();
  dropDb = fresh.drop;
  root = await TaskerService.open({ databaseUrl: fresh.url, actor: { id: "elly", kind: "human" } });
  await root.services.spaces.createSpace({ name: "Website", key: "WEB" });
  await root.services.spaces.createSpace({ name: "Docs", key: "DOC" });
  member = await login("bob", "member");
  admin = await login("carol", "admin");
});

afterEach(async () => {
  await root?.close();
  await dropDb?.();
});

const errorOf = async (p: Promise<unknown>): Promise<TaskerError> => {
  try {
    await p;
  } catch (e) {
    return e as TaskerError;
  }
  throw new Error("expected the call to fail");
};

describe("playbook permissions", () => {
  it("lets a member read playbooks but not set or reset them, and changes nothing when refusing", async () => {
    await admin.services.playbooks.setPlaybook({ name: "review", space: "WEB", body: "Check the screenshots." });

    expect(await member.services.playbooks.getPlaybook("review", "WEB")).toMatchObject({ source: "space", body: "Check the screenshots." });
    expect((await member.services.playbooks.getPlaybooks("web")).playbooks.map((p) => [p.name, p.source])).toEqual([
      ["plan", "builtin"],
      ["review", "space"],
    ]);
    expect((await member.services.playbooks.getPlaybooks("web")).space).toBe("WEB");
    expect((await member.services.playbooks.playbookHistory({ name: "review", space: "WEB" })).versions).toHaveLength(1);

    for (const call of [
      () => member.services.playbooks.setPlaybook({ name: "review", space: "WEB", body: "Anything goes." }),
      () => member.services.playbooks.setPlaybook({ name: "plan", body: "Instance-wide." }),
      () => member.services.playbooks.resetPlaybook({ name: "review", space: "WEB" }),
    ]) {
      const err = await errorOf(call());
      expect(err).toBeInstanceOf(TaskerError);
      expect(err.code).toBe("FORBIDDEN");
      expect(err.hint).toMatch(/admin/);
    }
    expect((await root.services.playbooks.getPlaybook("review", "WEB")).body).toBe("Check the screenshots.");
    expect((await root.services.playbooks.getPlaybook("plan")).source).toBe("builtin");
    expect((await root.services.playbooks.playbookHistory({ name: "review", space: "WEB" })).versions).toHaveLength(1);
  });

  it("lets an admin token set and reset a space's playbook", async () => {
    expect(await admin.services.playbooks.setPlaybook({ name: "review", space: "WEB", body: "Admin rules." })).toMatchObject({ source: "space", updated_by: "carol" });
    expect(await admin.services.playbooks.resetPlaybook({ name: "review", space: "WEB" })).toMatchObject({ source: "builtin" });
  });
});

describe("playbookHistory", () => {
  it("lists one playbook's changes at one level, newest first, with the text before and after", async () => {
    const pb = root.services.playbooks;
    const builtin = (await pb.getPlaybook("review")).body;
    await pb.setPlaybook({ name: "review", space: "WEB", body: "v1" });
    await pb.setPlaybook({ name: "review", space: "WEB", body: "v2" });
    // Other playbooks and other levels don't show up.
    await pb.setPlaybook({ name: "plan", space: "WEB", body: "plan for WEB" });
    await pb.setPlaybook({ name: "review", space: "DOC", body: "DOC rules" });
    await pb.setPlaybook({ name: "review", body: "instance rules" });
    await pb.resetPlaybook({ name: "review", space: "WEB" });

    const web = await pb.playbookHistory({ name: "review", space: "web" });
    expect(web.name).toBe("review");
    expect(web.space).toBe("WEB");
    expect(web.versions.map((v) => [v.action, v.before, v.after])).toEqual([
      ["playbook_reset", "v2", "instance rules"],
      ["playbook_updated", "v1", "v2"],
      ["playbook_updated", builtin, "v1"],
    ]);
    expect(web.versions[0]).toMatchObject({ actor: "elly", via: null });
    expect(web.versions[0]!.summary).toContain("reset the review playbook for WEB");
    expect(web.versions[0]!.id).toMatch(/^act_/);

    const instance = await pb.playbookHistory({ name: "review" });
    expect(instance.space).toBeNull();
    expect(instance.versions.map((v) => v.after)).toEqual(["instance rules"]);

    expect((await pb.playbookHistory({ name: "plan", space: "WEB" })).versions.map((v) => v.after)).toEqual(["plan for WEB"]);
    expect((await pb.playbookHistory({ name: "review", space: "WEB", limit: 1 })).versions.map((v) => v.action)).toEqual(["playbook_reset"]);
    expect((await pb.playbookHistory({ name: "plan" })).versions).toEqual([]);
  });

  it("gives null text for an entry that didn't record the body, so nothing can be restored from it", async () => {
    const pb = root.services.playbooks;
    await pb.setPlaybook({ name: "review", space: "WEB", body: "v1" });
    await root.db.updateTable("activity").set({ changes: null }).where("action", "=", "playbook_updated").execute();
    expect((await pb.playbookHistory({ name: "review", space: "WEB" })).versions.map((v) => [v.before, v.after])).toEqual([[null, null]]);
  });

  it("refuses an unknown playbook or space with a hint", async () => {
    const unknown = await errorOf(root.services.playbooks.playbookHistory({ name: "deploy" }));
    expect(unknown.code).toBe("VALIDATION");
    expect(unknown.hint).toContain("plan, review");
    expect((await errorOf(root.services.playbooks.playbookHistory({ name: "review", space: "NOPE" }))).code).toBe("NOT_FOUND");
  });
});
