// DIAG-7: the editor's state, pure: optimistic edits, undo/redo, batched saves and conflicts.
import type { DiagramDocument, DiagramOp } from "@scaffold/diagram-core";
import { describe, expect, it } from "vitest";
import * as S from "../src/editor/editor-state";
import { systemDiagram } from "./fixtures";

const stored = (document: DiagramDocument = systemDiagram(), version = 3): S.Stored => ({ document, version });
const node = (s: S.EditorState, id: string) => s.local.nodes.find((n) => n.id === id);
const rename = (id: string, label: string): DiagramOp => ({ op: "update_node", id, label });

describe("editor state", () => {
  it("applies an edit locally and queues its ops", () => {
    const s = S.edit(S.initialState(stored()), [rename("api", "API")]);
    expect(node(s, "api")?.label).toBe("API");
    expect(s.pending).toEqual([rename("api", "API")]);
    expect(s.undo).toHaveLength(1);
    expect(S.dirty(s)).toBe(true);
  });

  it("refuses an edit that doesn't apply, keeping the document, with the reason", () => {
    const s = S.edit(S.initialState(stored()), [rename("ghost", "x")]);
    expect(s.local).toEqual(systemDiagram());
    expect(s.problem).toMatch(/ghost/);
    expect(s.pending).toEqual([]);
  });

  it("ignores an edit that changes nothing", () => {
    const s = S.initialState(stored());
    expect(S.edit(s, [rename("api", "HTTP API")])).toBe(s);
  });

  it("undoes and redoes through inverse ops, which are saved like edits", () => {
    let s = S.edit(S.initialState(stored()), [{ op: "remove_node", id: "api" }]);
    expect(s.local.edges).toEqual([]); // every arrow touched the API
    s = S.undo(s);
    expect(node(s, "api")).toMatchObject({ label: "HTTP API", group: "routes" });
    expect(s.local.edges.map((e) => e.id).sort()).toEqual(["api-db", "mcp-api", "web-api"]);
    expect(s.local.layout.nodes.api).toEqual({ x: 140, y: 200, w: 160 });
    expect(s.redo).toHaveLength(1);
    s = S.redo(s);
    expect(node(s, "api")).toBeUndefined();
    expect(s.undo).toHaveLength(1);
    expect(s.pending.length).toBeGreaterThan(1);
  });

  it("drops an undo that no longer applies, saying why", () => {
    let s = S.edit(S.initialState(stored()), [rename("api", "API")]);
    // Another person removed the node; the editor rebased onto their version.
    const theirs = structuredClone(s.local);
    theirs.nodes = theirs.nodes.filter((n) => n.id !== "api");
    theirs.edges = theirs.edges.filter((e) => e.from !== "api" && e.to !== "api");
    delete theirs.layout.nodes.api;
    s = { ...S.saved(S.startSave(s), stored(theirs, 5)) };
    s = S.undo(s);
    expect(s.problem).toMatch(/Can't undo/);
    expect(s.undo).toHaveLength(0);
  });

  it("saves: the pending ops go in flight, and the server's answer becomes the base", () => {
    let s = S.edit(S.initialState(stored()), [rename("api", "API")]);
    s = S.startSave(s);
    expect(s.inflight).toHaveLength(1);
    expect(s.pending).toEqual([]);
    s = S.edit(s, [rename("db", "DB")]); // made while saving
    const server = structuredClone(systemDiagram());
    server.nodes.find((n) => n.id === "api")!.label = "API";
    s = S.saved(s, stored(server, 4));
    expect(s.server.version).toBe(4);
    expect(s.inflight).toEqual([]);
    expect(s.pending).toEqual([rename("db", "DB")]);
    expect(node(s, "db")?.label).toBe("DB");
  });

  it("on a conflict, replays the ops on the latest version and keeps both changes", () => {
    let s = S.startSave(S.edit(S.initialState(stored()), [{ op: "move", id: "db", x: 500, y: 500 }]));
    const theirs = structuredClone(systemDiagram());
    theirs.nodes.push({ id: "cache", label: "Cache" });
    theirs.layout.nodes.cache = { x: 0, y: 600 };
    s = S.conflicted(s, stored(theirs, 4));
    expect(s.status).toBe("saved");
    expect(s.server.version).toBe(4);
    expect(s.pending).toEqual([{ op: "move", id: "db", x: 500, y: 500 }]);
    expect(node(s, "cache")).toBeDefined();
    expect(s.local.layout.nodes.db).toEqual({ x: 500, y: 500 });
  });

  it("is a conflict only when the ops no longer apply", () => {
    let s = S.startSave(S.edit(S.initialState(stored()), [rename("db", "DB")]));
    const theirs = structuredClone(systemDiagram());
    theirs.nodes = theirs.nodes.filter((n) => n.id !== "db");
    theirs.edges = theirs.edges.filter((e) => e.to !== "db");
    delete theirs.layout.nodes.db;
    s = S.conflicted(s, stored(theirs, 4));
    expect(s.status).toBe("conflict");
    expect(s.problem).toMatch(/no longer fit/);
    expect(S.dirty(s)).toBe(false);
    s = S.discard(s, stored(theirs, 4));
    expect(s.status).toBe("saved");
    expect(s.local).toEqual(theirs);
    expect(s.pending).toEqual([]);
  });

  it("takes a newer version from the poll under the unsaved ops, but not while saving or an older one", () => {
    const s = S.edit(S.initialState(stored()), [{ op: "move", id: "web", x: 0, y: 0 }]);
    const theirs = structuredClone(systemDiagram());
    theirs.nodes.find((n) => n.id === "web")!.kind = "frontend";
    const r = S.remote(s, stored(theirs, 4));
    expect(node(r, "web")?.kind).toBe("frontend");
    expect(r.local.layout.nodes.web).toEqual({ x: 0, y: 0 });
    expect(S.remote(s, stored(theirs, 3))).toBe(s);
    const saving = S.startSave(s);
    expect(S.remote(saving, stored(theirs, 4))).toBe(saving);
  });

  it("keeps the ops of a failed save for the next try", () => {
    const s = S.saveFailed(S.startSave(S.edit(S.initialState(stored()), [rename("api", "API")])), "offline");
    expect(s.pending).toEqual([rename("api", "API")]);
    expect(s.problem).toBe("offline");
  });
});
