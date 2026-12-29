// DIAG-8: a markdown page embedding a diagram (`![caption](doc://...)`): get_doc lists it as a diagram,
// so an agent knows to read it. On Postgres (a fresh schema per test).
import { docsModule } from "@scaffold/docs-core";
import { Scaffold, withNeeds } from "@scaffold/platform-core";
import { taskerModule } from "@scaffold/tasker-core";
import { afterEach, describe, expect, it } from "vitest";
import { diagramDocKinds, diagramModule } from "../src/index.js";
import { freshDatabase } from "../../tasker-core/test/db.js";

const cleanups: (() => Promise<void> | void)[] = [];
afterEach(async () => {
  while (cleanups.length) await cleanups.pop()!();
});

async function open() {
  const db = await freshDatabase();
  cleanups.push(db.drop);
  const modules = [taskerModule, withNeeds(docsModule, { kinds: diagramDocKinds }), diagramModule] as const;
  const svc = await Scaffold.open({ modules, databaseUrl: db.url, actor: { id: "elly", kind: "human" } });
  cleanups.push(() => svc.close());
  await svc.services.collections.createCollection({ key: "arch", name: "Architecture" });
  return svc;
}

const diagram = { format: "scaffold-diagram", version: 1, nodes: [{ id: "api", label: "API" }, { id: "db", label: "Database" }], edges: [] };

describe("a page embedding a diagram", () => {
  it("lists the diagram under embeds, with a #node= embed checked against the diagram", async () => {
    const svc = await open();
    const created = await svc.services.docs.createDoc({ collection: "arch", title: "System overview", kind: "diagram", content: JSON.stringify(diagram) });
    const content = `# Architecture\n\n![The system](doc://arch/system-overview)\n\n![The API](doc://arch/${created.id}#node=api)\n\n![No such node](doc://arch/system-overview#node=queue)\n`;
    const page = await svc.services.docs.createDoc({ collection: "arch", title: "Architecture", content });
    expect((await svc.services.docs.getDoc(page.uri)).embeds).toEqual([
      { uri: "doc://arch/system-overview", kind: "diagram", title: "System overview" },
      { uri: "doc://arch/system-overview#node=api", kind: "diagram", title: "System overview" },
      { uri: "doc://arch/system-overview#node=queue", kind: null, title: null, missing: true },
    ]);
  });

  it("lists a deleted diagram as missing, not as an error", async () => {
    const svc = await open();
    const created = await svc.services.docs.createDoc({ collection: "arch", title: "Old flow", kind: "diagram", content: JSON.stringify(diagram) });
    const page = await svc.services.docs.createDoc({ collection: "arch", title: "Architecture", content: `![Flow](doc://arch/old-flow)\n\n![API](doc://arch/${created.id}#node=api)\n` });
    await svc.services.docs.updateDoc({ doc: created.id, archived: true });
    await svc.services.docs.delete({ doc: created.id });
    expect((await svc.services.docs.getDoc(page.uri)).embeds).toEqual([
      { uri: "doc://arch/old-flow", kind: null, title: null, missing: true },
      { uri: `doc://arch/${created.id}#node=api`, kind: null, title: null, missing: true },
    ]);
  });
});
