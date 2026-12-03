import { describe, expect, it } from "vitest";
import { ApiError, type AssetDTO, type DocPage } from "../src/api";
import { DraftSession, draftFor, openDraft } from "../src/components/docs/editor/drafts";
import { placeholder } from "../src/components/docs/editor/markdown-insert";
import { draftPatch, saveDraft, type SaveApi } from "../src/components/docs/editor/save-draft";
import { UploadTracker } from "../src/upload-tracker";
import { page } from "./doc-fixtures";

/** A server holding one doc; `updateDoc` waits for `release` when `hold` is set. */
function server(start: DocPage) {
  let doc = start;
  const calls: { patch: Record<string, unknown> }[] = [];
  let release: () => void = () => undefined;
  const state = { hold: false, failReads: false };
  const api: SaveApi = {
    async updateDoc(_id, patch) {
      calls.push({ patch });
      if (state.hold) await new Promise<void>((r) => (release = r));
      if (patch.expected_version !== doc.version) throw new ApiError("changed", "reread", undefined, "CONFLICT");
      const content = (patch.content as string | undefined) ?? doc.content;
      doc = { ...doc, title: (patch.title as string | undefined) ?? doc.title, content, version: doc.version + 1 };
      // A long page comes back without its content.
      const { content: _omit, ...rest } = doc;
      return rest as DocPage;
    },
    async doc() {
      if (state.failReads) throw new ApiError("offline");
      return doc;
    },
  };
  return { api, calls, state, release: () => release(), get doc() { return doc; }, set doc(d: DocPage) { doc = d; } };
}

describe("saveDraft", () => {
  it("moves the base to the saved version without a second read, so the next save isn't a conflict", async () => {
    const srv = server(page({ id: "doc_s1" }));
    srv.state.failReads = true;
    const s = openDraft(page({ id: "doc_s1" }));
    s.update((d) => ({ ...d, content: "Hello world" }));
    const first = await saveDraft(s, srv.api);
    expect(first).toMatchObject({ kind: "saved", closed: true, doc: { version: 2, content: "Hello world" } });
    expect(draftFor("doc_s1")).toBeUndefined();
    // Editing again from what the save returned saves against version 2.
    const again = new DraftSession((first as { doc: DocPage }).doc);
    again.update((d) => ({ ...d, content: "Hello again" }));
    expect(await saveDraft(again, srv.api)).toMatchObject({ kind: "saved", doc: { version: 3 } });
  });

  it("keeps text typed during the save, based on the saved version", async () => {
    const srv = server(page({ id: "doc_s2" }));
    srv.state.hold = true;
    const s = openDraft(page({ id: "doc_s2" }));
    s.update((d) => ({ ...d, content: "one" }));
    const saving = saveDraft(s, srv.api);
    expect(s.snapshot.saving).toBe(true);
    s.update((d) => ({ ...d, content: "one two" }));
    await Promise.resolve();
    srv.release();
    const r = await saving;
    expect(r).toMatchObject({ kind: "saved", closed: false, doc: { version: 2, content: "one" } });
    expect(s.draft).toMatchObject({ content: "one two", base: { version: 2 } });
    expect(s.snapshot.saving).toBe(false);
    expect(draftFor("doc_s2")).toBe(s);
    srv.state.hold = false;
    expect(await saveDraft(s, srv.api)).toMatchObject({ kind: "saved", closed: true, doc: { version: 3, content: "one two" } });
  });

  it("is blocked while uploads run, and never sends a leftover placeholder", async () => {
    const srv = server(page({ id: "doc_s3" }));
    const s = new DraftSession(page({ id: "doc_s3" }), new UploadTracker((file, key, onProgress) => (onProgress({ key, name: file.name, loaded: 0, total: 1, state: "requesting" }), new Promise<AssetDTO>(() => undefined))));
    s.addFiles([new File(["x"], "shot.png")], 5, 5);
    expect(await saveDraft(s, srv.api)).toEqual({ kind: "blocked", reason: "Wait for the uploads to finish." });
    expect(srv.calls).toEqual([]);
    expect(draftPatch({ title: "Intro", content: `Hello ${placeholder("u9", "x.png")}`, base: page() })).toEqual({ expected_version: 1, content: "Hello " });
  });

  it("checks the title and a refused conflict whatever starts the save", async () => {
    const srv = server(page({ id: "doc_s4" }));
    const s = new DraftSession(page({ id: "doc_s4" }));
    s.update((d) => ({ ...d, title: "  " }));
    expect(await saveDraft(s, srv.api)).toMatchObject({ kind: "blocked", reason: "The page needs a title." });
    s.update((d) => ({ ...d, title: " Intro 2 " }));
    expect(await saveDraft(s, srv.api, true)).toMatchObject({ kind: "blocked" });
    expect(srv.calls).toEqual([]);
    expect(draftPatch(s.draft)).toEqual({ expected_version: 1, title: "Intro 2" });
  });

  it("rereads the doc on a conflict and leaves the draft alone", async () => {
    const srv = server(page({ id: "doc_s5" }));
    srv.doc = page({ id: "doc_s5", version: 2, content: "Theirs" });
    const s = new DraftSession(page({ id: "doc_s5" }));
    s.update((d) => ({ ...d, content: "Mine" }));
    expect(await saveDraft(s, srv.api)).toMatchObject({ kind: "conflict", latest: { version: 2, content: "Theirs" } });
    expect(s.draft).toMatchObject({ content: "Mine", base: { version: 1 } });
  });
});
