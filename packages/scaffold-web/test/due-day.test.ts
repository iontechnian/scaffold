// SCAFF-3, SCAFF-11: a date-only due date (a milestone's or a task's) is a calendar day in any timezone; a timed one is read in local time.
process.env.TZ = "America/New_York";

import { describe, expect, it } from "vitest";
import { dueDay, taskDueDay } from "../src/due-day";

const DUE = "2026-12-20T00:00:00.000Z";

describe("dueDay west of UTC", () => {
  it("runs in a negative-offset timezone", () => {
    expect(new Date(2026, 11, 20).getTimezoneOffset()).toBeGreaterThan(0);
  });

  it("shows the stored day, not the day before", () => {
    const now = new Date(2026, 11, 1, 12);
    const due = dueDay(DUE, now);
    expect(due.label).toBe(new Date(2026, 11, 20).toLocaleDateString(undefined, { month: "short", day: "numeric" }));
    expect(due.label).toMatch(/20/);
    expect(due.title).toBe(new Date(2026, 11, 20).toLocaleDateString());
    expect(due.overdue).toBe(false);
  });

  it("is due tomorrow on the evening of the 19th, though it's already the 20th in UTC", () => {
    const now = new Date(2026, 11, 19, 23, 30);
    expect(now.toISOString().slice(0, 10)).toBe("2026-12-20");
    expect(dueDay(DUE, now)).toMatchObject({ label: "Tomorrow", overdue: false });
  });

  it("is due today all of the 20th, and overdue from the 21st", () => {
    expect(dueDay(DUE, new Date(2026, 11, 20, 0, 5))).toMatchObject({ label: "Today", overdue: false });
    expect(dueDay(DUE, new Date(2026, 11, 20, 23, 55))).toMatchObject({ label: "Today", overdue: false });
    expect(dueDay(DUE, new Date(2026, 11, 21, 0, 5))).toMatchObject({ label: "Yesterday", overdue: true });
  });

  it("is not overdue on the day itself, a regression the old instant reading had in New York", () => {
    // Read as an instant, midnight UTC on the 20th is 19:00 on the 19th here, so the 20th looked a day late.
    expect(new Date(DUE).getDate()).toBe(19);
    expect(dueDay(DUE, new Date(2026, 11, 20, 9)).overdue).toBe(false);
  });

  it("reads a due date with a time as an instant in local time, not by its UTC date", () => {
    // 01:00 UTC on the 21st is 20:00 on the 20th in New York: due that day here.
    const timed = "2026-12-21T01:00:00.000Z";
    expect(dueDay(timed, new Date(2026, 11, 20, 9))).toMatchObject({ label: "Today", overdue: false });
    expect(dueDay(timed, new Date(2026, 11, 19, 9))).toMatchObject({ label: "Tomorrow", overdue: false });
    expect(dueDay(timed, new Date(2026, 11, 21, 9))).toMatchObject({ label: "Yesterday", overdue: true });
    expect(dueDay(timed, new Date(2026, 11, 1)).title).toBe(new Date(2026, 11, 20).toLocaleDateString());
  });

  it("treats only exact midnight UTC as a calendar day", () => {
    // One second past midnight UTC on the 20th is still the evening of the 19th here.
    expect(dueDay("2026-12-20T00:00:01.000Z", new Date(2026, 11, 19, 9)).label).toBe("Today");
  });

  it("labels later and earlier days with the date", () => {
    expect(dueDay(DUE, new Date(2026, 11, 25)).label).toBe(new Date(2026, 11, 20).toLocaleDateString(undefined, { month: "short", day: "numeric" }));
    expect(dueDay(DUE, new Date(2026, 11, 25)).overdue).toBe(true);
  });
});

describe("taskDueDay", () => {
  const now = new Date(2026, 11, 25);
  it("is overdue for an open task past its day", () => {
    expect(taskDueDay({ due_at: DUE, status_category: "in_progress" }, now)?.overdue).toBe(true);
  });
  it("is never overdue for a done or cancelled task, in List view as on the Board", () => {
    for (const status_category of ["done", "cancelled"]) {
      expect(taskDueDay({ due_at: DUE, status_category }, now)).toMatchObject({ label: dueDay(DUE, now).label, overdue: false });
    }
  });
  it("is null without a due date", () => {
    expect(taskDueDay({ due_at: null, status_category: "todo" }, now)).toBeNull();
  });
});
