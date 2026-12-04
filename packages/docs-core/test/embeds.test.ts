// DIAG-8: the docs a markdown page embeds (`![caption](doc://...)`), found in its text and listed by get_doc,
// on in-memory SQLite (or Postgres with SCAFFOLD_TEST_DATABASE_URL).
import { Scaffold } from "@scaffold/platform-core";
import { taskerModule } from "@scaffold/tasker-core";
import { afterEach, describe, expect, it } from "vitest";
import { docsModule, embeddedDocLinks } from "../src/index.js";
import { freshDatabase } from "../../tasker-core/test/db.js";

const cleanups: (() => Promise<void> | void)[] = [];
afterEach(async () => {
  while (cleanups.length) await cleanups.pop()!();
});

async function open() {
  const db = await freshDatabase();
  cleanups.push(db.drop);
  const svc = await Scaffold.open({ modules: [taskerModule, docsModule] as const, databaseUrl: db.url, actor: { id: "elly", kind: "human" } });
  cleanups.push(() => svc.close());
  await svc.services.collections.createCollection({ key: "arch", name: "Architecture" });
  return svc;
}

describe("embeddedDocLinks", () => {
  it("finds doc:// images in order, once each, with titles and <...> links", () => {
    const md = [
      "# Overview",
      "",
      "![The system](doc://arch/system) and ![](doc://arch/flows#node=api \"Flows\")",
      "",
      "![again](doc://arch/system) ![angle](<doc://doc_abc>)",
    ].join("\n");
    expect(embeddedDocLinks(md)).toEqual(["doc://arch/system", "doc://arch/flows#node=api", "doc://doc_abc"]);
  });

  it("skips plain links, other schemes, collections and code", () => {
    const md = [
      "[a link](doc://arch/linked) ![img](asset://ast_1) ![col](doc://arch/)",
      "",
      "`![inline](doc://arch/inline)`",
      "",
      "```md",
      "![fenced](doc://arch/fenced)",
      "```",
      "",
      "~~~~",
      "![tilde](doc://arch/tilde)",
      "~~~~",
      "![after](doc://arch/after)",
    ].join("\n");
    expect(embeddedDocLinks(md)).toEqual(["doc://arch/after"]);
  });
  it("skips what the web shows as code or as a link: indented blocks, fences in lists and quotes, images inside links", () => {
    const md = [
      "Para.",
      "",
      "    ![indented](doc://arch/indented)",
      "",
      "- ```md",
      "  ![listed](doc://arch/listed)",
      "  ```",
      "",
      "> ```",
      "> ![quoted](doc://arch/quoted)",
      "> ```",
      "",
      "[![linked](doc://arch/linked)](https://example.com)",
      "",
      "- item ![in a list](doc://arch/item)",
      "> ![in a quote](doc://arch/quote)",
    ].join("\n");
    expect(embeddedDocLinks(md)).toEqual(["doc://arch/item", "doc://arch/quote"]);
  });
});

describe("get_doc on a page with embeds", () => {
  it("lists each embedded doc with its kind and title, readable links, and missing ones", async () => {
    const svc = await open();
    const target = await svc.services.docs.createDoc({ collection: "arch", title: "Request flow", content: "# Steps" });
    const content = [
      "# Overview",
      `![by id](doc://${target.id}) ![by slug](doc://ARCH/request-flow)`,
      "![section](doc://arch/request-flow#steps) ![gone](doc://arch/nowhere)",
      "![bad](doc://not a link) [link only](doc://arch/request-flow)",
    ].join("\n");
    const page = await svc.services.docs.createDoc({ collection: "arch", title: "Overview", content });
    const read = await svc.services.docs.getDoc(page.uri);
    expect(read.embeds).toEqual([
      { uri: "doc://arch/request-flow", kind: "markdown", title: "Request flow" },
      { uri: "doc://arch/request-flow#steps", kind: "markdown", title: "Request flow" },
      { uri: "doc://arch/nowhere", kind: null, title: null, missing: true },
    ]);
    expect(page.embeds).toEqual(read.embeds);
  });

  it("lists a section's embeds when one section is read, and leaves the field out without embeds", async () => {
    const svc = await open();
    await svc.services.docs.createDoc({ collection: "arch", title: "Flow" });
    const page = await svc.services.docs.createDoc({ collection: "arch", title: "Overview", content: "# One\n\nText.\n\n# Two\n\n![](doc://arch/flow)\n" });
    expect((await svc.services.docs.getDoc(page.uri, undefined, { section: "one" })).embeds).toBeUndefined();
    expect((await svc.services.docs.getDoc(page.uri, undefined, { section: "two" })).embeds).toEqual([{ uri: "doc://arch/flow", kind: "markdown", title: "Flow" }]);
    expect((await svc.services.docs.getDoc("doc://arch/flow")).embeds).toBeUndefined();
  });
});
