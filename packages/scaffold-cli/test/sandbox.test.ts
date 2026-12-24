// `scaffold sandbox list | show | apply` over /api/sandboxes (PLAT-20, RUN-9, D90).
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { BASE, harness, type Harness } from "./harness.js";

let h: Harness;
let root: NodeJS.ProcessEnv;
let member: NodeJS.ProcessEnv;
beforeEach(async () => {
  h = await harness();
  root = { SCAFFOLD_URL: BASE, SCAFFOLD_TOKEN: h.rootToken };
  member = { SCAFFOLD_URL: BASE, SCAFFOLD_TOKEN: h.memberToken };
});
afterEach(async () => {
  await h.close();
});

const definition = (fields: Record<string, unknown>) => {
  const file = join(h.dir, "definition.json");
  writeFileSync(file, JSON.stringify({ name: "web", repos: ["acme/web"], ...fields }));
  return file;
};

describe("scaffold sandbox", () => {
  it("applies a definition file, reports changes and no change, then shows and lists it", async () => {
    expect((await h.run(["sandbox", "apply", "--file", definition({})], { env: root })).out).toBe("Created sandbox definition web version 1: clones acme/web.");
    expect((await h.run(["sandbox", "apply", "--file", definition({ allowlist: ["registry.npmjs.org"] })], { env: root })).out).toBe("web v1 -> v2: allowlist +registry.npmjs.org");
    expect((await h.run(["sandbox", "apply"], { env: root, stdin: JSON.stringify({ name: "web", repos: ["acme/web"], allowlist: ["registry.npmjs.org"] }) })).out).toBe("web v2: unchanged");

    expect(JSON.parse((await h.run(["sandbox", "show", "web"], { env: member })).out)).toMatchObject({ name: "web", version: 2, allowlist: ["registry.npmjs.org"] });
    expect((await h.run(["sandbox", "list"], { env: member })).out).toMatch(/\nweb\s+2\s+acme\/web\s+\S+ \S+\s+root$/);
  });

  it("refuses files that aren't a named JSON object, unknown fields, and a member", async () => {
    expect((await h.run(["sandbox", "apply"], { env: root, stdin: "{" })).err).toMatch(/^VALIDATION: The definition file is not JSON/);
    expect((await h.run(["sandbox", "apply"], { env: root, stdin: "{}" })).err).toMatch(/^VALIDATION: The definition file has no name\./);
    expect((await h.run(["sandbox", "apply", "--file", definition({ allowlistt: [] })], { env: root })).err).toMatch(/^VALIDATION: .*allowlistt/s);
    expect((await h.run(["sandbox", "apply", "--file", definition({})], { env: member })).err).toMatch(/^FORBIDDEN: .*\n {2}.*`scaffold sandbox apply --file <definition>\.json`/);
    expect((await h.run(["sandbox", "list"], { env: member })).out).toBe("No sandbox definitions yet (scaffold sandbox apply --file <definition>.json).");
  });
});
