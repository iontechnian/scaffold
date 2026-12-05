import { describe, expect, it } from "vitest";
import { afterFailure, attachmentsFailed, attachmentsFor, FailureReports } from "../src/task-attachments/subject-attachment-reads";

describe("attachmentsFor", () => {
  const loaded = { subject: "list://lst_a", attachments: [{ id: "att_1" }, { id: "att_2" }] };

  it("gives the attachments read for the subject", () => {
    expect(attachmentsFor(loaded, "list://lst_a")).toEqual([{ id: "att_1" }, { id: "att_2" }]);
  });
  it("gives none for another subject until that subject's read returns", () => {
    expect(attachmentsFor(loaded, "list://lst_b")).toBeUndefined();
    expect(attachmentsFor({ subject: "list://lst_b", attachments: [{ id: "att_9" }] }, "list://lst_b")).toEqual([{ id: "att_9" }]);
  });
  it("gives none before the first read", () => {
    expect(attachmentsFor(undefined, "list://lst_a")).toBeUndefined();
  });
});

describe("attachmentsFailed and afterFailure", () => {
  it("marks a subject whose only reads failed, so it shows as not loaded rather than empty", () => {
    const held = afterFailure(undefined, "list://lst_a");
    expect(attachmentsFor(held, "list://lst_a")).toBeUndefined();
    expect(attachmentsFailed(held, "list://lst_a")).toBe(true);
    expect(attachmentsFailed(held, "list://lst_b")).toBe(false);
  });
  it("keeps the attachments last read when a later read of the same subject fails", () => {
    const loaded = { subject: "list://lst_a", attachments: [{ id: "att_1" }] };
    expect(afterFailure(loaded, "list://lst_a")).toBe(loaded);
    expect(attachmentsFailed(loaded, "list://lst_a")).toBe(false);
  });
  it("drops another subject's attachments when the new subject's read fails", () => {
    const loaded = { subject: "list://lst_a", attachments: [{ id: "att_1" }] };
    expect(afterFailure(loaded, "list://lst_b")).toEqual({ subject: "list://lst_b" });
  });
  it("is not failed while loading", () => {
    expect(attachmentsFailed(undefined, "list://lst_a")).toBe(false);
  });
});

describe("FailureReports", () => {
  const tickFail = (reports: FailureReports, subject: string) => (reports.started(subject), reports.failed(false));

  it("reports a failing tick read once, not on every tick", () => {
    const reports = new FailureReports();
    expect(tickFail(reports, "list://lst_a")).toBe(true);
    expect(tickFail(reports, "list://lst_a")).toBe(false);
    expect(tickFail(reports, "list://lst_a")).toBe(false);
  });
  it("reports again after a successful read", () => {
    const reports = new FailureReports();
    tickFail(reports, "list://lst_a");
    reports.started("list://lst_a");
    reports.succeeded();
    expect(tickFail(reports, "list://lst_a")).toBe(true);
  });
  it("reports A again after A failed, B succeeded and A failed", () => {
    const reports = new FailureReports();
    expect(tickFail(reports, "list://lst_a")).toBe(true);
    reports.started("list://lst_b");
    reports.succeeded();
    expect(tickFail(reports, "list://lst_a")).toBe(true);
  });
  it("reports a failure after the subject changed, even before the other subject's read returned", () => {
    const reports = new FailureReports();
    expect(tickFail(reports, "list://lst_a")).toBe(true);
    reports.started("list://lst_b");
    expect(tickFail(reports, "list://lst_a")).toBe(true);
  });
  it("always reports a failing read the user started, and keeps tick reads quiet after it", () => {
    const reports = new FailureReports();
    expect(tickFail(reports, "list://lst_a")).toBe(true);
    reports.started("list://lst_a");
    expect(reports.failed(true)).toBe(true);
    reports.started("list://lst_a");
    expect(reports.failed(true)).toBe(true);
    expect(tickFail(reports, "list://lst_a")).toBe(false);
  });
});
