import { describe, expect, it } from "vitest";
import type { TaskAttachment } from "../src/api";
import { attachmentIcon, attachmentName, thumbnailUrl } from "../src/task-attachments/attachment-display";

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
