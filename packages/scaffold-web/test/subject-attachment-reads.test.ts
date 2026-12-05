import { describe, expect, it } from "vitest";
import { attachmentsFor, FailureReports } from "../src/task-attachments/subject-attachment-reads";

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

describe("FailureReports", () => {
  it("reports a failing read once, not on every tick", () => {
    const reports = new FailureReports();
    expect(reports.failed("list://lst_a")).toBe(true);
    expect(reports.failed("list://lst_a")).toBe(false);
    expect(reports.failed("list://lst_a")).toBe(false);
  });
  it("reports again after a successful read", () => {
    const reports = new FailureReports();
    reports.failed("list://lst_a");
    reports.succeeded("list://lst_a");
    expect(reports.failed("list://lst_a")).toBe(true);
  });
  it("reports another subject's failure, and ignores a success of a subject it hasn't reported", () => {
    const reports = new FailureReports();
    reports.failed("list://lst_a");
    expect(reports.failed("list://lst_b")).toBe(true);
    reports.succeeded("list://lst_a");
    expect(reports.failed("list://lst_b")).toBe(false);
  });
});
