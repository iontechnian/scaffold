import { describe, expect, it } from "vitest";
import type { AssetDTO } from "../src/api";
import { DraftSession, draftFor, dropDraft, hasWork, isDirty, openDraft } from "../src/components/docs/editor/drafts";
import { hasPlaceholder } from "../src/components/docs/editor/markdown-insert";
import type { uploadFile } from "../src/upload-files";
import { UploadTracker } from "../src/upload-tracker";
import { page } from "./doc-fixtures";


/** An upload the test finishes or fails by hand. */
function manualSend() {
  const pending = new Map<string, { resolve: (a: AssetDTO) => void; reject: (e: unknown) => void }>();
  const send: typeof uploadFile = (file, key, onProgress) => {
    onProgress({ key, name: file.name, loaded: 0, total: file.size, state: "uploading" });
    return new Promise<AssetDTO>((resolve, reject) =>
      pending.set(key, {
        resolve: (a) => (onProgress({ key, name: file.name, loaded: file.size, total: file.size, state: "done" }), resolve(a)),
        reject: (e) => (onProgress({ key, name: file.name, loaded: 0, total: file.size, state: "failed", error: "refused" }), reject(e)),
      }),
    );
  };
  return { send, pending };
}

const asset = { id: "ast_1", uri: "asset://ast_1", media_type: "image/png" } as AssetDTO;
const settle = () => new Promise((r) => setTimeout(r, 0));

describe("DraftSession", () => {
  it("finishes an upload into the kept draft after the editor is gone, and blocks nothing after", async () => {
    const { send, pending } = manualSend();
    const s = new DraftSession(page(), new UploadTracker(send));
    // The editor inserts the placeholder at the end, then unmounts: nobody listens any more.
    const { uploads } = s.addFiles([new File(["x"], "shot.png", { type: "image/png" })], 5, 5);
    expect(hasPlaceholder(s.draft.content)).toBe(true);
    expect(s.uploads.busy).toBe(true);
    expect(hasWork(s)).toBe(true);
    [...pending.values()][0]!.resolve(asset);
    await uploads[0];
    await settle();
    expect(s.draft.content).toBe("Hello![shot](asset://ast_1)");
    expect(s.uploads.busy).toBe(false);
  });

  it("removes a failed upload's placeholder and keeps the failure listed", async () => {
    const { send, pending } = manualSend();
    const s = new DraftSession(page(), new UploadTracker(send));
    const { uploads } = s.addFiles([new File(["x"], "a.exe")], 0, 5);
    [...pending.values()][0]!.reject(new Error("refused"));
    await uploads[0]!.catch(() => undefined);
    await settle();
    expect(s.draft.content).toBe("");
    expect(s.uploads.uploads.map((u) => u.state)).toEqual(["failed"]);
  });

  it("keeps one draft per doc until it's dropped", () => {
    const a = openDraft(page({ id: "doc_k" }));
    expect(openDraft(page({ id: "doc_k", version: 2 }))).toBe(a);
    expect(draftFor("doc_k")).toBe(a);
    dropDraft("doc_k");
    expect(draftFor("doc_k")).toBeUndefined();
  });

  it("doesn't count a title change that's only whitespace", () => {
    expect(isDirty({ title: " Intro  ", content: "Hello", base: page() })).toBe(false);
    expect(isDirty({ title: "Intro!", content: "Hello", base: page() })).toBe(true);
  });
});
