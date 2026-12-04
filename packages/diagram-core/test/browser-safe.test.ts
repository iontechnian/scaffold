import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { describe, expect, it } from "vitest";

// The subpaths the web app's bundle loads (decisions.md D54 (2)): everything they import, followed
// file by file, must stay clear of platform-core's root (its database code) and of Docs.
const SRC = join(import.meta.dirname, "../src");
const ENTRIES = ["ops/index.ts", "layout/index.ts", "layout/layout-sizes.ts", "model/diagram-id.ts"];
const ALLOWED_PACKAGES = new Set(["zod", "elkjs/lib/elk.bundled.js", "@scaffold/platform-core/errors", "@scaffold/platform-core/links/split"]);

function reach(entry: string): { files: Set<string>; packages: Set<string> } {
  const files = new Set<string>();
  const packages = new Set<string>();
  const visit = (file: string) => {
    if (files.has(file)) return;
    files.add(file);
    const text = readFileSync(file, "utf8");
    // Type-only imports are erased, so they don't count.
    for (const m of text.matchAll(/^(?:import|export)\s+(?!type\b)(?:[^;]*?\s+from\s+)?"([^"]+)"/gm)) {
      const spec = m[1]!;
      if (spec.startsWith(".")) visit(resolve(dirname(file), spec.replace(/\.js$/, ".ts")));
      else packages.add(spec);
    }
  };
  visit(join(SRC, entry));
  return { files, packages };
}

describe("diagram-core's browser-safe subpaths", () => {
  for (const entry of ENTRIES) {
    it(`${entry} reaches only browser-safe packages`, () => {
      const { packages } = reach(entry);
      expect([...packages].filter((p) => !ALLOWED_PACKAGES.has(p))).toEqual([]);
    });
  }

  it("the ops subpath includes applyOps", () => {
    expect([...reach("ops/index.ts").files].some((f) => f.endsWith("apply-ops.ts"))).toBe(true);
  });
});
