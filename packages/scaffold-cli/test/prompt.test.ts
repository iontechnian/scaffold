// `scaffold prompt list | show | set | delete` over /api/prompts (PLAT-20, TASKER-21).
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { parsePromptArg } from "../src/commands/prompt.js";
import { BASE, harness, type Harness } from "./harness.js";

let h: Harness;
let root: NodeJS.ProcessEnv;
beforeEach(async () => {
  h = await harness();
  root = { SCAFFOLD_URL: BASE, SCAFFOLD_TOKEN: h.rootToken };
});
afterEach(async () => {
  await h.close();
});

describe("scaffold prompt", () => {
  it("creates a prompt from stdin, shows and lists it, and keeps what an update leaves out", async () => {
    const created = await h.run(["prompt", "set", "triage_bug", "--title", "Triage", "--description", "Sort a bug", "--arg", "task:Task ref:required"], { env: root, stdin: "Triage {{task}}." });
    expect(created).toMatchObject({ code: 0, out: "Created the prompt triage_bug(task), 16 chars. MCP clients list it on their next request." });

    const shown = await h.run(["prompt", "show", "triage_bug"], { env: root });
    expect(shown.out).toContain("# triage_bug: Triage, last edited by root");
    expect(shown.out).toContain("  task (required): Task ref");
    expect(shown.out).toContain("Triage {{task}}.");

    // --arg task keeps its description and flag; --title and --description left out keep theirs.
    const updated = await h.run(["prompt", "set", "triage_bug", "--arg", "task", "--arg", "area:optional"], { env: root, stdin: "Triage {{task}} in {{area}}." });
    expect(updated.out).toMatch(/^Updated the prompt triage_bug\(task, area\)/);
    expect(await h.svc.services.customPrompts.getPrompt("triage_bug")).toMatchObject({
      title: "Triage",
      description: "Sort a bug",
      arguments: [
        { name: "task", description: "Task ref", required: true },
        { name: "area", description: null, required: false },
      ],
    });

    const list = await h.run(["prompt", "list"], { env: root });
    expect(list.out.split("\n")[1]).toMatch(/^triage_bug\(task, area\?\)\s+Triage\s+root/);
    expect(JSON.parse((await h.run(["prompt", "list", "--json"], { env: root })).out)).toMatchObject([{ name: "triage_bug" }]);

    expect((await h.run(["prompt", "delete", "triage_bug"], { env: root })).out).toBe("Deleted the prompt triage_bug. Its last text is in the activity log.");
    expect(await h.svc.services.customPrompts.listPrompts()).toEqual([]);
  });

  it("refuses a member with the server's hint, which names the scaffold command", async () => {
    const res = await h.run(["prompt", "set", "triage_bug"], { env: { SCAFFOLD_URL: BASE, SCAFFOLD_TOKEN: h.memberToken }, stdin: "Hi" });
    expect(res.code).toBe(1);
    expect(res.err).toMatch(/^FORBIDDEN: Changing a custom prompt needs an admin; mia is a member\.\n {2}Ask an admin to do it, e.g. with `scaffold prompt set <name>/);
    expect(await h.svc.services.customPrompts.listPrompts()).toEqual([]);
  });

  it("passes the server's validation errors on, and says when a prompt doesn't exist", async () => {
    const res = await h.run(["prompt", "set", "triage_bug"], { env: root, stdin: "Triage {{task}}." });
    expect(res.code).toBe(1);
    expect(res.err).toMatch(/^VALIDATION: /);
    expect((await h.run(["prompt", "show", "nope"], { env: root })).err).toMatch(/^NOT_FOUND: /);
  });

  it("reads --arg as scaffold-admin did", () => {
    expect(parsePromptArg("task:Task ref:required")).toEqual({ name: "task", description: "Task ref", required: true });
    expect(parsePromptArg("url:See http://x:optional")).toEqual({ name: "url", description: "See http://x", required: false });
    expect(parsePromptArg("note:Required")).toEqual({ name: "note", description: "Required" });
    expect(() => parsePromptArg(":x")).toThrow(/has no name/);
  });
});
