// TASKER-38: process settings and the review gate (a space can require evidence before review).
import { Scaffold, withNeeds } from "@scaffold/platform-core";
import { afterEach, describe, expect, it } from "vitest";
import { type AssetPort, type EvidenceAssetInfo, TaskerError, taskerModule } from "../src/index.js";
import { freshDatabase } from "./db.js";

const cleanups: (() => Promise<void> | void)[] = [];
afterEach(async () => {
  while (cleanups.length) await cleanups.pop()!();
});

const asset = (id: string, status: string): EvidenceAssetInfo => ({
  uri: `asset://${id}`,
  media_type: "image/png",
  size_bytes: status === "ready" ? 10 : null,
  filename: `${id}.png`,
  title: null,
  width: null,
  height: null,
  status,
  content_url: `/api/assets/${id}/content`,
});

/** Answers from a table the test can change, so an upload can "land" mid-test. */
class FakeAssets implements AssetPort {
  readonly table = new Map<string, EvidenceAssetInfo>([asset("ast_ready", "ready"), asset("ast_pending", "pending"), asset("ast_failed", "failed")].map((a) => [a.uri, a]));
  async describe(_db: unknown, uris: readonly string[]) {
    return new Map(uris.map((u) => [u, this.table.get(u) ?? null]));
  }
}

async function open() {
  const db = await freshDatabase();
  cleanups.push(db.drop);
  const assets = new FakeAssets();
  const human = await Scaffold.open({ modules: [withNeeds(taskerModule, { assets })] as const, databaseUrl: db.url, actor: { id: "alice", kind: "human" } });
  cleanups.push(() => human.close());
  const agent = await human.as({ id: "builder", kind: "agent" });
  await human.services.spaces.createSpace({ name: "Website", key: "WEB" });
  await human.services.spaces.createSpace({ name: "Ops", key: "OPS" });
  await human.services.taskWrites.createTasks({ space: "WEB", tasks: [{ title: "Login form" }, { title: "Signup" }] });
  await human.services.taskWrites.createTasks({ space: "OPS", tasks: [{ title: "Backups" }] });
  return { human, agent, assets };
}

const error = async (p: Promise<unknown>) => {
  try {
    await p;
  } catch (e) {
    expect(e).toBeInstanceOf(TaskerError);
    return e as TaskerError;
  }
  throw new Error("expected an error");
};

const note = { kind: "note" as const, markdown: "Checked by hand." };
const shot = (a: string) => ({ kind: "images" as const, images: [{ asset: a }] });

describe("process settings", () => {
  it("default off, set per space or instance-wide, space value wins, null falls back; humans only, logged", async () => {
    const { human, agent } = await open();
    const ps = human.services.processSettings;
    expect((await ps.getProcessSettings({ space: "WEB" })).settings).toContainEqual(expect.objectContaining({ name: "evidence_required_for_review", value: false, source: "default" }));

    await ps.setProcessSetting({ name: "evidence_required_for_review", value: true });
    expect((await ps.getProcessSettings({ space: "WEB" })).settings[0]).toMatchObject({ value: true, source: "instance", updated_by: "alice" });
    const web = await ps.setProcessSetting({ space: "WEB", name: "evidence_required_for_review", value: false });
    expect(web).toMatchObject({ space: "WEB", settings: [{ value: false, source: "space" }, { name: "new_tasks_start_in_backlog" }] });
    expect((await ps.getProcessSettings({ space: "OPS" })).settings[0]).toMatchObject({ value: true, source: "instance" });
    expect((await ps.setProcessSetting({ space: "WEB", name: "evidence_required_for_review", value: null })).settings[0]).toMatchObject({ value: true, source: "instance" });

    const denied = await error(agent.services.processSettings.setProcessSetting({ space: "WEB", name: "evidence_required_for_review", value: false }));
    expect(denied.code).toBe("VALIDATION");
    expect(denied.hint).toContain("Space settings");

    const log = await human.services.activity.getActivity({ limit: 10 });
    const entries = log.entries.filter((e) => e.action === "process_setting_updated").map((e) => e.summary);
    expect(entries).toEqual(
      expect.arrayContaining([
        'alice turned "evidence required for review" on for the whole instance',
        'alice turned "evidence required for review" off for WEB',
        `alice removed WEB's "evidence required for review" setting (now on, from the instance)`,
      ]),
    );
  });

  it("shows in get_overview's and get_task's process", async () => {
    const { human } = await open();
    expect((await human.services.overview.getOverview()).process).toBeUndefined();
    expect((await human.services.tasks.getTask("WEB-1")).process).toBeUndefined();
    await human.services.processSettings.setProcessSetting({ space: "WEB", name: "evidence_required_for_review", value: true });
    const ov = await human.services.overview.getOverview();
    expect(ov.spaces.find((s) => s.key === "WEB")).toMatchObject({ process: { evidence_required_for_review: true } });
    expect(ov.spaces.find((s) => s.key === "OPS")).not.toHaveProperty("process");
    expect((await human.services.tasks.getTask("WEB-1")).process).toEqual({ evidence_required_for_review: true });
    expect((await human.services.tasks.getTask("OPS-1")).process).toBeUndefined();

    await human.services.playbooks.setPlaybook({ name: "review", space: "WEB", body: "Check the screenshots." });
    expect((await human.services.tasks.getTask("WEB-1")).process).toEqual({ review: "Check the screenshots.", source: "space", evidence_required_for_review: true });
    expect((await human.services.overview.getOverview()).spaces.find((s) => s.key === "WEB")).toMatchObject({ process: { review: "Check the screenshots.", evidence_required_for_review: true } });
  });
});

describe("the review gate", () => {
  it("with the setting off, nothing changes", async () => {
    const { agent } = await open();
    expect((await agent.services.taskWrites.updateTask({ task: "WEB-1", status: "review" })).status_category).toBe("review");
  });

  it("blocks a move to review without current evidence, with a hint; a note is enough", async () => {
    const { human, agent } = await open();
    await human.services.processSettings.setProcessSetting({ space: "WEB", name: "evidence_required_for_review", value: true });
    const e = await error(agent.services.taskWrites.updateTask({ task: "WEB-1", status: "review" }));
    expect(e.code).toBe("BLOCKED");
    expect(e.message).toBe("WEB-1 can't move to In Review: WEB requires evidence before a task moves to review, and it has no current evidence.");
    expect(e.hint).toContain('add_evidence (task: "WEB-1")');
    expect(e.hint).toContain("override_evidence: true");
    expect(e.details).toMatchObject({ gate: "evidence_required_for_review" });
    expect((await agent.services.tasks.getTask("WEB-1")).status_category).not.toBe("review");

    // Other changes, other target statuses and other spaces pass.
    await agent.services.taskWrites.updateTask({ task: "WEB-1", status: "in_progress", title: "Login form v2" });
    await agent.services.taskWrites.updateTask({ task: "OPS-1", status: "review" });

    await agent.services.evidence.addEvidence({ task: "WEB-1", title: "Checked", sections: [note] });
    expect((await agent.services.taskWrites.updateTask({ task: "WEB-1", status: "In Review" })).status_category).toBe("review");
  });

  it("counts only current records whose assets are all ready (superseded and withdrawn don't count)", async () => {
    const { human, agent, assets } = await open();
    await human.services.processSettings.setProcessSetting({ name: "evidence_required_for_review", value: true });
    const old = await agent.services.evidence.addEvidence({ task: "WEB-1", title: "First try", sections: [note] });
    const next = await agent.services.evidence.addEvidence({ task: "WEB-1", title: "Second try", supersedes: old.id, sections: [shot("ast_pending"), shot("ast_ready")] });
    const e = await error(agent.services.taskWrites.updateTask({ task: "WEB-1", status: "review" }));
    expect(e.message).toContain(`its evidence is still waiting on uploads (${next.id}: 1 pending)`);
    expect(e.hint).toContain("request_upload");

    assets.table.set("asset://ast_pending", asset("ast_pending", "ready"));
    expect((await agent.services.taskWrites.updateTask({ task: "WEB-1", status: "review" })).status_category).toBe("review");

    const w = await agent.services.evidence.addEvidence({ task: "WEB-2", title: "Wrong task", sections: [note] });
    await agent.services.evidence.withdrawEvidence({ evidence: w.id, reason: "Belongs elsewhere." });
    expect((await error(agent.services.taskWrites.updateTask({ task: "WEB-2", status: "review" }))).message).toContain("it has no current evidence");
  });

  it("passes when one current record is complete even if another still waits", async () => {
    const { human, agent, assets } = await open();
    await human.services.processSettings.setProcessSetting({ space: "WEB", name: "evidence_required_for_review", value: true });
    await agent.services.evidence.addEvidence({ task: "WEB-1", title: "Expired", sections: [shot("ast_pending")] });
    assets.table.set("asset://ast_pending", asset("ast_pending", "failed"));
    expect((await error(agent.services.taskWrites.updateTask({ task: "WEB-1", status: "review" }))).message).toContain("1 failed");
    await agent.services.evidence.addEvidence({ task: "WEB-1", title: "Done", sections: [shot("ast_ready")] });
    expect((await agent.services.taskWrites.updateTask({ task: "WEB-1", status: "review" })).status_category).toBe("review");
  });

  it("doesn't gate moves between review statuses", async () => {
    const { human, agent } = await open();
    await human.services.statuses.createStatus({ space: "WEB", name: "In QA", category: "review" });
    await agent.services.taskWrites.updateTask({ task: "WEB-1", status: "In Review" });
    await human.services.processSettings.setProcessSetting({ space: "WEB", name: "evidence_required_for_review", value: true });
    expect((await agent.services.taskWrites.updateTask({ task: "WEB-1", status: "In QA" })).status).toBe("In QA");
  });

  it("a human can override, logged in activity; an agent can't", async () => {
    const { human, agent } = await open();
    await human.services.processSettings.setProcessSetting({ space: "WEB", name: "evidence_required_for_review", value: true });
    const e = await error(agent.services.taskWrites.updateTask({ task: "WEB-1", status: "review", override_evidence: true }));
    expect(e.code).toBe("VALIDATION");
    expect(e.message).toContain("Only humans can override the evidence gate");
    expect(e.hint).toContain("add_evidence");

    const t = await human.services.taskWrites.updateTask({ task: "WEB-1", status: "review", override_evidence: true });
    expect(t.status_category).toBe("review");
    const entry = t.recent_activity.find((a) => a.action === "evidence_gate_overridden");
    expect(entry?.summary).toBe("alice moved WEB-1 to In Review without the evidence WEB requires (it has no current evidence)");
    expect(t.recent_activity.some((a) => a.action === "status_changed")).toBe(true);

    // Without the override a human is blocked too, so the web app can ask first.
    expect((await error(human.services.taskWrites.updateTask({ task: "WEB-2", status: "review" }))).code).toBe("BLOCKED");
  });
  it("a blocked release_task changes nothing: the lease, the assignee and the comment stay as they were", async () => {
    const { human, agent } = await open();
    await human.services.processSettings.setProcessSetting({ space: "WEB", name: "evidence_required_for_review", value: true });
    await agent.services.claims.claimTask({ task: "WEB-1" });
    const before = await agent.services.tasks.getTask("WEB-1");
    const e = await error(agent.services.claims.releaseTask({ task: "WEB-1", status: "review", unassign: true, comment: "Done, please check." }));
    expect(e.code).toBe("BLOCKED");
    const after = await agent.services.tasks.getTask("WEB-1");
    expect(after).toMatchObject({ status: before.status, lease_owner: "builder", assignees: ["builder"], version: before.version });
    expect(after.comments.some((c) => c.body === "Done, please check.")).toBe(false);
    expect(after.recent_activity.some((a) => a.action === "released")).toBe(false);

    await agent.services.evidence.addEvidence({ task: "WEB-1", title: "Checked", sections: [note] });
    const released = await agent.services.claims.releaseTask({ task: "WEB-1", status: "review", unassign: true, comment: "Done, please check." });
    expect(released).toMatchObject({ status_category: "review", assignees: [] });
    expect(released.lease_owner ?? null).toBeNull();
    expect(released.comments.some((c) => c.body === "Done, please check.")).toBe(true);
  });

  it("an agent can't create a task straight into review in a gated space; a human can", async () => {
    const { human, agent } = await open();
    await human.services.processSettings.setProcessSetting({ space: "WEB", name: "evidence_required_for_review", value: true });
    const e = await error(agent.services.taskWrites.createTasks({ space: "WEB", tasks: [{ title: "Sneaky", status: "review" }] }));
    expect(e.code).toBe("BLOCKED");
    expect(e.message).toBe('"Sneaky" can\'t be created in In Review: WEB requires evidence before a task moves to review, and a new task has none.');
    expect(e.hint).toContain("add_evidence");
    expect((await agent.services.tasks.queryTasks({ space: "WEB", text: "Sneaky" })).tasks).toHaveLength(0);

    // Subtasks too; other statuses and ungated spaces pass.
    expect((await error(agent.services.taskWrites.createTasks({ space: "WEB", tasks: [{ title: "Parent", subtasks: [{ title: "Child", status: "In Review" }] }] }))).code).toBe("BLOCKED");
    await agent.services.taskWrites.createTasks({ space: "WEB", tasks: [{ title: "Fine", status: "in_progress" }] });
    await agent.services.taskWrites.createTasks({ space: "OPS", tasks: [{ title: "Ungated", status: "review" }] });
    expect((await human.services.taskWrites.createTasks({ space: "WEB", tasks: [{ title: "By hand", status: "review" }] })).created[0]).toMatchObject({ status_category: "review" });
  });
});
