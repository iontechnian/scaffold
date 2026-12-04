// DIAG-8 review: the embed cache keeps a fresh read, drops stale and failed ones, and forgets a doc the app saved.
import { afterEach, describe, expect, it, vi } from "vitest";
import type { DocPage } from "../src/api/types";
import { cachedEmbedDoc, forgetEmbedDoc } from "../src/doc-embed-cache";

const page = (id: string) => ({ id, kind: "diagram", version: 1 }) as unknown as DocPage;

afterEach(() => vi.useRealTimers());

describe("cachedEmbedDoc", () => {
  it("reads a link once while fresh, and again once stale", async () => {
    vi.useFakeTimers();
    const load = vi.fn(async () => page("doc_a"));
    await cachedEmbedDoc("doc://t/a", load);
    await cachedEmbedDoc("doc://t/a", load);
    expect(load).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(15_000);
    await cachedEmbedDoc("doc://t/a", load);
    expect(load).toHaveBeenCalledTimes(2);
  });

  it("doesn't keep a missing doc or a failed read", async () => {
    const missing = vi.fn(async () => null);
    await cachedEmbedDoc("doc://t/missing", missing);
    await cachedEmbedDoc("doc://t/missing", missing);
    expect(missing).toHaveBeenCalledTimes(2);
    const failing = vi.fn(async (): Promise<DocPage | null> => {
      throw new Error("401");
    });
    await expect(cachedEmbedDoc("doc://t/fail", failing)).rejects.toThrow("401");
    await expect(cachedEmbedDoc("doc://t/fail", failing)).rejects.toThrow("401");
    expect(failing).toHaveBeenCalledTimes(2);
  });

  it("forgets every link to a saved doc, and only those", async () => {
    const loadB = vi.fn(async () => page("doc_b"));
    const loadC = vi.fn(async () => page("doc_c"));
    await cachedEmbedDoc("doc://t/b", loadB);
    await cachedEmbedDoc("doc://t/b#node=x", loadB);
    await cachedEmbedDoc("doc://t/c", loadC);
    forgetEmbedDoc("doc_b");
    await cachedEmbedDoc("doc://t/b", loadB);
    await cachedEmbedDoc("doc://t/b#node=x", loadB);
    await cachedEmbedDoc("doc://t/c", loadC);
    expect(loadB).toHaveBeenCalledTimes(4);
    expect(loadC).toHaveBeenCalledTimes(1);
  });
});
