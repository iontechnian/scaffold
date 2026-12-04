// SCAFF-5: folder:// links through the link registry, on both dialects.
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { Scaffold, type LinkRegistry, type ScaffoldError } from "@scaffold/platform-core";
import { taskerModule } from "../src/index.js";
import { freshDatabase } from "./db.js";

let scaffold: Scaffold<any>;
let links: LinkRegistry;
let drop: () => Promise<void>;
let webId: string;
let releasesId: string;

beforeEach(async () => {
  const fresh = await freshDatabase();
  drop = fresh.drop;
  scaffold = await Scaffold.open({ modules: [taskerModule] as const, databaseUrl: fresh.url, actor: { id: "elly", kind: "human" } });
  links = scaffold.services.links;
  webId = (await scaffold.services.spaces.createSpace({ name: "Website", key: "WEB" })).id;
  await scaffold.services.spaces.createSpace({ name: "Mobile", key: "MOB" });
  releasesId = (await scaffold.services.folders.createFolder({ space: "WEB", name: "Releases" })).id;
  await scaffold.services.folders.createFolder({ space: "MOB", name: "Releases" });
});

afterEach(async () => {
  try {
    await scaffold?.close();
  } finally {
    await drop?.();
  }
});

describe("folder:// links", () => {
  it("parses KEY/name and ids, and refuses anything else with a hint", () => {
    expect(links.parse("folder://WEB/Releases")).toMatchObject({ scheme: "folder", target: "WEB/Releases" });
    expect(links.parse("folder://web/Design notes/2026")).toMatchObject({ target: "web/Design notes/2026" });
    expect(links.parse(`folder://${releasesId}`)).toMatchObject({ target: releasesId });
    for (const bad of ["folder://Releases", "folder://WEB/", "folder://WEB/Releases#x", "folder://W_B/Releases"]) {
      let err: ScaffoldError | undefined;
      try {
        links.parse(bad);
      } catch (e) {
        err = e as ScaffoldError;
      }
      expect(err?.code, bad).toBe("VALIDATION");
      expect(err?.hint, bad).toMatch(/^Use folder:\/\//);
    }
  });

  it("describes a batch in one query, by name (any case) or id, with its space and archived state", async () => {
    const uris = ["folder://WEB/Releases", "folder://web/releases", `folder://${releasesId}`, "folder://MOB/Releases", "folder://WEB/Nope", "folder://fol_missing"];
    const out = await links.describe(uris);
    const view = (u: string) => {
      const d = out.get(u)!;
      return [d.exists, d.kind, d.title, d.readable, d.parent, d.archived];
    };
    expect(uris.map(view)).toEqual([
      [true, "folder", "Releases", "folder://WEB/Releases", `space://${webId}`, undefined],
      [true, "folder", "Releases", "folder://WEB/Releases", `space://${webId}`, undefined],
      [true, "folder", "Releases", "folder://WEB/Releases", `space://${webId}`, undefined],
      [true, "folder", "Releases", "folder://MOB/Releases", expect.stringMatching(/^space:\/\/spc_/), undefined],
      [false, null, null, null, undefined, undefined],
      [false, null, null, null, undefined, undefined],
    ]);
    expect(out.get("folder://WEB/Releases")!.stable).toBe(`folder://${releasesId}`);
    expect(out.get("folder://WEB/Releases")).not.toHaveProperty("archived");

    await scaffold.services.folders.updateFolder({ space: "WEB", folder: "Releases", archived: true });
    expect((await links.describe(["folder://WEB/Releases"])).get("folder://WEB/Releases")).toMatchObject({ exists: true, archived: true });
  });

  it("finds a non-ASCII name by its exact spelling on every dialect", async () => {
    // SQLite's lower() folds ASCII only; the lookup lowercases both sides in SQL, so the exact name
    // (and any ASCII case change) matches on SQLite as on Postgres.
    const id = (await scaffold.services.folders.createFolder({ space: "WEB", name: "Équipe Ops" })).id;
    const out = await links.describe(["folder://WEB/Équipe Ops", "folder://web/Équipe OPS"]);
    for (const uri of out.keys()) {
      expect(out.get(uri), uri).toMatchObject({ exists: true, title: "Équipe Ops", stable: `folder://${id}`, readable: "folder://WEB/Équipe Ops" });
    }
    expect((await links.normalize(["folder://WEB/Équipe Ops"], "stable")).get("folder://WEB/Équipe Ops")).toBe(`folder://${id}`);
  });

  it("round-trips readable and stable, and follows a rename", async () => {
    const stable = (await links.normalize(["folder://WEB/Releases"], "stable")).get("folder://WEB/Releases")!;
    expect(stable).toBe(`folder://${releasesId}`);
    expect((await links.normalize([stable], "readable")).get(stable)).toBe("folder://WEB/Releases");
    await scaffold.services.folders.updateFolder({ space: "WEB", folder: "Releases", name: "Shipped #1" });
    // A "#" can't sit in a link's target, so such a folder reads as its id.
    expect((await links.describe([stable])).get(stable)).toMatchObject({ title: "Shipped #1", readable: stable });
    await scaffold.services.folders.updateFolder({ space: "WEB", folder: releasesId, name: "Shipped" });
    expect((await links.normalize([stable], "readable")).get(stable)).toBe("folder://WEB/Shipped");
    await expect(links.normalize(["folder://WEB/Releases"], "stable")).rejects.toMatchObject({ code: "NOT_FOUND" });
  });
});
