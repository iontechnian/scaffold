import { describe, expect, it, vi } from "vitest";
import { describeLinks } from "../src/inspector/describe-links";

const info = (title: string) => ({ title, exists: true, kind: "task" });

describe("describeLinks", () => {
  it("asks for every link at once", async () => {
    const describe = vi.fn(async (uris: readonly string[]) => Object.fromEntries(uris.map((u) => [u, info(u.toUpperCase())])));
    const out = await describeLinks({ describe, href: () => null, follow: () => false }, ["task://a", "task://b"]);
    expect(describe).toHaveBeenCalledTimes(1);
    expect(out["task://b"]?.title).toBe("TASK://B");
  });

  it("falls back to one link at a time when the batch fails, so one bad link doesn't hide the others' titles", async () => {
    const describe = vi.fn(async (uris: readonly string[]) => {
      if (uris.includes("bad://x")) throw new Error("Unknown link scheme");
      return Object.fromEntries(uris.map((u) => [u, info("ok")]));
    });
    const out = await describeLinks({ describe, href: () => null, follow: () => false }, ["task://a", "bad://x"]);
    expect(out).toEqual({ "task://a": info("ok") });
    expect(await describeLinks({ describe, href: () => null, follow: () => false }, [])).toEqual({});
  });
});
