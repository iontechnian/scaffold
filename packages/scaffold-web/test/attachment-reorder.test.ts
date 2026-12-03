import { describe, expect, it } from "vitest";
import { AttachmentReorder } from "../src/task-attachments/attachment-reorder";

/** A promise settled from outside, for a request the test answers when it wants. */
function deferred<T = unknown>() {
  let resolve!: (v: T) => void;
  let reject!: (e: unknown) => void;
  const promise = new Promise<T>((res, rej) => ((resolve = res), (reject = rej)));
  return { promise, resolve, reject };
}
const tick = () => new Promise((r) => setTimeout(r, 0));
const ids = (r: AttachmentReorder, list: string[]) => r.shown(list.map((id) => ({ id }))).map((a) => a.id);
const apiError = (code: string, message = "refused") => Object.assign(new Error(message), { code });

describe("AttachmentReorder", () => {
  it("shows a move at once, and keeps it through rereads until its own request settles", async () => {
    const req = deferred();
    const r = new AttachmentReorder(() => req.promise, async () => []);
    const saved = r.move(["a", "b", "c"], "a", "c");
    expect(ids(r, ["a", "b", "c"])).toEqual(["b", "c", "a"]);
    r.reread(); // a live tick with the old order
    expect(ids(r, ["a", "b", "c"])).toEqual(["b", "c", "a"]);
    req.resolve(undefined);
    expect(await saved).toBe("saved");
    expect(ids(r, ["a", "b", "c"])).toEqual(["b", "c", "a"]); // until the reread the save triggers
    r.reread();
    expect(r.ids).toBeNull();
  });

  it("puts the server's order back and reports a failure of the latest move", async () => {
    const r = new AttachmentReorder(async () => Promise.reject(apiError("FORBIDDEN", "no")), async () => []);
    await expect(r.move(["a", "b"], "b", "a")).rejects.toThrow("no");
    expect(r.ids).toBeNull();
  });

  it("ignores a failure of a move a newer one replaced, and sends one request at a time", async () => {
    const first = deferred();
    const second = deferred();
    const sent: string[][] = [];
    const answers = [first, second];
    const r = new AttachmentReorder((order) => (sent.push(order), answers[sent.length - 1]!.promise), async () => []);
    const a = r.move(["a", "b", "c"], "a", "b"); // b a c
    await tick();
    const b = r.move(["b", "a", "c"], "c", "b"); // c b a
    await tick();
    expect(sent).toEqual([["b", "a", "c"]]); // the second waits for the first
    first.reject(apiError("INTERNAL", "boom"));
    expect(await a).toBe("superseded");
    expect(ids(r, ["a", "b", "c"])).toEqual(["c", "b", "a"]); // the stale failure didn't undo the newer move
    await tick();
    expect(sent).toEqual([["b", "a", "c"], ["c", "b", "a"]]);
    second.resolve(undefined);
    expect(await b).toBe("saved");
    expect(ids(r, ["a", "b", "c"])).toEqual(["c", "b", "a"]);
  });

  it("doesn't send a move replaced while it waited for the one before", async () => {
    const first = deferred();
    const sent: string[][] = [];
    const r = new AttachmentReorder((order) => (sent.push(order), sent.length === 1 ? first.promise : Promise.resolve()), async () => []);
    const a = r.move(["a", "b", "c"], "a", "b");
    await tick(); // a is being sent
    const b = r.move(["b", "a", "c"], "a", "c"); // waits behind a, then is replaced by c
    const c = r.move(["b", "c", "a"], "c", "b");
    first.resolve(undefined);
    expect(await Promise.all([a, b, c])).toEqual(["superseded", "superseded", "saved"]);
    expect(sent).toEqual([["b", "a", "c"], ["c", "b", "a"]]);
  });

  it("retries the same move on a fresh read when an agent attached or detached meanwhile", async () => {
    const sent: string[][] = [];
    const r = new AttachmentReorder(
      async (order) => {
        sent.push(order);
        if (sent.length === 1) throw apiError("VALIDATION", "`order` must list each of TASKER-1's 4 attachments once.");
      },
      async () => ["a", "x", "b", "c"], // an agent attached x; the drawer hadn't seen it yet
    );
    expect(await r.move(["a", "b", "c"], "c", "a")).toBe("saved");
    expect(sent).toEqual([
      ["c", "a", "b"],
      ["c", "a", "x", "b"],
    ]);
    expect(ids(r, ["a", "x", "b", "c"])).toEqual(["c", "a", "x", "b"]);
  });

  it("drops the move without an error when the attachment moved was detached meanwhile", async () => {
    const sent: string[][] = [];
    const r = new AttachmentReorder(
      async (order) => {
        sent.push(order);
        throw apiError("VALIDATION");
      },
      async () => ["a", "b"],
    );
    expect(await r.move(["a", "b", "c"], "c", "a")).toBe("saved");
    expect(sent).toHaveLength(1);
    expect(ids(r, ["a", "b"])).toEqual(["a", "b"]);
  });

  it("reports a failed retry and puts the server's order back", async () => {
    const r = new AttachmentReorder(async () => Promise.reject(apiError("VALIDATION", "still wrong")), async () => ["a", "b", "x"]);
    await expect(r.move(["a", "b"], "b", "a")).rejects.toThrow("still wrong");
    expect(r.ids).toBeNull();
  });
});
