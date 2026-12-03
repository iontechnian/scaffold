// TASKER-37: evidence records on tasks, with a fake AssetPort standing in for Docs.
import { Scaffold, withNeeds } from "@scaffold/platform-core";
import { afterEach, describe, expect, it } from "vitest";
import { z } from "zod";
import {
  addEvidenceShape,
  type AssetPort,
  type EvidenceAssetInfo,
  TaskerError,
  taskerModule,
  TEST_OUTPUT_LIMIT_BYTES,
  updateEvidenceShape,
  withdrawEvidenceShape,
} from "../src/index.js";
import { freshDatabase } from "./db.js";

const cleanups: (() => Promise<void> | void)[] = [];
afterEach(async () => {
  while (cleanups.length) await cleanups.pop()!();
});

const asset = (id: string, over: Partial<EvidenceAssetInfo> = {}): EvidenceAssetInfo => ({
  uri: `asset://${id}`,
  media_type: "image/png",
  size_bytes: 10,
  filename: `${id}.png`,
  title: null,
  width: 640,
  height: 480,
  status: "ready",
  content_url: `/api/assets/${id}/content`,
  ...over,
});

/** Answers from a fixed table; anything not in it doesn't exist. */
class FakeAssets implements AssetPort {
  calls: string[][] = [];
  /** Runs inside the caller's transaction before answering, e.g. to simulate a concurrent write. */
  onDescribe?: (db: any) => Promise<void>;
  constructor(public readonly table: Map<string, EvidenceAssetInfo>) {}
  async describe(db: unknown, uris: readonly string[]) {
    this.calls.push([...uris]);
    await this.onDescribe?.(db);
    return new Map(uris.map((u) => [u, this.table.get(u) ?? null]));
  }
}

const assets = () =>
  new FakeAssets(
    new Map(
      [
        asset("ast_before"),
        asset("ast_after", { status: "pending", size_bytes: null, width: null, height: null }),
        asset("ast_clip", { media_type: "video/mp4" }),
        asset("ast_log", { media_type: "text/plain", filename: "test.log" }),
        asset("ast_gone", { status: "failed" }),
      ].map((a) => [a.uri, a]),
    ),
  );

async function open(port: AssetPort | null = assets()) {
  const db = await freshDatabase();
  cleanups.push(db.drop);
  const svc = await Scaffold.open({
    modules: [withNeeds(taskerModule, port ? { assets: port } : {})] as const,
    databaseUrl: db.url,
    actor: { id: "builder", kind: "agent" },
  });
  cleanups.push(() => svc.close());
  await svc.services.spaces.createSpace({ name: "Website", key: "WEB" });
  await svc.services.taskWrites.createTasks({ tasks: [{ title: "Login form" }, { title: "Other" }] });
  return svc;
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

const proof = {
  task: "WEB-1",
  title: "Login form validation",
  summary: "The form now refuses an empty password.",
  sections: [
    { kind: "before_after" as const, before: [{ asset: "asset://ast_before", caption: "no message" }], after: [{ asset: "ast_after" }], caption: "Empty password" },
    { kind: "test_run" as const, command: "npm test", passed: true, exit_code: 0, summary: "12 passed", output: "ok\n", output_asset: "asset://ast_log" },
    { kind: "note" as const, markdown: "Checked in **Firefox** too." },
    { kind: "link" as const, url: "task://WEB-2", label: "Follow-up" },
    { kind: "link" as const, url: "https://github.com/x/y/pull/1" },
  ],
};

describe("evidence", () => {
  it("adds a record with every kind of section, and get_task and summaries show it", async () => {
    const port = assets();
    const svc = await open(port);
    const ev = await svc.services.evidence.addEvidence(proof);
    expect(ev).toMatchObject({ task_ref: "WEB-1", title: "Login form validation", status: "current", version: 1, created_by: "builder", supersedes: null });
    expect(ev.id).toMatch(/^evd_/);
    const [ba, run, note, link, web] = ev.sections;
    expect(ba).toMatchObject({
      kind: "before_after",
      caption: "Empty password",
      before: [{ asset: "asset://ast_before", caption: "no message", status: "ready", width: 640, content_url: "/api/assets/ast_before/content" }],
      after: [{ asset: "asset://ast_after", caption: null, status: "pending" }],
    });
    expect(ba!.id).toMatch(/^evs_/);
    expect(run).toMatchObject({ kind: "test_run", command: "npm test", passed: true, exit_code: 0, summary: "12 passed", output: "ok\n", output_truncated: false, output_asset: { asset: "asset://ast_log", media_type: "text/plain" } });
    expect(note).toMatchObject({ kind: "note", markdown: "Checked in **Firefox** too." });
    expect(link).toMatchObject({ kind: "link", url: "task://WEB-2", label: "Follow-up", link_title: "Other" });
    expect(web).toMatchObject({ kind: "link", url: "https://github.com/x/y/pull/1", label: null, link_title: null });

    // The link is stored in its stable form and shown readable.
    const stored = await svc.db.selectFrom("evidence_sections" as never).select("body" as never).where("kind" as never, "=", "link" as never).execute();
    expect(JSON.parse((stored[0] as { body: string }).body).url).toMatch(/^task:\/\/tsk_/);

    const task = await svc.services.tasks.getTask("WEB-1");
    expect(task.evidence.map((e) => e.id)).toEqual([ev.id]);
    expect(task.evidence[0]!.sections).toEqual(ev.sections);
    expect(task.evidence_history).toEqual([]);
    expect(task.evidence_count).toBe(1);
    expect(task.recent_activity.at(-1)).toMatchObject({
      action: "evidence_added",
      summary: 'builder added evidence "Login form validation" to WEB-1: 1 before/after, 1 test run (passed), 1 note, 2 links',
    });
    const summaries = (await svc.services.tasks.queryTasks({})).tasks;
    expect(summaries.find((t) => t.ref === "WEB-1")!.evidence_count).toBe(1);
    expect(summaries.find((t) => t.ref === "WEB-2")!.evidence_count).toBeUndefined();
    expect((await svc.services.tasks.getTask("WEB-2")).evidence).toEqual([]);
    expect(port.calls[0]!.sort()).toEqual(["asset://ast_after", "asset://ast_before", "asset://ast_log"]);
  });

  it("checks asset refs and links", async () => {
    const svc = await open();
    const add = (section: object) => svc.services.evidence.addEvidence({ task: "WEB-1", title: "x", sections: [section as never] });
    expect((await error(add({ kind: "images", images: [{ asset: "asset://ast_nope" }] }))).code).toBe("NOT_FOUND");
    const failed = await error(add({ kind: "images", images: [{ asset: "ast_gone" }] }));
    expect(failed).toMatchObject({ code: "VALIDATION" });
    expect(failed.hint).toContain("request_upload");
    expect((await error(add({ kind: "images", images: [{ asset: "ast_log" }] }))).message).toContain("text/plain");
    expect((await error(add({ kind: "link", url: "ftp://x" }))).code).toBe("VALIDATION");
    expect((await error(add({ kind: "link", url: "task://WEB-99" }))).code).toBe("NOT_FOUND");
    // Videos go where images do; a log goes in output_asset.
    await add({ kind: "images", images: [{ asset: "ast_clip" }, { asset: "ast_before" }] });
    await add({ kind: "test_run", command: "make", passed: false, output_asset: "ast_log" });
    const task = await svc.services.tasks.getTask("WEB-1");
    expect(task.evidence).toHaveLength(2);
    expect(task.recent_activity.at(-1)!.summary).toContain("1 test run (failed)");
    expect(task.recent_activity.at(-2)!.summary).toContain("2 images");
  });

  it("without an AssetPort refuses asset sections but takes the rest", async () => {
    const svc = await open(null);
    const err = await error(svc.services.evidence.addEvidence(proof));
    expect(err.code).toBe("VALIDATION");
    expect(err.hint).toContain("note");
    const ev = await svc.services.evidence.addEvidence({ task: "WEB-1", title: "Notes only", sections: [{ kind: "note", markdown: "Looked fine." }, { kind: "test_run", command: "npm test", passed: true }] });
    expect(ev.sections).toHaveLength(2);
  });

  it("keeps the last 64 KB of test output, on a character boundary", async () => {
    const svc = await open();
    const output = "start\n" + "é".repeat(TEST_OUTPUT_LIMIT_BYTES) + "\nend";
    const ev = await svc.services.evidence.addEvidence({ task: "WEB-1", title: "Big log", sections: [{ kind: "test_run", command: "npm test", passed: true, output }] });
    const run = ev.sections[0]!;
    if (run.kind !== "test_run") throw new Error("expected a test run");
    expect(run.output_truncated).toBe(true);
    expect(Buffer.byteLength(run.output!, "utf8")).toBeLessThanOrEqual(TEST_OUTPUT_LIMIT_BYTES);
    expect(run.output!.endsWith("é\nend")).toBe(true);
    expect(run.output!.startsWith("é")).toBe(true);
  });

  it("supersedes a current record on the same task, which moves to the history", async () => {
    const svc = await open();
    const first = await svc.services.evidence.addEvidence(proof);
    const other = await svc.services.evidence.addEvidence({ task: "WEB-2", title: "Elsewhere", sections: [{ kind: "note", markdown: "x" }] });
    expect((await error(svc.services.evidence.addEvidence({ ...proof, supersedes: other.id }))).code).toBe("VALIDATION");
    const second = await svc.services.evidence.addEvidence({ ...proof, title: "Login form validation, round 2", supersedes: first.id });
    expect(second.supersedes).toBe(first.id);
    expect((await error(svc.services.evidence.addEvidence({ ...proof, supersedes: first.id }))).code).toBe("CONFLICT");

    const task = await svc.services.tasks.getTask("WEB-1");
    expect(task.evidence.map((e) => e.id)).toEqual([second.id]);
    expect(task.evidence_count).toBe(1);
    expect(task.evidence_history).toEqual([
      expect.objectContaining({ id: first.id, status: "superseded", line: `Login form validation (1 before/after, 1 test run (passed), 1 note, 2 links), superseded by ${second.id}` }),
    ]);
    expect(task.recent_activity.at(-1)!.summary).toContain('superseding "Login form validation"');
    const all = await svc.services.evidence.listEvidence({ task: "WEB-1" });
    expect(all.map((e) => [e.id, e.status, e.superseded_by])).toEqual([
      [first.id, "superseded", second.id],
      [second.id, "current", null],
    ]);
  });

  it("doesn't supersede a record that changed after it was read (a concurrent withdraw wins)", async () => {
    const port = assets();
    const svc = await open(port);
    const first = await svc.services.evidence.addEvidence(proof);
    // Between addEvidence's read of `first` and its supersede, someone withdraws it (inside the same
    // transaction here, which is what a concurrent commit looks like to the conditional update).
    port.onDescribe = async (db) => {
      port.onDescribe = undefined;
      await db.updateTable("evidence").set({ status: "withdrawn", withdrawn_reason: "wrong branch", withdrawn_by: "elly", version: 2 }).where("id", "=", first.id).execute();
    };
    const err = await error(svc.services.evidence.addEvidence({ ...proof, title: "Round 2", supersedes: first.id }));
    expect(err.code).toBe("CONFLICT");
    expect(err.hint).toContain("get_task");

    // The whole add rolled back: no second record, and nothing overwrote the original.
    const all = await svc.services.evidence.listEvidence({ task: "WEB-1" });
    expect(all.map((e) => [e.id, e.status, e.version])).toEqual([[first.id, "current", 1]]);
  });

  it("rejects titles and reasons that are only whitespace, and trims the rest", () => {
    const add = z.object(addEvidenceShape);
    const sections = [{ kind: "note", markdown: "x" }];
    expect(add.safeParse({ task: "WEB-1", title: "   ", sections }).success).toBe(false);
    expect(add.parse({ task: "WEB-1", title: "  Proof  ", sections }).title).toBe("Proof");
    expect(z.object(updateEvidenceShape).safeParse({ evidence: "evd_1", title: "\t \n" }).success).toBe(false);
    expect(z.object(withdrawEvidenceShape).safeParse({ evidence: "evd_1", reason: "  " }).success).toBe(false);
    expect(z.object(withdrawEvidenceShape).parse({ evidence: "evd_1", reason: " stale " }).reason).toBe("stale");
  });

  it("update_evidence re-checks only asset refs the record doesn't already hold", async () => {
    const port = assets();
    const svc = await open(port);
    const ev = await svc.services.evidence.addEvidence(proof);
    // The record's pending upload expires afterwards.
    port.table.set("asset://ast_after", asset("ast_after", { status: "failed" }));

    // Resending the same sections with a new title still works...
    const renamed = await svc.services.evidence.updateEvidence({ evidence: ev.id, title: "Renamed", sections: proof.sections });
    expect(renamed).toMatchObject({ title: "Renamed", version: 2 });
    // ...and so does keeping that asset while adding a section.
    const grown = await svc.services.evidence.updateEvidence({ evidence: ev.id, sections: [...proof.sections, { kind: "note", markdown: "More." }] });
    expect(grown.sections).toHaveLength(proof.sections.length + 1);
    // A new reference to an expired or unknown asset is still refused.
    const added = (asset: string) => svc.services.evidence.updateEvidence({ evidence: ev.id, sections: [...proof.sections, { kind: "images", images: [{ asset }] }] });
    expect((await error(added("ast_gone"))).code).toBe("VALIDATION");
    expect((await error(added("ast_nope"))).code).toBe("NOT_FOUND");
    // A kept asset still has to suit the section it's in.
    expect((await error(added("ast_log"))).code).toBe("VALIDATION");
  });

  it("updates by the author with expected_version, while the task is open", async () => {
    const svc = await open();
    const ev = await svc.services.evidence.addEvidence(proof);
    const updated = await svc.services.evidence.updateEvidence({
      evidence: ev.id,
      title: "Login validation",
      summary: null,
      sections: [{ kind: "note", markdown: "Replaced." }],
      expected_version: 1,
    });
    expect(updated).toMatchObject({ title: "Login validation", summary: null, version: 2, sections: [{ kind: "note", markdown: "Replaced." }] });
    const entry = (await svc.services.tasks.getTask("WEB-1")).recent_activity.at(-1)!;
    expect(entry).toMatchObject({ action: "evidence_updated", summary: 'builder updated evidence "Login validation" on WEB-1: title, summary, sections (now 1 note)' });

    // Nothing changed: no new version, no entry.
    const same = await svc.services.evidence.updateEvidence({ evidence: ev.id, title: "Login validation", sections: [{ kind: "note", markdown: "Replaced." }] });
    expect(same.version).toBe(2);
    expect((await svc.services.tasks.getTask("WEB-1")).recent_activity.at(-1)!.id).toBe(entry.id);

    expect((await error(svc.services.evidence.updateEvidence({ evidence: ev.id, title: "Stale", expected_version: 1 }))).code).toBe("CONFLICT");
    await svc.services.actors.registerAgent({ id: "reviewer", display_name: "Reviewer" });
    const notAuthor = await error((await svc.actingAs("reviewer")).services.evidence.updateEvidence({ evidence: ev.id, title: "Mine" }));
    expect(notAuthor.code).toBe("VALIDATION");
    expect(notAuthor.hint).toContain("supersedes");
    expect((await error(svc.services.evidence.updateEvidence({ evidence: "evd_nope", title: "x" }))).code).toBe("NOT_FOUND");

    await svc.services.taskWrites.updateTask({ task: "WEB-1", status: "done" });
    const closed = await error(svc.services.evidence.updateEvidence({ evidence: ev.id, title: "Late" }));
    expect(closed.code).toBe("CONFLICT");
    expect(closed.hint).toContain("update_task");
  });

  it("withdraws with a reason, by the author or a human", async () => {
    const svc = await open();
    const ev = await svc.services.evidence.addEvidence(proof);
    await svc.services.actors.registerAgent({ id: "reviewer", display_name: "Reviewer" });
    expect((await error((await svc.actingAs("reviewer")).services.evidence.withdrawEvidence({ evidence: ev.id, reason: "no" }))).code).toBe("VALIDATION");
    const human = await svc.as({ id: "elly", kind: "human" });
    const out = await human.services.evidence.withdrawEvidence({ evidence: ev.id, reason: "Screenshots were of the wrong branch" });
    expect(out).toMatchObject({ status: "withdrawn", withdrawn_reason: "Screenshots were of the wrong branch", withdrawn_by: "elly", version: 2 });
    expect((await error(svc.services.evidence.withdrawEvidence({ evidence: ev.id, reason: "again" }))).code).toBe("CONFLICT");
    expect((await error(svc.services.evidence.updateEvidence({ evidence: ev.id, title: "x" }))).code).toBe("CONFLICT");

    const task = await svc.services.tasks.getTask("WEB-1");
    expect(task.evidence).toEqual([]);
    expect(task.evidence_count).toBeUndefined();
    expect(task.evidence_history[0]).toMatchObject({ id: ev.id, status: "withdrawn", line: expect.stringContaining("withdrawn: Screenshots were of the wrong branch") });
    expect(task.recent_activity.at(-1)).toMatchObject({ action: "evidence_withdrawn", actor: "elly", summary: expect.stringContaining('withdrew evidence "Login form validation" on WEB-1') });
  });
});
