// `scaffold playbook ...` over /api/playbooks and `scaffold settings ...` over /api/process (PLAT-20).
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
  await h.svc.services.spaces.createSpace({ name: "Website", key: "WEB" });
});
afterEach(async () => {
  await h.close();
});

describe("scaffold playbook", () => {
  it("sets a space's override from a file and an instance one from stdin, shows, lists and resets them", async () => {
    const file = join(h.dir, "review.md");
    writeFileSync(file, "Review WEB carefully.");
    expect((await h.run(["playbook", "set", "review", "--space", "WEB", "--file", file], { env: root })).out).toBe(
      "Updated the review playbook for WEB (21 chars). Agents get it on their next prompt.",
    );
    expect((await h.run(["playbook", "set", "review"], { env: root, stdin: "Review everything." })).out).toContain("for the whole instance");

    expect((await h.run(["playbook", "show", "review", "--space", "WEB"], { env: root })).out).toMatch(/^# .+ \(review\), the override for WEB, last edited by root at .+\n\nReview WEB carefully\.$/);
    expect((await h.run(["playbook", "show", "review"], { env: member })).out).toContain("the instance override");
    expect((await h.run(["playbook", "show", "plan"], { env: member })).out).toContain("the built-in default");

    const list = await h.run(["playbook", "list"], { env: member });
    expect(list.out).toContain("Overrides:");
    expect(list.out).toMatch(/\nreview\s+WEB\s+root\s+.+Review WEB carefully\./);
    expect(list.out).toMatch(/\nreview\s+instance\s+root/);

    expect((await h.run(["playbook", "reset", "review", "--space", "WEB"], { env: root })).out).toBe("Reset. review for WEB now uses the instance override.");
    expect((await h.svc.services.playbooks.getPlaybook("review", "WEB")).source).toBe("instance");
  });

  it("refuses a member's change with a hint naming the scaffold command", async () => {
    const res = await h.run(["playbook", "set", "review"], { env: member, stdin: "Mine." });
    expect(res.code).toBe(1);
    expect(res.err).toMatch(/^FORBIDDEN: Changing a playbook needs an admin; mia is a member\.\n {2}.*`scaffold playbook set <name>/);
    expect((await h.run(["playbook", "reset", "review"], { env: member })).err).toContain("`scaffold playbook reset <name>");
  });
});

describe("scaffold settings", () => {
  it("shows and sets process settings instance-wide and for a space", async () => {
    const shown = await h.run(["settings", "show"], { env: member });
    expect(shown.out).toMatch(/\nevidence_required_for_review\s+off\s+default/);

    expect((await h.run(["settings", "set", "evidence_required_for_review", "on"], { env: root })).out).toBe("evidence_required_for_review is now on for the whole instance (from the instance).");
    expect((await h.run(["settings", "set", "evidence_required_for_review", "OFF", "--space", "WEB"], { env: root })).out).toBe("evidence_required_for_review is now off for WEB (from the space).");
    expect((await h.run(["settings", "show", "--space", "WEB"], { env: member })).out).toMatch(/\nevidence_required_for_review\s+off\s+space\s+root/);
    expect((await h.run(["settings", "set", "evidence_required_for_review", "inherit", "--space", "WEB"], { env: root })).out).toBe(
      "evidence_required_for_review is now on for WEB (from the instance).",
    );
    const json = JSON.parse((await h.run(["settings", "show", "--json"], { env: member })).out);
    expect(json).toMatchObject({ space: null, settings: expect.arrayContaining([expect.objectContaining({ name: "evidence_required_for_review", value: true })]) });
  });

  it("refuses an unknown value before calling the server, and a member's change with the command in the hint", async () => {
    expect((await h.run(["settings", "set", "evidence_required_for_review", "constructor"], { env: root })).err).toBe('VALIDATION: Unknown value "constructor".\n  Use on, off or inherit.');
    const res = await h.run(["settings", "set", "evidence_required_for_review", "on"], { env: member });
    expect(res.err).toMatch(/^FORBIDDEN: Changing a process setting needs an admin; mia is a member\.\n {2}.*`scaffold settings set <name> on\|off\|inherit/);
    expect((await h.run(["settings", "set", "nope", "on"], { env: root })).err).toMatch(/^VALIDATION: /);
  });
});
