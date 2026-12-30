import { describe, expect, it } from "vitest";
import { blockInsertion } from "../src/components/docs/editor/block-insert";

const insert = (text: string, at: number, block = "![D](doc://arch/doc_1)") => {
  const r = blockInsertion(text, at, block);
  return { text: text.slice(0, r.from) + r.insert + text.slice(r.to), cursor: r.cursor };
};

describe("blockInsertion", () => {
  it("is the whole text in an empty page", () => {
    expect(insert("", 0, "B")).toEqual({ text: "B", cursor: 1 });
  });

  it("goes after the cursor's line, as its own paragraph", () => {
    expect(insert("one two\nthree", 3, "B").text).toBe("one two\n\nB\n\nthree");
    expect(insert("last line", 9, "B").text).toBe("last line\n\nB");
  });

  it("takes a blank line's place, adding only the blank lines missing around it", () => {
    expect(insert("a\n\nb", 2, "B").text).toBe("a\n\nB\n\nb");
    expect(insert("a\n\n\n\nb", 3, "B").text).toBe("a\n\nB\n\nb");
    expect(insert("\nb", 0, "B").text).toBe("B\n\nb");
    expect(insert("a\n", 2, "B").text).toBe("a\n\nB");
  });

  it("puts the cursor just after the block", () => {
    const r = insert("intro\nmore", 2, "B");
    expect(r.text.slice(0, r.cursor)).toBe("intro\n\nB");
  });
});
