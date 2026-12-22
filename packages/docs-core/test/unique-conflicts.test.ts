// PLAT-13: Docs' creates that check a unique key and then insert. A concurrent create can pass the
// check too; the second insert then hits the unique index. Collections and attachments come back
// as the CONFLICT (with its hint) the check would have thrown; a doc whose slug came from its
// title picks the next free slug instead.
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Scaffold, ScaffoldError } from "@scaffold/platform-core";
import { taskerModule } from "@scaffold/tasker-core";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { docsModule } from "../src/index.js";
import { freshDatabase } from "../../tasker-core/test/db.js";
import { whileInsertHeld } from "../../tasker-core/test/held-insert.js";

let dataDir: string | null = null;
beforeAll(() => {
  vi.stubEnv("SCAFFOLD_DATA_DIR", (dataDir = mkdtempSync(join(tmpdir(), "scaffold-unique-"))));
});
afterAll(() => {
  vi.unstubAllEnvs();
  if (dataDir) rmSync(dataDir, { recursive: true, force: true });
});

const cleanups: (() => Promise<void> | void)[] = [];
afterEach(async () => {
  while (cleanups.length) await cleanups.pop()!();
});

let rawDb: any;
const probe = { name: "probe", migrations: {}, createServices: (root: { db: unknown }) => ((rawDb = root.db), {}) };

async function open() {
  const db = await freshDatabase();
  cleanups.push(db.drop);
  const svc = await Scaffold.open({ modules: [taskerModule, docsModule, probe] as const, databaseUrl: db.url, actor: { id: "elly", kind: "human" } });
  cleanups.push(() => svc.close());
  return { s: svc.services, url: db.url };
}

function conflict(settled: PromiseSettledResult<unknown>) {
  expect(settled.status).toBe("rejected");
  const err = (settled as PromiseRejectedResult).reason;
  expect(err).toBeInstanceOf(ScaffoldError);
  expect(err.code).toBe("CONFLICT");
  expect(err.hint).toBeTruthy();
  return err as ScaffoldError;
}

const ts = "2026-12-22T00:00:00.000Z";

/** The SQL that puts a doc with `slug` into collection `colId`, as another create would. */
const docInsert = (colId: string, slug: string) => ({
  sql: `insert into docs (id, collection_id, parent_id, position, slug, kind, title, content, version, created_by, updated_by, created_at, updated_at)
        values ($1, $2, null, 0, $3, 'markdown', 'Other', '', 1, 'bob', 'bob', $4, $4)`,
  params: [`doc_${slug.replace(/-/g, "")}x`, colId, slug, ts],
});

describe("concurrent creates on a unique key in Docs", () => {
  it("createCollection: a key taken meanwhile is a CONFLICT", async () => {
    const { s, url } = await open();
    const settled = await whileInsertHeld(
      url,
      "collections",
      `insert into collections (id, key, name, created_by, created_at, updated_at) values ('col_other', 'arch', 'Other', 'bob', $1, $1)`,
      [ts],
      () => s.collections.createCollection({ key: "arch", name: "Architecture" }),
    );
    expect(conflict(settled).message).toContain('Collection key "arch"');
    expect((await s.collections.listCollections()).map((c) => c.name)).toEqual(["Other"]);
  });

  it("createDoc: a slug from the title taken meanwhile is chosen again, giving overview-2", async () => {
    const { s, url } = await open();
    const col = await s.collections.createCollection({ key: "arch", name: "Architecture" });
    const held = docInsert(col.id, "overview");
    const settled = await whileInsertHeld(url, "docs", held.sql, held.params, () => s.docs.createDoc({ collection: "arch", title: "Overview", content: "# Overview\n" }));
    expect(settled.status).toBe("fulfilled");
    expect((settled as PromiseFulfilledResult<{ slug: string }>).value.slug).toBe("overview-2");
    const tree = await s.docs.listTree({ collection: "arch" });
    expect(JSON.stringify(tree)).toContain('"overview-2"');
    // One doc_created entry: the failed attempt rolled back with its activity.
    const created = await rawDb.selectFrom("activity").select("summary").where("action", "=", "doc_created").execute();
    expect(created).toHaveLength(1);
  });

  it("createDoc: an explicit slug taken meanwhile is a CONFLICT", async () => {
    const { s, url } = await open();
    const col = await s.collections.createCollection({ key: "arch", name: "Architecture" });
    const held = docInsert(col.id, "intro");
    const settled = await whileInsertHeld(url, "docs", held.sql, held.params, () => s.docs.createDoc({ collection: "arch", title: "Introduction", slug: "intro" }));
    expect(conflict(settled).message).toBe('Slug "intro" was just taken in arch by another create.');
  });

  it("attach: the same target attached meanwhile is a CONFLICT", async () => {
    const { s, url } = await open();
    await s.spaces.createSpace({ name: "Website", key: "WEB" });
    const { created: [task] } = await s.taskWrites.createTasks({ tasks: [{ title: "Login page" }] });
    await s.collections.createCollection({ key: "arch", name: "Architecture" });
    const page = await s.docs.createDoc({ collection: "arch", title: "Overview" });
    const settled = await whileInsertHeld(
      url,
      "attachments",
      `insert into attachments (id, subject, target, position, created_by, created_at) values ('att_other', $1, $2, 1024, 'bob', $3)`,
      [`task://${task!.id}`, `doc://arch/${page.id}`, ts],
      () => s.attachments.attach({ subject: "WEB-1", target: "doc://arch/overview" }),
    );
    expect(conflict(settled).message).toBe('"doc://arch/overview" is already attached to WEB-1.');
    expect(await s.attachments.listAttachments({ subject: "WEB-1" })).toHaveLength(1);
  });
});
