// DIAG-7 (review of PR #67): the editor's saving with timers: refusals stop, failures back off,
// Done waits for the last save, and edits left unsaved when the editor closes are reported.
import type { DiagramDocument, DiagramOp } from "@scaffold/diagram-core";
import { applyOps } from "@scaffold/diagram-core/ops";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { EditorSession, SAVE_DELAY_MS } from "../src/editor/editor-session";
import type { Stored } from "../src/editor/editor-state";
import type { DiagramSaver } from "../src/env";
import { systemDiagram } from "./fixtures";

class Refused extends Error {}
class Conflict extends Error {}

/** A server in memory: a document and its version; `fail` makes the next saves throw. */
function fakeServer(doc: DiagramDocument = systemDiagram()) {
  const server = { stored: { document: doc, version: 3 } as Stored, fail: [] as Error[], saves: 0, unsaved: [] as string[] };
  const saver: DiagramSaver = {
    save: vi.fn(async (ops: readonly DiagramOp[], version: number) => {
      server.saves++;
      const err = server.fail.shift();
      if (err) throw err;
      if (version !== server.stored.version) throw new Conflict("newer version");
      const r = applyOps(server.stored.document, ops);
      if (!r.ok) throw new Refused(r.error.message);
      server.stored = { document: r.document, version: version + 1 };
      return server.stored;
    }),
    load: async () => server.stored,
    isConflict: (e) => e instanceof Conflict,
    isRefused: (e) => e instanceof Refused,
    describeError: (e) => (e instanceof Error ? e.message : String(e)),
    onUnsaved: (p) => server.unsaved.push(p),
  };
  return { server, saver };
}

const rename = (id: string, label: string): DiagramOp => ({ op: "update_node", id, label });

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe("EditorSession", () => {
  it("sends the batched ops after the idle delay", async () => {
    const { server, saver } = fakeServer();
    const s = new EditorSession(server.stored, saver);
    s.edit([rename("api", "API")]);
    s.edit([rename("db", "DB")]);
    await vi.advanceTimersByTimeAsync(SAVE_DELAY_MS);
    expect(server.saves).toBe(1);
    expect(s.current.server.version).toBe(4);
    expect(s.current.pending).toEqual([]);
  });

  it("stops on a refused save instead of retrying for ever, and sends again on retry", async () => {
    const { server, saver } = fakeServer();
    const s = new EditorSession(server.stored, saver);
    server.fail.push(new Refused("Unknown link scheme http."));
    s.edit([rename("api", "API")]);
    await vi.advanceTimersByTimeAsync(SAVE_DELAY_MS * 50);
    expect(server.saves).toBe(1);
    expect(s.current.status).toBe("failed");
    expect(s.current.problem).toMatch(/Unknown link scheme/);
    s.edit([rename("db", "DB")]); // later edits wait behind it, not sent on their own
    await vi.advanceTimersByTimeAsync(SAVE_DELAY_MS * 5);
    expect(server.saves).toBe(1);
    s.retry();
    await vi.advanceTimersByTimeAsync(0);
    expect(server.saves).toBe(2);
    expect(s.current.status).toBe("saved");
    expect(server.stored.document.nodes.find((n) => n.id === "db")?.label).toBe("DB");
  });

  it("can drop refused edits and take the latest", async () => {
    const { server, saver } = fakeServer();
    const s = new EditorSession(server.stored, saver);
    server.fail.push(new Refused("no"));
    s.edit([rename("api", "API")]);
    await vi.advanceTimersByTimeAsync(SAVE_DELAY_MS);
    await s.discard();
    expect(s.current.status).toBe("saved");
    expect(s.current.pending).toEqual([]);
    expect(s.current.local).toEqual(server.stored.document);
  });

  it("backs off on network errors, then saves", async () => {
    const { server, saver } = fakeServer();
    const s = new EditorSession(server.stored, saver);
    server.fail.push(new TypeError("fetch failed"), new TypeError("fetch failed"));
    s.edit([rename("api", "API")]);
    await vi.advanceTimersByTimeAsync(SAVE_DELAY_MS);
    expect(server.saves).toBe(1);
    expect(s.current.problem).toMatch(/fetch failed/);
    await vi.advanceTimersByTimeAsync(SAVE_DELAY_MS * 2 - 1);
    expect(server.saves).toBe(1); // waits twice as long
    await vi.advanceTimersByTimeAsync(1);
    expect(server.saves).toBe(2);
    await vi.advanceTimersByTimeAsync(SAVE_DELAY_MS * 4);
    expect(server.saves).toBe(3);
    expect(s.current.server.version).toBe(4);
    expect(s.current.problem).toBeNull();
  });

  it("replays on a conflict and saves on the newer version", async () => {
    const { server, saver } = fakeServer();
    const s = new EditorSession(server.stored, saver);
    s.edit([{ op: "move", id: "db", x: 500, y: 500 }]);
    server.stored = { document: applyOk(server.stored.document, [rename("web", "Theirs")]), version: 4 };
    await vi.advanceTimersByTimeAsync(SAVE_DELAY_MS);
    expect(server.stored.version).toBe(5);
    expect(server.stored.document.layout.nodes.db).toEqual({ x: 500, y: 500 });
    expect(server.stored.document.nodes.find((n) => n.id === "web")?.label).toBe("Theirs");
  });

  it("finish (Done) sends what is waiting at once and resolves to the stored diagram", async () => {
    const { server, saver } = fakeServer();
    const s = new EditorSession(server.stored, saver);
    s.edit([rename("api", "API")]);
    const done = await s.finish();
    expect(done?.version).toBe(4);
    expect(done?.document.nodes.find((n) => n.id === "api")?.label).toBe("API");
  });

  it("finish waits for a save already out, then sends the edits made meanwhile", async () => {
    const { server, saver } = fakeServer();
    const s = new EditorSession(server.stored, saver);
    s.edit([rename("api", "API")]);
    await vi.advanceTimersByTimeAsync(SAVE_DELAY_MS - 1);
    vi.advanceTimersByTime(1); // the save starts
    s.edit([rename("db", "DB")]);
    const done = await s.finish();
    expect(done?.version).toBe(5);
    expect(server.saves).toBe(2);
  });

  it("finish resolves to null when the save fails, keeping the edits", async () => {
    const { server, saver } = fakeServer();
    const s = new EditorSession(server.stored, saver);
    server.fail.push(new TypeError("offline"));
    s.edit([rename("api", "API")]);
    expect(await s.finish()).toBeNull();
    expect(s.current.pending).toEqual([rename("api", "API")]);
    expect(s.current.problem).toMatch(/offline/);
  });

  it("on close, sends what is waiting and reports edits it couldn't save", async () => {
    const ok = fakeServer();
    const a = new EditorSession(ok.server.stored, ok.saver);
    a.edit([rename("api", "API")]);
    a.close();
    await vi.advanceTimersByTimeAsync(0);
    expect(ok.server.stored.version).toBe(4);
    expect(ok.server.unsaved).toEqual([]);

    const bad = fakeServer();
    const b = new EditorSession(bad.server.stored, bad.saver);
    bad.server.fail.push(new TypeError("offline"));
    b.edit([rename("api", "API")]);
    b.close();
    await vi.advanceTimersByTimeAsync(SAVE_DELAY_MS * 100);
    expect(bad.server.saves).toBe(1); // no retries in the background once closed
    expect(bad.server.unsaved).toEqual(["offline"]);
  });

  it("reports at once when closed with edits stuck behind a refusal", async () => {
    const { server, saver } = fakeServer();
    const s = new EditorSession(server.stored, saver);
    server.fail.push(new Refused("no"));
    s.edit([rename("api", "API")]);
    await vi.advanceTimersByTimeAsync(SAVE_DELAY_MS);
    s.close();
    expect(server.unsaved).toEqual(["no"]);
  });
});

function applyOk(doc: DiagramDocument, ops: DiagramOp[]): DiagramDocument {
  const r = applyOps(doc, ops);
  if (!r.ok) throw r.error;
  return r.document;
}
