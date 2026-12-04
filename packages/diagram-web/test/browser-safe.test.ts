import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

// diagram-core's root also exports its module, whose imports reach platform-core's database code,
// which a browser bundle can't load. diagram-web takes only types from the root, and code from the
// browser-safe subpaths (`/layout`, `/layout/sizes`, `/model/id`, `/ops`); decisions.md D54, D56.
const SRC = join(import.meta.dirname, "../src");
const files = (dir: string): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? files(join(dir, e.name)) : /\.tsx?$/.test(e.name) ? [join(dir, e.name)] : []));

describe("diagram-web's imports", () => {
  it("take only types from diagram-core's root", () => {
    const runtime = files(SRC).flatMap((f) =>
      [...readFileSync(f, "utf8").matchAll(/^import\s+(?!type\b)[^;]*?from\s+"@scaffold\/diagram-core"/gm)].map(() => f),
    );
    expect(runtime).toEqual([]);
  });

  it("never import platform-core or docs-core", () => {
    const found = files(SRC).filter((f) => /@scaffold\/(platform|docs|tasker)-core/.test(readFileSync(f, "utf8")));
    expect(found).toEqual([]);
  });
});
