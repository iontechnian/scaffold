import { describe, expect, it } from "vitest";
import type { AssetDTO } from "../src/api";
import { draftAsset, emptyDraft, emptySection, mediaFiles, moveSection, patchSection, removeAsset, removeSection, setCaption, toAddInput, updateAssets, updateSection, type DraftSection, type EvidenceDraft } from "../src/task-evidence/evidence-draft";

const asset = (id: string) => draftAsset({ uri: `asset://${id}`, title: null, filename: `${id}.png`, content_url: `/c/${id}`, media_type: "image/png" } as AssetDTO);

const withSections = (...kinds: DraftSection["kind"][]): EvidenceDraft => ({ ...emptyDraft(), title: "Login form", sections: kinds.map(emptySection) });

describe("toAddInput", () => {
  it("asks for a title, then a section", () => {
    expect(toAddInput(emptyDraft())).toEqual({ problem: "Give the evidence a title: what it proves." });
    expect(toAddInput({ ...emptyDraft(), title: " x " })).toEqual({ problem: "Add at least one section." });
  });

  it("names the first incomplete section", () => {
    let d = withSections("note", "before_after");
    d = updateSection(d, d.sections[0]!.key, (s) => ({ ...s, markdown: "ok" }) as DraftSection);
    d = updateSection(d, d.sections[1]!.key, (s) => ({ ...s, title: "Header" }));
    d = updateAssets(d, d.sections[1]!.key, "before", (l) => [...l, asset("ast_1")]);
    expect(toAddInput(d)).toEqual({ problem: "Section 2 (Header): add at least one image on each side." });
  });

  it("refuses an exit code that isn't a whole number", () => {
    let d = withSections("test_run");
    d = updateSection(d, d.sections[0]!.key, (s) => ({ ...s, command: "npm test", exit_code: "1.5" }) as DraftSection);
    expect(toAddInput(d)).toEqual({ problem: "Section 1: the exit code is a whole number." });
  });

  it("builds add_evidence's input, trimming and leaving out empty optional fields", () => {
    let d = withSections("before_after", "test_run", "link");
    const [ba, run, link] = d.sections.map((s) => s.key) as [string, string, string];
    d = updateAssets(d, ba, "before", () => [{ ...asset("ast_1"), caption: " old " }]);
    d = updateAssets(d, ba, "after", () => [asset("ast_2")]);
    d = updateSection(d, run, (s) => ({ ...s, command: " npm test ", passed: false, exit_code: "1", summary: "", output: "boom\n" }) as DraftSection);
    d = updateSection(d, link, (s) => ({ ...s, url: "task://TASKER-1 ", label: "" }) as DraftSection);
    expect(toAddInput({ ...d, summary: "  " })).toEqual({
      input: {
        title: "Login form",
        summary: undefined,
        sections: [
          { kind: "before_after", title: undefined, before: [{ asset: "asset://ast_1", caption: "old" }], after: [{ asset: "asset://ast_2", caption: undefined }], caption: undefined },
          { kind: "test_run", title: undefined, command: "npm test", passed: false, exit_code: 1, summary: undefined, output: "boom\n" },
          { kind: "link", title: undefined, url: "task://TASKER-1", label: undefined },
        ],
      },
    });
  });
});

describe("editing a draft", () => {
  it("puts a late upload into its own section, even after a move, and drops it when the section is gone", () => {
    let d = withSections("images", "images");
    const [a, b] = d.sections.map((s) => s.key) as [string, string];
    d = moveSection(d, b, -1);
    d = updateAssets(d, a, "images", (l) => [...l, asset("ast_1")]);
    expect(d.sections.map((s) => (s.kind === "images" ? s.images.length : -1))).toEqual([0, 1]);
    const gone = updateAssets(removeSection(d, a), a, "images", (l) => [...l, asset("ast_2")]);
    expect(gone.sections).toHaveLength(1);
  });

  it("ignores a side the section doesn't have, and moves past either end", () => {
    const d = withSections("note");
    expect(updateAssets(d, d.sections[0]!.key, "images", () => [asset("ast_1")])).toEqual(d);
    expect(moveSection(d, d.sections[0]!.key, -1)).toBe(d);
  });

  it("takes only images and videos into an asset list", () => {
    const files = [new File(["x"], "a.png", { type: "image/png" }), new File(["x"], "b.log", { type: "text/plain" }), new File(["x"], "c.webm", { type: "video/webm" })];
    const { accepted, refused } = mediaFiles(files);
    expect(accepted.map((f) => f.name)).toEqual(["a.png", "c.webm"]);
    expect(refused).toEqual(["b.log"]);
  });
});

describe("changes applied to the current draft", () => {
  it("keep an upload that landed after the render they were made in", () => {
    const start = withSections("images");
    const k = start.sections[0]!.key;
    // Queued in this order, as React applies functional updates: an upload finishes, then a keystroke
    // made against the earlier render arrives.
    const queued = [
      (cur: EvidenceDraft) => updateAssets(cur, k, "images", (l) => [...l, asset("ast_1")]),
      (cur: EvidenceDraft) => patchSection(cur, k, { caption: "Mobile" }),
      (cur: EvidenceDraft) => ({ ...cur, title: "Login form, mobile" }),
      (cur: EvidenceDraft) => updateAssets(cur, k, "images", (l) => [...l, asset("ast_2")]),
      (cur: EvidenceDraft) => setCaption(cur, k, "images", 0, "Narrow"),
    ];
    const d = queued.reduce((cur, f) => f(cur), start);
    expect(d.title).toBe("Login form, mobile");
    expect(d.sections[0]).toMatchObject({ caption: "Mobile", images: [{ uri: "asset://ast_1", caption: "Narrow" }, { uri: "asset://ast_2", caption: "" }] });
    expect(removeAsset(d, k, "images", 0).sections[0]).toMatchObject({ images: [{ uri: "asset://ast_2" }] });
  });
});
