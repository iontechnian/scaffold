import { describe, expect, it } from "vitest";
import type { DiagramEnv } from "../src/env";
import { openTarget } from "../src/inspector/LinkList";

const env = { links: { href: (uri: string) => (uri.startsWith("github-pr://ghp_") ? null : `#${uri}`) } } as unknown as DiagramEnv;

describe("openTarget (GH-12)", () => {
  it("opens a link as stored when the app can", () => {
    expect(openTarget("task://tsk_1", { title: null, exists: true, kind: "task", readable: "task://WEB-1" }, env)).toBe("task://tsk_1");
  });

  it("opens a stable link the app can't open by its readable form", () => {
    expect(openTarget("github-pr://ghp_1", { title: "#42 Fix", exists: true, kind: "pull_request", readable: "github-pr://acme/web/42" }, env)).toBe("github-pr://acme/web/42");
  });

  it("keeps the stored link when there is no readable form yet", () => {
    expect(openTarget("github-pr://ghp_1", undefined, env)).toBe("github-pr://ghp_1");
    expect(openTarget("github-pr://ghp_1", { title: null, exists: false, kind: null, readable: null }, env)).toBe("github-pr://ghp_1");
  });
});
