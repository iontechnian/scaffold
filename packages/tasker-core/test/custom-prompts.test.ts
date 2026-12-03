import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { TaskerError, TaskerService } from "../src/index.js";
import { freshDatabase } from "./db.js";

let admin: TaskerService;
let dropDb: () => Promise<void>;

beforeEach(async () => {
  const fresh = await freshDatabase();
  dropDb = fresh.drop;
  admin = await TaskerService.open({ databaseUrl: fresh.url, actor: { id: "admin", kind: "human" } });
});

afterEach(async () => {
  await admin.close();
  await dropDb();
});

const errorOf = async (p: Promise<unknown>): Promise<TaskerError> => {
  try {
    await p;
  } catch (e) {
    return e as TaskerError;
  }
  throw new Error("expected the call to fail");
};

const triage = {
  name: "triage_bug",
  title: "Triage a bug",
  description: "Reproduce, label and prioritise a bug.",
  arguments: [
    { name: "task", description: "Task ref", required: true },
    { name: "notes", description: "Anything you already know" },
  ],
  body: "Triage {{task}}.\n\nNotes: {{ notes }}",
};

describe("custom prompts", () => {
  it("creates, lists, reads and renders a prompt", async () => {
    const p = await admin.services.customPrompts.setPrompt(triage);
    expect(p).toMatchObject({
      name: "triage_bug",
      title: "Triage a bug",
      arguments: [
        { name: "task", description: "Task ref", required: true },
        { name: "notes", description: "Anything you already know", required: false },
      ],
      updated_by: "admin",
    });
    expect(p.id).toMatch(/^cpr_/);
    expect((await admin.services.customPrompts.listPrompts()).map((x) => x.name)).toEqual(["triage_bug"]);
    expect((await admin.services.customPrompts.getPrompt("TRIAGE_BUG")).body).toBe(triage.body);

    expect((await admin.services.customPrompts.renderPrompt("triage_bug", { task: "WEB-1", notes: "{{task}} crashes" })).text).toBe("Triage WEB-1.\n\nNotes: {{task}} crashes");
    // A missing optional argument renders empty; a missing required one is refused with a hint.
    expect((await admin.services.customPrompts.renderPrompt("triage_bug", { task: "WEB-1" })).text).toBe("Triage WEB-1.\n\nNotes: ");
    const missing = await errorOf(admin.services.customPrompts.renderPrompt("triage_bug", {}));
    expect(missing.code).toBe("VALIDATION");
    expect(missing.hint).toContain('"task"');
  });

  it("upserts by name and logs every write with the previous definition", async () => {
    await admin.services.customPrompts.setPrompt(triage);
    await admin.services.customPrompts.setPrompt({ ...triage, arguments: [triage.arguments[0]!], body: "Triage {{task}} quickly." });
    const all = await admin.services.customPrompts.listPrompts();
    expect(all).toHaveLength(1);
    expect(all[0]!.body).toBe("Triage {{task}} quickly.");

    const removed = await admin.services.customPrompts.deletePrompt("triage_bug");
    expect(removed.body).toBe("Triage {{task}} quickly.");
    expect(await admin.services.customPrompts.listPrompts()).toEqual([]);
    const gone = await errorOf(admin.services.customPrompts.deletePrompt("triage_bug"));
    expect(gone.code).toBe("NOT_FOUND");
    expect(gone.hint).toContain("scaffold-admin prompt list");
    expect((await errorOf(admin.services.customPrompts.getPrompt("triage_bug"))).code).toBe("NOT_FOUND");

    const log = (await admin.getActivity({ limit: 10 })).entries.filter((e) => e.action.startsWith("prompt_"));
    expect(log.map((e) => e.action)).toEqual(["prompt_updated", "prompt_updated", "prompt_deleted"]);
    expect(log.map((e) => e.summary)).toEqual([
      expect.stringContaining("created the custom prompt triage_bug"),
      expect.stringContaining("updated the custom prompt triage_bug"),
      expect.stringContaining("deleted the custom prompt triage_bug"),
    ]);
    expect(log[0]!.changes?.body).toEqual([null, triage.body]);
    expect(log[1]!.changes?.body).toEqual([triage.body, "Triage {{task}} quickly."]);
    expect(log[1]!.changes?.arguments?.[1]).toEqual([{ name: "task", description: "Task ref", required: true }]);
    expect(log[1]!.changes?.title).toBeUndefined();
    expect(log[2]!.changes).toMatchObject({
      body: ["Triage {{task}} quickly.", null],
      arguments: [[{ name: "task", description: "Task ref", required: true }], null],
      title: [triage.title, null],
      description: [triage.description, null],
    });
  });

  it("settles concurrent creates of one name as a create and an update", async () => {
    const results = await Promise.all([
      admin.services.customPrompts.setPrompt(triage),
      admin.services.customPrompts.setPrompt({ ...triage, body: "Triage {{task}} now. {{notes}}" }),
    ]);
    expect(results.map((r) => r.name)).toEqual(["triage_bug", "triage_bug"]);
    expect(await admin.services.customPrompts.listPrompts()).toHaveLength(1);
    const log = (await admin.getActivity({ limit: 10 })).entries.filter((e) => e.action === "prompt_updated");
    expect(log.map((e) => e.summary).sort()).toEqual([expect.stringContaining("created the custom prompt"), expect.stringContaining("updated the custom prompt")]);
  });

  it("refuses invalid definitions with hints and writes nothing", async () => {
    const cases: [Partial<typeof triage>, RegExp, RegExp][] = [
      [{ name: "Triage-Bug" }, /Invalid prompt name/, /lowercase letters/],
      [{ name: "x" }, /Invalid prompt name/, /2 to 40/],
      [{ name: "a".repeat(41) }, /Invalid prompt name/, /2 to 40/],
      [{ name: "plan_goal" }, /built-in prompt/, /playbook/],
      [{ name: "review_task" }, /built-in prompt/, /plan_goal, review_task/],
      [{ body: "Triage {{task}} for {{owner}}. {{notes}}" }, /\{\{owner\}\}.*not a declared argument/, /--arg owner/],
      [{ body: "Triage {{Task}}. {{notes}} {{task}}" }, /\{\{Task\}\}/, /Declared: task, notes/],
      [{ body: "Triage {{task}}." }, /notes is declared but not used/, /\{\{notes\}\}/],
      [{ body: "   " }, /body is empty/, /placeholder/],
      [{ body: `{{task}} {{notes}} ${"x".repeat(20_000)}` }, /too long/, /Shorten/],
      [{ arguments: [{ name: "task", description: "", required: true }, { name: "task", description: "" }] }, /declared twice/, /once/],
      [{ arguments: [{ name: "1task", description: "", required: true }] }, /Invalid argument name/, /starting with a letter/],
    ];
    for (const [patch, message, hint] of cases) {
      const e = await errorOf(admin.services.customPrompts.setPrompt({ ...triage, ...patch }));
      expect(e.code, JSON.stringify(patch).slice(0, 80)).toBe("VALIDATION");
      expect(e.message).toMatch(message);
      expect(e.hint).toMatch(hint);
    }
    expect(await admin.services.customPrompts.listPrompts()).toEqual([]);
    expect((await admin.getActivity({ limit: 10 })).entries.filter((e) => e.action.startsWith("prompt_"))).toEqual([]);
  });

  it("allows a prompt without arguments", async () => {
    const p = await admin.services.customPrompts.setPrompt({ name: "standup", arguments: [], body: "Summarise yesterday's activity." });
    expect(p).toMatchObject({ title: null, description: null, arguments: [] });
    expect((await admin.services.customPrompts.renderPrompt("standup", {})).text).toBe("Summarise yesterday's activity.");
  });
});
