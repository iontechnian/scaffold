// RUN-3: the runner module's MCP part exists, named like its core module, with no tools or
// instructions section until runs exist (RUN-4).
import { describe, expect, it } from "vitest";
import { runnerMcp } from "../src/index.js";

describe("runnerMcp", () => {
  it("is named runner and serves nothing yet", () => {
    expect(runnerMcp).toMatchObject({ name: "runner", instructions: "", tools: [] });
  });
});
