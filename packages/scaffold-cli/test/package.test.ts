// The CLI installs on its own (decisions.md D89 (1)): no runtime dependencies, its built code imports
// only Node's modules and its own files, and its readEnv agrees with platform-core's.
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { readEnv as platformReadEnv } from "@scaffold/platform-core";
import { readEnv } from "../src/env.js";
import { findServerBin } from "../src/commands/server-bin.js";

const root = fileURLToPath(new URL("..", import.meta.url));

const files = (dir: string): string[] => readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? files(join(dir, e.name)) : e.name.endsWith(".js") ? [join(dir, e.name)] : []));

describe("the scaffold-cli package", () => {
  it("has no runtime dependencies", () => {
    const pkg = JSON.parse(readFileSync(join(root, "package.json"), "utf8"));
    expect(pkg.dependencies ?? {}).toEqual({});
    expect(pkg.bin).toEqual({ scaffold: "./dist/main.js" });
  });

  it("imports only node: modules and its own files once built", () => {
    const specifiers = files(join(root, "dist")).flatMap((f) => [...readFileSync(f, "utf8").matchAll(/(?:^|\n)\s*import\s[^;]*?from\s+"([^"]+)"|import\("([^"]+)"\)/g)].map((m) => m[1] ?? m[2]!));
    expect(specifiers.length).toBeGreaterThan(0);
    expect(specifiers.filter((s) => !s.startsWith("node:") && !s.startsWith("."))).toEqual([]);
  });

  it("reads variables as platform-core's readEnv does", () => {
    const cases: NodeJS.ProcessEnv[] = [
      {},
      { SCAFFOLD_URL: "a" },
      { TASKER_URL: "b" },
      { SCAFFOLD_DEFAULT_URL: "c" },
      { SCAFFOLD_URL: "", TASKER_URL: "b" },
      { SCAFFOLD_URL: "a", TASKER_URL: "b", SCAFFOLD_DEFAULT_URL: "c" },
      { TASKER_URL: "b", SCAFFOLD_DEFAULT_URL: "c" },
      { SCAFFOLD_URL: "", SCAFFOLD_DEFAULT_URL: "c" },
    ];
    for (const env of cases) expect(readEnv("URL", env)).toBe(platformReadEnv("URL", env));
  });

  it("finds scaffold-server's bin when it is installed beside it, and nothing otherwise", () => {
    expect(findServerBin()).toBe(join(root, "..", "scaffold-server", "dist", "index.js"));
    expect(
      findServerBin(() => {
        throw new Error("Cannot find module");
      }),
    ).toBeNull();
  });
});
