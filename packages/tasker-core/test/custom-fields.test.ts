import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { TaskerError, TaskerService } from "../src/index.js";
import { freshDatabase } from "./db.js";

let human: TaskerService;
let agent: TaskerService;
let dropDb: () => Promise<void>;

beforeEach(async () => {
  const fresh = await freshDatabase();
  dropDb = fresh.drop;
  human = await TaskerService.open({ databaseUrl: fresh.url, actor: { id: "elly", kind: "human" } });
  agent = await human.as({ id: "claude-a", kind: "agent" });
  await human.createSpace({ name: "Website", key: "WEB" });
});

afterEach(async () => {
  await human.close();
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

async function defineFields(svc = agent) {
  await svc.createField({ space: "WEB", name: "Effort", type: "number", description: "Story points" });
  await svc.createField({ space: "WEB", name: "Area", type: "select", options: ["Backend", "Frontend", "Infra"] });
  await svc.createField({ space: "WEB", name: "Ship date", type: "date" });
  await svc.createField({ space: "WEB", name: "Owner note", type: "text" });
}

describe("field definitions", () => {
  it("creates typed fields and lists them on the space and in the overview", async () => {
    await defineFields();
    const space = await human.getSpace("WEB");
    expect(space.fields.map((f) => [f.name, f.type, f.position])).toEqual([
      ["Effort", "number", 0],
      ["Area", "select", 1],
      ["Ship date", "date", 2],
      ["Owner note", "text", 3],
    ]);
    expect(space.fields[0]!.id).toMatch(/^fld_/);
    expect(space.fields[0]!.description).toBe("Story points");
    expect(space.fields[1]!.options).toEqual(["Backend", "Frontend", "Infra"]);
    const overview = await human.getOverview();
    expect(overview.spaces.find((s) => s.key === "WEB")!.fields).toHaveLength(4);
  });

  it("rejects duplicate names case-insensitively, select fields without options, and options on other types", async () => {
    await defineFields();
    const dup = await errorOf(agent.createField({ space: "WEB", name: "effort", type: "text" }));
    expect(dup.code).toBe("CONFLICT");
    expect((await errorOf(agent.createField({ space: "WEB", name: "Kind", type: "select" }))).code).toBe("VALIDATION");
    expect((await errorOf(agent.createField({ space: "WEB", name: "Kind", type: "select", options: ["a", "A"] }))).message).toMatch(/Duplicate/);
    expect((await errorOf(agent.createField({ space: "WEB", name: "Size", type: "number", options: ["1"] }))).code).toBe("VALIDATION");
    // Same name in another space is fine.
    await human.createSpace({ name: "Ops", key: "OPS" });
    await agent.createField({ space: "OPS", name: "Effort", type: "number" });
  });

  it("updates name, description, position and options, and keeps values when renaming", async () => {
    await defineFields();
    const { created } = await agent.createTasks({ space: "WEB", tasks: [{ title: "A", fields: { Area: "backend", Effort: 2 } }] });
    const f = await agent.updateField({ space: "WEB", field: "effort", name: "Points", description: null, position: 9 });
    expect([f.name, f.description, f.position]).toEqual(["Points", null, 9]);
    expect((await agent.getTask(created[0]!.ref)).fields).toEqual({ Area: "Backend", Points: 2 });

    // A case-only change renames the option and rewrites stored values.
    await agent.updateField({ space: "WEB", field: "Area", options: ["BACKEND", "Frontend", "Infra", "Docs"] });
    expect((await agent.getTask(created[0]!.ref)).fields!.Area).toBe("BACKEND");

    expect((await errorOf(agent.updateField({ space: "WEB", field: "Points", options: ["x"] }))).code).toBe("VALIDATION");
    expect((await errorOf(agent.updateField({ space: "WEB", field: "Area", name: "ship DATE" }))).code).toBe("CONFLICT");
    const missing = await errorOf(agent.updateField({ space: "WEB", field: "Nope", name: "X" }));
    expect(missing.code).toBe("NOT_FOUND");
    expect(missing.hint).toContain("Area (select: BACKEND | Frontend | Infra | Docs)");
  });

  it("refuses to remove a select option that tasks use, but removes unused ones", async () => {
    await defineFields();
    await agent.createTasks({ space: "WEB", tasks: [{ title: "A", fields: { Area: "Infra" } }] });
    const err = await errorOf(agent.updateField({ space: "WEB", field: "Area", options: ["Backend", "Frontend"] }));
    expect(err.code).toBe("VALIDATION");
    expect(err.message).toContain('"Infra"');
    expect(err.hint).toContain("WEB-1");
    const f = await agent.updateField({ space: "WEB", field: "Area", options: ["Infra", "Backend"] });
    expect(f.options).toEqual(["Infra", "Backend"]);
  });
});

describe("field values", () => {
  beforeEach(() => defineFields());

  it("sets values on create and update, normalises them, and clears with null", async () => {
    const { created } = await agent.createTasks({
      space: "WEB",
      tasks: [{ title: "Ship it", fields: { effort: "3.50", AREA: "frontend", "Ship date": "2026-12-01", "Owner note": "  ask bob  " } }],
    });
    expect(created[0]!.fields).toEqual({ Effort: 3.5, Area: "Frontend", "Ship date": "2026-12-01", "Owner note": "ask bob" });

    let t = await agent.updateTask({ task: created[0]!.ref, fields: { "Ship date": "2026-12-01T17:00:00+01:00", Effort: null, "Owner note": "" } });
    expect(t.fields).toEqual({ Area: "Frontend", "Ship date": "2026-12-01T16:00:00.000Z" });
    const version = t.version;

    // Setting the same values again is a no-op (no new version, no activity).
    t = await agent.updateTask({ task: created[0]!.ref, fields: { Area: "Frontend" } });
    expect(t.version).toBe(version);

    t = await agent.updateTask({ task: created[0]!.ref, fields: { Area: null, "Ship date": null } });
    expect(t.fields).toBeUndefined();
    const [summary] = (await agent.queryTasks({ space: "WEB" })).tasks;
    expect(summary!.fields).toBeUndefined();
  });

  it("validates values per type with helpful hints", async () => {
    await agent.createTasks({ space: "WEB", tasks: [{ title: "A" }] });
    const badNumber = await errorOf(agent.updateTask({ task: "WEB-1", fields: { Effort: "lots" } }));
    expect(badNumber.code).toBe("VALIDATION");
    expect(badNumber.hint).toMatch(/number/);
    expect((await errorOf(agent.updateTask({ task: "WEB-1", fields: { Effort: "0x10" } }))).code).toBe("VALIDATION");

    const badDate = await errorOf(agent.updateTask({ task: "WEB-1", fields: { "Ship date": "2026-02-30" } }));
    expect(badDate.code).toBe("VALIDATION");
    expect(badDate.hint).toContain("YYYY-MM-DD");
    expect((await errorOf(agent.updateTask({ task: "WEB-1", fields: { "Ship date": "next tuesday" } }))).code).toBe("VALIDATION");

    const badOption = await errorOf(agent.updateTask({ task: "WEB-1", fields: { Area: "Mobile" } }));
    expect(badOption.code).toBe("VALIDATION");
    expect(badOption.hint).toContain('"Backend", "Frontend", "Infra"');

    const unknown = await errorOf(agent.updateTask({ task: "WEB-1", fields: { Colour: "red" } }));
    expect(unknown.code).toBe("VALIDATION");
    expect(unknown.hint).toContain("Effort (number)");
    expect(unknown.hint).toContain("create_field");

    // A failed create rolls back the whole batch.
    expect((await errorOf(agent.createTasks({ space: "WEB", tasks: [{ title: "B" }, { title: "C", fields: { Effort: "x" } }] }))).code).toBe("VALIDATION");
    expect((await agent.queryTasks({ space: "WEB" })).total).toBe(1);
  });

  it("logs field value changes and field definition changes", async () => {
    await agent.createTasks({ space: "WEB", tasks: [{ title: "A" }] });
    await agent.updateTask({ task: "WEB-1", fields: { Effort: 5, Area: "Infra" } });
    const { entries } = await human.getActivity({ task: "WEB-1" });
    const last = entries.at(-1)!;
    expect(last.actor).toBe("claude-a");
    expect(last.summary).toContain("field Effort none → 5");
    expect(last.changes).toMatchObject({ "field Effort": [null, 5], "field Area": [null, "Infra"] });

    await agent.updateField({ space: "WEB", field: "Area", archived: true });
    const space = await human.getActivity({ space: "WEB" });
    const actions = space.entries.map((e) => e.action);
    expect(actions.filter((a) => a === "field_created")).toHaveLength(4);
    expect(space.entries.at(-1)!.action).toBe("field_updated");
    expect(space.entries.at(-1)!.summary).toContain('updated field "Area" in WEB: archived false → true');
  });

  it("hides archived fields, refuses values for them, and restores values on unarchive", async () => {
    await agent.createTasks({ space: "WEB", tasks: [{ title: "A", fields: { Area: "Infra", Effort: 1 } }] });
    await agent.updateField({ space: "WEB", field: "Area", archived: true });
    expect((await human.getSpace("WEB")).fields.map((f) => f.name)).not.toContain("Area");
    expect((await agent.listFields({ space: "WEB", include_archived: true })).find((f) => f.name === "Area")!.archived).toBe(true);
    expect((await agent.getTask("WEB-1")).fields).toEqual({ Effort: 1 });

    const err = await errorOf(agent.updateTask({ task: "WEB-1", fields: { Area: "Backend" } }));
    expect(err.code).toBe("VALIDATION");
    expect(err.hint).toContain("update_field");
    expect((await errorOf(agent.queryTasks({ space: "WEB", fields: { Area: "Infra" } }))).message).toMatch(/archived/);
    // Name stays reserved while archived.
    expect((await errorOf(agent.createField({ space: "WEB", name: "area", type: "text" }))).hint).toContain("archived: false");

    await agent.updateField({ space: "WEB", field: "Area", archived: false });
    expect((await agent.getTask("WEB-1")).fields).toEqual({ Effort: 1, Area: "Infra" });
  });
});

describe("filtering by field", () => {
  beforeEach(async () => {
    await defineFields();
    await agent.createTasks({
      space: "WEB",
      tasks: [
        { title: "API", fields: { Area: "Backend", Effort: 3, "Ship date": "2026-12-01" } },
        { title: "Page", fields: { Area: "Frontend", Effort: 3 } },
        { title: "Deploy", fields: { Area: "Infra", Effort: 8 } },
        { title: "Untyped" },
      ],
    });
  });

  const titles = async (fields: Record<string, string | number | (string | number)[]>, space: string | null = "WEB") =>
    (await agent.queryTasks({ space: space ?? undefined, fields, sort: "created" })).tasks.map((t) => t.title).sort();

  it("matches equality, normalising the filter value like stored values", async () => {
    expect(await titles({ Area: "backend" })).toEqual(["API"]);
    expect(await titles({ Effort: "3.0" })).toEqual(["API", "Page"]);
    expect(await titles({ Effort: 8 })).toEqual(["Deploy"]);
    expect(await titles({ "ship date": "2026-12-01" })).toEqual(["API"]);
  });

  it("matches any of an array, and combines several fields with AND", async () => {
    expect(await titles({ Area: ["Backend", "Infra"] })).toEqual(["API", "Deploy"]);
    expect(await titles({ Area: ["Backend", "Frontend"], Effort: 3 })).toEqual(["API", "Page"]);
    expect(await titles({ Area: ["Frontend", "Infra"], Effort: [8] })).toEqual(["Deploy"]);
  });

  it("works without a space, matching fields by name across spaces", async () => {
    await human.createSpace({ name: "Ops", key: "OPS" });
    await agent.createField({ space: "OPS", name: "Effort", type: "number" });
    await agent.createTasks({ space: "OPS", tasks: [{ title: "Pager", fields: { Effort: 8 } }] });
    expect(await titles({ Effort: 8 }, null)).toEqual(["Deploy", "Pager"]);
  });

  it("gives hints for unknown fields and invalid filter values", async () => {
    const unknown = await errorOf(agent.queryTasks({ space: "WEB", fields: { Colour: "red" } }));
    expect(unknown.code).toBe("VALIDATION");
    expect(unknown.hint).toContain("Area (select: Backend | Frontend | Infra)");
    const noSpace = await errorOf(agent.queryTasks({ fields: { Colour: "red" } }));
    expect(noSpace.hint).toContain("Known fields: Effort, Area");
    const badOption = await errorOf(agent.queryTasks({ space: "WEB", fields: { Area: "Mobile" } }));
    expect(badOption.hint).toContain("Valid options");
  });
});
