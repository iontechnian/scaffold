import { describe, expect, it } from "vitest";
import type { AssetDTO, TaskAttachment } from "../src/api";
import { attachmentIcon, attachmentName, attachmentUploads, inOrder, moveId, thumbnailUrl, uploadAttachment } from "../src/task-attachments";
import { UploadTracker } from "../src/upload-tracker";

const att = (over: Partial<TaskAttachment>): TaskAttachment => ({
  id: "att_1",
  uri: "doc://arch/overview",
  kind: "markdown",
  title: "Overview",
  media_type: null,
  content_url: null,
  note: null,
  position: 1024,
  created_by: "ada",
  created_at: "2026-12-03T00:00:00Z",
  ...over,
});

describe("moveId", () => {
  it("moves one id to another place", () => {
    expect(moveId(["a", "b", "c", "d"], 0, 2)).toEqual(["b", "c", "a", "d"]);
    expect(moveId(["a", "b", "c", "d"], 3, 0)).toEqual(["d", "a", "b", "c"]);
  });
  it("leaves the order alone for an index out of range or no move", () => {
    expect(moveId(["a", "b"], 0, 5)).toEqual(["a", "b"]);
    expect(moveId(["a", "b"], 1, 1)).toEqual(["a", "b"]);
  });
});

describe("inOrder", () => {
  const list = [{ id: "a" }, { id: "b" }, { id: "c" }];
  it("keeps the list as it is without an order", () => expect(inOrder(list, null).map((x) => x.id)).toEqual(["a", "b", "c"]));
  it("sorts by the order and puts ones it doesn't name (added meanwhile) last", () => {
    expect(inOrder([...list, { id: "new" }], ["c", "a", "b"]).map((x) => x.id)).toEqual(["c", "a", "b", "new"]);
  });
});

describe("thumbnails and icons", () => {
  it("shows images as thumbnails, through their signed content URL", () => {
    const img = att({ kind: "asset", uri: "asset://ast_1", media_type: "image/png", content_url: "/api/assets/ast_1/content?t=x" });
    expect(thumbnailUrl(img)).toBe("/api/assets/ast_1/content?t=x");
    expect(thumbnailUrl(att({ kind: "file", media_type: "application/pdf", content_url: "/c" }))).toBeNull();
    expect(thumbnailUrl({ ...img, missing: true })).toBeNull();
  });
  it("picks an icon by kind and media type", () => {
    expect(attachmentIcon(att({}))).toBe("doc");
    expect(attachmentIcon(att({ kind: "asset", media_type: "video/mp4" }))).toBe("video");
    expect(attachmentIcon(att({ kind: "file", media_type: "application/pdf" }))).toBe("clip");
    expect(attachmentIcon(att({ missing: true, kind: "doc" }))).toBe("x");
  });
  it("names a missing target by its link", () => expect(attachmentName(att({ title: null, uri: "asset://ast_9", missing: true }))).toBe("ast_9"));
});

describe("uploadAttachment", () => {
  const asset = { id: "ast_7", uri: "asset://ast_7" } as AssetDTO;

  it("uploads, then attaches the asset to the task by its stable link", async () => {
    const tracker = new UploadTracker(async () => asset);
    const calls: unknown[] = [];
    const result = await uploadAttachment("tsk_1", new File(["x"], "a.png"), tracker, async (input) => (calls.push(input), { id: "att_9" }) as never);
    expect(calls).toEqual([{ subject: "task://tsk_1", target: "asset://ast_7" }]);
    expect(result).toEqual({ id: "att_9" });
  });

  it("doesn't attach when the upload fails", async () => {
    const tracker = new UploadTracker(async () => {
      throw new Error("too big");
    });
    let attached = false;
    await expect(uploadAttachment("tsk_1", new File(["x"], "a.png"), tracker, async () => ((attached = true), {}) as never)).rejects.toThrow("too big");
    expect(attached).toBe(false);
  });

  it("keeps one tracker per task, so uploads outlive the drawer", () => {
    expect(attachmentUploads("tsk_a")).toBe(attachmentUploads("tsk_a"));
    expect(attachmentUploads("tsk_a")).not.toBe(attachmentUploads("tsk_b"));
  });
});
