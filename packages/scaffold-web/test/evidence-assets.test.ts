import { describe, expect, it } from "vitest";
import type { EvidenceAssetDTO, EvidenceDTO } from "../src/api";
import { assetState, canCompare, lightboxKey, recordImages } from "../src/task-evidence/evidence-assets";
import { outputLines, testTally } from "../src/task-evidence/test-output";

const img = (id: string, more: Partial<EvidenceAssetDTO> = {}): EvidenceAssetDTO => ({
  asset: `asset://${id}`,
  caption: null,
  status: "ready",
  media_type: "image/png",
  filename: `${id}.png`,
  title: null,
  width: 800,
  height: 600,
  content_url: `/api/assets/${id}/content?t=1.x`,
  ...more,
});

describe("assetState", () => {
  it("shows ready images and videos, and a placeholder for the rest", () => {
    expect(assetState(img("ast_1"))).toBe("image");
    expect(assetState(img("ast_2", { media_type: "video/mp4" }))).toBe("video");
    expect(assetState(img("ast_3", { media_type: "application/pdf" }))).toBe("file");
    expect(assetState(img("ast_4", { status: "pending" }))).toBe("pending");
    expect(assetState(img("ast_5", { status: "failed" }))).toBe("failed");
    expect(assetState(img("ast_6", { missing: true, status: null }))).toBe("missing");
    // Docs not loaded: only the stored link is known.
    expect(assetState(img("ast_7", { status: null, content_url: null, media_type: null }))).toBe("unknown");
  });
});

describe("canCompare", () => {
  it("offers the slider only for one ready image a side, of the same size", () => {
    expect(canCompare([img("ast_1")], [img("ast_2")])).toBe(true);
    expect(canCompare([img("ast_1")], [img("ast_2", { width: 801 })])).toBe(false);
    expect(canCompare([img("ast_1")], [img("ast_2"), img("ast_3")])).toBe(false);
    expect(canCompare([img("ast_1", { status: "pending" })], [img("ast_2")])).toBe(false);
    expect(canCompare([img("ast_1", { media_type: "video/mp4" })], [img("ast_2", { media_type: "video/mp4" })])).toBe(false);
    expect(canCompare([img("ast_1", { width: null, height: null })], [img("ast_2", { width: null, height: null })])).toBe(false);
  });
});

describe("recordImages", () => {
  const before = img("ast_b");
  const after = img("ast_a");
  const grid = [img("ast_g1"), img("ast_v", { media_type: "video/webm" }), img("ast_p", { status: "pending" }), img("ast_g2")];
  const record = {
    sections: [
      { id: "evs_1", title: "Login", kind: "before_after", before: [before], after: [after], caption: null },
      { id: "evs_2", title: null, kind: "test_run", command: "npm test", passed: true, exit_code: 0, summary: null, output: null, output_truncated: false, output_asset: null },
      { id: "evs_3", title: "Mobile", kind: "images", images: grid, caption: null },
    ],
  } as Pick<EvidenceDTO, "sections">;

  it("lists every ready image in reading order, labelled, without videos or pending uploads", () => {
    const items = recordImages(record);
    expect(items.map((i) => [i.asset.asset, i.label])).toEqual([
      ["asset://ast_b", "Login · Before"],
      ["asset://ast_a", "Login · After"],
      ["asset://ast_g1", "Mobile"],
      ["asset://ast_g2", "Mobile"],
    ]);
    expect(lightboxKey(items, grid[3]!)).toBe("evs_3/images/asset://ast_g2");
    expect(lightboxKey(items, grid[1]!)).toBeNull();
  });

  it("keeps an image's key when an upload before it finishes", () => {
    const key = lightboxKey(recordImages(record), grid[3]!);
    const reread = { sections: record.sections.map((s) => (s.kind === "images" ? { ...s, images: s.images.map((a) => ({ ...a, status: "ready" })) } : s)) } as Pick<EvidenceDTO, "sections">;
    const items = recordImages(reread);
    expect(items.map((i) => i.asset.asset)).toContain("asset://ast_p");
    expect(items.find((i) => i.key === key)?.asset.asset).toBe("asset://ast_g2");
  });

  it("counts test runs by outcome", () => {
    expect(testTally(record)).toEqual({ passed: 1, failed: 0 });
  });
});

describe("outputLines", () => {
  it("doesn't count a trailing newline as a line", () => {
    expect(outputLines("")).toBe(0);
    expect(outputLines("a")).toBe(1);
    expect(outputLines("a\nb\n")).toBe(2);
  });
});
