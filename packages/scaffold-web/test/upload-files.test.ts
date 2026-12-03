import { describe, expect, it } from "vitest";
import { namePasted } from "../src/upload-files";

describe("namePasted", () => {
  it("names a pasted screenshot after when it was pasted", () => {
    const f = namePasted(new File(["x"], "image.png", { type: "image/png" }), new Date(2026, 11, 3, 9, 5, 7));
    expect(f.name).toBe("pasted-20261203-090507.png");
    expect(f.type).toBe("image/png");
  });

  it("keeps a real file's name", () => {
    const f = new File(["x"], "shot-before.png", { type: "image/png" });
    expect(namePasted(f)).toBe(f);
  });
});
