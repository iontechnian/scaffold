import { execFile } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { afterEach, describe, expect, it } from "vitest";
import { aliasNotice, findCliBin } from "../src/cli-alias.js";

const dirs: string[] = [];
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

describe("scaffold-admin, an alias of scaffold", () => {
  it("finds the CLI's bin beside the server, and null when it isn't installed", () => {
    expect(findCliBin()).toMatch(/scaffold-cli[\\/]dist[\\/]main\.js$|@scaffold[\\/]cli[\\/]dist[\\/]main\.js$/);
    expect(findCliBin(() => { throw new Error("not found"); })).toBeNull();
  });

  it("names the alias it was run as and points at scaffold login and help", () => {
    const text = aliasNotice("tasker-admin");
    expect(text).toMatch(/^tasker-admin is now an alias of `scaffold`/);
    expect(text).toContain("scaffold login <url>");
    expect(text).toContain("scaffold settings");
  });

  // Needs the built dist (npm run build).
  it("prints the notice on stderr and runs scaffold with the same arguments", async () => {
    const home = mkdtempSync(join(tmpdir(), "scaffold-alias-"));
    dirs.push(home);
    const env: Record<string, string> = {};
    for (const [k, v] of Object.entries(process.env)) if (v !== undefined && !/^(SCAFFOLD_|TASKER_)/.test(k)) env[k] = v;
    Object.assign(env, { HOME: home, USERPROFILE: home });
    const { stdout, stderr } = await promisify(execFile)(process.execPath, [fileURLToPath(new URL("../dist/admin.js", import.meta.url)), "help"], { env });
    expect(stderr).toMatch(/^scaffold-admin is now an alias of `scaffold`/);
    expect(stdout).toContain("scaffold login");
  });
});
