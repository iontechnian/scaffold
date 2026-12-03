import { describe, expect, it } from "vitest";
import { assetMarkdown, insertAt, placeholder, replacePlaceholder } from "../src/components/docs/editor/markdown-insert";

describe("upload placeholders", () => {
  it("inserts a placeholder at the cursor and replaces it with the asset when the upload is done", () => {
    const { text, cursor } = insertAt("before after", 7, 7, placeholder("u1", "shot.png"));
    expect(text).toBe("before ![Uploading shot…](uploading:u1)after");
    expect(cursor).toBe(text.indexOf("after"));
    expect(replacePlaceholder(text, "u1", assetMarkdown("shot.png", "asset://ast_1", "image/png"))).toBe("before ![shot](asset://ast_1)after");
  });

  it("replaces only its own placeholder, and leaves the text alone once it's gone", () => {
    const text = `${placeholder("u1", "a.png")}\n${placeholder("u2", "a.png")}`;
    expect(replacePlaceholder(text, "u2", "")).toBe(`${placeholder("u1", "a.png")}\n`);
    expect(replacePlaceholder("edited away", "u1", "x")).toBe("edited away");
    expect(replacePlaceholder(text, "u", "x")).toBe(text);
  });

  it("links files that aren't images or videos, and escapes brackets in the name", () => {
    expect(assetMarkdown("report.pdf", "asset://ast_2", "application/pdf")).toBe("[report](asset://ast_2)");
    expect(assetMarkdown("clip [final].webm", "asset://ast_3", "video/webm")).toBe("![clip \\[final\\]](asset://ast_3)");
  });
});
