import { describe, expect, it } from "vitest";
import type { AssetDTO } from "../src/api";
import { attachFiles, attachmentUploads, uploadAttachment } from "../src/task-attachments/attachment-uploads";
import { UploadTracker } from "../src/upload-tracker";

const asset = { id: "ast_7", uri: "asset://ast_7" } as AssetDTO;

describe("uploadAttachment", () => {
  it("uploads, then attaches the asset to the task by its stable link", async () => {
    const tracker = new UploadTracker(async () => asset);
    const calls: unknown[] = [];
    const result = await uploadAttachment("task://tsk_1", new File(["x"], "a.png"), tracker, async (input) => (calls.push(input), { id: "att_9" }) as never);
    expect(calls).toEqual([{ subject: "task://tsk_1", target: "asset://ast_7" }]);
    expect(result).toEqual({ id: "att_9" });
    expect(tracker.uploads).toEqual([]);
  });

  it("doesn't attach when the upload fails", async () => {
    const tracker = new UploadTracker(async () => {
      throw new Error("too big");
    });
    let attached = false;
    await expect(uploadAttachment("task://tsk_1", new File(["x"], "a.png"), tracker, async () => ((attached = true), {}) as never)).rejects.toThrow("too big");
    expect(attached).toBe(false);
  });

  it("keeps one tracker per task, so uploads outlive the drawer", () => {
    expect(attachmentUploads("task://tsk_a")).toBe(attachmentUploads("task://tsk_a"));
    expect(attachmentUploads("task://tsk_a")).not.toBe(attachmentUploads("list://lst_b"));
  });
});

describe("attachFiles", () => {
  it("records an attach failure in the task's tracker, for whichever drawer shows it, until dismissed", async () => {
    const tracker = new UploadTracker(async () => asset);
    let attached = 0;
    const refuse = async () => Promise.reject(Object.assign(new Error("TASKER-1 already has 500 attachments."), { hint: "Detach ones it no longer needs." }));
    // Started by a drawer that has closed since: nothing is passed back to it.
    await attachFiles("task://tsk_1", [new File(["x"], "shot.png")], () => attached++, tracker, refuse);
    expect(attached).toBe(0);
    expect(tracker.uploads).toEqual([
      expect.objectContaining({
        name: "shot.png",
        state: "failed",
        error: "Uploaded, but not attached: TASKER-1 already has 500 attachments. Detach ones it no longer needs.",
      }),
    ]);
    tracker.dismiss(tracker.uploads[0]!.key);
    expect(tracker.uploads).toEqual([]);
  });

  it("calls back once per file attached", async () => {
    const tracker = new UploadTracker(async () => asset);
    let attached = 0;
    await attachFiles("task://tsk_1", [new File(["x"], "a.png"), new File(["y"], "b.png")], () => attached++, tracker, async () => ({}) as never);
    expect(attached).toBe(2);
  });
});
