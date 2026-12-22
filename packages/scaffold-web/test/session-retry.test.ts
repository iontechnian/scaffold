import { describe, expect, it } from "vitest";
import { sessionRetryDelay } from "../src/session-retry";

describe("sessionRetryDelay", () => {
  it("waits 2 s after the first failure, doubling up to 30 s", () => {
    expect([1, 2, 3, 4, 5, 6, 20].map(sessionRetryDelay)).toEqual([2_000, 4_000, 8_000, 16_000, 30_000, 30_000, 30_000]);
  });
});
