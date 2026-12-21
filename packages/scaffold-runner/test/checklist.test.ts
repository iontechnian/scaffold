// RUN-25: the build and follow-up agents are told to tick the task's checklist and report what is
// done and left; at hand-off the runner ticks what they reported done and left unticked, and the
// result comment names each item left open with its reason. Real scaffold routes, fake agents.
import { afterEach, describe, expect, it } from "vitest";
import { buildReply, CHECKLIST_FOLLOW_UP, CHECKLIST_NOTE } from "../src/prompts/build-prompt.js";
import { findItem } from "../src/run/checklist.js";
import { harness, type Harness } from "./harness.js";

let h: Harness | null = null;
// Closed once: the unit tests below make no harness, so the last one must not be closed again.
afterEach(async () => {
  await h?.close();
  h = null;
});
const open = async (opts?: { merges?: boolean }) => (h = await harness(opts));

const task = (ref: string) => h!.svc.services.tasks.getTask({ task: ref });
const resultOf = async (ref: string) => (await task(ref)).comments.filter((c) => c.kind === "result").at(-1)!.body;
const ITEMS = ["Add the form", "Validate the email", "Write the docs"];

/** WEB-1 with a three-item checklist; its item ids. */
async function withChecklist(): Promise<string[]> {
  const r = await h!.svc.services.checklists.editChecklist({ task: "WEB-1", add: ITEMS });
  return r.checklist.map((c) => c.id);
}

describe("the task's checklist through a run", () => {
  it("items the agent finished end ticked (the ones it forgot by the runner), and an open item is named with why", async () => {
    const h = await open({ merges: true });
    const [a, b, c] = await withChecklist();
    // The agent ticked the first itself (as edit_checklist would), reports the second done without ticking it, and leaves the third.
    await h!.svc.services.checklists.editChecklist({ task: "WEB-1", check: [a!] });
    h.agents.builds.push({ structured: { status: "done", summary: "Built it.", checklist_done: [a, b], checklist_left: [{ item: "Write the docs", reason: "the docs site isn't in this repo" }] } });
    await h.runner.tick();

    const t = await task("WEB-1");
    expect(t.status_category).toBe("done");
    expect(t.checklist.map((i) => [i.id, i.checked])).toEqual([[a, true], [b, true], [c, false]]);
    const body = await resultOf("WEB-1");
    expect(body).toContain("- Checklist: 2 of 3 done; left open:");
    expect(body).toContain("  - Write the docs: the docs site isn't in this repo");
    // The build prompt says so.
    expect(h.agents.buildRequests[0]!.prompt).toContain(CHECKLIST_NOTE);
  });

  it("a follow-up that finishes the rest leaves the checklist done, and the comment says so", async () => {
    const h = await open({ merges: true });
    const [a, b, c] = await withChecklist();
    h.agents.builds.push({ structured: { status: "done", summary: "Built it.", checklist_done: [a], checklist_left: [{ item: b, reason: "needs the review" }, { item: c, reason: "later" }] } });
    h.agents.reviews.push({ structured: { findings: [{ title: "Missing hint", severity: "high", file: "src/a.ts", line: 3, detail: "Add a hint." }] } });
    h.agents.builds.push({ structured: { status: "done", summary: "Fixed.", checklist_done: ["2", "Write the docs"], checklist_left: [] } });
    await h.runner.tick();

    const t = await task("WEB-1");
    expect(t.checklist.every((i) => i.checked)).toBe(true);
    expect(await resultOf("WEB-1")).toContain("- Checklist: all 3 items done");
    expect(h.agents.buildRequests[1]!.prompt).toContain(CHECKLIST_FOLLOW_UP);
  });

  it("an item a follow-up reports left (here by text, after the build reported it done by id) stays open and is named", async () => {
    const h = await open({ merges: true });
    const [a, b, c] = await withChecklist();
    // The build agent reports every item done; the form is left unticked, as the follow-up's untick
    // leaves it (the runner ticks only at hand-off, so the order doesn't matter here).
    await h!.svc.services.checklists.editChecklist({ task: "WEB-1", check: [b!, c!] });
    h.agents.builds.push({ structured: { status: "done", summary: "Built it.", checklist_done: [a, b, c], checklist_left: [] } });
    h.agents.reviews.push({ structured: { findings: [{ title: "Wrong form", severity: "high", file: "src/a.ts", line: 3, detail: "Revert the form." }] } });
    // The follow-up reverts the form and reports it left, by its text (case aside).
    h.agents.builds.push({ structured: { status: "done", summary: "Reverted the form.", checklist_left: [{ item: "add the form", reason: "reverted after the review" }] } });
    await h.runner.tick();

    const t = await task("WEB-1");
    expect(t.checklist.map((i) => [i.id, i.checked])).toEqual([[a, false], [b, true], [c, true]]);
    const body = await resultOf("WEB-1");
    expect(body).toContain("- Checklist: 2 of 3 done; left open:");
    expect(body).toContain("  - Add the form: reverted after the review");
  });

  it("with the PR left for the person, an item nobody reported is named as open without a reason", async () => {
    const h = await open();
    await withChecklist();
    await h.runner.tick();
    const t = await task("WEB-1");
    expect(t.status_category).toBe("review");
    expect(t.checklist.some((i) => i.checked)).toBe(false);
    const body = await resultOf("WEB-1");
    expect(body).toContain("- Checklist: 0 of 3 done; left open:");
    expect(body).toContain("  - Add the form: the build agent gave no reason");
  });

  it("a task without a checklist gets neither the prompt's line nor the comment's", async () => {
    const h = await open({ merges: true });
    await h.runner.tick();
    expect(h.agents.buildRequests[0]!.prompt).not.toContain(CHECKLIST_NOTE);
    expect(await resultOf("WEB-1")).not.toContain("Checklist");
  });
});

describe("checklist units", () => {
  const items = ITEMS.map((text, i) => ({ id: `chk_${i + 1}`, index: i + 1, text, checked: false }));
  it("findItem takes an id, the text (case aside) or an index", () => {
    expect(findItem(items, "chk_2")?.text).toBe("Validate the email");
    expect(findItem(items, "write the docs")?.id).toBe("chk_3");
    expect(findItem(items, "1")?.id).toBe("chk_1");
    expect(findItem(items, "nothing")).toBeUndefined();
  });
  it("buildReply keeps the checklist report, and leaves it out when the agent gave none", () => {
    expect(buildReply({ status: "done", summary: "x", checklist_done: ["chk_1", 3], checklist_left: [{ item: "chk_2", reason: "later" }] })).toMatchObject({ checklistDone: ["chk_1"], checklistLeft: [{ item: "chk_2", reason: "later" }] });
    expect(buildReply({ status: "done", summary: "x" })).not.toHaveProperty("checklistDone");
  });
});
